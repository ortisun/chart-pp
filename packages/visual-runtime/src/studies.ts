// A study and its controls always read the same clock. Geometry, text and the numbers
// in the exported frame are produced by the same functions as the interactive view.
import type { Derivative, Math as MathStudy, MathFormula, Market, View } from "@lonely-chart/contracts";
import { curvePath, height as curveAt, slopeBetween, validCurve } from "./study-polynomial.ts";
import { estimateText } from "./environment.ts";
import type { Mark } from "./marks.ts";
import { type Paint, ACCENT, BLUE, FOREGROUND, MUTED, ORANGE, TEAL, VERMILION } from "./paint.ts";

type Term =
    | { id: string; op: "constant"; value: number }
    | { id: string; op: "h" }
    | { id: string; op: "add" | "multiply"; left: Term; right: Term };
const constant = (id: string, value: number): Term => ({ id, op: "constant", value });
const add = (id: string, left: Term, right: Term): Term => ({ id, op: "add", left, right });
const mul = (id: string, left: Term, right: Term): Term => ({ id, op: "multiply", left, right });
const run = (id: string): Term => ({ id, op: "h" });

// Terms here are constructed from the two finite parameters, never parsed as code.
// Compare coefficients of the complete polynomials, including the constant term.
function coefficients(term: Term): number[] {
    if (term.op === "h") return [0, 1];
    if (term.op === "constant") return [term.value];
    const a = coefficients(term.left);
    const b = coefficients(term.right);
    if (term.op === "add") return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? 0) + (b[i] ?? 0));
    const out = Array<number>(a.length + b.length - 1).fill(0);
    a.forEach((x, i) =>
        b.forEach((y, j) => {
            out[i + j] = out[i + j]! + x * y;
        }),
    );
    return out;
}

const clamp = (n: number, min: number, max: number) => (Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min);
const fmt = (n: number) => String(Number(n.toFixed(5)));

/** Prove equality before division. At zero evaluate only the continuous extension. */
export function derivativeAt(d: Derivative, value: number) {
    const h = clamp(value, 0, 2);
    const a = constant("a", d.coefficient);
    const p = constant("p", d.point);
    const sum = add("end", p, run("run"));
    const rise = add(
        "rise",
        mul("after", a, mul("square", sum, sum)),
        mul("before", constant("negative", -d.coefficient), mul("base", p, p)),
    );
    const tangent = mul("linear", constant("two", 2), mul("scale", a, p));
    const rest = mul("remainder", a, run("increment"));
    const expanded = add("rise", mul("first", tangent, run("run")), mul("second", rest, run("run")));
    const simplified = add("slope", tangent, rest);
    const expected = coefficients(rise);
    const check = (t: Term) => {
        const actual = coefficients(t);
        return actual.length === expected.length && actual.every((v, i) => Math.abs(v - expected[i]!) <= 1e-12);
    };
    const steps = [
        { tree: rise, status: check(rise) ? "verified" : "unverified" },
        { tree: expanded, status: check(expanded) ? "verified" : "unverified" },
        { tree: simplified, status: check(mul("rise", simplified, run("run"))) ? "conditional" : "unverified" },
    ];
    const slope = 2 * d.coefficient * d.point + d.coefficient * h;
    return { steps, checker: "Polynomial coefficients", slope, quotient: h === 0 ? null : slope, h };
}

/** The secant or limiting tangent of a declarative math study. */
export function mathAt(study: MathStudy, value: number) {
    if (!validCurve(study.function) || !Number.isFinite(value)) throw new Error("Invalid mathematics study.");
    const h = clamp(value, 0, Math.max(0, study.function.domain[1] - study.secant.at));
    const p = study.secant.at;
    const slope = slopeBetween(study.function, p, p + h);
    if (!Number.isFinite(slope)) throw new Error("Invalid mathematics study.");
    return { h, slope, quotient: h === 0 ? null : slope };
}

interface Trade {
    start: number;
    entry: number;
    stop: number;
    target: number;
    exit: number | null;
    reason: "stop" | "target" | null;
    net: number | null;
}

/** Only completed candles may affect an order. A signal at a close is filled next open.
 * A gap through a stop exits at the open. If both bounds trade, assume the stop first.
 */
