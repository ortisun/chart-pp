import type { Math as MathStudy } from "@lonely-chart/contracts";
import { constructMathStudy } from "@lonely-chart/visual-runtime";

import type { GalleryEntry } from "./entry.ts";

/** An independent numerical oracle for the authored polynomial at x = 1. */
export const derivativeOracle = (h: number): number => (h === 0 ? 1 : (0.5 * (1 + h) ** 2 - 0.5) / h);

/**
 * The gallery form of the declarative example. Keeping this typed value beside the entry
 * makes drift from the compiler's plan visible to the parity test instead of hiding it in
 * another hand-built animation.
 */
export const derivativeStudy: MathStudy = {
  axes: { id: "axes", at: [100, 110], size: [1040, 790], x: [-1, 4, 1], y: [-1, 6, 1] },
  function: {
    id: "parabola",
    on: "axes",
    variable: "x",
    value: {
      expression: "=x ^ 2 / 2",
      tree: {
        op: "/",
        args: [
          { op: "^", args: [{ signal: "x" }, { number: 2 }] },
          { number: 2 },
        ],
      },
    },
    coefficients: [0, 0, 0.5],
    domain: [-1, 3.4],
    label: "f(x) = x² / 2",
  },
  secant: { id: "secant-line", on: "axes", curve: "parabola", at: 1, run: "h", stage: "step" },
  number: { id: "slope", source: "secant-line", prefix: "Secant slope", decimals: 3 },
  formulas: [
    {
      id: "rise",
      stage: 0,
      checker: "polynomial-coefficients",
      equivalentTo: "rise",
      value: {
        expression: "=(1+h)^2/2 - 1/2",
        tree: {
          op: "-",
          args: [
            { op: "/", args: [{ op: "^", args: [{ op: "+", args: [{ number: 1 }, { signal: "h" }] }, { number: 2 }] }, { number: 2 }] },
            { op: "/", args: [{ number: 1 }, { number: 2 }] },
          ],
        },
      },
      status: "verified",
      condition: null,
      terms: [
        { id: "after", text: "(1+h)^2/2" },
        { id: "minus", text: "-" },
        { id: "before", text: "1/2" },
      ],
    },
    {
      id: "expanded",
      stage: 1,
      checker: "polynomial-coefficients",
      equivalentTo: "rise",
      value: { expression: "=h + h^2/2", tree: { op: "+", args: [{ signal: "h" }, { op: "/", args: [{ op: "^", args: [{ signal: "h" }, { number: 2 }] }, { number: 2 }] }] } },
      status: "verified",
      condition: null,
      terms: [
        { id: "linear", text: "h" },
        { id: "plus", text: "+" },
        { id: "remainder", text: "h^2/2" },
      ],
    },
    {
      id: "quotient",
      stage: 2,
      checker: "polynomial-coefficients",
      equivalentTo: "slope",
      value: { expression: "=1 + h/2", tree: { op: "+", args: [{ number: 1 }, { op: "/", args: [{ signal: "h" }, { number: 2 }] }] } },
      status: "conditional",
      condition: "h ≠ 0",
      terms: [
        { id: "linear", text: "1" },
        { id: "plus", text: "+" },
        { id: "remainder", text: "h/2" },
      ],
    },
  ],
};

export const derivative: GalleryEntry = {
  id: "derivative",
  title: "A secant becomes a tangent",
  description:
    "One declarative polynomial shown as axes, a function, a secant, a checked sequence of formulas and a live number. The same four-scene plan drives this gallery recording and the authored story.",
  construct(stage) {
    constructMathStudy(stage, derivativeStudy);
  },
};
