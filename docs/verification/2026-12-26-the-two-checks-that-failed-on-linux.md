---
title: "The two checks that failed on Linux"
type: record
area: verification
date: 2026-12-26
---

# The two checks that failed on Linux

**Date:** 2026-12-26.

**What was run:** the two tests that the continuous integration of GitHub failed on `develop`
on 2026-12-24 (run 51620735831, on its Ubuntu runner), each read in its log, made to fail on
the branch `feature/linux-tests`, corrected, and run again:
`cargo test -p lcl --test expressions` and the frame of 320 by 260 pixels of
`packages/player/test/browser.test.ts`.

**On what:** macOS 26 on an Apple M3 Max with Google Chrome without a window, and Linux on
arm64 in a container of Docker with Rust 1.98.0, for the test of the compiler only.

**The result: the two failures came from what a machine gives and not from the code that was
tested. The tangent of 1 has another last digit on Linux, and the font of Linux draws the
names of the controls wider, so the row of the smallest frame was 9 pixels wider than the
frame. The test of the compiler now takes two numbers that agree in 12 digits as the same,
and the controls of a frame narrower than 400 pixels go to a second row when one does not
hold them.**

**What it does not cover:** the test of the browser was not run on Linux, where no Chrome was
at hand: the wider font was imitated on macOS with letters 1.5 pixels wider. The workflow of
GitHub was not run again. Firefox and Safari were not run.

## The figures

| What | macOS | Linux |
|---|---|---|
| `tan(1)`, as `lcl::expression::evaluate` gives it | 1.557407724654902 | 1.5574077246549023 |
| Where **Present** ends in a frame of 320 pixels, before | inside the frame | 329.015625 |
| The same with letters 1.5 pixels wider, before | 349.5625 | not run |
| The same with letters 1.5 pixels wider, after | inside the frame, on a second row | not run |

The other 36 cases of `packages/visual-runtime/test/expressions.json` are the same on both
machines, byte for byte.

## How it was done

The cases of the compiler were written on Linux with
`LCL_WRITE_CASES=1 cargo test -p lcl --test expressions` and compared with the file of the
repository, which was written on macOS: one line differed. Rust asks the library of the
machine for the tangent, and the two libraries round its last digit differently. The player
asks the browser, which has a third. The test of the player already took two numbers that
agree in 12 digits as the same, for that reason, and the test of the compiler compared the
bytes of the file.

The row of controls of an embedded player did not wrap, and its buttons do not shrink. On
macOS the names fit in 320 pixels; on the runner the last button ended at 329. A case of the
test gives each control letters 1.5 pixels wider, which made it fail on macOS in the same
place, at 349.5625.

## What it found

*   The compiler evaluates an expression only for that test and for whoever calls
    `lcl::expression::evaluate`. A plan holds the expression and not its value, so no plan
    holds a number that an expression gave on the machine that compiled it. The compiler
    also asks the library of the machine for sines and tangents when it turns the arcs of a
    drawing into curves (`crates/lcl/src/assets.rs`); the tests that compare plans passed on
    the runner, and whether a drawing can differ in a last digit was not looked into.
*   A frame narrower than 400 pixels is the only one where the row has no room to spare. With
    the letters of macOS the row is the same as before the change.

## What follows

*   The test of the compiler compares each case of the file with what the compiler gives: the
    expression, the signals and the tree as they are, and the value within 12 digits.
*   In a frame narrower than 400 pixels the controls that one row does not hold go to a
    second row. The stage keeps at least three fifths of the height in a frame of 320 by 260.
*   The showroom shows it: the tile A story inside another page has a row of 320 pixels with
    wider letters.
*   The browser test still has to pass on the runner of GitHub, which this note did not run.
