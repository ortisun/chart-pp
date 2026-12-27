// A checked curve from the plan. Never evaluate the source expression as code.
import type { Math as MathStudy } from "@lonely-chart/contracts";

type Curve = MathStudy["function"];
const maxTerms = 1024;

/** Check either the dense or the sparse encoding before sampling a downloaded plan. */
export function validCurve({ coefficients, sparse, domain }: Curve): boolean {
    if (!Array.isArray(coefficients) || !Array.isArray(domain) || domain.length !== 2) return false;
    const radius = Math.max(1, Math.abs(domain[0]), Math.abs(domain[1]));
    let bound = 0;
    const accept = (power: number, value: number) => {
        if (!Number.isFinite(value) || Math.abs(value) > 1e9) return false;
        if (value !== 0) bound += Math.abs(value) * radius ** power * Math.max(1, power);
        return Number.isFinite(bound);
    };
    if (sparse === undefined) {
        if (!coefficients.length || coefficients.length > maxTerms) return false;
        for (let i = 0; i < coefficients.length; i++) if (!accept(i, coefficients[i]!)) return false;
    } else {
        if (coefficients.length || !Array.isArray(sparse) || !sparse.length || sparse.length > maxTerms) return false;
        let last = -1;
        for (const pair of sparse) {
            if (!Array.isArray(pair) || pair.length !== 2) return false;
            const [power, value] = pair;
            if (!Number.isSafeInteger(power) || power <= last || value === 0 || !accept(power, value)) return false;
            last = power;
        }
    }
    return true;
}

/** Evaluate nonzero powers directly, or use Horner's rule for a dense curve. */
export function height(curve: Pick<Curve, "coefficients" | "sparse">, x: number): number {
    if (curve.sparse) return curve.sparse.reduce((y, [n, c]) => y + c * x ** n, 0);
    return curve.coefficients.reduceRight((y, c) => y * x + c, 0);
}

// Divided difference of x^n. D(2k) = (a^k + b^k) D(k), D(2k+1) = b D(2k) + a^(2k).
// It takes at most 53 halvings, even at the largest safe integer power.
function powerSlope(n: number, a: number, b: number): number {
    if (n === 0) return 0;
    if (n === 1) return 1;
    if (a === b) return n * a ** (n - 1);
    if (a === 0) return b ** (n - 1);
    const k = Math.floor(n / 2);
    const half = a ** k;
    const even = (half + b ** k) * powerSlope(k, a, b);
    return n % 2 === 0 ? even : b * even + half * half;
}

/** Evaluate the divided difference directly. At coincident points it is the derivative. */
export function slopeBetween(curve: Curve, a: number, b: number): number {
    if (curve.sparse) return curve.sparse.reduce((s, [n, c]) => s + c * powerSlope(n, a, b), 0);
    let y = 0;
    let slope = 0;
    for (let i = curve.coefficients.length - 1; i >= 0; i--) {
        slope = slope * b + y;
        y = y * a + curve.coefficients[i]!;
    }
    return slope;
}

/** Refine visible bends and clip each line segment to the plotted vertical range. */
export function curvePath(
    f: (x: number) => number, start: number, end: number, low: number, high: number,
    X: (x: number) => number, Y: (y: number) => number, refine: boolean,
): string {
    let d = "";
    let penDown = false;
    let splits = 448;
    const inside = (y: number) => y >= low && y <= high;
    const interval = (a: number, y: number, b: number, z: number, depth: number) => {
        if (refine && depth < 16 && splits > 0) {
            const mid = a + (b - a) / 2;
            const v = f(mid);
            if ((Math.max(y, v, z) >= low && Math.min(y, v, z) <= high) &&
                Math.abs(v - (y / 2 + z / 2)) > Math.abs(high - low) / 4096) {
                splits--;
                interval(a, y, mid, v, depth + 1);
                interval(mid, v, b, z, depth + 1);
                return;
            }
        }
        if ((y < low && z < low) || (y > high && z > high)) {
            penDown = false;
            return;
        }
        const point = (x: number, value: number) => {
            if (inside(value)) return X(x) + " " + Y(value);
            const edge = value < low ? low : high;
            return X(a + (b - a) * ((edge - y) / (z - y))) + " " + Y(edge);
        };
        if (!penDown) d += "M" + point(a, y);
        d += "L" + point(b, z);
        penDown = inside(z);
    };
    let a = start;
    let y = f(a);
    for (let i = 1; i <= 64; i++) {
        const b = i === 64 ? end : start + ((end - start) * i) / 64;
        const z = f(b);
        interval(a, y, b, z, 0);
        a = b;
        y = z;
    }
    return d;
}
