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

test("the OSI story shares pointer positions and a durable editor draft without exposing it to readers", async t => {
    const folder = await mkdtemp(join(tmpdir(), "lc-live-"));
    t.after(() => rm(folder, {recursive:true,force:true}));
    const file = join(folder,"draft.db");
    const call = await start(t,file);
    const w = "workspaces/" + (await call("alice","workspaces",{name:"Coauthoring"})).id;
    await call("alice", w+"/members", {user:"bob",role:"viewer"});
    await call("alice", w+"/members", {user:"cara",role:"editor"});
    const saved = await call("alice",w+"/stories",story);
    const path = w+"/stories/"+saved.id;
    const scene = saved.scenes[0].id;
    const where = {revision:1, surface:"preview", scene, pointer:{x:150,y:80,ping:1}};
    await call("alice",path+"/live",where);
    const seen = await call("bob",path+"/live",{...where,pointer:null});
    assert.equal(seen.peers[0].user,"alice");
    assert.equal(seen.peers[0].pointer.x,150);
    await call("eve",path+"/live",where,404);
    await call("bob",path+"/live",{...where,surface:"source"},403);
    await call("bob",path+"/draft",{revision:1},403);
    await call("alice",path+"/draft",{revision:1,update:"invalid"},400);
    const Y = await import("yjs");
    const first = await call("alice",path+"/draft",{revision:1});
    const update = (at, words) => {
        const doc = new Y.Doc();
        Y.applyUpdate(doc,Buffer.from(first.draft,"base64"));
        const vector = Y.encodeStateVector(doc);
        doc.getText("source").insert(at,words);
        return {revision:1,update:Buffer.from(Y.encodeStateAsUpdate(doc,vector)).toString("base64")};
    };
    const a=update(source.indexOf("?>")+2,"<!-- Ana -->"), b=update(source.length,"<!-- Cara -->");
    await Promise.all([call("alice",path+"/draft",a),call("cara",path+"/draft",b)]);
    const again=await call("alice",path+"/draft",a);
    assert.equal(again.version,2);
    const reopen=await start(t,file);
    const current=await reopen("cara",path+"/draft",{revision:1});
    const doc=new Y.Doc();
    Y.applyUpdate(doc,Buffer.from(current.draft,"base64"));
    const merged=doc.getText("source").toString();
    assert.match(merged,/<!-- Ana -->/);
    assert.match(merged,/<!-- Cara -->/);
    assert.equal((await call("bob",path)).source,source);
    assert.deepEqual((await call("alice",path+"/draft",{revision:1,version:2})).draft,undefined);
    await call("bob",path+"/html?draft=2",null,403);
    assert.match(await call("alice",path+"/html?draft=2&revision=1"),/Content-Security-Policy/);
    await call("alice",path,{...story,revision:1,source:merged,version:1},409);
    await call("alice",path,{...story,revision:1},409);
    const next=await call("cara",path,{...story,revision:1,source:merged,version:2});
    assert.equal(next.revision,2);
    await call("alice",path+"/draft",a,409);
    await call("alice",w+"/members",{user:"cara",role:"remove"});
    await call("cara",path+"/draft",{revision:2},404);
});

test("canvas gestures update XML atomically, isolate viewers and reject stale drops", async t => {
    const call = await start(t, ":memory:");
    const w = "workspaces/" + (await call("alice", "workspaces", { name: "Layout" })).id;
    await call("alice", w + "/members", { user: "bob", role: "viewer" });
    await call("alice", w + "/members", { user: "cara", role: "editor" });
    const path = w + "/stories/" + (await call("alice", w + "/stories", story)).id;
    const base = { revision: 1, version: 0 };
    await call("alice", path + "/draft", { revision: 1 });
    await call("bob", path + "/canvas", base, 403);
    const { plan } = await call("alice", path + "/canvas", base);
    assert.equal(plan.views[0].id, "stack");
    const live = { ...base, surface: "canvas", scene: "seven-layers", pointer: { x: 30, y: 40, ping: 1 },
        gesture: { key: "transport", dx: 20, dy: 30, handle: "", ratio: false } };
    await call("alice", path + "/live", live);
    assert.deepEqual((await call("cara", path + "/live", live)).peers[0].gesture, live.gesture);
    await call("bob", path + "/live", live, 403);
    assert.deepEqual((await call("bob", path + "/live", { ...base, surface: "preview", scene: live.scene })).peers, []);
    await call("cara", path + "/live", { ...live, gesture: { ...live.gesture, dx: "wrong" } }, 400);
    const set = (field, source) => ({ op: "set", path: "views/stack/appearances/transport/" + field, value: { source } });
    const drop = { ...base, operations: [set("at", "[780, 520]"), set("size", "[410, 125]")] };
    await call("bob", path + "/canvas", drop, 403);
    await call("cara", path + "/canvas", { ...base, operations: [set("text", "oops")] }, 400);
    const answer = await call("alice", path + "/canvas", drop);
    assert.equal(answer.version, 1);
    const box = answer.plan.views[0].appearances.find(item => item.name === "transport");
    assert.deepEqual(box.properties.at, [780, 520]);
    assert.deepEqual(box.properties.size, [410, 125]);
    await call("cara", path + "/canvas", drop, 409);
    const Y = await import("yjs");
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Buffer.from((await call("cara", path + "/draft", { revision: 1 })).draft, "base64"));
    const xml = doc.getText("source").toString();
    assert.equal(xml, source.replace('at="760, 490" size="400, 100"', 'at="780, 520" size="410, 125"'));
    assert.equal((await call("bob", path)).source, source);
    await call("alice", path, { revision: 1, version: 1, source: xml, title: story.title });
    assert.equal((await call("bob", path)).source, xml);
});

