---
title: "Write a mathematics study"
type: guide
area: language
date: 2026-12-27
summary: "Import the official mathematics library, plot a polynomial with high powers, identify formula terms, animate a secant and let the compiler check every formula stage."
---

# Write a mathematics study

Use the official `lonely-chart/math` library when a canvas needs coordinate axes, a
polynomial function, a secant that approaches its tangent, a number that follows its slope
and formulas whose terms move between stages. The document contains data and expressions,
not JavaScript.

## Import and declare the objects

Import version 0.1.0 and give one entity to each required component. A study has one axes,
one function, one secant, one number and from one to eight formulas.

```xml
<imports>
  <import library="lonely-chart/math" version="0.1.0"/>
</imports>
<model>
  <entities>
    <entity id="axes" component="math.axes"/>
    <entity id="parabola" component="math.function"/>
    <entity id="secant-line" component="math.secant"/>
    <entity id="slope" component="math.number"/>
    <entity id="rise" component="math.formula"/>
    <entity id="expanded" component="math.formula"/>
    <entity id="quotient" component="math.formula"/>
  </entities>
  <signals>
    <signal id="h" initial="2" range="0, 2"/>
    <signal id="step" initial="0" range="0, 2"/>
  </signals>
</model>
```

`h` and `step` must be different input signals. Scenes animate them with ordinary `set`
actions. The player lets the reader move the run directly. A rename of the run updates
its uses in the formula terms and condition. The variable declared by the curve is local
and keeps its name.

## Place the study

Each appearance names its entity. The function's `curve` is a polynomial expression in the
one name given by `variable`. Use whole, nonnegative powers. The domain must stay inside the
x range and the secant's `at-x` must stay inside the domain.

```xml
<canvas id="chart" size="1920, 1080">
  <appearances>
    <appearance entity="axes" x-range="-1 4 1" y-range="-1 6 1"
                at="160, 280" size="930, 620"/>
    <appearance entity="parabola" on="axes" variable="x"
                curve="=x ^ 2 / 2" domain="-1, 3.4" label="f(x) = x² / 2"/>
    <appearance entity="secant-line" on="axes" curve-ref="parabola"
                at-x="1" run="h" stage="step"/>
    <appearance entity="slope" source="secant-line"
                prefix="Slope" decimals="3"/>
    <appearance entity="rise" formula-stage="0"
                checker="polynomial-coefficients" equivalent-to="rise"
                terms="(1+h)^2/2 - 1/2" term-ids="after minus before"/>
    <appearance entity="expanded" formula-stage="1"
                checker="polynomial-coefficients" equivalent-to="rise"
                terms="h + h^2/2" term-ids="linear plus remainder"/>
    <appearance entity="quotient" formula-stage="2"
                checker="polynomial-coefficients" equivalent-to="slope"
                condition="h ≠ 0" terms="1 + h/2"
                term-ids="linear plus remainder"/>
  </appearances>
</canvas>
```

The words in `terms` are both the displayed pieces and one expression when joined. Give
each occurrence a `term-ids` entry in the same position. Reusing an identifier, such as
`linear`, lets that term move to its next position instead of fading out and back in.

The compiler expands the curve and every formula into polynomial coefficients. A stage
whose `equivalent-to` is `rise` must equal `f(at-x + h) - f(at-x)`. A stage equivalent to
`slope` must equal that rise divided by `h` and must state a nonempty `condition`. A false
identity is error `LCL-R097`; the status in the plan is produced by this check, not copied
from the document. Exact coefficient equality is `verified`, or `conditional` for a slope.
A difference no larger than 64 floating-point epsilons at the coefficient's scale is
`numerical`, not claimed as an exact proof. Anything farther apart is `unverified` and the
compiler refuses the study.

## Animate and check it

Four ordinary scenes can reveal the derivation by setting `step` to 1 and 2, then moving
`h` to zero. At zero the quotient stays undefined while the drawn line and number use the
polynomial's derivative, so seeking to zero is finite and deterministic.

```sh
chart-pp validate examples/golden/essence-of-derivatives/document.lcl.xml
chart-pp build --html examples/golden/essence-of-derivatives/document.lcl.xml
```

Open the HTML file and move **Horizontal step h**. The same plan produces the same marks
when played forward, backward or sought directly.

Watch the orange point approach the blue one in **The tangent at one**. The slope falls from 2 to 1.

![The secant through two points on a parabola approaches the tangent at x = 1 as h decreases from 2 to 0.](../../assets/tour/slope.png)

[Download GIF](../../assets/tour/slope.gif)

## Plot a high power

Open the study in [fixture 155](https://github.com/ortisun/chart-pp/tree/develop/tests/fixtures/valid/155-high-powers).
It uses `curve="=x + x ^ 64"` on `[-1, 1]`, with `at-x="0"` and a run from 0 to 1.
The rise is `h + h^64`. The conditional slope is `1 + h^63` for nonzero h.

```sh
chart-pp validate tests/fixtures/valid/155-high-powers
chart-pp build --html tests/fixtures/valid/155-high-powers
```

Validation prints `Checked 1 file: no problems.` Open `document.html` and move
**Horizontal step h** from 1 to 0.9 to 0. The readout moves from 2.000 to 1.001 to
1.000. At zero the line is the tangent. Its slope comes from the linear term.
The [verification note](../../verification/2026-12-27-high-powers.md) compares it
with a millionth power.

## Limits

The compiler budgets work by term count and multiplication. A power must be an integer from 0 to
9,007,199,254,740,991 so the compiler and the browser agree on it. A polynomial can
have up to 1,024 nonzero terms during expansion. The curve and all formula checks on one
canvas share 1,048,576 coefficient products. A monomial such as `x^1000000` at zero fits
on the domain `[-1, 1]`. Expanding `(1+x)^1000000` exceeds the budget.

If `LCL-R097` appears, check the identities and ranges. Simplify a dense expansion or
narrow the domain if the function or its slope would overflow. At a nonzero point, a
conditional slope can keep the rise in parentheses divided by the run. This lets the
compiler check the numerator without spelling out a long sum.

The compiler and runtime both enforce at most 256 tick intervals on either axis,
one to eight formula stages, one to 24
identified terms per formula, decimal precision from 0 to 6, finite coefficients of
absolute value at most one billion, valid axis intervals and a drawing size from 100 to
1,920 scene units on each side. These checks also protect the player from an untrusted plan
that did not pass through the compiler.

## Related pages

* [The plan](../../reference/plan.md#studies-on-a-canvas) lists the lowered fields.
* [Play a story](../player/play-a-story.md#explore-the-two-studies) uses the controls.
* [Design 9](../../architecture/designs/09-timelines-in-a-document.md) records why a
  timeline is declarative LCL rather than code in a document.

## History

| Date | What changed |
|---|---|
| 2026-12-28 | Illustrate the secant approaching the tangent with a recording of the player. |
| 2026-12-27 | Show how to plot and check high powers with fixture 155. |
| 2026-12-27 | First written with the bounded polynomial vocabulary, identified formula terms, compiler statuses and runtime limits. |
