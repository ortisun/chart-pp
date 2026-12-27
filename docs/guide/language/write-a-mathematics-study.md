---
title: "Write a mathematics study"
type: guide
area: language
date: 2026-12-27
summary: "Import the official mathematics library, plot a bounded polynomial, identify formula terms, animate a secant and let the compiler check every formula stage."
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
actions; the player also offers them as the study controls.

## Place the study

Each appearance names its entity. The function's `curve` is a polynomial expression in the
one name given by `variable`; its degree is at most eight. The domain must stay inside the
x range and the secant's `at-x` must stay inside the domain.

```xml
<canvas id="chart" size="1920, 1080">
  <appearances>
    <appearance entity="axes" x-range="-1 4 1" y-range="-1 6 1"
                at="100, 110" size="1040, 790"/>
    <appearance entity="parabola" on="axes" variable="x"
                curve="=x ^ 2 / 2" domain="-1, 3.4" label="f(x) = x² / 2"/>
    <appearance entity="secant-line" on="axes" curve-ref="parabola"
                at-x="1" run="h" stage="step"/>
    <appearance entity="slope" source="secant-line"
                prefix="Secant slope" decimals="3"/>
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
lonely-chart validate examples/golden/essence-of-derivatives/document.lcl.xml
lonely-chart build --html examples/golden/essence-of-derivatives/document.lcl.xml
```

Open the HTML file and move **Horizontal step h**. The same plan produces the same marks
when played forward, backward or sought directly.

## Limits

The compiler and runtime both enforce degree 8, at most 256 tick intervals on either axis,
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
| 2026-12-27 | First written with the bounded polynomial vocabulary, identified formula terms, compiler statuses and runtime limits. |
