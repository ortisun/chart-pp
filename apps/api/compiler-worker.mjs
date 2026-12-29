// No repository or file resolver is exposed to the document. The only mounted
// resources are the compiler itself and the installed, named asset sets.
import { workerData, parentPort } from "node:worker_threads";
import { readFileSync } from "node:fs";
import { createCompiler } from "../../packages/compiler/src/index.ts";
import { folderSets } from "../../packages/compiler/src/folder.ts";

const sets = folderSets();
const compiler = await createCompiler(readFileSync(new URL("../cli/assets/studio/lcl_wasm.wasm", import.meta.url)), {
    sets: (name) => (/^lonely-chart\/[a-z0-9-]+$/.test(name) ? sets(name) : undefined),
});
const { source, operations } = workerData;
let splices;
function build() {
    if (!operations) return compiler.compile(source);
    const opened = compiler.open(source);
    if (!opened.plan) return opened;
    const answer = compiler.apply({ operations });
    if (!answer.applied) return { diagnostics: [answer.refused] };
    splices = answer.applied.splices;
    return compiler.compile(compiler.source());
}
const { plan, diagnostics } = build();
if (!plan?.stories[0]?.scenes?.length) {
    parentPort.postMessage({
        error:
            diagnostics
                .slice(0, 3)
                .map((d) => d.code + ": " + d.message)
                .join("\n") || "Provide a story with at least one scene.",
    });
} else {
    const json = JSON.stringify(plan);
    parentPort.postMessage(json.length > 8_000_000 ? { error: "Use a smaller story." } : { json, splices });
}
