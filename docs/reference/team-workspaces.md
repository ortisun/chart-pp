---
title: "Team workspaces"
type: reference
area: reference
date: 2026-12-27
summary: "The roles, stored records, API operations, limits, and errors of shared team workspaces."
---

# Team workspaces

Team workspaces keep stories, reviews, live presence, repository references, reusable
libraries, and observed traces together. This reference lists the complete storage and
business contract. The HTTP server authenticates a request and compiles a story; the
workspace module applies permissions and stores the result.

## Roles

| Role | Read stories | Comment | Edit stories | Present | Manage members |
|---|---:|---:|---:|---:|---:|
| `viewer` | Yes | Yes | No | No | No |
| `editor` | Yes | Yes | Yes | Yes | No |
| `owner` | Yes | Yes | Yes | Yes | Yes |

A person outside a private workspace receives `404` instead of confirmation that the
workspace or story exists. An owner cannot remove or demote the last owner.

## Sessions and workspaces

| Method and path | Input | Result | Limits |
|---|---|---|---|
| `GET /api/session` | None | The user and their workspace identifiers, names, and roles | User identities are 1 to 128 ASCII letters, digits, or `@_.+-` characters |
| `POST /api/workspaces` | `{ "name": "Network" }` | `{ "id": "..." }` and an owner membership | A name is 1 to 128 characters |
| `GET /api/workspaces/:id` | None | The current members, story summaries, comments, presence, repositories, libraries, traces, and audit | Presence expires after 30 seconds and owner audit is limited to the latest 100 entries |
| `POST /api/workspaces/:id/members` | `{ "user": "bob", "role": "viewer" }` | `{ "ok": true }` | Role is `owner`, `editor`, `viewer`, or `remove`; owner only |

The workspace response never includes story source. Read source through the story operation,
which applies membership and revision checks.

## Stories

| Method and path | Input | Result | Limits |
|---|---|---|---|
| `POST /api/workspaces/:id/stories` | A title and XML `source` | Revision 1 with compiled scene summaries | Source is at most 1 MiB and cannot contain a document type or entity declaration |
| `GET /api/workspaces/:id/stories/:story` | Optional `revision` query | One immutable source revision and the complete revision history | Revision is a positive integer |
| `POST /api/workspaces/:id/stories/:story` | A title, XML `source`, and current `revision` | The next immutable revision | A stale revision returns `409` |
| `GET /api/workspaces/:id/stories/:story/html` | Optional `scene` query | Compiled HTML and the validated start scene | An unknown scene returns `404` |

The store never overwrites a story revision. SQLite serializes mutations with an immediate
transaction. PostgreSQL serializes workspace mutations with a row lock, so two writers that
submit the same revision cannot both commit.

## Review and presence

| Method and path | Input | Result | Limits |
|---|---|---|---|
| `POST /api/workspaces/:id/comments` | Story, scene, and `text` | The comment identifier | Text is 1 to 4,096 characters and the scene must belong to the latest story revision |
| `POST /api/workspaces/:id/comments/:comment` | `{ "resolved": true }` | `{ "ok": true }` | Editors and owners resolve comments |
| `POST /api/workspaces/:id/presence` | Story, scene, and `presenting` | `{ "ok": true }` | Story and scene are both strings or both `null`; viewers cannot present |

Clients refresh presence about every 10 seconds. The service omits an entry 30 seconds after
its last refresh. Leaving clears presence. Starting to present hands control to the last presenter.

## Repositories and libraries

| Method and path | Input | Result | Limits |
|---|---|---|---|
| `POST /api/workspaces/:id/repositories` | Name, HTTPS `url`, and Git `revision` | `{ "ok": true }` | Revision is exactly 40 hexadecimal characters |
| `POST /api/workspaces/:id/libraries` | Name, semantic `version`, visibility, and JSON `content` | `{ "ok": true }` | Content is a JSON object of at most 1 MiB; a name and version can be published once |
| `GET /api/workspaces/:id/libraries/:name/:version` | None | `{ "content": "..." }` | Private versions require membership; `community` versions are visible across workspaces to signed-in members of this installation |

Library content remains the exact JSON text that its publisher supplied. Publishing the same
name and version again returns `409` instead of replacing it.

## Observed traces

`POST /api/workspaces/:id/traces` accepts OpenTelemetry Protocol JSON `resourceSpans`. A
payload contains at most 1,000 spans. Trace identifiers contain 32 hexadecimal characters,
span identifiers contain 16, and start and end times are unsigned nanoseconds with the end
not before the start.

The workspace response groups spans by trace. `start` and `duration` are milliseconds, with
`start` relative to the first stored span of the trace. Repeating a trace and span identifier
does not create another span. A span is `partial` when it names a parent absent from the
stored trace and `failed` when its OpenTelemetry status code is `2`.

## Errors

| Status | Meaning |
|---:|---|
| `400` | A name, identity, URL, version, repository revision, library, presence update, or trace is malformed |
| `403` | The member exists but their role does not allow the change |
| `404` | The operation or requested record is absent, including records hidden from a nonmember |
| `409` | A story revision is stale, a published key already exists, or a member change would leave no owner |
| `422` | Story XML is empty, too large, unsafe, or cannot be compiled |

## Storage adapters

`openStore(":memory:")` opens an in-memory SQLite database. A file path opens durable SQLite
storage with write-ahead logging. A `postgres://` or `postgresql://` URL opens PostgreSQL.
Both adapters expose the same transaction boundary to `dispatch`; no HTTP behavior lives in
the adapters.

## History

| Date | What changed |
|---|---|
| 2026-12-27 | First written for shared team workspaces. |