test("canvas annotations and labels share one checked draft and preserve XML escaping", async t => {
    const call = await start(t, ":memory:");
    const w = "workspaces/" + (await call("alice", "workspaces", { name: "Labels" })).id;
    await call("alice", w + "/members", { user: "bob", role: "viewer" });
    await call("alice", w + "/members", { user: "cara", role: "editor" });
    const path = w + "/stories/" + (await call("alice", w + "/stories", story)).id;
    await call("alice", path + "/draft", { revision: 1 });
    const edit = (user, version, op, status = 200) =>
        call(user, path + "/canvas", { revision: 1, version, operations: [op] }, status);
    const add = { op: "place", name: "box-abcd1234", view: "hosts", scene: "two-hosts",
        shape: "rectangle", at: [720, 240], size: [240, 120], text: 'A & B <C> "D" 🌍' };
    const gesture = { handle: "writing", x: 720, y: 240, width: 240, height: 120, shape: add.shape, text: add.text };
    const presence = { surface: "canvas", scene: add.scene, revision: 1, version: 0 };
    await call("alice", path + "/live", { ...presence, gesture });
    assert.deepEqual((await call("cara", path + "/live", presence)).peers[0].gesture, gesture);
    assert.deepEqual((await call("bob", path + "/live", { ...presence, surface: "preview" })).peers, []);
    await call("bob", path + "/live", { ...presence, gesture }, 403);
    await call("alice", path + "/live", { ...presence, gesture: { ...gesture, text: "a".repeat(1025) } }, 400);
    await call("alice", path + "/live", presence);
    assert.equal((await call("cara", path + "/live", presence)).peers[0].gesture, undefined);
    await edit("bob", 0, add, 403);
    await edit("alice", 0, { ...add, shape: "invalid" }, 400);
    await edit("alice", 0, { ...add, name: "box-1, text: attack" }, 400);
    await edit("alice", 0, { ...add, size: [0, 130] }, 400);
    const placed = await edit("alice", 0, add);
    assert.equal(placed.plan.views[1].appearances.at(-1).properties.text, add.text);
    assert.deepEqual(placed.plan.stories[0].scenes[1].steps.at(-1).targets, [add.name]);
    const label = { op: "set", path: "views/hosts/appearances/" + add.name + "/text", value: { text: "Rede privada" } };
    await edit("cara", 0, label, 409);
    await edit("bob", 1, label, 403);
    await edit("cara", 1, { ...label, value: { source: "unsafe" } }, 400);
    const changed = await edit("cara", 1, label);
    assert.equal(changed.plan.views[1].appearances.at(-1).properties.text, "Rede privada");
    await edit("alice", 2, { ...add, op: "unplace" }, 409);
    const removed = await edit("alice", 2, { ...add, op: "unplace", text: "Rede privada" });
    const Y = await import("yjs");
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Buffer.from(removed.draft, "base64"));
    assert.equal(doc.getText("source").toString(), source);
    const text = await edit("cara", 3, { ...add, shape: "text", name: "text-a1b2c3d4" });
    assert.equal(text.plan.views[1].appearances.at(-1).properties.shape, "text");
    assert.equal((await call("bob", path)).source, source);
});
