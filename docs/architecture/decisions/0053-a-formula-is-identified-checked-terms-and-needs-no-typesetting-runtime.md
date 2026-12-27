---
title: "0053: A formula is identified checked terms and needs no typesetting runtime"
type: decision
area: architecture
number: 53
status: proposed
date: 2026-12-27
---

# 0053: A formula is identified checked terms and needs no typesetting runtime

Status: proposed on 2026-12-27 by an agent implementing the mathematics milestone, for the
owner to accept or refuse. It narrows one consequence of
[decision record 15](0015-a-timeline-enters-a-document-as-lcl-and-runs-no-code.md), which
expected every formula to travel as TeX with a MathJax version. It changes none of that
record's trust boundary: a timeline remains data compiled from LCL and runs no document
code.

**Context.** The first declarative mathematics story needs named occurrences that survive
from one formula to the next, a compiler check that the displayed identity is true, a frame
that can be sought synchronously, and byte-for-byte parity with the gallery. The engine's
existing `Tex` object typesets TeX while a timeline is recorded, through an asynchronous
MathJax renderer. The plan player computes a frame synchronously from the plan, signals and
time, including after a slider changes a signal; it cannot wait for a typesetter while
seeking one frame.

**Problem.** Whether the stored contract of the first formula is opaque TeX rendered by a
second runtime, or the identified terms that the compiler already needs to prove and the
animation already needs to match. The first commits the plan to MathJax and its output
before a story needs typesetting beyond the product's text renderer. The second can later
gain a typeset representation without changing term identity or mathematical proof.

**Decision.** A formula of `lonely-chart/math` is an ordered list of plain-text term
occurrences. Each occurrence has an author-written stable identifier and text. Joined in
order, those terms are an expression in the bounded expression language. The compiler
parses it, expands it into polynomial coefficients and compares every coefficient with the
rise, or with the slope under an explicit condition. Exact equality becomes `verified` or
`conditional`; equality only within a scale-aware floating-point roundoff bound becomes
`numerical`; anything else becomes `unverified` and is refused. The runtime draws the terms with the deterministic text
renderer and moves equal identifiers between stages. The plan stores the expression tree
and terms, not TeX, a MathJax version or typesetter output.

**Alternatives.**

* **TeX plus a MathJax version, as record 15 anticipated.** Not taken for the first
  vocabulary: TeX gives no occurrence identity or mathematical meaning, so a document
  would also need terms and a checked expression; asynchronous typesetting cannot be part
  of the synchronous frame function; and the offline player would carry MathJax for three
  short polynomial lines already drawn by its text renderer.
* **TeX rendered once by the compiler.** Refused: the Rust compiler carries no JavaScript
  engine, the browser compiler would need a different path, and generated outlines would
  make the plan much larger while hiding readable formula text from the outline.
* **Trust the displayed terms and mark their status verified.** Refused: an author could
  teach a false equality. Status is compiler output, never author assertion.
* **Do not display formulas until a typesetter is synchronous.** Refused: identified terms
  and their cancellation are the explanatory center of the golden derivative story.

**Consequences.**

* A formula is deliberately limited to the bounded expression vocabulary and deterministic
  text metrics. Fractions, radicals and matrices that need mathematical layout require a
  later, additive representation and a story that proves its need.
* A term identifier is part of the stored contract. Reusing it morphs the occurrence;
  changing it fades one occurrence and introduces another.
* The compiler and runtime enforce the same counts: one to eight formulas, one to 24 terms
  each, degree at most eight and bounded finite coefficients. A plan received without the
  compiler is still refused past those limits.
* Essence of Derivatives records through the same parameterized frame function as direct
  story playback. Its frames are compared forward, backward and after a second recording,
  without a typesetting cache becoming hidden state.
