import { describe, expect, inject, test } from "vitest";
import type { Motion, Plan } from "@chart-pp/contracts";
import { ease, frameAt, MOTIONS, MOTION_FAMILIES, motionClip, motionTransform, PlanIndex } from "../src/index.ts";

describe("motion gallery", () => {
  test("every family plays forward and backward, settles, and respects reduced motion", () => {
    const plan = JSON.parse(inject("plans")["motion-gallery"] ?? "null") as Plan;
    const index = new PlanIndex(plan);
    const path: string[] = [];
    const seen: Motion[] = [];
    for (const scene of plan.stories[0]?.scenes ?? []) {
      path.push(scene.id);
      const at = (timeMs: number, reducedMotion = false) =>
        frameAt(index, { story: "main", path, timeMs }, { reducedMotion }).nodes.flatMap((n) => n.motion ?? []);
      const mid = at(900);
      expect(mid).toHaveLength(10);
      expect(at(3300)).toEqual(mid);
      expect(at(900, true)).toEqual([]);
      expect(at(3300, true)).toEqual([]);
      expect(at(1700)).toEqual([]);
      expect(at(4100)).toEqual([]);
      expect(at(900)).toEqual(mid);
      seen.push(...mid.map((entry) => entry.style));
    }
    expect(seen).toEqual(Object.values(MOTION_FAMILIES).flat());
    expect(seen).toEqual(Object.keys(MOTIONS));
  });

  test("the presets produce distinct paths and never leave a transform or clip behind", () => {
    const paths = Object.values(MOTION_FAMILIES).flat().map((style) => {
      const pose = (progress: number) => {
        const motion = { style, progress };
        return motionTransform(motion, 134, 92) + motionClip(motion);
      };
      expect(pose(1)).toBe("");
      const path = [0.17, 0.43, 0.65, 0.94].map(pose).join("|");
      expect(path).not.toMatch(/NaN|Infinity/);
      return path;
    });
    expect(new Set(paths).size).toBe(60);
  });

  test("new timing curves stay monotone and bounded, including both endpoints", () => {
    for (const family of ["sine", "cubic", "quint"] as const) {
      for (const direction of ["in", "out", "in-out"] as const) {
        const curve = `${family}-${direction}` as const;
        const samples = Array.from({ length: 101 }, (_, i) => ease(curve, i / 100));
        expect(samples[0]).toBe(0);
        expect(samples.at(-1)).toBe(1);
        expect(samples).toEqual([...samples].sort((a, b) => a - b));
      }
    }
  });
});
