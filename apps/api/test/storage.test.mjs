import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { openStore } from "../store.mjs";
import { dispatch } from "../workspace.mjs";

const source = '<?xml version="1.0"?><lcl><scene id="one"/></lcl>';
const compile = async text => {
  if (!text.startsWith("<?xml")) throw new Error("invalid document");
  return { scenes: [{ id: "one", title: "One" }], html: "<html>story</html>" };
};

async function request(store, user, method, path, data = {}, query = new URLSearchParams()) {
  return dispatch({ store, user, method, path: path.split("/").filter(Boolean), query, data, compile });
}

test("keeps immutable story revisions and rejects a stale update", async t => {
  const store = await openStore(":memory:");
  t.after(() => store.close());
  const { id: workspace } = await request(store, "alice", "POST", "workspaces", { name: "Network" });
  await request(store, "alice", "POST", `workspaces/${workspace}/members`, { user: "cara", role: "editor" });
  const first = await request(store, "alice", "POST", `workspaces/${workspace}/stories`, { title: "OSI", source });
  const updated = await request(store, "cara", "POST", `workspaces/${workspace}/stories/${first.id}`, {
    title: "Layers", source, revision: 1,
  });
  assert.equal(updated.revision, 2);
  await assert.rejects(
    request(store, "alice", "POST", `workspaces/${workspace}/stories/${first.id}`, { title: "Stale", source, revision: 1 }),
    error => error.status === 409,
  );
  const old = await request(store, "alice", "GET", `workspaces/${workspace}/stories/${first.id}`, {}, new URLSearchParams({ revision: "1" }));
  assert.equal(old.title, "OSI");
  assert.equal(old.source, source);
  assert.deepEqual(old.history.map(item => item.revision), [1, 2]);
});

test("hides private workspaces and exposes only community library versions", async t => {
  const store = await openStore(":memory:");
  t.after(() => store.close());
  const { id: workspace } = await request(store, "alice", "POST", "workspaces", { name: "Store" });
  await assert.rejects(request(store, "eve", "GET", `workspaces/${workspace}`), error => error.status === 404);
  await request(store, "alice", "POST", `workspaces/${workspace}/libraries`, {
    name: "layers", version: "1.0.0", visibility: "private", content: '{"label":"Private"}',
  });
  await assert.rejects(request(store, "eve", "GET", `workspaces/${workspace}/libraries/layers/1.0.0`), error => error.status === 404);
  await request(store, "alice", "POST", `workspaces/${workspace}/libraries`, {
    name: "layers", version: "1.1.0", visibility: "community", content: '{"label":"Shared"}',
  });
  assert.equal((await request(store, "eve", "GET", `workspaces/${workspace}/libraries/layers/1.1.0`)).content, '{"label":"Shared"}');
});

test("deduplicates valid OTLP spans and marks a missing parent as partial", async t => {
  const store = await openStore(":memory:");
  t.after(() => store.close());
  const { id: workspace } = await request(store, "alice", "POST", "workspaces", { name: "Observed" });
  const payload = { resourceSpans: [{
    resource: { attributes: [{ key: "service.name", value: { stringValue: "payments" } }] },
    scopeSpans: [{ spans: [{ name: "checkout", traceId: "a".repeat(32), spanId: "b".repeat(16), parentSpanId: "c".repeat(16),
      startTimeUnixNano: "1750000000123456789", endTimeUnixNano: "1750000000125456789", status: { code: 2 } }] }],
  }] };
  await request(store, "alice", "POST", `workspaces/${workspace}/traces`, payload);
  await request(store, "alice", "POST", `workspaces/${workspace}/traces`, payload);
  const state = await request(store, "alice", "GET", `workspaces/${workspace}`);
  assert.equal(state.traces[0].spans.length, 1);
  assert.deepEqual(state.traces[0].spans[0], {
    name: "checkout", service: "payments", start: 0, duration: 2, spanId: "b".repeat(16),
    parentSpanId: "c".repeat(16), partial: true, failed: true,
  });
  payload.resourceSpans[0].scopeSpans[0].spans[0].endTimeUnixNano = "1";
  await assert.rejects(request(store, "alice", "POST", `workspaces/${workspace}/traces`, payload), error => error.status === 400);
});

test("persists a story source and membership in a SQLite file", async t => {
  const folder = await mkdtemp(join(tmpdir(), "lc-store-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const file = join(folder, "work.db");
  let store = await openStore(file);
  const { id: workspace } = await request(store, "alice", "POST", "workspaces", { name: "Durable" });
  const first = await request(store, "alice", "POST", `workspaces/${workspace}/stories`, { title: "OSI", source });
  await store.close();
  store = await openStore(file);
  t.after(() => store.close());
  assert.equal((await request(store, "alice", "GET", `workspaces/${workspace}/stories/${first.id}`)).source, source);
});
