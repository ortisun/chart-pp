---
title: "High powers in the compiler and the offline player"
type: record
area: verification
date: 2026-12-27
summary: "A 64th power and a millionth power keep two coefficients, survive bundling and give the expected secant and tangent slopes in Chrome."
---

# High powers in the compiler and the offline player

## Question

Can a study use a very high power, check every displayed identity and seek through its
scenes without reserving one coefficient per possible power?

## Specimens

Fixture 155 uses `x + x^64` at zero on the interval from minus one to one. A second
copy used the millionth power. Its rise used the same exponent and its slope used
999,999. The [guide](../guide/language/write-a-mathematics-study.md#plot-a-high-power)
shows how to open the first example.

## Checks

* The native compiler accepted degrees 9, 12, 64, 1,024 and 1,000,000. Changing the
  constant in the slope from one to two caused each document to fail. Another test
  used the millionth power at minus one and changed the numerator of the conditional
  quotient to check the refusal.
* Both XML documents validated against the schema. Building the two bundles again
  gave byte-for-byte identical plans to building the original documents. Both curves
  had two nonzero power and coefficient pairs.
* In Chrome on macOS, each offline file opened locally. Moving the run to 1, 0.9, 0
  and 1 gave the following readings. Visiting the four scenes in each direction
  gave matching readings at their starts. Chrome reported no uncaught exception.
* The rename test changed the run in the terms and condition while leaving a function
  variable of the same name alone. Reversing the edit restored the original XML.

| Degree | At 1 | At 0.9 | At 0 | Back at 1 |
|---|---|---|---|---|
| 64 | 2.000 | 1.001 | 1.000 | 2.000 |
| 1,000,000 | 2.000 | 1.000 | 1.000 | 2.000 |

## Limits

A reading rounds to three places in these examples. The run at zero gives the tangent
slope while the original quotient remains undefined. The checks cover polynomials in
one variable. The compiler refuses an expansion that exceeds the work budget or the
numerical range described in [the plan](../reference/plan.md#studies-on-a-canvas).
