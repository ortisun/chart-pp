// The authenticated live channel carries coordinates and transient canvas
// captions. It never sends credentials or the XML document to another editor.
export function sharePointers({api,url,refs,revision,version,scene,canWrite,people,canvas}) {
  const panel = refs["preview-panel"], frame = refs["story-frame"], source = refs["source-text"];
  const button = refs.pointers, list = refs["live-people"];
  const events = new AbortController();
  const on = (el,key,fn) => el.addEventListener(key,fn,{signal:events.signal});
  const peers = new Map();
  let box, pointer, ping = 0, ended = false, timer, busy = false, moved = 0;
  let sharing = button.getAttribute("aria-pressed") === "true";
  let lastView = "", roster = "";
  const surface = () => !refs["canvas-panel"].hidden ? "canvas" : panel.hidden ? "source" : "preview";
  const showScene = () => surface() === "canvas" ? scene() : panel.hidden ? "" : box?.scene || scene();
  const color = user => {
    const index = Array.from(user).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0);
    return ["blue","purple","teal","vermilion","orange"][index % 5];
  };
  function clear() {
    for (const item of peers.values()) item.arrow.remove();
    peers.clear();
    canvas()?.peers([]);
    list.replaceChildren();
    if (roster) people([]);
    roster = "";
  }
  function mark(peer) {
    const arrow = document.createElement("span");
    arrow.className = "team-pointer";
    arrow.setAttribute("aria-hidden","true");
    arrow.dataset.ink = color(peer.user);
    const name = document.createElement("b");
    name.textContent = peer.user;
    arrow.append(name);
    return {arrow, ping:0};
  }
  function place(item) {
    const {peer,arrow} = item;
    const point = peer.pointer;
    arrow.hidden = true;
    if (!point || peer.surface !== surface() || peer.version !== version() || peer.scene !== showScene()) return;
    let x,y,container;
    if (peer.surface === "preview") {
      if (!box) return;
      const u = box.e + box.a * point.x, v = box.f + box.d * point.y;
      if (u < box.left || v < box.top || u > box.right || v > box.bottom) return;
      x = frame.offsetLeft + frame.clientLeft + u;
      y = frame.offsetTop + frame.clientTop + v;
      container = panel;
    } else if (peer.surface === "canvas") {
      const svg = refs.drawing, matrix = svg.getScreenCTM();
      if (!matrix) return;
      const rect = svg.getBoundingClientRect();
      const screen = new DOMPoint(point.x, point.y).matrixTransform(matrix);
      container = svg.parentElement;
      x = screen.x - rect.left;
      y = screen.y - rect.top;
    } else {
      container = source.parentElement;
      const u = point.x - source.scrollLeft, v = point.y - source.scrollTop;
      if (u < 0 || v < 0 || u > source.clientWidth || v > source.clientHeight) return;
      x = source.offsetLeft + u;
      y = source.offsetTop + v;
    }
    if (arrow.parentElement !== container) container.append(arrow);
    arrow.hidden = false;
    arrow.style.transform = 'translate3d('+x+'px,'+y+'px,0)';
    arrow.classList.toggle("team-flip",x > container.clientWidth - 130);
    if (point.ping && point.ping !== item.ping) {
      item.ping = point.ping;
      const ring = document.createElement("i");
      ring.className = "team-ping";
      ring.dataset.ink = arrow.dataset.ink;
      ring.style.left = x+"px"; ring.style.top = y+"px";
      container.append(ring);
      setTimeout(()=>ring.remove(),780);
    }
  }
  function draw(entries) {
    canvas()?.peers(entries);
    for (const [user,item] of peers) {
      if (!entries.some(peer=>peer.user === user)) { item.arrow.remove(); peers.delete(user); }
    }
    for (const peer of entries) {
      const item = peers.get(peer.user) ?? mark(peer);
      item.peer = peer;
      peers.set(peer.user,item);
      place(item);
    }
    const names = entries.map(p=>p.user+" "+p.surface).join("|");
    if (names === roster) return;
    roster = names;
    people(entries.map(p=>p.user));
    list.replaceChildren(...entries.map(peer=>{
      const label = document.createElement("span");
      label.dataset.ink = color(peer.user);
      label.textContent = peer.user;
      label.title = peer.user + " · " + peer.surface;
      return label;
    }));
  }
  function schedule(wait) {
    clearTimeout(timer);
    if (!ended && sharing && !busy) timer = setTimeout(sync,wait);
  }
  function move(next) {
    pointer = next;
    moved = performance.now();
    if (!busy && (!timer || performance.now()-last > 35)) schedule(0);
  }
  function body() {
    return {revision, surface:surface(), version:version(), scene:showScene(),
      gesture:surface() === "canvas" ? canvas()?.gesture : undefined,
      pointer:performance.now()-moved < 4500 ? pointer : null};
  }
  let last = 0;
  async function sync() {
    if (!sharing || ended || busy) return;
    const elapsed = performance.now()-last;
    if (elapsed<35) { schedule(36-elapsed); return; }
    busy = true;
    last = performance.now();
    let wait = 850;
    try {
      if (surface() === "source" && !canWrite) { clear(); return; }
      const result = await api.post(url+"/live",body());
      if (ended || !sharing) return;
      button.textContent = "Live pointers";
      draw(result.peers);
      if (result.peers.length) wait = 68;
      if (performance.now()-moved < 180) wait = 36;
    } catch (error) {
      clear();
      button.textContent = "Reconnecting";
      if ([401,403,404,409].includes(error.status)) wait = 2500;
    } finally { busy = false; schedule(wait); }
  }
  function leave() {
    clearTimeout(timer);
    clear();
    void api.postKeepalive(url+"/live",{revision, surface:"preview", scene:"", leave:true}).catch(()=>{});
  }
  on(button,"click",()=>{
    sharing = !sharing;
    button.setAttribute("aria-pressed",String(sharing));
    button.textContent = sharing ? "Live pointers" : "Pointers off";
    if (sharing) schedule(0); else leave();
  });
  on(window,"message",event=>{
    if (event.source !== frame.contentWindow || event.origin !== "null" || !event.data?.chartStage) return;
    const data = event.data;
    if (data.box) {
      box = data.box;
      for (const item of peers.values()) place(item);
    } else if (sharing && !panel.hidden) {
      if (data.leave) move(null);
      else if (Number.isFinite(data.x) && Number.isFinite(data.y)) move({x:data.x,y:data.y,ping:data.ping ? ++ping : ping});
    }
  });
  const overCanvas = event => {
    if (!sharing || !canWrite || surface() !== "canvas") return;
    const matrix = refs.drawing.getScreenCTM();
    if (!matrix) return;
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    move({ x, y, ping: event.type === "pointerdown" ? ++ping : ping });
  };
  on(refs.drawing, "pointermove", overCanvas);
  on(refs.drawing, "pointerdown", overCanvas);
  on(refs.drawing, "pointerleave", () => move(null));
  const sourceMove = event=>{
    if (!sharing || !canWrite) return;
    const rect = source.getBoundingClientRect();
    move({x:event.clientX-rect.left+source.scrollLeft,y:event.clientY-rect.top+source.scrollTop,ping:event.type==="pointerdown"? ++ping : ping});
  };
  on(source,"pointermove",sourceMove);
  on(source,"pointerdown",sourceMove);
  on(source,"pointerleave",()=>move(null));
  on(source,"scroll",()=>{ for (const item of peers.values()) place(item); });
  on(document,"visibilitychange",()=>move(null));
  on(window,"pagehide",leave);
  schedule(0);
  return {
    refresh(reset = false) {
      if (sharing && surface() === "canvas") schedule(0);
      const view = surface()+":"+version()+":"+scene();
      if (reset) box = null;
      if (view !== lastView || reset) { lastView = view; move(null); for (const item of peers.values()) place(item); }
    },
    stop() { ended = true; events.abort(); leave(); },
  };
}
