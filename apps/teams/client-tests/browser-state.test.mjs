import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { JSDOM } from "jsdom";

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

async function until(check, timeout = 2000) {
  const end = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > end) throw new Error("The client state did not settle.");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test("changing to an empty workspace clears the previous source and preview immediately", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const dom = new JSDOM(html, { url: "https://teams.example.test/", pretendToBeVisual: true });
  const original = { window: globalThis.window, document: globalThis.document, navigator: globalThis.navigator, fetch: globalThis.fetch };
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
  dom.window.setInterval = () => 0;
  dom.window.clearInterval = () => {};
  globalThis.fetch = async (path) => {
    const address = String(path);
    if (address === "/api/session") return json({ user: "sam", workspaces: [{ id: "one", name: "One", role: "editor" }, { id: "two", name: "Two", role: "viewer" }] });
    if (address === "/api/workspaces/one") return json({ id: "one", name: "One", role: "editor", stories: [{ id: "story", title: "Secret story", revision: 1, scenes: [{ id: "scene", title: "Scene" }] }], presence: [], comments: [], members: [], repositories: [], libraries: [], traces: [], audit: [] });
    if (address === "/api/workspaces/one/stories/story") return json({ id: "story", title: "Secret story", source: "<secret/>", revision: 1, scenes: [{ id: "scene", title: "Scene" }], history: [] });
    if (address.startsWith("/api/workspaces/one/stories/story/html")) return new Response("<!doctype html><title>Secret</title>", { headers: { "content-type": "text/html" } });
    if (address === "/api/workspaces/one/presence") return json({ ok: true });
    if (address === "/api/workspaces/two") return json({ id: "two", name: "Two", role: "viewer", stories: [], presence: [], comments: [], members: [], repositories: [], libraries: [], traces: [], audit: [] });
    throw new Error(`Unexpected request ${address}`);
  };
  try {
    await import(`../public/app.js?state-test=${Date.now()}`);
    await until(() => dom.window.document.getElementById("source-text").value === "<secret/>");

    const previewTab = dom.window.document.getElementById("preview-tab");
    const sourceTab = dom.window.document.getElementById("source-tab");
    previewTab.focus();
    previewTab.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    assert.equal(dom.window.document.activeElement, sourceTab);
    assert.equal(sourceTab.getAttribute("aria-selected"), "true");
    assert.equal(sourceTab.tabIndex, 0);
    assert.equal(previewTab.tabIndex, -1);
    assert.equal(dom.window.document.getElementById("source-panel").hidden, false);

    const reviewTab = dom.window.document.getElementById("detail-tab-review");
    const tracesTab = dom.window.document.getElementById("detail-tab-traces");
    reviewTab.focus();
    reviewTab.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "End", bubbles: true }));
    assert.equal(dom.window.document.activeElement, tracesTab);
    assert.equal(tracesTab.getAttribute("aria-selected"), "true");
    assert.equal(dom.window.document.getElementById("detail-traces").hidden, false);

    const select = dom.window.document.getElementById("workspace-select");
    select.value = "two";
    select.dispatchEvent(new dom.window.Event("change"));
    assert.equal(dom.window.document.getElementById("source-text").value, "");
    assert.equal(dom.window.document.getElementById("story-frame").getAttribute("src"), "about:blank");
    assert.equal(dom.window.document.getElementById("present").getAttribute("aria-pressed"), "false");
    await until(() => dom.window.document.getElementById("workspace-title").textContent === "Two");
    assert.equal(dom.window.document.getElementById("stories").children.length, 0);
  } finally {
    dom.window.close();
    globalThis.window = original.window;
    globalThis.document = original.document;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: original.navigator });
    globalThis.fetch = original.fetch;
  }
});
