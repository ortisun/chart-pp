// The public client and the authenticated same-origin service share a listener.
// A reverse proxy must verify the upstream session before asserting an identity.
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { extname, join } from "node:path";
import { compile, scriptHash } from "./compiler.mjs";
import { openStore } from "./store.mjs";
import { dispatch } from "./workspace.mjs";

const validUser = (name) => typeof name === "string" && /^[a-zA-Z0-9][a-zA-Z0-9@_.+-]{0,127}$/.test(name);
function equal(a, b) {
    const one = Buffer.from(a),
        two = Buffer.from(b);
    return one.length === two.length && timingSafeEqual(one, two);
}

function authenticator({ keys = {}, proxy }) {
    const entries = Object.entries(keys);
    const tokens = entries.map(([, token]) => token);
    if (proxy) tokens.push(proxy);
    if (
        !tokens.length ||
        entries.some(([name]) => !validUser(name)) ||
        tokens.some((t) => typeof t !== "string" || !/^[\x21-\x7E]{32,256}$/.test(t)) ||
        new Set(tokens).size !== tokens.length
    ) {
        throw new Error("Configure distinct team credentials of 32 to 256 visible ASCII characters and valid user names.");
    }
    return (headers) => {
        const token = /^Bearer ([^ ]+)$/i.exec(headers.authorization ?? "")?.[1];
        if (!token) return;
        const name = headers["x-forwarded-user"];
        if (proxy && equal(token, proxy)) return validUser(name) ? name : undefined;
        return entries.find(([, secret]) => equal(token, secret))?.[0];
    };
}

const client = join(import.meta.dirname, "../teams/public");
const bridge = await readFile(new URL("./stage.mjs", import.meta.url), "utf8");
const bridgeHash = "'sha256-" + createHash("sha256").update(bridge).digest("base64") + "'";
let bundled;
async function editingLibrary() {
    const { rolldown } = await import("rolldown");
    const build = await rolldown({ input: fileURLToPath(import.meta.resolve("yjs")), platform: "browser" });
    try {
        const { output } = await build.generate({ format: "es", minify: true });
        return output[0].code;
    } finally {
        await build.close();
    }
}
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

async function body(req) {
    if (req.method === "GET") return {};
    if (req.method !== "POST") fail(405, "Use GET or POST.");
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) fail(415, "Send JSON.");
    let size = 0;
    const parts = [];
    for await (const bytes of req) {
        size += bytes.length;
        if (size > 2_097_152) fail(413, "Requests are limited to two MiB.");
        parts.push(bytes);
    }
    let data;
    try {
        data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parts)));
    } catch {
        fail(400, "Invalid JSON.");
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) fail(400, "Expected a JSON object.");
    return data;
}

async function file(path, res) {
    const name = path === "/" ? "index.html" : path.slice(1);
    const type = types[extname(name)];
    if (!type || !/^[\w-]+(?:[./][\w-]+)*$/.test(name)) fail(404, "File not found.");
    const file = name === "tokens.css" ? join(import.meta.dirname, "../../packages/design-system/src/tokens.css") : join(client, name);
    const bytes = name === "yjs.js" ? await (bundled ??= editingLibrary()) : await readFile(file).catch(() => fail(404, "File not found."));
    // Blob frames inherit the parent policy. Only the compiled player and fixed pointer bridge can run inline.
    res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'self' " +
            scriptHash + " " + bridgeHash +
            "; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    res.writeHead(200, { "Content-Type": type + "; charset=utf-8" }).end(bytes);
}

/** Call listen() after opening the store. The listener owns neither the store nor its credentials. */
export function serve(store, config) {
    const identify = authenticator(config);
    const origin = config.origin && new URL(config.origin).origin;
    return createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
        const json = (code, data) => res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(data));
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Referrer-Policy", "no-referrer");
        try {
            const url = new URL(req.url, "http://localhost");
            const expected = origin || "http://" + req.headers.host;
            if (req.headers.origin && req.headers.origin !== expected) fail(403, "Only the team site can make this request.");
            if (!url.pathname.startsWith("/api/")) {
                if (req.method !== "GET") fail(405, "Use GET.");
                return await file(url.pathname, res);
            }
            if (req.headers["sec-fetch-site"] && !["none", "same-origin"].includes(req.headers["sec-fetch-site"]))
                fail(403, "Open the team site first.");
            const user = identify(req.headers);
            if (!user) fail(401, "Sign in to the team service.");
            let path;
            try {
                path = url.pathname.slice(5).split("/").map(decodeURIComponent);
            } catch {
                fail(400, "Invalid address.");
            }
            if (path.some((p) => !p || p.includes("/") || p.includes("\0"))) fail(404, "Unknown address.");
            const result = await dispatch({
                store,
                user,
                method: req.method,
                path,
                query: url.searchParams,
                data: await body(req),
                compile,
            });
            if (path.at(-1) === "html" && typeof result.html === "string") {
                const scene = result.scene ?? ""; // Scene identifiers have already passed the restricted name grammar.
                let html = result.html.replace('<div id="app">', '<div id="app" data-start-scene="' + scene + '">');
                if (url.searchParams.get("pointers") === "1") {
                    html = html.replace("script-src ", "script-src " + bridgeHash + " ") + "<script>" + bridge + "</script>";
                }
                res.setHeader("Content-Security-Policy", "sandbox allow-scripts; frame-ancestors 'self'");
                res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
            } else json(200, result);
        } catch (error) {
            if (res.headersSent) return res.end();
            if (Number.isInteger(error.status) && error.status >= 400 && error.status < 600) json(error.status, { error: error.message });
            else json(500, { error: "The service could not complete this request." });
        }
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const env = process.env;
    const host = env.LC_HOST || "127.0.0.1";
    if (host !== "127.0.0.1" && !env.LC_ORIGIN?.startsWith("https://"))
        throw new Error("Set the HTTPS public LC_ORIGIN behind your reverse proxy.");
    const keys = JSON.parse(env.LC_TEAM_KEYS || "{}");
    process.umask(0o077);
    const store = await openStore(env.LC_DATABASE_URL || env.LC_DB_FILE || "teams.sqlite");
    const app = serve(store, { keys, proxy: env.LC_PROXY_SECRET, origin: env.LC_ORIGIN });
    app.listen(Number(env.LC_PORT || 4781), host, () => console.log("Team service listening at " + host + ":" + app.address().port));
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => app.close(() => store.close()));
}