export function marketAt(m: Market, completed: number) {
    const candles = m.candles.slice(0, Math.floor(clamp(completed, 1, 120)));
    const trades: Trade[] = [];
    const costs = 2 * (m.fee + m.slippage);
    let pending = false;
    let open: Trade | undefined;
    const bars = candles.map((bar, i) => {
        const prior = candles.slice(Math.max(0, i - 3), i);
        const high = i >= 3 ? Math.max(...prior.map((b) => b.high)) : null;
        const low = i >= 3 ? Math.min(...prior.map((b) => b.low)) : null;
        const eligible = !pending && !open;
        if (pending) {
            open = { start: i, entry: bar.open, stop: bar.open - m.risk, target: bar.open + m.reward, exit: null, reason: null, net: null };
            trades.push(open);
            pending = false;
        }
        if (open && (bar.low <= open.stop || bar.high >= open.target)) {
            const stop = bar.open < open.target && bar.low <= open.stop;
            open.reason = stop ? "stop" : "target";
            open.exit = stop ? Math.min(open.stop, bar.open) : open.target;
            open.net = Number((open.exit - open.entry - costs).toFixed(8));
            open = undefined;
        }
        const breakout = high !== null && bar.close > high;
        if (breakout && eligible) pending = true;
        return { ...bar, resistance: high, support: low, breakout, pending };
    });
    return { bars, trades, costs };
}

function label(key: string, text: string, x: number, y: number, fontSize = 32, fill = FOREGROUND, bold = false, opacity = 1): Mark {
    return {
        kind: "text",
        key,
        anchor: key === "rise-expression" ? "middle" : "start",
        text,
        matrix: [1, 0, 0, 1, x, y],
        fontSize,
        family: "sans",
        weight: bold ? "bold" : "normal",
        italic: false,
        fill,
        opacity,
        drawn: 1,
    };
}
function path(key: string, d: string, color: Paint, width = 3, fill = 0, dashed = false): Mark {
    return {
        kind: "path",
        key,
        d,
        fill: color,
        fillOpacity: fill,
        stroke: color,
        strokeOpacity: 1,
        strokeWidth: width,
        dash: dashed ? [10, 9] : null,
    };
}
const line = (key: string, x: number, y: number, X: number, Y: number, color = MUTED, width = 2, dashed = false) =>
    path(key, `M${x} ${y}L${X} ${Y}`, color, width, 0, dashed);
const dot = (key: string, x: number, y: number, color: Paint) =>
    path(key, `M${x - 11} ${y}a11 11 0 1 0 22 0a11 11 0 1 0 -22 0`, color, 2, 1);

type MathLike =
    | { readonly legacy: Derivative }
    | { readonly study: MathStudy };

function formulaMarks(formulas: readonly MathFormula[], stage: number, x: number): Mark[] {
    if (!formulas.length) return [];
    const from = formulas[Math.max(0, Math.min(formulas.length - 1, Math.floor(stage)))]!;
    const to = formulas[Math.max(0, Math.min(formulas.length - 1, Math.ceil(stage)))]!;
    const progress = stage - Math.floor(stage);
    const bold = (id: string) => id === "linear" || id === "remainder";
    const positions = (formula: MathFormula) => {
        // Reserve space for the full exponent before placing the next operator.
        const widths = formula.terms.map(({ text, id }) =>
            1.15 * estimateText(text, { family: "sans", weight: bold(id) ? "bold" : "normal", italic: false }));
        const gap = 0.65;
        const total = widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1);
        const size = Math.min(42, 580 / total);
        let cursor = x + (600 - size * total) / 2;
        return new Map(formula.terms.map((term, i) => {
            const at = cursor;
            cursor += size * (widths[i]! + gap);
            return [term.id, { term, x: at, size }];
        }));
    };
    const before = positions(from);
    const after = positions(to);
    const ids = [...new Set([...before.keys(), ...after.keys()])];
    const marks = ids.map((id) => {
        const a = before.get(id);
        const b = after.get(id);
        const opacity = a && b ? 1 : a ? 1 - progress : progress;
        const at = a && b ? a.x + (b.x - a.x) * progress : (a ?? b)!.x;
        const term = progress < 0.5 ? (a ?? b)!.term : (b ?? a)!.term;
        const size = a && b ? a.size + (b.size - a.size) * progress : (a ?? b)!.size;
        return label(`formula-term:${id}`, term.text, at, 690, size, id.includes("common") ? ORANGE : FOREGROUND, bold(id), opacity);
    });
    marks.push(
        label("proof", `${from.checker.replaceAll("-", " ")} · ${from.status}`, x, 847, 29, TEAL, true),
        label("domain", from.condition ? `This step requires ${from.condition}.` : "The checker proves the polynomial identity.", x, 904, 30),
    );
    return marks;
}

