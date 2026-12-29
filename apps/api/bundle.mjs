import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";

const path = relative => fileURLToPath(new URL(relative, import.meta.url));

/** Build the editor modules from the locked local dependencies, without a CDN. */
export async function bundle(name) {
    const { rolldown } = await import("rolldown");
    const build = await rolldown({
        input: name === "yjs" ? fileURLToPath(import.meta.resolve("yjs")) : path("./drawing.mjs"),
        platform: "browser",
        resolve: { alias: {
            "@chart-pp/visual-runtime": path("../../packages/visual-runtime/src/index.ts"),
            "@chart-pp/renderer-svg": path("../../packages/renderer-svg/src/index.ts"),
        } },
    });
    try {
        const { output } = await build.generate({ format: "es", minify: true, codeSplitting: false });
        return output[0].code;
    } finally {
        await build.close();
    }
}

if (process.argv[1] === path("./bundle.mjs")) {
    await writeFile(process.argv[2], await bundle("drawing"));
}
