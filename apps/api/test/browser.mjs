import { openStore } from "../store.mjs";
import { serve } from "../server.mjs";
import { Chrome, findChrome } from "../../../packages/player/test/chrome.ts";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const store = await openStore(":memory:");
const keys = { alice: randomUUID(), bob: randomUUID(), cara: randomUUID() };
const app = serve(store, { keys });
app.listen(0, "127.0.0.1");
await once(app, "listening");
const origin = "http://127.0.0.1:" + app.address().port;
const chrome = await Chrome.launch(findChrome());
let success = false;
mkdirSync("target", { recursive: true });
const pages = [];
const api = async (path, body) => {
    const response = await fetch(origin + "/api/" + path, {
        headers: { Authorization: "Bearer " + keys.alice, "Content-Type": "application/json" },
        method: body ? "POST" : "GET",
        body: body && JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(JSON.stringify(result).slice(0, 300));
    return result;
};
const screenshot = async (p, name) =>
    writeFileSync(
        "target/team-browser-" + name + ".jpg",
        Buffer.from((await p.send("Page.captureScreenshot", { format: "jpeg" })).data, "base64"),
    );
async function open(name, width, address = origin + "/") {
    const p = await chrome.page(width, 880);
    pages.push(p);
    await p.open(address);
    await p.until('document.querySelector("#auth-dialog[open]")!==null', 8000);
    await p.evaluate(
        'document.getElementById("auth-token").value=' +
            JSON.stringify(keys[name]) +
            ';document.getElementById("auth-form").requestSubmit()',
    );
    await p.until('document.getElementById("story-frame").src.startsWith("blob:")', 12000);
    console.log(
        name,
        await p.evaluate(
            '[document.body.scrollWidth,document.getElementById("story-title").textContent,document.getElementById("workspace-role").textContent]',
        ),
    );
    return p;
}
try {
    const w = "workspaces/" + (await api("workspaces", { name: "Network workshop" })).id;
    const story = await api(w + "/stories", {
        title: "Layers of the OSI model",
        source: readFileSync("examples/golden/osi-model/document.lcl.xml", "utf8"),
    });
    await api(w + "/members", { user: "bob", role: "viewer" });
    const a = await open("alice", 1350);
    const b = await open("bob", 390);
    await a.evaluate('document.getElementById("present").click();');
    await b.evaluate(
        'const follow=document.getElementById("follow-presenter");follow.checked=true;follow.dispatchEvent(new Event("change"))',
    );
    await a.evaluate('const s=document.getElementById("scene-select");s.selectedIndex=2;s.dispatchEvent(new Event("change"));');
    await b.until('document.getElementById("scene-select").selectedIndex===2', 23000);
    await b.evaluate(
        'document.getElementById("comment-text").value="Show the next layer";document.getElementById("comment-form").requestSubmit()',
    );
    await a.until('document.getElementById("comments").textContent.includes("Show the next layer")', 20000);
    const status = await api(w);
    assert.equal(status.comments[0].scene, story.scenes[2].id);
    await screenshot(a, "team");
    await screenshot(b, "mobile");
    const span = {
        name: "checkout",
        traceId: "1".repeat(32),
        spanId: "2".repeat(16),
        startTimeUnixNano: "1000000",
        endTimeUnixNano: "5000000",
        status: { code: 2 },
    };
    await api(w + "/traces", { resourceSpans: [{ scopeSpans: [{ spans: [span] }] }] });
    await a.evaluate('document.querySelector("[data-detail=traces]").click()');
    await a.until('document.querySelector(".team-span")?.dataset.phase==="failed"', 15000);
    await a.evaluate('document.querySelector(".team-replay button").click()');
    await a.until('document.querySelector(".team-span").dataset.phase==="running"', 3000);
    await a.evaluate('document.querySelector(".team-replay button").click()');
    assert.equal(await a.evaluate('document.querySelector(".team-replay button").textContent'), "Play");
    await a.evaluate(
        'const cursor=document.querySelector(".team-replay input");cursor.value="1000";cursor.dispatchEvent(new Event("input"))',
    );
    assert.equal(await a.evaluate('document.querySelector(".team-span").dataset.phase'), "failed");
    console.log("Trace playback, pause and seek passed.");
    await api(w + "/members", { user: "cara", role: "editor" });
    const c = await open("cara", 1100, await a.evaluate("location.href"));
    for (const page of [a, c]) {
        await page.evaluate('document.getElementById("source-tab").click()');
        await page.until('!document.getElementById("source-text").disabled', 10000);
    }
    const source = 'document.getElementById("source-text")';
    const saved = await b.evaluate(source + ".value");
    await c.evaluate(`{
        const field = ${source}, rect = field.getBoundingClientRect();
        field.dispatchEvent(new PointerEvent("pointermove", { clientX: rect.left + 40, clientY: rect.top + 32 }));
    }`);
    await a.until('document.querySelector(".team-pointer:not([hidden])")?.textContent.includes("cara")', 8000);
    const edit = (page, name) => page.evaluate(`{
        const field = ${source};
        field.value += "<!-- ${name} -->";
        field.dispatchEvent(new Event("input", { bubbles: true }));
    }`);
    await Promise.all([edit(a, "Alice"), edit(c, "Cara")]);
    for (const page of [a, c]) {
        await page.until(`${source}.value.includes("<!-- Alice -->") && ${source}.value.includes("<!-- Cara -->")`, 8000);
    }
    assert.equal(await a.evaluate(source + ".value"), await c.evaluate(source + ".value"));
    assert.equal(await b.evaluate(source + ".value"), saved);
    await c.evaluate(`${source}.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }))`);
    await a.until(`!${source}.value.includes("<!-- Cara -->") && ${source}.value.includes("<!-- Alice -->")`, 8000);
    await a.evaluate('document.getElementById("source-form").requestSubmit()');
    await b.until(`${source}.value.includes("<!-- Alice -->")`, 20000);
    assert.equal(await b.evaluate(source + ".value"), saved + "<!-- Alice -->");
    console.log("Shared XML, source pointers, local undo and publication to a viewer passed.");
    assert(await b.evaluate('document.getElementById("canvas-tab").hidden'));
    const transport = 'document.querySelector("#drawing [data-key=transport]")';
    for (const page of [a, c]) {
        await page.until('document.getElementById("story-revision").textContent === "Revision 2"', 12000);
        await page.evaluate(`{
            const select = document.getElementById("scene-select");
            select.selectedIndex = 0;
            select.dispatchEvent(new Event("change"));
            document.getElementById("canvas-tab").click();
        }`);
        await page.until(transport, 10000);
    }
    const waitForDrawing = version => Promise.all([a, c].map(page =>
        page.until(`document.getElementById("drawing").dataset.version === "${version}"`, 9000)));
    const drag = async (page, dx) => {
        const { x, y, width, height } = await page.evaluate(transport + ".getBoundingClientRect().toJSON()");
        const point = { x: x + width / 2, y: y + height / 2, button: "left", clickCount: 1 };
        await page.send("Input.dispatchMouseEvent", { ...point, type: "mousePressed", buttons: 1 });
        point.x += dx;
        await page.send("Input.dispatchMouseEvent", { ...point, type: "mouseMoved", buttons: 1 });
        return () => page.send("Input.dispatchMouseEvent", { ...point, type: "mouseReleased", buttons: 0 });
    };
    const published = await b.evaluate(source + ".value");
    const before = await c.evaluate(transport + ".getBoundingClientRect().x");
    const release = await drag(a, 42);
    await c.until(transport + ".getBoundingClientRect().x > " + (before + 10), 6000);
    assert.equal(await c.evaluate(source + ".value"), published);
    await release();
    await waitForDrawing(1);
    const first = await a.evaluate(source + ".value");
    assert.notEqual(first, published);
    await a.evaluate('document.getElementById("canvas-undo").click()');
    await waitForDrawing(2);
    assert.equal(await c.evaluate(source + ".value"), published);
    await a.evaluate('document.getElementById("canvas-redo").click()');
    await waitForDrawing(3);
    assert.equal(await c.evaluate(source + ".value"), first);
    await (await drag(c, -19))();
    await waitForDrawing(4);
    const latest = await c.evaluate(source + ".value");
    assert.notEqual(latest, first);
    await a.evaluate('document.getElementById("canvas-undo").click()');
    await a.until('document.getElementById("notice").textContent.includes("newer edit was kept")', 5000);
    assert.equal(await a.evaluate(source + ".value"), latest);
    assert.equal(await b.evaluate(source + ".value"), published);
    await a.evaluate('document.getElementById("canvas-save").click()');
    await b.until('document.getElementById("story-revision").textContent === "Revision 3"', 18000);
    assert.equal(await b.evaluate(source + ".value"), latest);
    console.log("Live dragging, canvas undo, redo, competing edits and publication passed.");
    for (const page of [a, c]) {
        await page.until('document.getElementById("story-revision").textContent === "Revision 3"', 12000);
    }
    await waitForDrawing(0);
    const caption = 'document.getElementById("caption-value")';
    const type = (page, words) => page.evaluate(`{
        const input = ${caption};
        if (input.closest("form").hidden) throw new Error("Caption editor did not open");
        input.value = ${JSON.stringify(words)};
        input.dispatchEvent(new Event("input", { bubbles: true }));
    }`);
    const place = async (page, tool, words) => {
        await page.evaluate(`{
            document.getElementById("canvas-${tool}").click();
            document.getElementById("drawing").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
        }`);
        await type(page, words);
    };
    const apply = page => page.evaluate('document.getElementById("caption-form").requestSubmit()');
    await place(a, "box", "Client & server");
    await c.until('document.querySelector(".team-writing span")?.textContent === "Client & server"', 8000);
    assert.equal(await c.evaluate(source + ".value"), latest);
    await apply(a);
    await waitForDrawing(1);
    assert((await c.evaluate(source + ".value")).includes("Client &amp; server"));
    await a.evaluate('document.getElementById("canvas-undo").click()');
    await waitForDrawing(2);
    assert.equal(await c.evaluate(source + ".value"), latest);
    await a.evaluate('document.getElementById("canvas-redo").click()');
    await waitForDrawing(3);
    await a.evaluate('document.getElementById("canvas-label").click()');
    await type(a, "Gateway");
    await apply(a);
    await waitForDrawing(4);
    assert((await c.evaluate(source + ".value")).includes('text="Gateway"'));
    assert.equal(await b.evaluate(source + ".value"), latest);
    await place(c, "text", "Work in progress");
    await a.evaluate('document.getElementById("canvas-save").click()');
    await c.until('document.getElementById("story-revision").textContent === "Revision 4"', 12000);
    await waitForDrawing(0);
    assert.equal(await c.evaluate(caption + ".value"), "Work in progress");
    await apply(c);
    await waitForDrawing(1);
    assert((await a.evaluate(source + ".value")).includes('text="Work in progress"'));
    await b.until(source + '.value.includes("Gateway")', 15000);
    assert(!(await b.evaluate(source + ".value")).includes("Work in progress"));
    console.log("Live captions, annotation undo and unpublished input across a save passed.");
    for (const page of pages) {
        const errors = page.events.filter((e) => ["Runtime.exceptionThrown", "Log.entryAdded"].includes(e.method));
        console.log(
            errors
                .map((e) => e.params?.exceptionDetails?.exception?.description?.slice(0, 110) || e.params?.entry?.text?.slice(0, 110))
                .slice(0, 5),
        );
        assert(!errors.some((e) => e.method === "Runtime.exceptionThrown"));
    }
    console.log("Presenter to viewer and comment back passed.");
    success = true;
} catch (e) {
    console.error(String(e).slice(0, 320));
    for (const [i, p] of pages.entries()) {
        console.log(await p.evaluate("document.body.innerText.slice(0,440)"));
        await screenshot(p, "failed" + i);
    }
} finally {
    await chrome.close();
    app.close();
    await store.close();
}
process.exit(success ? 0 : 1);