function graph(source: MathLike, value: number, stage: number): Mark[] {
    const study = "study" in source ? source.study : null;
    const legacy = "legacy" in source ? source.legacy : null;
    const analysis = study ? mathAt(study, value) : derivativeAt(legacy!, value);
    const { h, slope } = analysis;
    const curve = study?.function ?? { coefficients: [0, 0, legacy!.coefficient] };
    const p = study?.secant.at ?? legacy!.point;
    const r = p + h;
    const start = study?.function.domain[0] ?? -1;
    const end = study?.function.domain[1] ?? Math.max(3.4, p + 2.3);
    const f = (x: number) => curveAt(curve, x);
    const yLow = study?.axes.y[0] ?? -Math.max(0.2, Math.ceil(f(end) * 2) / 2) * 0.16;
    const yHigh = study?.axes.y[1] ?? Math.max(0.2, Math.ceil(f(end) * 2) / 2);
    const xLow = study?.axes.x[0] ?? start;
    const xHigh = study?.axes.x[1] ?? end;
    const xTick = study?.axes.x[2] ?? 1;
    const yTick = study?.axes.y[2] ?? (yHigh - yLow) / 4;
    const left = study?.axes.at[0] ?? 140;
    const top = study?.axes.at[1] ?? 248;
    const width = study?.axes.size[0] ?? 940;
    const height = study?.axes.size[1] ?? 610;
    const X = (x: number) => left + (width * (x - xLow)) / (xHigh - xLow);
    const Y = (y: number) => top + height - (height * (y - yLow)) / (yHigh - yLow);
    const xAxisY = Y(clamp(0, yLow, yHigh));
    const yAxisX = X(clamp(0, xLow, xHigh));
    const tangent = (x: number) => f(p) + slope * (x - p);
    const from = Math.max(start, slope ? p + ((slope > 0 ? yLow : yHigh) - f(p)) / slope : start);
    const to = Math.min(end, slope ? p + ((slope > 0 ? yHigh : yLow) - f(p)) / slope : end);
    const axis = Math.max(0, Math.min(2, Math.round(stage)));
    const factor = fmt(study ? slopeBetween(study.function, p, p) : 2 * legacy!.coefficient * p);
    const marks: Mark[] = [
        label("heading", h === 0 ? "Tangent at x = " + fmt(p) : "Slope between two points", 100, 110, 58, FOREGROUND, true),
        label("function", study?.function.label ?? (legacy!.coefficient === 0.5 ? "f(x) = x² / 2" : `f(x) = ${fmt(legacy!.coefficient)}x²`), 100, 171, 38, BLUE, true),
        line("x", X(xLow), xAxisY, X(xHigh), xAxisY),
        line("y", yAxisX, Y(yLow), yAxisX, Y(yHigh)),
        label("x-name", "x", X(xHigh) + 12, xAxisY + 10),
        label("y-name", "y", yAxisX - 10, Y(yHigh) - 44),
    ];
    const values = (low: number, high: number, interval: number) =>
        Array.from({ length: Math.floor((high - low) / interval + 1e-9) + 1 }, (_, index) => low + interval * index)
            .filter((tick) => tick <= high + interval * 1e-9);
    for (const [index, tick] of values(xLow, xHigh, xTick).entries()) {
        marks.push(line("x-tick-" + index, X(tick), xAxisY - 8, X(tick), xAxisY + 8), label("x-number-" + index, fmt(tick), X(tick) - 10, xAxisY + 48, 28, MUTED));
    }
    for (const [index, tick] of values(yLow, yHigh, yTick).filter((tick) => Math.abs(tick) > 1e-12).entries()) {
        marks.push(line("y-tick-" + index, yAxisX - 8, Y(tick), yAxisX + 8, Y(tick)), label("y-number-" + index, fmt(tick), yAxisX - 119, Y(tick) + 9, 26, MUTED));
    }
    const refine = !!study && (!!study.function.sparse || study.function.coefficients.length > 3);
    const drawing = curvePath(f, start, end, yLow, yHigh, X, Y, refine);
    if (drawing) marks.push(path("parabola", drawing, BLUE, 7));
    const fixed = f(p);
    const moving = f(r);
    const visible = (y: number) => y >= yLow && y <= yHigh;
    if (h > 0 && visible(fixed)) {
        marks.push(line("run", X(p), Y(fixed), X(r), Y(fixed), ORANGE, 4, true), line("rise", X(r), Y(fixed), X(r), Y(clamp(moving, yLow, yHigh)), ORANGE, 4, true));
        if (h > 0.35) marks.push(label("h-label", "h", X((r + p) / 2) - 10, Y(fixed) + (Math.abs(Y(fixed) - xAxisY) < 36 ? -22 : 37), 30, ORANGE, true));
    }
    if (from <= to && (slope || visible(fixed))) marks.push(line("secant", X(from), Y(clamp(tangent(from), yLow, yHigh)), X(to), Y(clamp(tangent(to), yLow, yHigh)), ACCENT, 5));
    if (visible(fixed)) marks.push(dot("fixed", X(p), Y(fixed), ACCENT));
    if (h > 0 && visible(moving)) marks.push(dot("moving", X(r), Y(moving), ORANGE));
    const x = 1210;
    const decimals = study?.number.decimals ?? 3;
    const readout = slope.toFixed(decimals);
    marks.push(
        label("step", `0${axis + 1}   /   ${["RISE OVER RUN", "EXPAND", "CANCEL"][axis]}`, x, 243, 28, MUTED, true),
        label("slope-label", study?.number.prefix ?? (h === 0 ? "Limiting slope" : "Secant slope"), x, 340, 37),
        label("slope", readout.length > 11 ? slope.toExponential(Math.min(4, decimals)) : readout, x, 440, 88, ACCENT, true),
        label("input", `h = ${h.toFixed(3)}`, x, 504, 40, ORANGE, true),
        line("divider", x, 555, 1810, 555, MUTED, 1),
    );
    // The same terms move into position as h cancels. Their keys survive seeking.
    if (study) {
        marks.push(...formulaMarks(study.formulas, stage, x), label("limit", `As h → 0, the slope → ${factor}.`, x, 958, 30, MUTED));
        return marks;
    }
    const { steps, checker } = derivativeAt(legacy!, value);
    const a = legacy!.coefficient;
    const expand = Math.min(1, stage);
    const cancel = Math.max(0, stage - 1);
    if (expand < 1)
        marks.push(label("rise-expression", `f(${fmt(p)} + h) − f(${fmt(p)})`, x + 299, 654, 42, FOREGROUND, false, 1 - expand));
    if (expand > 0) {
        marks.push(
            label("linear", factor, x + 80, 654 + cancel * 56, 44, FOREGROUND, true, expand),
            label("plus", "+", x + 228 - cancel * 28, 654 + cancel * 56, 44, FOREGROUND, false, expand),
            label("remainder", fmt(a) + "h", x + 297 - cancel * 28, 654 + cancel * 56, 44, FOREGROUND, true, expand),
        );
        if (cancel < 1)
            marks.push(
                label("common-left", "h", x + 167, 654, 42, ORANGE, false, expand * (1 - cancel)),
                label("common-right", "· h", x + 487, 654, 42, ORANGE, false, expand * (1 - cancel)),
            );
    }
    if (cancel < 1)
        marks.push(
            line("bar", x + 27, 681, x + 566, 681, FOREGROUND, 3 * (1 - cancel)),
            label("denominator", "h", x + 284, 744, 42, ORANGE, true, 1 - cancel),
        );
    marks.push(
        label("proof", checker + " · " + steps[axis]!.status, x, 847, 29, TEAL, true),
        label(
            "domain",
            h === 0 ? "At h = 0 the quotient is undefined." : axis === 2 ? "Cancellation requires h ≠ 0." : "Divide the rise by the run h.",
            x,
            904,
            30,
        ),
        label("limit", `As h → 0, the slope → ${factor}.`, x, 958, 30, MUTED),
    );
    return marks;
}

