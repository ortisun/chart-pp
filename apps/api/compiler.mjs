import { Worker } from "node:worker_threads";
import { readFileSync } from "node:fs";
import { previewPage } from "../../packages/player/src/offline.ts";

const template = readFileSync(new URL("../cli/assets/offline-player.html", import.meta.url), "utf8");
export const scriptHash = template.match(/script-src ('sha256-[^']+')/)[1];
const refuse = (status, message) => Object.assign(new Error(message), { status });
let active = 0;

/** Compile one standalone XML story in a disposable worker, without loading author files. */
export async function compile(source, canvas = null) {
    if (typeof source !== "string" || !source.trimStart().startsWith("<") || Buffer.byteLength(source) > 1024 * 1024) {
        throw refuse(422, "Use one LCL XML document up to 1 MiB.");
    }
    if (active >= 4) throw refuse(503, "The compiler is busy. Try again shortly.");
    const worker = new Worker(new URL("./compiler-worker.mjs", import.meta.url), {
        workerData: {source, operations: canvas?.operations},
        env: {},
        resourceLimits: { maxOldGenerationSizeMb: 128 },
    });
    active++;
    let timer;
    try {
        const result = await new Promise((resolve, reject) => {
            const failed = () => reject(refuse(422, "The document could not be compiled within the limits."));
            timer = setTimeout(failed, 10000);
            worker.once("message", resolve);
            worker.once("error", failed);
            worker.once("exit", failed);
        });
        if (result.conflict) throw refuse(409, "The annotation changed. Review the drawing before trying again.");
        if (result.error) throw refuse(422, result.error.slice(0, 1500));
        const plan = JSON.parse(result.json);
        if (canvas) return { plan, splices: result.splices };
        const scenes = plan.stories[0].scenes.map(({ id, title }) => ({ id, title: title || id }));
        return { scenes, html: previewPage(template, plan.document.title, result.json) };
    } finally {
        clearTimeout(timer);
        await worker.terminate();
        active--;
    }
}
