---
title: "Live labels on the shared canvas"
type: record
area: verification
date: 2026-12-29
---

# Live labels on the shared canvas

Run `node apps/api/test/browser.mjs` from the repository root after installing the
workspace dependencies. The script opens three Chrome pages on the OSI Model. Two
editors use [Canvas](../guide/studio/work-with-a-team.md#add-boxes-and-edit-labels-together)
and a viewer reads the published revision.

An editor starts a box with the caption “Client & server”. The other editor sees
the words in a dashed outline before either XML document changes. Applying the box
escapes the ampersand in XML. Undo removes the box and its reveal and restores the
exact previous source. Redo restores the box. Changing the label to “Gateway” updates
both editors. Publishing sends “Gateway” to the viewer and leaves an editor's field
containing “Work in progress” open. That editor applies the text to the next draft.

A separate Chrome run checked simultaneous additions, a double-click on an existing
label, two edits of the same words, cancellation and the layout at a width of 390 pixels.
Both additions survived. The second edit of the same label kept its local input and
left the first editor's change in the shared draft.

Run `node --test apps/api/test/workspace.test.mjs` to check permissions, stale edits,
annotation removal and literal text containing XML punctuation and an emoji.