/** Marks of a declarative mathematics study at one sought input and formula stage. */
export function mathMarks(study: MathStudy, value: number, stage: number): Mark[] {
    const finite = (numbers: readonly number[]) => numbers.every(Number.isFinite);
    const text = (value: string) => value.length > 0 && value.length <= 256;
    const boundedTicks = (axis: readonly number[]) => (axis[1]! - axis[0]!) / axis[2]! <= 256;
    const valid =
        text(study.axes.id) && text(study.function.id) && text(study.secant.id) && text(study.number.id) &&
        study.axes.x.length === 3 && finite(study.axes.x) && study.axes.x[0] < study.axes.x[1] && study.axes.x[2] > 0 && boundedTicks(study.axes.x) &&
        study.axes.y.length === 3 && finite(study.axes.y) && study.axes.y[0] < study.axes.y[1] && study.axes.y[2] > 0 && boundedTicks(study.axes.y) &&
        study.axes.at.length === 2 && finite(study.axes.at) && study.axes.size.length === 2 && finite(study.axes.size) && study.axes.size.every((size) => size >= 100 && size <= 1920) &&
        study.function.on === study.axes.id && study.secant.on === study.axes.id && study.secant.curve === study.function.id && study.number.source === study.secant.id && text(study.function.variable) && text(study.secant.run) && text(study.secant.stage) && study.secant.run !== study.secant.stage &&
        Number.isFinite(stage) &&
        finite(study.function.domain) && study.function.domain[0] < study.function.domain[1] && study.function.domain[0] >= study.axes.x[0] && study.function.domain[1] <= study.axes.x[1] &&
        Number.isFinite(study.secant.at) && study.secant.at >= study.function.domain[0] && study.secant.at <= study.function.domain[1] &&
        Number.isInteger(study.number.decimals) && study.number.decimals >= 0 && study.number.decimals <= 6 && text(study.function.label) && text(study.number.prefix) &&
        study.formulas.length >= 1 && study.formulas.length <= 8 && study.formulas.every((formula, index) => {
            const ids = formula.terms.map((term) => term.id);
            const condition = Boolean(formula.condition && text(formula.condition));
            const status =
                (formula.status === "verified" && formula.equivalentTo === "rise" && !formula.condition) ||
                (formula.status === "conditional" && formula.equivalentTo === "slope" && condition) ||
                (formula.status === "numerical" && (formula.equivalentTo === "rise" ? !formula.condition : condition));
            return formula.stage === index && text(formula.id) && formula.checker === "polynomial-coefficients" && (formula.equivalentTo === "rise" || formula.equivalentTo === "slope") && status && formula.terms.length >= 1 && formula.terms.length <= 24 && new Set(ids).size === ids.length && formula.terms.every((term) => text(term.id) && text(term.text));
        });
    if (!valid) throw new Error("Invalid mathematics study.");
    return graph({ study }, value, clamp(stage, 0, study.formulas.length - 1));
}

