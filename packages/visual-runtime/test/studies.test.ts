import { describe, expect, inject, test } from "vitest";
import type { Math as MathStudy, Plan } from "@lonely-chart/contracts";
import { frameAt, PlanIndex } from "../src/index.ts";
import { mathAt, mathMarks, marketAt, studyMarks } from "../src/studies.ts";

function documentFor(name: string): Plan {
    return JSON.parse(inject("plans")[name]!) as Plan;
}

describe("declarative mathematics from a plan", () => {
    test("carries each official component, its expression tree and identified terms", () => {
        const plan = documentFor("essence-of-derivatives");
        expect(plan.model.components.map((component) => component.id)).toEqual(["math.axes", "math.function", "math.secant", "math.number", "math.formula"]);
        const study = plan.views[0]!.math!;
        expect(study.function.value.tree).toEqual({ op: "/", args: [{ op: "^", args: [{ signal: "x" }, { number: 2 }] }, { number: 2 }] });
        expect(study.function.coefficients).toEqual([0, 0, 0.5]);
        expect(study.formulas.map((formula) => formula.status)).toEqual(["verified", "verified", "conditional"]);
        expect(study.formulas[2]!.condition).toBe("h ≠ 0");
        expect(study.formulas[1]!.value.tree).toEqual({ op: "+", args: [{ signal: "h" }, { op: "/", args: [{ op: "^", args: [{ signal: "h" }, { number: 2 }] }, { number: 2 }] }] });
        expect(study.formulas[1]!.terms.map((term) => term.id)).toEqual(["linear", "plus", "remainder"]);
    });
    test("takes a secant to the derivative without evaluating expression text", () => {
        const study = documentFor("essence-of-derivatives").views[0]!.math!;
        expect(mathAt(study, 2).slope).toBe(2);
        expect(mathAt(study, 1).slope).toBe(1.5);
        const limit = mathAt(study, 0);
        expect(limit.slope).toBe(1);
        expect(limit.quotient).toBeNull();
    });
    test("uses the authored axes rectangle ticks and number format", () => {
        const study = documentFor("essence-of-derivatives").views[0]!.math!;
        const marks = mathMarks({
            ...study,
            axes: { ...study.axes, at: [200, 100], size: [800, 400], x: [-2, 6, 2], y: [-4, 8, 4] },
            number: { ...study.number, prefix: "Gradient", decimals: 5 },
        }, 1, 0);
        const path = (key: string) => {
            const mark = marks.find((candidate) => candidate.key === key);
            expect(mark?.kind).toBe("path");
            return mark?.kind === "path" ? mark.d : "";
        };
        const label = (key: string) => {
            const mark = marks.find((candidate) => candidate.key === key);
            expect(mark?.kind).toBe("text");
            return mark?.kind === "text" ? mark.text : "";
        };
        expect(path("x")).toMatch(/^M200 [\d.]+L1000 [\d.]+$/);
        expect(path("y")).toBe("M400 500L400 100");
        expect(path("parabola")).toMatch(/^M300 /);
        expect(path("parabola")).toMatch(/L740 /);
        expect(marks.filter((mark) => mark.key.startsWith("x-number-")).map((mark) => mark.kind === "text" ? mark.text : null)).toEqual(["-2", "0", "2", "4", "6"]);
        expect(marks.filter((mark) => mark.key.startsWith("y-number-")).map((mark) => mark.kind === "text" ? mark.text : null)).toEqual(["-4", "4", "8"]);
        expect(label("slope-label")).toBe("Gradient");
        expect(label("slope")).toBe("1.50000");
    });
    test("shows accepted proof statuses and refuses statuses that cannot come from the compiler", () => {
        const study = documentFor("essence-of-derivatives").views[0]!.math!;
        const identified = mathMarks(study, 1, 1);
        expect(identified.some((mark) => mark.key === "formula-term:linear")).toBe(true);
        expect(identified.some((mark) => mark.key === "linear")).toBe(false);
        const numerical = {
            ...study,
            formulas: study.formulas.map((formula, index) => index === 0 ? { ...formula, status: "numerical" } : formula),
        };
        expect(mathMarks(numerical, 1, 0).find((mark) => mark.key === "proof")).toMatchObject({ text: expect.stringContaining("numerical") });
        const numericalSlope = { ...study, formulas: study.formulas.map((formula, index) => index === 2 ? { ...formula, status: "numerical" } : formula) };
        expect(mathMarks(numericalSlope, 1, 2).find((mark) => mark.key === "proof")).toMatchObject({ text: expect.stringContaining("numerical") });
        expect(mathMarks(study, 1, 2).find((mark) => mark.key === "domain")).toMatchObject({ text: "This step requires h ≠ 0." });
        expect(() => mathMarks({ ...study, formulas: study.formulas.map((formula, index) => index === 0 ? { ...formula, status: "unverified" } : formula) }, 1, 0)).toThrow("Invalid mathematics study");
        expect(() => mathMarks({ ...study, formulas: study.formulas.map((formula, index) => index === 2 ? { ...formula, condition: null } : formula) }, 1, 2)).toThrow("Invalid mathematics study");
        expect(() => mathMarks({ ...study, formulas: study.formulas.map((formula, index) => index === 2 ? { ...formula, status: "verified" } : formula) }, 1, 2)).toThrow("Invalid mathematics study");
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
    test("refuses an untrusted plan beyond the compiler's mathematics limits", () => {
        const study = documentFor("essence-of-derivatives").views[0]!.math!;
        const invalid: [string, MathStudy][] = [
            ["degree", { ...study, function: { ...study.function, coefficients: Array(10).fill(1) } }],
            ["coefficient", { ...study, function: { ...study.function, coefficients: [1e10] } }],
            ["axis interval", { ...study, axes: { ...study.axes, x: [0, 0, 1] } }],
            ["axis tick count", { ...study, axes: { ...study.axes, x: [0, 1, 0.001] } }],
            ["axis position", { ...study, axes: { ...study.axes, at: [0, Number.NaN] } }],
            ["axis size", { ...study, axes: { ...study.axes, size: [99, 100] } }],
            ["function domain", { ...study, function: { ...study.function, domain: [-2, 3] } }],
            ["secant point", { ...study, secant: { ...study.secant, at: 4 } }],
            ["distinct inputs", { ...study, secant: { ...study.secant, stage: study.secant.run } }],
            ["decimal precision", { ...study, number: { ...study.number, decimals: 7 } }],
            ["formula count", { ...study, formulas: [] }],
            ["term count", { ...study, formulas: [{ ...study.formulas[0]!, terms: Array(25).fill({ id: "same", text: "x" }) }] }],
            ["term identity", { ...study, formulas: study.formulas.map((formula, index) => index === 0 ? { ...formula, terms: [{ id: "same", text: "x" }, { id: "same", text: "+1" }] } : formula) }],
        ];
        for (const [name, candidate] of invalid) {
            expect(() => mathMarks(candidate, 1, 0), name).toThrow("Invalid mathematics study");
        }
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
