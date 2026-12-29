// Text under the pointer is a preview. Only Apply turns it into an XML edit.
// Keep the exact property that was visible at the start of an edit so a
// concurrent move can be kept while a concurrent rename is reported.
export function captionTarget(base, step, engine) {
  const { key, placement } = step;
  if (base.locked.has(key)) return null;
  if (placement) {
    const view = base.plan.views.find(v => v.id === placement.view);
    if (base.frame.view !== placement.view || !view) return null;
    const item = view.appearances.find(a => a.name === placement.name);
    if (!item) return "absent";
    const p = item.properties;
    if (item.entity || item.relation || item.members || Object.keys(p).length !== 4) return null;
    return JSON.stringify([p.shape, p.at, p.size, p.text]);
  }
  const label = engine.editableText(base.plan, base.frame.view, key);
  return label.refused ? null : JSON.stringify([label.path, label.value]);
}

function screen(svg, bounds) {
  const m = svg.getScreenCTM(), rect = svg.getBoundingClientRect();
  const center = new DOMPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2).matrixTransform(m);
  return { x: center.x - rect.left, y: center.y - rect.top, width: bounds.width * m.a, height: bounds.height * m.d };
}

/** The local editor and the short-lived captions sent by other editors. */
export function bindCaptions({ refs, signal, share, update, submit, report }) {
  const svg = refs.drawing, board = svg.parentElement;
  const form = refs["caption-form"], input = refs["caption-value"], hint = refs["caption-scope"];
  const buttons = [refs["canvas-box"], refs["canvas-text"]];
  const overlays = new Map();
  let tool, writing, busy = false;

  function choose(shape) {
    tool = shape;
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.shape === shape));
    svg.classList.toggle("placing", !!shape);
    refs["canvas-hint"].textContent = shape
      ? "Click the drawing to place the " + (shape === "text" ? "text" : "box") + ". Enter places it in the center. Esc cancels."
      : originalHint;
  }
  const originalHint = refs["canvas-hint"].textContent;
  for (const button of buttons) button.addEventListener("click", () => {
    choose(tool === button.dataset.shape ? null : button.dataset.shape);
    svg.focus({ preventScroll: true });
  }, { signal });

  function position() {
    if (writing) {
      const point = screen(svg, writing.bounds);
      form.style.left = Math.max(6, Math.min(board.clientWidth - form.offsetWidth - 6, point.x - form.offsetWidth / 2)) + "px";
      form.style.top = Math.max(6, Math.min(board.clientHeight - form.offsetHeight - 6, point.y - form.offsetHeight / 2)) + "px";
    }
    for (const { element, bounds } of overlays.values()) {
      const point = screen(svg, bounds);
      element.style.left = point.x + "px";
      element.style.top = point.y + "px";
      element.style.width = Math.min(board.clientWidth, Math.max(120, point.width)) + "px";
      element.style.minHeight = Math.max(24, point.height) + "px";
    }
  }

  function previews(peers) {
    const active = new Set();
    for (const peer of peers) {
      if (peer.gesture?.handle !== "writing") continue;
      active.add(peer.user);
      let item = overlays.get(peer.user);
      if (!item) {
        const element = document.createElement("div");
        element.className = "team-writing";
        const name = document.createElement("b"), words = document.createElement("span");
        name.textContent = peer.user;
        element.append(name, words);
        item = { element, words };
        overlays.set(peer.user, item);
        board.append(element);
      }
      item.bounds = peer.gesture;
      if (item.words.textContent !== peer.gesture.text) item.words.textContent = peer.gesture.text;
    }
    for (const [user, item] of overlays) {
      if (!active.has(user)) { item.element.remove(); overlays.delete(user); }
    }
    position();
  }

  function open(data, value, scope) {
    choose(null);
    writing = data;
    input.value = value;
    hint.textContent = scope;
    form.hidden = false;
    update();
    position();
    input.focus({ preventScroll: true });
    input.select();
    share();
  }

  function place(base, point) {
    const view = base.frame.view;
    if (!base.plan.views.some(v => v.id === view && v.kind === "canvas")) {
      choose(null);
      report("This view is generated. Choose a canvas scene to add objects.");
      return;
    }
    const width = 320, height = tool === "text" ? 80 : 140;
    const x = Math.round(point.x - width / 2), y = Math.round(point.y - height / 2);
    const kind = tool === "text" ? "text" : "box";
    const name = kind + "-" + crypto.randomUUID().replaceAll("-", "").slice(0, 16);
    const placement = { name, view, scene: base.id, shape: tool, at: [x, y], size: [width, height] };
    open({ placement, key: view + "/" + name, bounds: { x, y, width, height, shape: tool } },
      kind === "text" ? "Text" : "Box", "New " + kind + " · Revealed at the end of this scene");
  }

  function edit(base, key, engine) {
    if (base.locked.has(key)) return report("This object is locked.");
    const label = engine.editableText(base.plan, base.frame.view, key);
    if (label.refused) return report(label.refused);
    const node = base.frame.nodes.find(n => n.key === key);
    if (!node) return;
    if (label.value.length > input.maxLength || /[\r\n]/.test(label.value)) return report("Edit this longer label in Source.");
    const { x, y, width, height } = node;
    const scope = { view: "Text in this view", everywhere: "Entity title · All views using this title", relation: "Relation label · All views of this relation" };
    open({ label, engine, key, bounds: { x, y, width: width || 240, height: height || 60, shape: "text" } },
      label.value, scope[label.scope]);
  }
  function close(focus = true) {
    choose(null);
    writing = null;
    form.hidden = true;
    input.value = "";
    if (focus) { update(); svg.focus({ preventScroll: true }); share(); }
  }
  input.addEventListener("input", share, { signal });
  form.addEventListener("keydown", event => {
    if (event.key === "Escape" && !busy && !event.isComposing) { event.preventDefault(); close(); }
  }, { signal });
  refs["caption-cancel"].addEventListener("click", () => close(), { signal });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy || !writing) return;
    const text = input.value.trim();
    if (!text) { report("Type a label or cancel this edit."); input.focus(); return; }
    const { key, placement, label, engine } = writing;
    let step;
    if (placement) {
      const item = { ...placement, text };
      step = { key, placement: item, target: "absent",
        operations: [{ ...item, op: "place" }], expected: [{ ...item, op: "unplace" }],
        previous: JSON.stringify([item.shape, item.at, item.size, item.text]) };
    } else {
      const operations = engine.textOperations(label, text);
      if (operations.refused) return report(operations.refused);
      if (!operations.length) { close(); return; }
      const inverse = label.value === "" && label.removable ? { op: "remove", path: label.path }
        : { op: "set", path: label.path, value: { text: label.value } };
      step = { key, operations, expected: [inverse], target: JSON.stringify([label.path, label.value]),
        previous: JSON.stringify([label.path, text]) };
    }
    busy = true;
    for (const control of form.elements) control.disabled = true;
    try {
      const applied = await submit(step);
      if (applied && !signal.aborted) close();
    } finally {
      busy = false;
      for (const control of form.elements) control.disabled = false;
      if (!signal.aborted && writing) input.focus();
    }
  }, { signal });
  return {
    edit, place, position, previews, choose,
    unfinished() {
      return writing && { writing, value: input.value, scope: hint.textContent, start: input.selectionStart, end: input.selectionEnd };
    },
    resume(snapshot) {
      // A collaborator published while the caption was being typed. Keep the
      // original comparison target, even if the fresh revision changed it.
      open(snapshot.writing, snapshot.value, snapshot.scope);
      input.setSelectionRange(snapshot.start, snapshot.end);
    },
    get tool() { return tool; },
    get editing() { return !!writing; },
    get gesture() { return writing ? { ...writing.bounds, handle: "writing", text: input.value } : undefined; },
    clear() { close(false); previews([]); },
  };
}
