---
title: "0051: Share stories as revisions"
type: decision
area: architecture
number: 51
status: proposed
date: 2026-12-27
---

# 0051: Share stories as revisions

Status: proposed on 2026-12-27 for [teams](../../project/roadmap.md#phase-4-teams).

**Context.** Authors already have standalone stories and a compiler that runs in the browser.
A team needs a common place to discuss one scene and follow the presenter.

**Problem.** A stale browser can overwrite another person's changes. A server that opens
paths supplied in a story could also expose another team's files.

**Decision.** Keep the team service optional. Save immutable revisions with a check on the
base revision in the same transaction. Verify membership before returning private data.
Compile standalone XML in a worker with the installed WebAssembly compiler. Use the
same origin for the page and API. Accept an individual key or an identity asserted by a
trusted sign-in proxy. Store durable records in SQLite or PostgreSQL and expire presence.

**Alternatives.** A shared folder lacks per-workspace roles. Concurrent character editing
would require merge rules for both the document and its selected scene. Here a conflict
leaves the second author's draft available for comparison.

**Consequences.** An operator must protect the database and authenticate the proxy.
Presence and scene changes arrive on the next poll. A registry entry is data, never code
installed by the service. The offline player requires no team account.
See [Run a team server](../../operations/run-a-team-server.md).
