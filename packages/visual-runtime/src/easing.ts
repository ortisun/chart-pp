import type { Easing } from "@chart-pp/contracts";

/** The control points of the CSS easing curves, `cubic-bezier(x1, y1, x2, y2)`. */
const CURVES: Record<"ease-in" | "ease-out" | "ease-in-out", readonly [number, number, number, number]> = {
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};

/** The progress of an easing at a linear progress from 0 to 1, as CSS computes it. */
export function ease(easing: Easing, progress: number): number {
  const t = clamp01(progress);
  if (easing === "linear" || t === 0 || t === 1) {
    return t;
  }
  switch (easing) {
    case "sine-in": return 1 - Math.cos(t * Math.PI / 2);
    case "sine-out": return Math.sin(t * Math.PI / 2);
    case "sine-in-out": return (1 - Math.cos(t * Math.PI)) / 2;
    case "cubic-in": return t ** 3;
    case "cubic-out": return 1 - (1 - t) ** 3;
    case "cubic-in-out": return t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3;
    case "quint-in": return t ** 5;
    case "quint-out": return 1 - (1 - t) ** 5;
    case "quint-in-out": return t < 0.5 ? 16 * t ** 5 : 1 - 16 * (1 - t) ** 5;
  }
  const [x1, y1, x2, y2] = CURVES[easing];
  return bezier(y1, y2, solveX(x1, x2, t));
}

/** One coordinate of a cubic Bézier curve from 0 to 1 at the parameter `s`. */
function bezier(p1: number, p2: number, s: number): number {
  const u = 1 - s;
  return 3 * u * u * s * p1 + 3 * u * s * s * p2 + s * s * s;
}

/** The parameter at which the curve reaches `x`, by bisection: exact to 1e-12 in 40 steps. */
function solveX(x1: number, x2: number, x: number): number {
  let low = 0;
  let high = 1;
  for (let step = 0; step < 40; step += 1) {
    const middle = (low + high) / 2;
    if (bezier(x1, x2, middle) < x) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return (low + high) / 2;
}

/** The value, held between 0 and 1: `clamp01(1.4)` is `1`. */
export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/** The value at `progress` between `from` and `to`: `lerp(100, 200, 0.25)` is `125`. */
export function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}
