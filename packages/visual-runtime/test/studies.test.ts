import { describe, expect, inject, test } from "vitest";
import type { Plan } from "@lonely-chart/contracts";
import { frameAt, PlanIndex } from "../src/index.ts";
import { derivativeAt, marketAt, studyMarks } from "../src/studies.ts";

function documentFor(name: string): Plan {
    return JSON.parse(inject("plans")[name]!) as Plan;
}

describe("a quadratic from a plan", () => {
    test("expansion preserves the polynomial and cancellation needs a nonzero run", () => {
        const study = documentFor("essence-of-derivatives").views[0]!.derivative!;
        expect(derivativeAt(study, 2).slope).toBe(2);
        expect(derivativeAt(study, 1).slope).toBe(1.5);
        const limit = derivativeAt(study, 0);
        expect(limit.slope).toBe(1);
        expect(limit.quotient).toBeNull();
        expect(limit.steps.map((step) => step.status)).toEqual(["verified", "verified", "conditional"]);
        expect(limit.steps[0]!.tree.id).toBe("rise");
        for (const h of [0.01, 0.12, 0.5, 1.2, 2]) {
            const spec = { ...study, coefficient: 0.75, point: 1.5 };
            const result = derivativeAt(spec, h);
            expect(result.slope).toBeCloseTo((0.75 * (1.5 + h) ** 2 - 0.75 * 1.5 ** 2) / h, 8);
        }
    });
    test("forward, backward and overridden frames do not change the authored replay", () => {
        const index = new PlanIndex(documentFor("essence-of-derivatives"));
        const at = { story: "main", path: ["secant", "expand", "divide", "limit"], timeMs: 6000 };
        const end = frameAt(index, at);
        expect(end.marks.some((m) => m.kind === "text" && m.text.includes("Tangent"))).toBe(true);
        expect(JSON.stringify(end)).not.toMatch(/NaN|Infinity/);
        expect(frameAt(index, at, { studyValue: 1 })).not.toEqual(end);
        frameAt(index, { ...at, timeMs: 1500 });
        expect(frameAt(index, at)).toEqual(end);
    });
});
describe("synthetic candle replay", () => {
    test("the entry waits for the next open, costs are two-sided and one trade fails", () => {
        const study = documentFor("market-structure-and-trading").views[0]!.market!;
        expect(marketAt(study, 5).trades).toEqual([]);
        expect(marketAt(study, 6).trades[0]?.exit).toBeNull();
        const end = marketAt(study, 13);
        expect(end.trades.map((t) => t.net)).toEqual([-2.5, 3.5]);
        expect(end.trades.map((t) => t.reason)).toEqual(["stop", "target"]);
    });
    test("every prefix gives identical labels, signals and marks when the future is removed", () => {
        const view = documentFor("market-structure-and-trading").views[0]!;
        const study = view.market!;
        for (let n = 1; n <= study.candles.length; n++) {
            const prefix = { ...study, candles: study.candles.slice(0, n) };
            expect(marketAt(study, n)).toEqual(marketAt(prefix, n));
            expect(studyMarks(view, () => n, {})).toEqual(studyMarks({ ...view, market: prefix }, () => n, {}));
        }
        expect(studyMarks(view, () => 4, { hindsight: true }).some((m) => m.kind === "text" && m.text.includes("HINDSIGHT"))).toBe(true);
    });
});
