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

// Build the structural operations here. User text is passed as a literal to
// the editor, never interpolated into the document or a source expression.
function placement(plan, command) {
    const { op, name, view, scene, shape, at, size, text } = command;
    const canvas = plan.views.find(v => v.id === view && v.kind === "canvas");
    const story = plan.stories[0];
    const target = story?.scenes.find(s => s.id === scene);
    if (!canvas || !target) return null;
    const path = "views/" + view + "/appearances";
    const actions = "stories/" + story.id + "/scenes/" + scene + "/actions";
    const existing = canvas.appearances.find(a => a.name === name);
    if (op === "place") {
        if (existing) return null;
        return [
            { op: "add", path, value: { source: `{id: ${name}, shape: ${shape}, at: [${at.join(", ")}], size: [${size.join(", ")}], text: Text}` } },
            { op: "set", path: path + "/" + name + "/text", value: { text } },
            { op: "add", path: actions, value: { source: "reveal: " + name } },
        ];
    }
    // Look up the reveal by name on the latest plan. A peer may have inserted
    // another action, shifted its index or changed the drawing since placement.
    const properties = existing?.properties;
    if (!properties || existing.entity || existing.relation || existing.members || Object.keys(properties).length !== 4 ||
        properties.text !== text || properties.shape !== shape || JSON.stringify(properties.at) !== JSON.stringify(at) ||
        JSON.stringify(properties.size) !== JSON.stringify(size)) return null;
    const reveals = target.steps.filter(step => step.action === "reveal" && step.targets.includes(name));
    if (reveals.length !== 1 || reveals[0].targets.length !== 1) return null;
    const reveal = reveals[0].source;
    if (!reveal?.startsWith(actions + "/#")) return null;
    const { start, end } = compiler.locate(reveal);
    if (!start || !end || source.slice(start.index, end.index) !== `<reveal target="${name}"/>`) return null;
    return [{ op: "remove", path: reveal }, { op: "remove", path: path + "/" + name }];
}

function build() {
    if (!operations) return compiler.compile(source);
    const opened = compiler.open(source);
    if (!opened.plan) return opened;
    const change = operations[0];
    const edits = change.op === "place" || change.op === "unplace" ? placement(opened.plan, change) : operations;
    if (!edits) return { conflict: true };
    const answer = compiler.apply({ operations: edits });
    if (!answer.applied) return { diagnostics: [answer.refused] };
    splices = answer.applied.splices;
    return compiler.compile(compiler.source());
}
const { plan, diagnostics, conflict } = build();
if (conflict) {
    parentPort.postMessage({ conflict: true });
} else if (!plan?.stories[0]?.scenes?.length) {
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
