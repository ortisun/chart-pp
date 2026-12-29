import { bindCaptions, captionTarget } from "./captions.js";

// Coordinates are in the drawing's viewBox. A drop or a confirmed caption writes to the draft.
// Intermediate frames, selection and camera state stay out of the document.
export function bindCanvas({ api, url, revision, draft, refs, scene, report, share, blocked }) {
  const svg = refs.drawing, panel = refs["canvas-panel"], status = refs["canvas-state"];
  const events = new AbortController();
  const on = (name, fn) => svg.addEventListener(name, fn, { signal: events.signal });
  const histories = new Map();
  const captions = bindCaptions({ refs, signal: events.signal, share, report, update: controls,
    async submit(step) {
      if (!available()) {
        report("Wait for the latest drawing before applying this label.");
        return false;
      }
      const stack = stacks();
      return apply(step, () => {
        stack.undo.push(reversed(step));
        stack.redo.length = 0;
        selected = step.key;
      }, () => {});
    },
  });
  let engine, renderer, current, selected, drag, dropping, remote = [];
  const zoom = refs["canvas-zoom"];
  let offset = { x: 0, y: 0 }, pan, failed;
  let applying = false;
  let loading, stopped = false, generation = 0;
  const active = () => !stopped && !panel.hidden;
  const frameOf = (plan, position) => engine.frameAt(new engine.PlanIndex(plan), position, { ghost: 0.3 });

  async function snapshot(version, id) {
    const { plan } = await api.post(url + "/canvas", { revision, version });
    return drawing(plan, version, id);
  }

  function drawing(plan, version, id) {
    const story = plan.stories[0], target = story.scenes.find(item => item.id === id);
    if (!target) throw new Error("This scene changed. Choose another scene or check Source.");
    const position = { story: story.id, path: engine.pathTo(story, id) ?? [id], timeMs: target.durationMs };
    const frame = frameOf(plan, position);
    return { plan, position, frame, id, version, locked: engine.lockedKeys(plan, frame.view) };
  }

  function transform(base, gesture) {
    const { plan, position, id, frame, locked } = base;
    const { key, handle, dx, dy, ratio } = gesture;
    if (locked.has(key)) return { refused: "This object is locked." };
    const args = [plan, frame.view, position.story, id];
    if (handle === "rotate") {
      const node = engine.rotatable(plan, frame.view, key);
      if (node.refused) return node;
      const angle = engine.turned(node, dx, ratio);
      return { original: node, preview: engine.rotatedPlan(plan, node, angle), operations: engine.rotateOperations(node, angle) };
    }
    if (handle) {
      const node = engine.resizable(...args, key);
      if (node.refused) return node;
      const box = engine.resized(node, handle, dx, dy, ratio);
      return {
        original: node, preview: engine.resizedPlan(plan, node, box),
        operations: engine.resizeOperations(node, box, engine.writesAt(plan, node.path)),
      };
    }
    const nodes = engine.movables(...args, [key]);
    if (nodes.refused) return nodes;
    if (!nodes.length || nodes.some(node => locked.has(node.key))) return { refused: "This group contains a locked object." };
    return { original: nodes, preview: engine.movedPlan(plan, nodes, dx, dy), operations: engine.moveOperations(nodes, dx, dy) };
  }

  function paint() {
    if (!active() || !current || !renderer) return;
    const local = drag?.gesture ?? dropping;
    const gestures = remote.filter(g => g.key !== local?.key);
    if (local) gestures.push(local);
    let plan = current.plan;
    for (const gesture of gestures) {
      const edit = transform({ ...current, plan }, gesture);
      if (edit.preview) plan = edit.preview;
    }
    const frame = plan === current.plan ? current.frame : frameOf(plan, current.position);
    renderer.setViewport(svg.clientWidth || 960, svg.clientHeight || 540);
    renderer.setSelection([...new Set([selected, ...remote.map(g => g.key)].filter(Boolean))]);
    const editable = selected && !current.locked.has(selected);
    const resize = editable && !engine.resizable(plan, frame.view, current.position.story, current.id, selected).refused;
    const rotate = editable && !engine.rotatable(plan, frame.view, selected).refused;
    renderer.setHandles(resize || rotate ? selected : null, { resize, rotate });
    const camera = frame.camera;
    const width = camera.width / Number(zoom.value), height = camera.height / Number(zoom.value);
    const clamp = (delta, space) => Math.min(space, Math.max(0, space / 2 + delta));
    const x = camera.x + clamp(offset.x, camera.width - width);
    const y = camera.y + clamp(offset.y, camera.height - height);
    renderer.render({ ...frame, camera: { ...camera, x, y, width, height } });
    captions.position();
    svg.dataset.version = current.version;
    svg.dataset.scene = current.id;
    controls();
  }

  async function refresh() {
    if (!active() || !draft.ready || !scene()) return;
    if ((drag && current?.id === scene()) || applying) return;
    const version = draft.version, id = scene(), label = version + ":" + id;
    if (current?.version === version && current.id === id) return;
    if (failed === label) { status.textContent = "Check Source"; return; }
    if (loading === label) { status.textContent = "Loading drawing…"; return; }
    if (current?.id !== id) {
      selected = drag = pan = current = null;
      offset = { x: 0, y: 0 };
      svg.style.visibility = "hidden";
    }
    const request = ++generation;
    loading = label;
    status.textContent = "Loading drawing…";
    try {
      engine ??= await import("./drawing.js");
      if (stopped || request !== generation) return;
      renderer ??= engine.createRenderer(svg, engine.rendererTheme(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
      const next = await snapshot(version, id);
      if (!active() || request !== generation || version !== draft.version || id !== scene() || drag) return;
      current = next;
      captions.previews([]);
      failed = null;
      remote = [];
      if (!next.frame.nodes.some(n => n.key === selected)) selected = null;
      svg.style.visibility = "";
      paint();
      share();
      status.textContent = version ? "Draft synced" : "Saved";
    } catch (error) {
      if (request !== generation || stopped || error.status === 409) return;
      if (error.status === 422) failed = label;
      status.textContent = "Check Source";
      report(error.message);
    } finally {
      if (request === generation) loading = null;
    }
  }

  // Store reversible property edits, never whole documents or old character
  // offsets. An intervening remote change to the same property invalidates undo.
  function reverse(plan, edit) {
    const nodes = Array.isArray(edit.original) ? edit.original : [edit.original];
    return edit.operations.map(({ path }) => {
      const [, viewId, , name] = path.split("/");
      const node = nodes.find(n => n.mover?.to === path || path.startsWith(n.path + "/"));
      const field = path.split("/").at(-1);
      const item = plan.views.find(v => v.id === viewId)?.appearances.find(a => a.name === name);
      if (field !== "to" && item?.properties[field] === undefined) return { op: "remove", path };
      const pair = field === "size" ? node.size : node.at;
      const source = field === "rotate" ? node.angle + "deg" : "[" + pair.join(", ") + "]";
      return { op: "set", path, value: { source } };
    });
  }

  function stacks() {
    const id = scene();
    if (!histories.has(id)) histories.set(id, { undo: [], redo: [] });
    return histories.get(id);
  }
  function controls() {
    const disabled = !available() || !!drag || captions.editing;
    refs["canvas-box"].disabled = disabled;
    refs["canvas-text"].disabled = disabled;
    refs["canvas-label"].disabled = disabled || !selected || current.locked.has(selected) ||
      !!engine.editableText(current.plan, current.frame.view, selected).refused;
    refs["scene-select"].disabled = captions.editing || !refs["scene-select"].options.length;
    refs.history.disabled = captions.editing;
    refs["canvas-save"].disabled = disabled || !draft.version;
    refs["canvas-undo"].disabled = disabled || !stacks().undo.length;
    refs["canvas-redo"].disabled = disabled || !stacks().redo.length;
  }
  function reversed(step) {
    return { ...step, operations: step.expected, expected: step.operations, target: step.previous, previous: step.target };
  }
  function history(redo) {
    if (!available() || drag || captions.editing) return;
    const stack = stacks();
    const from = redo ? stack.redo : stack.undo, to = redo ? stack.undo : stack.redo;
    const step = from.at(-1);
    if (!step) return;
    void apply(step, () => {
      from.pop();
      to.push(reversed(step));
    }, () => from.pop());
  }

  async function apply(step, success, conflict) {
    let base = current;
    applying = true;
    dropping = step.preview;
    controls();
    paint();
    share();
    try {
      for (let attempt = 0; attempt < 3 && !stopped; attempt++) {
        const target = step.gesture ? JSON.stringify(transform(base, step.gesture).original)
          : captionTarget(base, step, engine);
        if (target !== step.target) break;
        const plan = await draft.drop(base.version, step.operations);
        if (plan) {
          success();
          // Use the exact compiled result of the drop without a second
          // compilation or a flash of the previous frame.
          current = drawing(plan, draft.version, base.id);
          remote = [];
          captions.previews([]);
          return true;
        }
        if (stopped) return;
        base = await snapshot(draft.version, base.id);
      }
      conflict();
      report("Another editor changed this object. The newer edit was kept.");
    } catch (error) {
      if (!stopped) report(error.message);
    } finally {
      applying = false;
      dropping = null;
      if (!stopped) {
        share();
        controls();
        if (current?.version === draft.version) paint();
        void refresh();
      }
    }
  }

  function commit(gesture) {
    if (!gesture.dx && !gesture.dy) { paint(); void refresh(); return; }
    const edit = transform(current, gesture);
    if (edit.refused) { report(edit.refused); paint(); return; }
    if (!edit.operations.length) { paint(); return; }
    const before = JSON.stringify(edit.original);
    const after = JSON.stringify(transform({ ...current, plan: edit.preview }, gesture).original);
    const inverse = reverse(current.plan, edit);
    const stack = stacks();
    void apply({ gesture, operations: edit.operations, target: before, preview: gesture }, () => {
      stack.undo.push({ gesture, operations: inverse, expected: edit.operations, target: after, previous: before });
      stack.redo.length = 0;
    }, () => {});
  }

  function point(event) {
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
  }
  const available = () => active() && current && !blocked() && !applying && current.version === draft.version && current.id === scene();
  zoom.addEventListener("change", () => {
    offset = { x: 0, y: 0 };
    const node = current?.frame.nodes.find(n => n.key === selected);
    if (node && zoom.value !== "1") {
      const camera = current.frame.camera;
      offset.x = node.x + node.width / 2 - camera.x - camera.width / 2;
      offset.y = node.y + node.height / 2 - camera.y - camera.height / 2;
    }
    paint();
  }, { signal: events.signal });
  function editLabel() {
    if (selected && !captions.editing && available()) captions.edit(current, selected, engine);
  }
  refs["canvas-label"].addEventListener("click", editLabel, { signal: events.signal });
  // Pointer capture delivers the final click to the SVG. Use the object
  // selected on pointerdown, even if the click target is the SVG itself.
  on("dblclick", editLabel);
  on("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary || drag || pan || !available() || captions.editing) return;
    if (captions.tool) {
      event.preventDefault();
      captions.place(current, point(event));
      return;
    }
    const handle = event.target.closest("[data-handle]")?.dataset.handle || "";
    const key = handle ? selected : event.target.closest("[data-key]")?.dataset.key;
    svg.focus({ preventScroll: true });
    selected = key;
    paint();
    if (!key) {
      if (zoom.value !== "1") {
        pan = { x: event.clientX, y: event.clientY, offset, scale: svg.getScreenCTM().a, pointer: event.pointerId };
        svg.setPointerCapture(event.pointerId);
      }
      return;
    }
    const gesture = { key, handle, dx: 0, dy: 0, ratio: event.shiftKey };
    const edit = transform(current, gesture);
    if (edit.refused) { report(edit.refused); return; }
    event.preventDefault();
    svg.setPointerCapture(event.pointerId);
    drag = { origin: point(event), pointer: event.pointerId, gesture };
    share();
  });
  function move(event) {
    if (pan && pan.pointer === event.pointerId) {
      offset = { x: pan.offset.x - (event.clientX - pan.x) / pan.scale, y: pan.offset.y - (event.clientY - pan.y) / pan.scale };
      paint();
      return;
    }
    if (!drag || event.pointerId !== drag.pointer) return;
    const p = point(event);
    Object.assign(drag.gesture, { dx: Math.round(p.x - drag.origin.x), dy: Math.round(p.y - drag.origin.y), ratio: event.shiftKey });
    if (drag.gesture.handle === "rotate") {
      const node = current.frame.nodes.find(n => n.key === drag.gesture.key);
      const angle = pt => Math.atan2(pt.y - node.y - node.height / 2, pt.x - node.x - node.width / 2);
      drag.gesture.dx = Math.round((angle(p) - angle(drag.origin)) * 180 / Math.PI);
      drag.gesture.dy = 0;
    }
    paint();
  }
  on("pointermove", move);
  on("pointerup", event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    move(event);
    const { gesture } = drag;
    drag = null;
    share();
    void commit(gesture);
  });
  function cancel() {
    if (pan) offset = pan.offset;
    drag = pan = null;
    paint();
    share();
    void refresh();
  }
  on("lostpointercapture", () => { pan = null; if (drag) cancel(); });
  on("pointercancel", cancel);
  on("keydown", event => {
    if (captions.editing) return;
    if (event.key === "Escape") { captions.choose(null); selected = null; cancel(); return; }
    if (!available() || drag) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (captions.tool) {
        const rect = svg.getBoundingClientRect();
        captions.place(current, point({ clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
      } else editLabel();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      history(event.shiftKey);
      return;
    }
    if (event.key === "Tab") {
      const keys = current.frame.nodes.filter(node => !current.locked.has(node.key) && !node.points.length).map(node => node.key);
      const index = selected ? keys.indexOf(selected) : event.shiftKey ? keys.length : -1;
      selected = keys[index + (event.shiftKey ? -1 : 1)];
      if (selected) event.preventDefault();
      paint();
      return;
    }
    const delta = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] }[event.key];
    if (!selected || !delta) return;
    event.preventDefault();
    const [dx, dy] = delta.map(n => n * (event.shiftKey ? 10 : 1));
    void commit({ key: selected, handle: "", dx, dy, ratio: false });
  });
  const resize = new ResizeObserver(paint);
  resize.observe(svg);
  return {
    refresh, controls, history, paint,
    get version() { return draft.dropping ? current?.version : draft.version; },
    unfinished: captions.unfinished,
    resume: captions.resume,
    get editing() { return captions.editing; },
    get gesture() { return captions.gesture ?? drag?.gesture ?? dropping; },
    peers(entries) {
      if (!active() || !current) return;
      if (entries.some(peer => peer.version > draft.version)) draft.pull();
      if (entries.some(peer => peer.surface === "canvas" && peer.scene === current.id &&
          peer.version > current.version) && !failed) return;
      const visible = entries.filter(peer => peer.surface === "canvas" && peer.scene === current.id &&
        peer.version === current.version && peer.gesture);
      captions.previews(visible);
      const next = visible.map(peer => peer.gesture).filter(gesture => gesture.handle !== "writing");
      if (JSON.stringify(next) === JSON.stringify(remote)) return;
      remote = next;
      paint();
    },
    hide() {
      captions.clear();
      drag = pan = null;
      failed = null;
      remote = [];
      generation++;
      loading = null;
    },
    stop() {
      stopped = true;
      captions.clear();
      events.abort();
      resize.disconnect();
      svg.replaceChildren();
      delete svg.dataset.version;
      delete svg.dataset.scene;
    },
  };
}