function tape(m: Market, value: number, hindsight: boolean): Mark[] {
    const { bars, trades, costs } = marketAt(m, hindsight ? m.candles.length : value);
    const last = bars.at(-1)!;
    const trade = trades.at(-1);
    const max = Math.max(...bars.map((b) => b.high), trade?.target ?? -Infinity) + m.risk / 2;
    const min = Math.min(...bars.map((b) => b.low), trade?.stop ?? Infinity) - m.risk / 2;
    const step = 1040 / Math.max(10, bars.length);
    const X = (i: number) => 155 + (i + 0.5) * step;
    const Y = (v: number) => 842 - ((v - min) * 560) / (max - min);
    const time = (t: number) => new Date(t * 1000).toISOString().slice(11, 19);
    const x = 1295;
    const marks: Mark[] = [
        label("heading", m.instrument + "   /   " + m.currency, 90, 103, 57, FOREGROUND, true),
        label(
            "mode",
            hindsight ? "HINDSIGHT   ·   ALL CANDLES" : "REPLAY   ·   " + time(last.time) + " UTC",
            x,
            97,
            32,
            hindsight ? ORANGE : TEAL,
            true,
        ),
        label(
            "provenance",
            `SYNTHETIC    /    ${m.venue}    /    ${m.interval}s    /    ${m.calendar}    /    ${m.license}`,
            90,
            167,
            28,
            MUTED,
            true,
        ),
        label(
            "close",
            `O  ${fmt(last.open)}      H  ${fmt(last.high)}      L  ${fmt(last.low)}      C  ${fmt(last.close)}`,
            155,
            237,
            32,
            FOREGROUND,
            true,
        ),
        label("levels", "Prior range", x, 245, 34, FOREGROUND, true),
        label("resistance", "Resistance     " + (last.resistance === null ? "—" : fmt(last.resistance)), x, 305, 32, ORANGE),
        label("support", "Support           " + (last.support === null ? "—" : fmt(last.support)), x, 357, 32, BLUE),
        line("rule", x, 410, 1820, 410, MUTED, 1),
    ];
    for (let i = 0; i <= 4; i++) {
        const v = min + ((max - min) * i) / 4;
        marks.push(
            line("grid-" + i, 155, Y(v), 1210, Y(v), MUTED, 1, true),
            label("tick-" + i, fmt(Number(v.toFixed(2))), 38, Y(v) + 9, 24, MUTED),
        );
    }
    bars.forEach((b, i) => {
        const color = b.close >= b.open ? TEAL : VERMILION;
        const HALF = step * 0.27;
        const top = Y(Math.max(b.open, b.close));
        const bottom = Math.max(top + 3, Y(Math.min(b.open, b.close)));
        const key = String(b.time);
        marks.push(
            line(key + "-wick", X(i), Y(b.high), X(i), Y(b.low), color, 3),
            path(key + "-body", `M${X(i) - HALF} ${top}h${2 * HALF}V${bottom}h${-2 * HALF}Z`, color, 2, b.close >= b.open ? 0.25 : 1),
        );
        if (b.pending) marks.push(dot(key + "-break", X(i), Y(b.high) - 22, ACCENT));
        if (i % Math.ceil(bars.length / 7) === 0) marks.push(label(key + "-time", time(b.time).slice(0, 5), X(i) - 32, 899, 24, MUTED));
    });
    for (const [key, v, color] of [
        ["support", last.support, BLUE],
        ["resistance", last.resistance, ORANGE],
    ] as const) {
        if (v !== null)
            marks.push(line(key + "-line", X(bars.length - 4) - step * 0.45, Y(v), X(bars.length - 1) + step * 0.45, Y(v), color, 4, true));
    }
    marks.push(label("trade", "Hypothetical trade", x, 476, 38, FOREGROUND, true));
    if (trade) {
        const status = trade.reason === "stop" ? "Stopped out" : trade.reason === "target" ? "Target reached" : "Position open";
        const color = trade.reason === "stop" ? VERMILION : TEAL;
        marks.push(
            label("outcome", status, x, 550, 43, color, true),
            label("entry", `Entry  ${fmt(trade.entry)}     Exit  ${trade.exit === null ? "—" : fmt(trade.exit)}`, x, 625),
            label("orders", `Stop  ${fmt(trade.stop)}     Target  ${fmt(trade.target)}`, x, 681),
            label("net", "Net  " + (trade.net === null ? "—" : trade.net.toFixed(2) + " " + m.currency), x, 759, 42, color, true),
        );
        marks.push(dot("fill", X(trade.start), Y(trade.entry), FOREGROUND));
    } else {
        marks.push(label("outcome", last.pending ? "Enter at the next open" : "Waiting for a breakout", x, 550, 35, ACCENT, true));
    }
    const result = trades
        .filter((t) => t.net !== null)
        .slice(-3)
        .map((t) => t.net!.toFixed(2))
        .join("   /   ");
    marks.push(
        label("expenses", `Fee ${fmt(m.fee)}  +  slip ${fmt(m.slippage)} per fill`, x, 846, 29, MUTED),
        label("cost", `Round trip  ${fmt(costs)} ${m.currency}`, x, 899, 29, MUTED),
        label("legend", "Hollow up   ·   Solid down   ·   Dot above a bar = signal", 155, 995, 29, MUTED),
        label("record", "Closed    " + (result || "—"), x, 995, 30, FOREGROUND, true),
    );
    return marks;
}

