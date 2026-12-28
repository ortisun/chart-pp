---
title: "0054: Budget polynomial work and store sparse powers"
type: decision
area: architecture
number: 54
status: proposed
date: 2026-12-27
---

# 0054: Budget polynomial work and store sparse powers

Status: proposed on 2026-12-27 for the owner to review. This changes the degree
restriction in [proposal 53](0053-a-formula-is-identified-checked-terms-and-needs-no-typesetting-runtime.md).

**Context.** Fixture 155 uses two terms, x and its 64th power. Both terms have small
coefficients. A fixed limit of eight on the degree rejects the curve and its proof.

**Problem.** A short power can be cheap to draw or expensive to expand. An exponent
must never directly determine the size of an allocation in the compiler or the player.

**Decision.** Keep the existing dense array for small or dense polynomials. For a sparse
curve, write an empty array there and carry ordered pairs of power and coefficient in
the optional plan field `sparse`. A reader that requires a nonempty dense array refuses
this form. Use the shared safe integer range for powers. Charge the compiler for nonzero
terms and coefficient products. The player independently checks array sizes, power order,
finite coefficients and the numerical range of the curve.

**Alternatives.** A larger degree cap postpones the same refusal. An array with one
slot per power makes a two-term curve consume space proportional to its degree. Sampling
the formulas at a few points misses wrong coefficients.

**Consequences.** Existing documents and dense plans keep their spelling. The compiler
and player can process a large exponent without iterating through every smaller exponent.
A dense expansion can still exceed the work budget. The formula status continues to
distinguish equal coefficients from a numerical match.
