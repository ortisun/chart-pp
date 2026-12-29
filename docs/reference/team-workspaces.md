---
title: "Team workspaces"
type: reference
area: reference
date: 2026-12-29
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
| `POST /api/workspaces/:id/stories/:story` | A title, XML `source`, current `revision` and draft `version` | The next immutable revision | A stale revision, changed draft or mismatched text returns `409` |
| `GET /api/workspaces/:id/stories/:story/html` | Optional `scene` query | Compiled HTML and the validated start scene | An unknown scene returns `404` |

The store never overwrites a story revision. SQLite serializes mutations with an immediate
transaction. PostgreSQL serializes workspace mutations with a row lock, so two writers that
submit the same revision cannot both commit.

## Shared drafts and pointers

A story response with `live: true` supports the following operations under
`/api/workspaces/:id/stories/:story`. The story link uses `/?workspace=ID&story=ID`. Add `&view=canvas&scene=ID` to open a drawing.
The server applies the same membership checks to a link and to a story chosen from the list.

| Operation | Input | Result |
|---|---|---|
| `POST /draft` | Current `revision`, optional known `version` and optional base64 Yjs `update` | The server returns `version` and a base64 `draft` checkpoint when the version differs |
| `GET /html` | Add `draft` and `revision` to preview a specific draft, with optional `scene` | Compiled draft for an owner or editor, or `409` if it changed during compilation |
| `POST /canvas` | Current `revision`, draft `version` and optional array of `operations` | Compiled `plan` and, after a drop, the new draft checkpoint and version |
| `POST /live` | Current `revision`, `surface` (preview, canvas or source), `scene`, optional `version`, `pointer`, `gesture` and `leave` | Other users on this story and revision in `peers`, each with user, surface, scene, version, pointer and optional gesture |

Owners and editors synchronize two Yjs text fields, `title` and `source`. Version zero
starts from the saved revision. The server accepts up to 128 title characters, 1 MiB of
XML, 1,900,000 base64 characters per update and 8 MiB per binary checkpoint. A draft may
contain incomplete XML. Saving requires compilable XML and the exact acknowledged draft.
The transaction creates a revision and clears the draft together. A client may omit
`version` only while there are no draft changes.

A pointer is null or contains finite coordinates `x` and `y` and an integer click counter
`ping`. The preview uses SVG coordinates. Source uses pixels relative to the scrolled text.
The client shows matching views only. Viewers exchange positions on saved previews only.
The service keeps one position per person and story in memory for 4.5 seconds. Sending
`leave: true` removes it early. Workspace presence has its own lifetime.

## Canvas transactions

An owner or editor first synchronizes with `POST /draft`. The canvas uses the returned
version, including zero. To move Transport in the first OSI scene, the editor sends
a request to `POST /canvas` with this body.

```json
{
  "revision": 1,
  "version": 0,
  "operations": [
    { "op": "set", "path": "views/stack/appearances/transport/at", "value": { "source": "[780, 520]" } }
  ]
}
```

An edit contains 1 to 512 operations on position, size, rotation, movement destination,
appearance text, entity title or relation label. Text uses a literal `value.text` of up to
1,024 UTF-16 units on one line. The compiler applies the operations and checks the resulting XML
outside the write lock. Under the workspace lock the server rechecks membership,
revision and draft version before applying the compiler's text changes together.
A stale version returns `409`. The client retries only when the affected properties
still match. Saving a revision remains a separate operation.

An annotation uses one `place` operation. The server creates an appearance and a reveal
in the chosen scene in the same transaction. For example, in the OSI Model the operation
below adds a rectangle with a caption.

```json
{
  "op": "place", "name": "box-abcd1234", "view": "hosts", "scene": "two-hosts",
  "shape": "rectangle", "at": [720, 240], "size": [320, 140], "text": "Client & server"
}
```

The shape is `rectangle` or `text`. The name has a `box-` or `text-` prefix followed by
8 to 32 lowercase hexadecimal digits. Coordinates and sizes are integer scene units.
Each side is at least ten units. Undo sends `unplace` with the same fields. A changed
annotation or replaced reveal prevents removal. The service resolves the current
action by name so a concurrent insert cannot shift undo onto a different action.

A movement gesture contains an object `key`, integer `dx` and `dy`, a `handle` and a
Boolean `ratio` for the Shift modifier. An empty handle moves the object. A compass
point resizes it. With `rotate`, `dx` is the angle change in degrees and `dy` is zero.
A `writing` gesture carries `text`, `shape` and a rectangle in drawing coordinates
(`x`, `y`, `width`, `height`). The gesture expires with the pointer. Viewers cannot send or receive canvas gestures.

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
| 2026-12-29 | Specify canvas transactions, visual annotations, transient captions and version checks. |
| 2026-12-28 | Describe draft updates, preview checks, publication and live pointers. |
| 2026-12-27 | First written for shared team workspaces. |
