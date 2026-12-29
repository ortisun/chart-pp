// The controls hold plain text. Describe only the changed range to Yjs so two
// writers keep each other's edits and local undo never rewinds a remote writer.
export function change(before, after) {
  let at = 0, end = before.length, next = after.length;
  while (at < end && at < next && before[at] === after[at]) at++;
  while (end > at && next > at && before[end - 1] === after[next - 1]) { end--; next--; }
  const low = c => c && /[\udc00-\udfff]/.test(c);
  if (at && low(before[at])) at--;
  if (low(before[end])) { end++; next++; }
  return { at, remove: end - at, insert: after.slice(at, next) };
}

function encode(bytes) {
  let result = "";
  for (let i = 0; i < bytes.length; i += 8192) result += String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(result);
}

/** Connect the title and XML fields to one acknowledged story revision. */
export function bindDraft({ api, url, revision, fields, changed, stale, failed }) {
  let doc, undo, Y, timer, busy = false, ended = false, composing = false;
  const pending = [];
  const events = new AbortController();
  const remote = {};
  const binding = {
    version: null, ready: false,
    pull() {
      if (!busy && binding.ready) schedule(0);
    },
    // Canvas undo is a versioned operation on a property. Never let text
    // undo resurrect a coordinate replaced by a collaborator.
    async drop(version, operations) {
      while (busy && !ended) await new Promise(resolve => setTimeout(resolve, 15));
      if (ended || !binding.ready) throw new Error("Wait for the draft to sync.");
      if (version !== binding.version) return false;
      busy = true;
      binding.ready = false;
      binding.dropping = true;
      changed(version, true);
      let conflict = false;
      try {
        const answer = await api.post(url + "/canvas", { revision, version, operations });
        if (ended) return false;
        undo.stopCapturing();
        Y.applyUpdate(doc, Uint8Array.from(atob(answer.draft), c => c.charCodeAt(0)), remote);
        binding.version = answer.version;
        display();
        return answer.plan;
      } catch (error) {
        if (error.status !== 409) throw error;
        conflict = true;
        return false;
      } finally {
        busy = binding.dropping = false;
        if (!ended) {
          binding.ready = true;
          changed(binding.version, false);
          if (conflict) await sync();
          else schedule(100);
        }
      }
    },
    history(redo) {
      if (!undo || binding.dropping || ended) return;
      if (redo) undo.redo(); else undo.undo();
      display();
    },
    stop() {
      ended = true;
      clearTimeout(timer);
      events.abort();
      undo?.destroy();
      doc?.destroy();
    },
    replace(source) {
      fields.source.value = source;
      edit("source");
    },
  };

  function edit(key) {
    if (!doc || composing) return;
    const text = doc.getText(key);
    const {at,remove,insert} = change(text.toString(), fields[key].value);
    doc.transact(() => {
      if (remove) text.delete(at,remove);
      if (insert) text.insert(at,insert);
    });
  }

  function display() {
    for (const [key, field] of Object.entries(fields)) {
      const value = doc.getText(key).toString();
      if (value === field.value) continue;
      const {at,remove,insert} = change(field.value,value);
      const scroll = field.scrollTop;
      const start = field.selectionStart, end = field.selectionEnd;
      const shift = i => i <= at ? i : i < at + remove ? at + insert.length : i + insert.length - remove;
      field.value = value;
      field.setSelectionRange(shift(start),shift(end));
      field.scrollTop = scroll;
    }
  }

  function schedule(delay) {
    clearTimeout(timer);
    if (!ended) timer = setTimeout(sync,delay);
  }
  async function sync() {
    if (busy || ended) return;
    if (composing) { schedule(100); return; }
    busy = true;
    let delay = 580;
    try {
      Y ??= await import("./yjs.js");
      if (ended) return;
      const count = pending.length;
      const update = count ? encode(Y.mergeUpdates(pending)) : undefined;
      const answer = await api.post(url + "/draft", {revision,version:binding.version,update});
      if (ended) return;
      pending.splice(0,count);
      if (!doc) {
        doc = new Y.Doc();
        undo = new Y.UndoManager(Object.keys(fields).map(key => doc.getText(key)));
        doc.on("update", (bytes, origin) => {
          if (origin === remote) return;
          pending.push(bytes);
          binding.ready = false;
          changed(binding.version,true);
          schedule(55);
        });
      }
      // A composition is local until compositionend. Refetch the same snapshot then.
      if (!composing) {
        if (answer.draft) Y.applyUpdate(doc,Uint8Array.from(atob(answer.draft),c=>c.charCodeAt(0)),remote);
        binding.version = answer.version;
        if (answer.draft) display();
        binding.ready = pending.length === 0;
        changed(binding.version,!binding.ready);
      }
      if (pending.length) delay = 55;
    } catch (error) {
      if (ended) return;
      binding.ready = false;
      if ([401,403,404,409].includes(error.status)) {
        ended = true;
        stale(error, pending.length !== 0);
      } else {
        failed(error);
        delay = 1800;
      }
    } finally {
      busy = false;
      schedule(delay);
    }
  }
  for (const [key,field] of Object.entries(fields)) {
    const options = {signal:events.signal};
    field.addEventListener("input",()=>edit(key),options);
    field.addEventListener("compositionstart",()=>{ composing = true; },options);
    field.addEventListener("compositionend",()=>{ composing = false; edit(key); },options);
    field.addEventListener("keydown",event=>{
      if (composing || !undo || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      binding.history(event.shiftKey);
    },options);
  }
  void sync();
  return binding;
}
