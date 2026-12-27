// The same contract runs on a temporary SQLite file and on an empty test PostgreSQL database.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { serve } from "../server.mjs";
import { openStore } from "../store.mjs";

const source = await readFile(new URL("../../../examples/golden/osi-model/document.lcl.xml", import.meta.url), "utf8");
const keys = Object.fromEntries(["alice", "bob", "cara", "eve"].map((name) => [name, randomUUID()]));
const proxy = randomUUID();
const story = { title: "Shared OSI", source };
const db = process.env.LC_TEST_DATABASE_URL;

async function start(t, file) {
    const storage = await openStore(db || file);
    const server = serve(storage, { keys, proxy });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    t.after(async () => {
        server.close();
        await once(server, "close");
        await storage.close();
    });
    return async (user, path, data, status = 200, extra) => {
        const headers = { "Content-Type": "application/json", Authorization: "Bearer " + keys[user], ...extra };
        const response = await fetch(origin + "/api/" + path, {
            headers,
            method: data ? "POST" : "GET",
            body: data ? JSON.stringify(data) : undefined,
        });
        const text = await response.text();
        assert.equal(response.status, status, path + " " + text.slice(0, 180));
        assert.equal(response.headers.get("Cache-Control"), "no-store");
        return response.headers.get("Content-Type").startsWith("text/html") ? text : JSON.parse(text);
    };
}

test("a private story, a concurrent edit, review and presenter follow", async (t) => {
    const folder = await mkdtemp(join(tmpdir(), "lc-team-"));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const call = await start(t, join(folder, "work.db"));
    await call("nobody", "session", null, 401, { "X-Forwarded-User": "alice" });
    assert.equal((await call("eve", "session", null, 200, { "X-Forwarded-User": "alice" })).user, "eve");
    assert.equal((await call("nobody", "session", null, 200, { Authorization: "Bearer " + proxy, "X-Forwarded-User": "ida" })).user, "ida");
    await call("alice", "workspaces", { name: "No" }, 403, { Origin: "https://unrelated.invalid" });
    const { id } = await call("alice", "workspaces", { name: "Network" });
    const w = "workspaces/" + id;
    await call("eve", w, null, 404);
    await call("alice", w + "/members", { user: "bob", role: "viewer" });
    await call("alice", w + "/members", { user: "cara", role: "editor" });
    await call("cara", w + "/members", { user: "cara", role: "owner" }, 403);
    await call("alice", w + "/members", { user: "alice", role: "remove" }, 409);
    await call("bob", w + "/stories", story, 403);
    await call("alice", w + "/stories", { ...story, source: "<x>" }, 422);
    const first = await call("alice", w + "/stories", story);
    const scene = first.scenes[1].id;
    const path = w + "/stories/" + first.id;
    const html = await call("bob", path + "/html?scene=" + scene);
    assert.match(html, /Content-Security-Policy/);
    assert.match(html, /connect-src 'none'/);
    assert.ok(html.includes('data-start-scene="' + scene + '"'));
    assert.ok(!html.includes("The packet comes from the library"));
    await call("bob", path + "/html?scene=bad", null, 404);
    await call("eve", path, null, 404);
    await call("bob", path, { ...story, revision: 1 }, 403);
    const saves = await Promise.allSettled(["alice", "cara"].map((user) => call(user, path, { ...story, title: user, revision: 1 })));
    assert.equal(saves.filter((x) => x.status === "fulfilled").length, 1);
    assert.match(saves.find((x) => x.status === "rejected").reason.message, /revision/i);
    assert.equal((await call("bob", path)).revision, 2);
    assert.equal((await call("bob", path + "?revision=1")).title, story.title);
    await call("bob", w + "/comments", { story: first.id, scene, text: "Check this layer" });
    const comment = (await call("alice", w)).comments[0];
    await call("cara", w + "/comments/" + comment.id, { resolved: true });
    await call("alice", w + "/presence", { story: first.id, scene, presenting: true });
    await call("bob", w + "/presence", { story: first.id, scene, presenting: true }, 403);
    const state = await call("bob", w);
    assert.equal(state.comments[0].resolved, true);
    assert.equal(state.presence[0].scene, scene);
    assert.ok(!JSON.stringify(state).includes("<?xml"));
    await call("bob", w + "/presence", { story: first.id, scene, presenting: false });
    await call("alice", w + "/members", { user: "bob", role: "remove" });
    await call("bob", path, null, 404);
    assert.ok(!(await call("alice", w)).presence.some((p) => p.user === "bob"));
    const second = await start(t, join(folder, "work.db"));
    assert.equal((await second("cara", path)).source, source);
    assert.ok((await call("alice", w)).audit.length);
});

test("repositories, private and shared versions, and observed spans", async (t) => {
    const call = await start(t, ":memory:");
    const w = "workspaces/" + (await call("alice", "workspaces", { name: "Store" })).id;
    for (const name of ["api", "web"])
        await call("alice", w + "/repositories", { name, url: "https://example.test/" + name, revision: "a".repeat(40) });
    await call("alice", w + "/repositories", { name: "bad", url: "file:///bad", revision: "main" }, 400);
    const pkg = { name: "layers", version: "1.0.0", content: '{"label":"Reusable"}', visibility: "private" };
    await call("alice", w + "/libraries", pkg);
    await call("alice", w + "/libraries", pkg, 409);
    await call("eve", w + "/libraries/layers/1.0.0", null, 404);
    await call("alice", w + "/libraries", { ...pkg, version: "1.1.0", visibility: "community" });
    assert.equal((await call("eve", w + "/libraries/layers/1.1.0")).content, pkg.content);
    const span = {
        name: "checkout",
        traceId: "a".repeat(32),
        spanId: "b".repeat(16),
        parentSpanId: "c".repeat(16),
        startTimeUnixNano: "1750000000123456789",
        endTimeUnixNano: "1750000000125456789",
        status: { code: 2 },
    };
    const payload = {
        resourceSpans: [
            { resource: { attributes: [{ key: "service.name", value: { stringValue: "payments" } }] }, scopeSpans: [{ spans: [span] }] },
        ],
    };
    for (const resource of [
        null,
        { scopeSpans: [null] },
        { resource: { attributes: {} }, scopeSpans: [] },
        { scopeSpans: [{ spans: [{ ...span, startTimeUnixNano: [100] }] }] },
    ]) {
        await call("alice", w + "/traces", { resourceSpans: [resource] }, 400);
    }
    await call("alice", w + "/traces", payload);
    await call("alice", w + "/traces", payload);
    const other = await call("eve", "workspaces", { name: "Independent" });
    const listed = await call("eve", "workspaces/" + other.id);
    assert.deepEqual(
        listed.libraries.filter((l) => l.workspace === w.split("/")[1]).map((l) => l.version),
        ["1.1.0"],
    );
    const state = await call("alice", w);
    assert.equal(state.repositories.length, 2);
    assert.equal(state.traces[0].spans.length, 1);
    const observed = state.traces[0].spans[0];
    assert.equal(observed.duration, 2);
    assert.equal(observed.service, "payments");
    assert.ok(observed.failed && observed.partial);
    span.endTimeUnixNano = "1";
    await call("alice", w + "/traces", payload, 400);
});
