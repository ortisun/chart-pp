import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { ApiError, TeamsApi, storyPath, workspacePath } from "../public/api.js";
import { activePresenter, canEdit, canManageMembers, jsonObject, otlpBody, relativeTime, spanPhase, traceTree } from "../public/model.js";

test("permissions match the three workspace roles", () => {
  assert.equal(canEdit("owner"), true);
  assert.equal(canEdit("editor"), true);
  assert.equal(canEdit("viewer"), false);
  assert.equal(canManageMembers("owner"), true);
  assert.equal(canManageMembers("editor"), false);
});

test("the active presenter is another person", () => {
  const presence = [
    { user: "alex", presenting: true, story: "one", scene: "a" },
    { user: "sam", presenting: true, story: "two", scene: "b" },
  ];
  assert.deepEqual(activePresenter(presence, "alex"), presence[1]);
  assert.equal(activePresenter([{ user: "alex", presenting: true }], "alex"), null);
});

test("JSON inputs reject scalars and normalize OTLP", () => {
  assert.deepEqual(jsonObject('{"a":1}', "Library"), { a: 1 });
  assert.throws(() => jsonObject("[]", "Library"), /must be a JSON object/);
  assert.deepEqual(otlpBody('{"resourceSpans":[]}'), { resourceSpans: [] });
  assert.deepEqual(otlpBody('{"scopeSpans":[]}'), { resourceSpans: { scopeSpans: [] } });
});

test("a trace becomes a time-ordered tree and keeps orphan spans", () => {
  const tree = traceTree([
    { spanId: "child", parentSpanId: "root", name: "query", start: 4 },
    { spanId: "orphan", parentSpanId: "missing", name: "orphan", start: 1 },
    { spanId: "root", parentSpanId: null, name: "request", start: 2 },
  ]);
  assert.deepEqual(tree.map((span) => span.spanId), ["orphan", "root"]);
  assert.deepEqual(tree[1].children.map((span) => span.spanId), ["child"]);
});

test("paths encode identifiers and relative time has stable units", () => {
  assert.equal(workspacePath("a/b", "/presence"), "/api/workspaces/a%2Fb/presence");
  assert.equal(storyPath("a", "x y", "/html?scene=first"), "/api/workspaces/a/stories/x%20y/html?scene=first");
  assert.equal(relativeTime("2026-12-27T11:59:20Z", Date.parse("2026-12-27T12:00:00Z")), "just now");
  assert.equal(relativeTime("2026-12-27T10:00:00Z", Date.parse("2026-12-27T12:00:00Z")), "2h ago");
});

test("the API keeps the bearer token in a request and reports service errors", async () => {
  const seen = [];
  const api = new TeamsApi(async (path, init) => {
    seen.push({ path, init });
    return new Response(JSON.stringify({ error: "The revision changed." }), { status: 409, headers: { "content-type": "application/json" } });
  });
  api.setToken("secret");
  await assert.rejects(() => api.post("/api/workspaces/one/stories/story", { revision: 2 }), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 409);
    return true;
  });
  assert.equal(seen[0].init.headers.get("Authorization"), "Bearer secret");
  assert.equal(seen[0].init.credentials, "same-origin");
});

test("the page is compatible with a strict policy", async () => {
  const root = new URL("../public/", import.meta.url);
  const html = await readFile(new URL("index.html", root), "utf8");
  const script = await readFile(new URL("app.js", root), "utf8");
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/i);
  assert.doesNotMatch(html, /\sstyle=/i);
  assert.doesNotMatch(html, /\son\w+=/i);
  assert.match(html, /sandbox="allow-scripts"/);
  assert.doesNotMatch(script, /localStorage|sessionStorage|innerHTML|eval\s*\(|new Function/);
});

test("replay hides a failure until the span ends and keeps cyclic records visible", () => {
  const span = { start: 10, duration: 5, failed: true };
  assert.deepEqual([9, 10, 14, 15].map(time => spanPhase(span, time)), ["pending", "running", "running", "failed"]);
  assert.equal(spanPhase({ start: 0, duration: 0 }, 0), "finished");
  const cycle = traceTree([{ spanId: "a", parentSpanId: "b", start: 0, name: "A" }, { spanId: "b", parentSpanId: "a", start: 1, name: "B" }]);
  assert.equal(cycle.length, 2);
  assert.ok(cycle.every(row => row.partial));
});

test("source edits replace one range and never split a Unicode pair", async () => {
  const { change } = await import("../public/draft.js");
  for (const [a,b] of [["abc","axc"], ["Olá 🌍!","Olá 🌎!"], ["ab","b"], ["","abc"], ["abc","abc"]]) {
    const { at, remove, insert } = change(a,b);
    assert.equal(a.slice(0,at)+insert+a.slice(at+remove),b);
    assert.ok(insert.isWellFormed());
  }
});
