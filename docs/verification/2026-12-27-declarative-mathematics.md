---
title: "The derivative story and gallery share one checked mathematics timeline"
type: record
area: verification
date: 2026-12-27
summary: "The official mathematics components compile a polynomial study, reject a false formula, match the gallery forward and backward, and render their terms and controls in Chrome."
---

# The derivative story and gallery share one checked mathematics timeline

## Question

Whether Essence of Derivatives is now authored with the official mathematics vocabulary,
whether the compiler checks rather than trusts its formulas, and whether its story, gallery
and browser output stay the same under seeking and recording.

## Specimens

The document was `examples/golden/essence-of-derivatives/document.lcl.xml`, with four scenes,
signals `h` and `step`, and the five components of `lonely-chart/math`. Fixture 154 changed
the correct rise `h + h^2/2` to `h + h^2/3`. The gallery entry held the typed study expected
from the compiler and recorded it with `constructMathStudy`; direct story playback called
the same pure `mathMarks` function.

## Checks

* Native validation compiled the golden document with no problems. The fixture suite gave
  fixture 154 `LCL-R097` and no plan.
* The runtime tests read the expression trees and coefficients, checked slopes 2, 1.5 and
  the limiting slope 1, sought away and back, and sent malformed untrusted studies past the
  degree, axis and term-count limits.
* The gallery test required the typed gallery study to equal the compiler's `math` object.
  At every start and middle of every recorded step and at the end, it compared all marks,
  sorted only by their stable key, with direct `mathMarks`. The generic gallery tests then
  sought the same times forward and backward and recorded every gallery entry a second time.
  The independent `math-parity.test.ts` also compared the real four-scene plan with the
  parameterized recording, checked its Chromium and Node frame digests, and kept the former
  derivative gallery calculation as a separate numerical oracle.
* The browser test opened the generated offline Essence file in Google Chrome. It observed
  `(1+h)^2/2` in the first formula, `h/2` and the condition `h ≠ 0` after cancellation, moved
  **Horizontal step h** to zero, and observed `Tangent at x = 1` and `1.000`. Chrome reported
  no console error or warning. Fourteen browser tests passed.
* `pnpm studio` and `pnpm offline` regenerated the embedded WebAssembly studio and offline
  player. `studio:check`, `offline:check`, contract generation checks and TypeScript
  typechecking accepted the generated exports.

## Limits exercised

| Boundary | Compiler | Runtime receiving a plan directly |
|---|---|---|
| Polynomial | finite coefficients, degree at most 8, magnitude at most 1 billion | same |
| Formula stages | 1 to 8, consecutive from zero | same |
| Terms | 1 to 24, one distinct nonempty identifier per occurrence | same |
| Geometry | ordered finite axis and domain intervals, secant point inside the domain, size 100 to 1,920 | same |
| Readout | 0 to 6 decimal places | same |
| Identity | exact equality is `verified` or `conditional`; roundoff-only agreement is `numerical`; `unverified` is refused | carried as compiler-produced status; never recomputed from display text |

The last row is intentionally asymmetric: an untrusted plan cannot make the runtime execute
formula text, and its status changes no geometry. The compiler proves an exact authored
identity, distinguishes a numerical comparison from that proof, and refuses an unverified
one; the runtime only bounds and draws the typed result.

## Result

The golden story no longer depends on the bespoke quadratic element or a hand-built gallery
animation. Its axes, polynomial, secant, readout and identified formula terms are typed plan
data. The same parameterized frame function produces authored playback and the gallery, and
forward, backward and freshly recorded timelines agree at the sampled frames. The real
browser draws the formulas and zero-run limit without an error.

## Integrated measurements

On 2026-12-27 on an Apple M3 Max running macOS, Node.js 26.13.1 recorded the seven
steps of the 18-second study. The first five runs warmed the runtime. Of 31 timed calls to
`record` with `constructMathStudy` and the compiled study, the median took 7.307 ms and
the 30th in ascending order took 8.241 ms. The same sampling of `frameAt(13000)` on the
recording gave 0.848 and 0.940 ms. Other builds were running. These numbers exclude DOM
layout, painting and the time to compile a document.

The integrated template took 685,028 bytes. The editable HTML of Essence of Derivatives
took 2,959,226 bytes including its source and WebAssembly compiler. Build it with
`lonely-chart build --html examples/golden/essence-of-derivatives/document.lcl.xml`.

The tests in `packages/player/test/math-parity.test.ts` check the actual storyboard path,
including waits, against the recording in both directions. They also compare the normalized
run and rise and displayed slope with the independent original gallery implementation
at 17 instants, accounting for the different easing and coordinates. The two layouts differ.
At seven samples, including a backwards seek, the serialized marks from the compiled
story have matching digests in Node and Chrome.