interface Controls {
    readonly studyValue?: number;
    readonly hindsight?: boolean;
}

/** Render only the built-in studies. A downloaded plan is subject to the same bounds. */
export function studyMarks(view: View | undefined, read: (name: string) => number, options: Controls): Mark[] {
    const d = view?.derivative;
    const math = view?.math;
    const m = view?.market;
    if (math) {
        return mathMarks(math, options.studyValue ?? read(math.secant.run), read(math.secant.stage));
    }
    if (d) {
        if (!(d.coefficient >= 0.01 && d.coefficient <= 10 && d.point >= 0 && d.point <= 2)) throw new Error("Invalid quadratic.");
        return graph({ legacy: d }, options.studyValue ?? read(d.run), clamp(read(d.stage), 0, 2));
    }
    if (m) {
        if (
            m.source !== "synthetic" ||
            !Array.isArray(m.candles) ||
            !m.candles.length ||
            m.candles.length > 120 ||
            !(m.risk > 0 && m.reward > 0 && m.slippage >= 0 && m.fee >= 0) ||
            !m.candles.every(
                (b) =>
                    Number.isInteger(b.time) &&
                    b.time >= 0 &&
                    b.time <= 253402300799 &&
                    b.low > 0 &&
                    b.high <= 1e9 &&
                    b.low <= Math.min(b.open, b.close) &&
                    b.high >= Math.max(b.open, b.close),
            )
        )
            throw new Error("Invalid synthetic candle data.");
        return tape(m, options.studyValue ?? read(m.clock), options.hindsight === true);
    }
    return [];
}
