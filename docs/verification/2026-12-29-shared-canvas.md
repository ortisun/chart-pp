---
title: "Three accounts on one shared canvas"
type: record
area: verification
date: 2026-12-29
---

# Three accounts on one shared canvas

Run `node apps/api/test/browser.mjs` after installing the workspace dependencies.
The script uses three Chrome pages on a loopback service. The owner and an editor open
the first OSI scene in [Canvas](../guide/studio/work-with-a-team.md#arrange-a-scene-together).
The viewer reads the published story.

The owner drags Transport. The editor sees it move before release and still reads the
original XML. Releasing changes the draft. Undo restores the original XML and redo
repeats the move. After the second editor moves the same object, the owner's undo
reports a conflict and both editors retain the second position. The viewer sees the
new source only after publication.

The first implementation of undo could concatenate two coordinate values. The test
now checks the complete XML. Canvas undo applies an inverse property edit after checking
the current target. It has a separate history from typing.

A second local run exercised a resize, rotation, zoom, Escape and simultaneous drops.
Two different objects both moved. Two drops on the same position produced one accepted
change and one conflict. In Two hosts, Tab and Shift+Right moved all seven sender layers by ten units.
Undo restored their original XML. In Down the sender, moving the message changed the
animation destination. The drawing recovered after a temporary XML error was undone.
The checks used separate browser contexts on one computer.
They did not measure latency over a wide area network.

Run `node --test apps/api/test/workspace.test.mjs` to repeat the API checks. They passed
with SQLite and with `LC_TEST_DATABASE_URL` pointing to an empty PostgreSQL database.
The cases cover permissions, gesture visibility, stale versions, the exact XML after
a move and resize, and publication.
