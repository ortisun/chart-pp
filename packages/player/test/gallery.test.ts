// @vitest-environment jsdom
import { beforeAll, describe, expect, inject, test } from "vitest";

import { createRenderer, themeFromTokens } from "@lonely-chart/renderer-svg";
import type { Plan } from "@lonely-chart/contracts";
import { type Mark, type RecordOptions, type Timeline, PlanIndex, frameAt, mathAt, mathMarks, record } from "@lonely-chart/visual-runtime";
import { createMathJaxRenderer } from "@lonely-chart/visual-runtime/mathjax";

import darkTokens from "../../../libraries/themes/dark/tokens.json" with { type: "json" };
import lightTokens from "../../../libraries/themes/light/tokens.json" with { type: "json" };
import { GALLERY } from "../src/gallery/index.ts";
import { derivativeOracle, derivativeStudy } from "../src/gallery/derivative.ts";

const themes = { light: themeFromTokens(lightTokens), dark: themeFromTokens(darkTokens) };
const recorded = new Map<string, Timeline>();
// The options a timeline is recorded with: the TeX renderer for one that typesets TeX.
let texOptions: RecordOptions = {};
const optionsOf = (id: string): RecordOptions => (GALLERY.find((candidate) => candidate.id === id)?.tex ? texOptions : {});
beforeAll(async () => {
  texOptions = { tex: await createMathJaxRenderer() };
});
const timelineOf = (id: string): Timeline => {
  const entry = GALLERY.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`no timeline ${id}`);
  let timeline = recorded.get(id);
  if (!timeline) {
    timeline = record(entry.construct, optionsOf(id));
    recorded.set(id, timeline);
  }
  return timeline;
};

/** Times across a timeline: every start and middle of a step, and the end. */
const times = (timeline: Timeline): number[] => [...timeline.steps.flatMap((step) => [step.startMs, step.startMs + step.durationMs / 2]), timeline.durationMs];
const sorted = (marks: readonly Mark[]): Mark[] => [...marks].sort((a, b) => a.key.localeCompare(b.key));
const derivativeStateAt = (timeMs: number): { h: number; stage: number } => {
  if (timeMs <= 3000) return { h: 2, stage: 0 };
  if (timeMs <= 4500) return { h: 2, stage: (timeMs - 3000) / 1500 };
  if (timeMs <= 6500) return { h: 2, stage: 1 };
  if (timeMs <= 8000) return { h: 2, stage: 1 + (timeMs - 6500) / 1500 };
  if (timeMs <= 10000) return { h: 2, stage: 2 };
  if (timeMs <= 16000) return { h: 2 * (1 - (timeMs - 10000) / 6000), stage: 2 };
  return { h: 0, stage: 2 };
};

describe("the gallery", () => {
  test("is the independent numerical oracle of the declarative derivative", () => {
    const plan = JSON.parse(inject("plans")["essence-of-derivatives"]!) as Plan;
    const study = plan.views[0]!.math!;
    expect(derivativeStudy).toEqual(study);
    for (let at = 0; at <= 200; at += 1) {
      const h = at / 100;
      expect(mathAt(study, h).slope).toBeCloseTo(derivativeOracle(h), 12);
    }
    const index = new PlanIndex(plan);
    const position = { story: "main", path: ["secant", "expand", "divide", "limit"], timeMs: 8000 };
    const first = frameAt(index, position);
    frameAt(index, { ...position, timeMs: 0 });
    expect(frameAt(index, position)).toEqual(first);
  });

  test("records the same declarative frames as direct story playback", () => {
    const plan = JSON.parse(inject("plans")["essence-of-derivatives"]!) as Plan;
    const study = plan.views[0]!.math!;
    const timeline = timelineOf("derivative");
    for (const time of times(timeline)) {
      const state = derivativeStateAt(time);
      expect(sorted(timeline.frameAt(time).marks), `at ${time} ms`).toEqual(sorted(mathMarks(study, state.h, state.stage)));
    }
  });
  test("names each timeline once, with words that describe it", () => {
    expect(new Set(GALLERY.map((entry) => entry.id)).size).toBe(GALLERY.length);
    for (const entry of GALLERY) {
      expect(entry.id, entry.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(entry.title.length, entry.id).toBeGreaterThan(3);
      expect(entry.description.length, entry.id).toBeGreaterThan(20);
    }
  });

  describe.each(GALLERY.map((entry) => [entry.id] as const))("%s", (id) => {
    test("is recorded, lasts some time and ends with something to see", () => {
      const timeline = timelineOf(id);
      expect(timeline.durationMs).toBeGreaterThan(1000);
      expect(timeline.sections.length).toBeGreaterThan(0);
      expect(times(timeline).some((time) => timeline.frameAt(time).marks.length > 0)).toBe(true);
    });

    test("says in words what each step that plays shows", () => {
      const timeline = timelineOf(id);
      const silent = timeline.steps.filter((step) => step.animations > 0 && step.durationMs >= 1000 && timeline.captionAt(step.startMs) === null);
      expect(silent.map((step) => step.startMs)).toEqual([]);
    });

    test("gives the same frame at the same time, forward and backward", () => {
      const timeline = timelineOf(id);
      const all = times(timeline);
      const forward = all.map((time) => JSON.stringify(timeline.frameAt(time)));
      const backward = [...all].reverse().map((time) => JSON.stringify(timeline.frameAt(time)));
      expect(backward.reverse()).toEqual(forward);
    });

    test("is the same when it is recorded again", () => {
      const entry = GALLERY.find((candidate) => candidate.id === id);
      const again = record(entry!.construct, optionsOf(id));
      const timeline = timelineOf(id);
      for (const time of times(timeline)) {
        expect(JSON.stringify(again.frameAt(time)), `at ${time} ms`).toBe(JSON.stringify(timeline.frameAt(time)));
      }
    });

    test.each(["light", "dark"] as const)("is drawn in the %s theme with paints the theme has", (name) => {
      const timeline = timelineOf(id);
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      document.body.append(svg);
      const renderer = createRenderer(svg, themes[name]);
      for (const time of times(timeline)) renderer.render(timeline.frameAt(time));
      // No value is left unresolved, and nothing is written as markup or as a style.
      expect(svg.outerHTML).not.toContain("token:");
      expect(svg.querySelector("[style], script, foreignObject")).toBeNull();
      renderer.dispose();
      svg.remove();
    });

    test("keeps its numbers finite", () => {
      const timeline = timelineOf(id);
      for (const time of times(timeline)) {
        expect(JSON.stringify(timeline.frameAt(time)), `at ${time} ms`).not.toMatch(/NaN|Infinity|null,null/);
      }
    });
  });
});
