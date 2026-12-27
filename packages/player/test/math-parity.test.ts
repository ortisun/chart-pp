import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { expect, inject, test } from "vitest";
import type { Plan } from "@lonely-chart/contracts";
import { type Mark, mathMarks, record } from "@lonely-chart/visual-runtime";
import { derivative } from "../src/gallery/derivative.ts";
import { Chrome, findChrome } from "./chrome.ts";
import { original } from "./derivative-reference.ts";
import { frames, schedule } from "./math-frames.ts";

const compiled = () => JSON.parse(inject("plans")["essence-of-derivatives"]!) as Plan;

test("the compiler's steps and actual story frames agree with the recorded gallery in either direction", () => {
  const plan = compiled();
  const timeline = record(derivative.construct);
  const { starts, duration } = schedule(plan);
  expect(starts).toEqual(timeline.steps.map((step) => step.startMs));
  expect(duration).toBe(timeline.durationMs);
  const times = [...timeline.steps.flatMap((step) => [step.startMs, step.startMs + step.durationMs / 2]), duration];
  const samples = [...times, ...times.reverse()];
  const expected = samples.map((time) => [...timeline.frameAt(time).marks].sort((a, b) => a.key.localeCompare(b.key)));
  expect(frames(plan, samples)).toEqual(expected);
});

function length(marks: readonly Mark[], key: string) {
  const mark = marks.find((item) => item.key === key);
  if (mark?.kind !== "path") throw new Error("Missing line " + key);
  const [x, y, u, v] = mark.d.slice(1).split(/[ L]/).map(Number);
  return Math.hypot(u! - x!, v! - y!);
}

// The original gallery uses a different coordinate system and smooth easing. Compare
// the observed geometry at the same h, normalizing both sets of lengths by the first frame.
test("the original independently animated parabola agrees on the moving point, run, rise and slope", () => {
  const timeline = record(original.construct);
  const study = compiled().views[0]!.math!;
  const first = timeline.frameAt(4500).marks;
  const initial = mathMarks(study, 2, 0);
  for (let time = 4500; time <= 8500; time += 250) {
    const reference = timeline.frameAt(time).marks;
    const dx = length(reference, "secant/0") / length(first, "secant/0");
    const dy = length(reference, "secant/1") / length(first, "secant/1");
    const drawn = mathMarks(study, 2 * dx, 0);
    expect(length(drawn, "run") / length(initial, "run")).toBeCloseTo(dx, 4);
    expect(length(drawn, "rise") / length(initial, "rise")).toBeCloseTo(dy, 3);
    const slope = (marks: readonly Mark[], key: string) => {
      const mark = marks.find((item) => item.key === key);
      if (mark?.kind !== "text") throw new Error("Missing number");
      return Number(mark.text);
    };
    expect(Math.abs(slope(reference, "readout/1") - slope(drawn, "slope"))).toBeLessThanOrEqual(0.006);
  }
});

const chrome = findChrome();
test.skipIf(!chrome)(
  "the same compiled study produces the same frame digest in Node and Chromium",
  async () => {
    const plan = compiled();
    const samples = [0, 3750, 7250, 13000, 18000, 10000, 0];
    const output = await build({
      configFile: false,
      logLevel: "error",
      build: {
        write: false,
        minify: false,
        lib: { name: "study", formats: ["iife"], entry: fileURLToPath(new URL("./math-frames.ts", import.meta.url)) },
      },
    });
    const bundle = Array.isArray(output) ? output[0] : output;
    if (!bundle || !("output" in bundle)) throw new Error("No browser test bundle");
    const first = bundle.output[0];
    if (first.type !== "chunk") throw new Error("Missing test script");
    const browser = await Chrome.launch(chrome!);
    try {
      const page = await browser.page(1280, 800);
      const source = first.code + "\nJSON.stringify(study.frames(" + JSON.stringify(plan) + "," + JSON.stringify(samples) + "))";
      const observed = await page.evaluate<string>(source);
      const digest = (s: string) => createHash("sha256").update(s).digest("hex");
      expect(digest(observed)).toBe(digest(JSON.stringify(frames(plan, samples))));
    } finally {
      await browser.close();
    }
  },
  30000,
);
