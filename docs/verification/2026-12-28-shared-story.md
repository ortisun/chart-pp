---
title: "Two editors and a reader open the same story"
type: record
area: verification
date: 2026-12-28
---

# Two editors and a reader open the same story

The [team workspace](../guide/studio/work-with-a-team.md) opens a shared draft from a
story link. The test uses separate accounts so each permission check runs on the server.

## Repeat the checks

With the locked dependencies installed and Chrome available, run
`node apps/api/test/browser.mjs`. The script starts a loopback server with an empty
SQLite database and loads the OSI Model. The owner presents a scene. A viewer follows
and comments. A second editor opens the owner's story address.

The owner sees the second editor's pointer in Source. Both accounts append an XML
comment at the same place. The two editors receive identical text containing both
changes. The viewer still reads the original XML. Undo in the second editor removes
only that editor's comment. When the owner saves, the viewer receives the original
document with the owner's comment appended.

A separate Chrome run with three accounts also checked the named pointer over the
drawing, simultaneous edits at opposite ends of the XML and the draft preview.
At 390 pixels wide the document had no horizontal overflow.

## Storage and limits

Run `node --test apps/api/test/workspace.test.mjs` to exercise draft recovery after
reopening SQLite, replay of an update, version checks and a revoked editor. The team
service tests also passed with a disposable PostgreSQL database. The checks used one
service process. They do not measure performance on a remote network or sharing
positions between multiple server processes.
