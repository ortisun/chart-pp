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
