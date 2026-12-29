// Durable text and transient positions have different lifetimes. The editor
// writes Yjs updates only. A revision is still a separate, checked transaction.
import * as Y from "yjs";

function reject(status, message) {
  throw Object.assign(new Error(message), { status });
}

function restore(row) {
  const doc = new Y.Doc();
  doc.getText("title");
  doc.getText("source");
  Y.applyUpdate(doc, Buffer.from(row.checkpoint, "base64"));
  return doc;
}

function encode(doc) {
  const bytes = Y.encodeStateAsUpdate(doc);
  if (bytes.length > 8 * 1024 * 1024) reject(413, "Save the current draft before making more changes.");
  return Buffer.from(bytes).toString("base64");
}

const read = (db, story) => db.get("SELECT version, checkpoint FROM story_drafts WHERE story = ?", [story]);

/** Synchronize an editor under the same workspace lock as revision creation. */
export async function exchange(db, story, revision, data) {
  let row = await read(db, story);
  if (!row) {
    const doc = new Y.Doc();
    doc.getText("source").insert(0, revision.source);
    doc.getText("title").insert(0, revision.title);
    row = { version: 0, checkpoint: encode(doc) };
    await db.run("INSERT INTO story_drafts (story, version, checkpoint) VALUES (?, ?, ?)", [story, 0, row.checkpoint]);
  }
  if (data.update !== undefined) {
    if (typeof data.update !== "string" || !data.update || data.update.length > 1_900_000) reject(400, "Invalid draft update.");
    const doc = restore(row);
    try {
      Y.applyUpdate(doc, Buffer.from(data.update, "base64"));
    } catch {
      reject(400, "Invalid draft update.");
    }
    if (doc.share.size !== 2 || doc.store.pendingStructs || doc.store.pendingDs) reject(400, "Incomplete draft update.");
    if (doc.getText("title").length > 128 || Buffer.byteLength(doc.getText("source").toString()) > 1024 * 1024) {
      reject(422, "Keep the title within 128 characters and the XML within 1 MiB.");
    }
    const checkpoint = encode(doc);
    if (checkpoint !== row.checkpoint) {
      row = { version: Number(row.version) + 1, checkpoint };
      await db.run("UPDATE story_drafts SET version = ?, checkpoint = ? WHERE story = ?", [row.version, checkpoint, story]);
    }
  }
  const version = Number(row.version);
  return { version, ...(version === data.version ? {} : { draft: row.checkpoint }) };
}

/** Only save the precise acknowledged snapshot. A legacy client may still
 * save a revision if no shared draft changes are outstanding. */
export async function verifyDraft(db, story, version, content) {
  const row = await read(db, story);
  if (!row && version === undefined) return;
  if (row && version === undefined && !Number(row.version)) return;
  if (!row || Number(row.version) !== version) reject(409, "The shared draft changed. Check the latest text and try again.");
  const doc = restore(row);
  const source = doc.getText("source").toString();
  if (content && (content.source !== source || content.title !== doc.getText("title").toString().trim())) {
    reject(409, "The submitted text differs from the shared draft.");
  }
  return source;
}

/** Replay only the compiler's edits into the shared text. The caller holds the
 * workspace lock and has checked both the revision and the draft version. */
export async function applyCanvas(db, story, splices) {
  const row = await read(db, story);
  const doc = restore(row);
  const text = doc.getText("source");
  doc.transact(() => {
    for (const { start, end, text: insert } of splices) {
      if (end > start) text.delete(start, end - start);
      if (insert) text.insert(start, insert);
    }
  });
  if (Buffer.byteLength(text.toString()) > 1024 * 1024) reject(422, "The XML exceeds 1 MiB.");
  const draft = encode(doc);
  const version = Number(row.version) + 1;
  await db.run("UPDATE story_drafts SET version = ?, checkpoint = ? WHERE story = ?", [version, draft, story]);
  return { version, draft };
}

// One short-lived record per person and story, scoped to this service process.
const instances = new WeakMap();
export function forget(store, workspace, user) {
  const people = instances.get(store);
  if (people) for (const [key, peer] of people) if (peer.workspace === workspace && peer.user === user) people.delete(key);
}

/** Return only positions on this story. Never relay draft activity to a viewer. */
export function positions(store, workspace, story, user, role, data) {
  const { surface, scene, revision, pointer, version = 0 } = data;
  if (!["source", "preview", "canvas"].includes(surface) || typeof scene !== "string" || scene.length > 256 ||
    !Number.isSafeInteger(version) || version < 0) reject(400, "Invalid story view.");
  if (role === "viewer" && (surface !== "preview" || version)) reject(403, "Only editors share draft positions.");
  if (pointer && (![pointer.x, pointer.y].every(v => Number.isFinite(v) && Math.abs(v) <= 1e8)
    || !Number.isSafeInteger(pointer.ping))) reject(400, "Invalid pointer.");
  let gesture;
  if (data.gesture?.handle === "writing") {
    const { x, y, width, height, shape, text } = data.gesture;
    if (surface !== "canvas" || ![x, y, width, height].every(n => Number.isFinite(n) && Math.abs(n) <= 1e6) ||
        width <= 0 || height <= 0 || !["text", "rectangle"].includes(shape) ||
        typeof text !== "string" || text.length > 1024) reject(400, "Invalid canvas caption.");
    gesture = { handle: "writing", x, y, width, height, shape, text };
  } else if (data.gesture != null) {
    const { key, dx, dy, handle, ratio } = data.gesture;
    if (surface !== "canvas" || typeof key !== "string" || !key || key.length > 512 ||
        ![dx, dy].every(v => Number.isSafeInteger(v) && Math.abs(v) <= 1e6) ||
        !["", "n", "ne", "e", "se", "s", "sw", "w", "nw", "rotate"].includes(handle) ||
        typeof ratio !== "boolean") reject(400, "Invalid canvas gesture.");
    gesture = { key, dx, dy, handle, ratio };
  }
  const people = instances.get(store) ?? new Map();
  instances.set(store, people);
  const now = Date.now();
  const key = JSON.stringify([workspace, story, user]);
  const peers = [];
  for (const [k, entry] of people) {
    if (now - entry.updated > 4500) { people.delete(k); continue; }
    if (entry.workspace !== workspace || entry.story !== story || entry.user === user || entry.revision !== revision) continue;
    if (role === "viewer" && (entry.surface !== "preview" || entry.version)) continue;
    peers.push({user:entry.user, surface:entry.surface, scene:entry.scene, version:entry.version, pointer:entry.pointer, gesture:entry.gesture});
  }
  if (data.leave) people.delete(key);
  else people.set(key, { workspace, story, user, updated:now, surface, scene, version, revision, gesture,
    pointer: pointer ? { x:pointer.x, y:pointer.y, ping:pointer.ping } : null });
  return { peers };
}
