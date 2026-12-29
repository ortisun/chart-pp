---
title: "Design 31: Prepare a story together"
type: design
area: architecture
number: 31
status: drafted
date: 2026-12-28
summary: "Open a page or story to see live pointers, edit the same draft and rehearse together. The ordinary document link is the entry point."
---

# Design 31: Prepare a story together

**Draft for review, 2026-12-28.** The [owner's request](../../project/briefs/2026-12-28-the-owner-asks-for-shared-authoring.md)
concerns preparation. Two authors should be able to change the same story, try a scene
and invite a colleague to finish it tomorrow. The colleague should find the draft,
the open questions and the latest playable version at one link.

[Team workspaces](../../reference/team-workspaces.md) already support presence, scene
comments, following a presenter and immutable revisions. Two authors saving against
the same revision can still get a conflict. The proposed interaction starts automatically when
two people open the same document. Nobody has to create or join a room. Start with
wiki++ and carry this behavior into the chart++ team workspace in a later delivery.

## 1. Goals

1. Give the team one draft before a revision is ready. Keep existing links to the
   current story working while the team experiments.
2. Let one author rehearse a transition while a colleague edits or watches a different
   scene. A participant chooses whether to follow.
3. Let the group direct one optional assistant, see its work and decide what to keep.
   A person can complete the whole session with the assistant switched off.

The [Pi Roam announcement](https://earendil.com/posts/pi-roam/) illustrates the shared
session and independent views. No Pi service, remote shell or plugin installation is
required. This draft leaves voice, video, simultaneous dragging on the Studio canvas,
anonymous links and cross-server synchronization outside the first release.

## 2. A rehearsal to try

Use the OSI Model in `examples/golden/osi-model/document.lcl.xml`. Ana thinks the jump
from **Down the sender** to **Across the cable** is too quick for students.

1. Ana copies the ordinary story link. Bruno opens it and sees Ana's name and
   colored pointer. Ana clicks on the cable. A short ring marks the same place
   in Bruno's smaller preview. He chooses her name to follow. Both choose **Edit**
   and see the same source. Carla can also enter directly from the editor link.
2. Ana changes the explanation. Bruno plays **Across the cable** twice and pins
   “Where did the headers go?” to that scene. Ana opens the link, then returns to
   her own scene. Her selection survives. The published player stays unchanged.
3. Bruno chooses **Ask the assistant** and asks for a clearer sentence. Ana sees his
   request and edits another line while it runs. The answer now belongs to an older
   draft. Bruno refreshes the comparison, checks the animation and applies the new
   suggestion. Both see one edit. Either person can reply to the question.
4. Carla joins tomorrow. She opens the unresolved thread, follows Ana through the
   transition, stops following and plays it at half speed. She resolves the question.
   An author compares the complete source, reviews the preview and confirms the result.

The rehearsal succeeds if Carla can reopen the draft after both original browsers closed,
Ana can rejoin for the rehearsal and only the confirmed version reaches readers.

## 3. Proposed decisions

**1. Use the document as the shared space.** The host already knows the identity,
permissions and saved version of the page or story. Opening its address joins the
published view. Opening the editor joins the shared draft. Sharing an address never
grants access. A local Studio file and a self-contained HTML export remain local.

| Concern | wiki++ | chart++ team workspace |
|---|---|---|
| Entry | Existing page, inline story or separate story | Existing team story, from its source or preview |
| Unit of work | Whole page for an inline block, otherwise the separate document | One standalone XML story with the existing 1 MiB limit and installed asset sets |
| Live draft | Reuse the wiki's Yjs and yrs editing support for each saved document | Add simultaneous source editing to the team client. Choose transport separately. |
| Completion | Use the existing publication or proposal action | An editor or owner explicitly saves one immutable story revision |
| Authority | Wiki account and document rules | Workspace membership and role |

A reference to a separate document never grants access to it. wiki++ owns its publication,
authentication and AI configuration. The chart++ compiler and player can serve a wiki
preview without copying its draft into a team workspace. The companion proposal lives
in `docs/shared-authoring.md` in the wiki++ repository.

**2. Separate the draft from a revision.** Associate mutable source, chat and questions with the
story. A draft checkpoint means the host can recover the text after a restart. A revision
means someone deliberately saved a checked snapshot. This distinction allows unfinished
XML without breaking the current player or filling its history with individual keystrokes.

**3. Show where people are pointing.** Match each avatar, mouse pointer and
text caret by name and color. Use a text position for the editor, a paragraph
and relative position for the page and scene coordinates for the chart. Keep
the pointer over the same object across changes of viewport and camera. Hide
stale cursors and incompatible scenes. Clicks leave a brief ring. Share positions
only within the content. Offer a visible switch to leave pointer sharing.
Store no movement history. Private forms stay outside the shared surface.

**4. Share the work and let people choose their view.** Show a named presence list,
source cursors, the version displayed by the preview and the number of open threads.
Each person controls their panels, selection, playback time, speed and zoom. **Follow**
tracks the presenter's scene on a matching preview. Navigating independently or losing
the presenter ends following. Show a mismatch when a newer draft cannot play.
Keyboard users can jump to a question and return to the editor. Announce state changes
without stealing focus. Names identify participants even without color.

## 4. Contracts

```mermaid
flowchart LR
    base["Story revision"] -->|Open editor| draft["Shared draft"]
    draft -->|Check snapshot| preview["Versioned preview"]
    preview -->|Discuss or revise| draft
    draft -->|Ask explicitly| suggestion["Suggested edit"]
    suggestion -->|Author accepts current diff| draft
    preview -->|Confirm exact snapshot| save["Host review or save"]
    save -->|Stale base| draft
    save -->|Accepted| next["New revision"]
```

The host checks both the draft version and the base revision when an author confirms.
A message, a preview or an assistant response alone cannot create a revision.

### Contract 1. Access

Workspace members who open a published story see other readers on that
revision. Editors and owners who open its source see one another's pointers,
draft and discussion. Keep unpublished activity separate from the published
view. Check current access at connection, on updates, after reconnect and
when acting on a suggestion. Remove access live. Reject viewer writes and
treat an inaccessible document as absent.

### Contract 2. Reconnect and resume

Use one active draft per story. A team server keeps its base revision, version,
recoverable source, ordered discussion and suggestion outcomes.
Persist no cursors. Show **Draft saved** only after durable acknowledgment. On reconnect,
check membership, recover missed activity and reconcile pending edits once. Concurrent
changes must converge on identical source. Undo removes only the user's own operation.

While disconnected, show **Waiting to sync** and disable confirmation and model requests.
If access changes while offline, stop relaying events and preserve unsent work
for local comparison where allowed. An old editor link opens the current working
copy after the host checks permissions again.

### Contract 3. A question and its preview

Bind a thread to the story, scene identifier and originating draft version.
For example, `across-the-cable` survives a reorder. Deletion, an ambiguous replacement or
a changed identifier leaves a visible unresolved target that a person can reattach.
Never select a different scene by ordinal. Keep discussion out of LCL and offline HTML.

Compile a snapshot within the host's existing limits. Discard out-of-order results.
If the source is invalid, keep editing possible, show diagnostics and label the last
successful preview with its version. Disable confirmation until the exact source compiles.
The team API currently compiles stored revisions for playback. A draft needs an
authorized preview of its own. Do not overwrite the stored story to obtain it.

### Contract 4. An optional assistant

A person chooses the material to send, sees the configured provider and confirms a
request. Send only that prompt, the selected snapshot or excerpt and explicitly included
draft messages. Keep private chats, unrelated workspace data and secrets out. Treat
source as data. The assistant gets no filesystem, membership or publishing authority.

Show the requester and ordered queue to the group. Run one request at a time per story.
Cancellation or a provider failure leaves the draft intact. A reply offers a diff and
checked preview against its input version. Reject stale, invalid or duplicate applications.
An author can refresh, decline or apply once as an undoable change. Record who asked and
who applied. A team deployment without a configured provider offers manual collaboration.
A team-side provider is a separate decision. Never borrow wiki credentials.

### Contract 5. Save once

Wait for synchronization. Show the full diff, preview version and open questions.
Confirmation binds the story, draft version and base revision. If someone types before
confirmation completes, return to the updated comparison. If the stored revision advanced,
keep the draft and show base, current and proposed text. Require a reconciled preview
and fresh confirmation. Preserve the existing stale revision response of `409`.

Atomically record the team revision and advance the draft base. Retrying a
successful confirmation returns the same revision. Concurrent requests cannot
produce duplicate revisions. The wiki keeps its ordinary review and publication
rules.

## 5. Scope and verification

The proposed first delivery is the wiki rehearsal with inline and separate stories.
The independent team delivery should pass the same checks against its own save path.
These are acceptance tests for future work.

| Check | Pass condition |
|---|---|
| C0. Open the same story from two accounts at different widths | Names appear without an invitation step. A click marks the same object. Following tracks the pointer. Leaving removes it. |
| C1. Edit two scenes at once, then undo one change | Two browsers have identical text, the other change remains and the published player still shows the base. |
| C2. Disconnect one author, type on both sides, reconnect twice and restart the host | A third browser recovers each acknowledged change and message exactly once. Presence starts empty. |
| C3. Follow, stop, reorder and delete the target | Independent playback resumes. The question still names the same scene until deletion and then reports the missing target. |
| C4. Break the XML and delay a prior compile | A stale preview cannot replace the latest result or be saved. Correcting the text restores playback. |
| C5. Invite a viewer, then revoke a writer during a request | Viewer writes fail. The former writer cannot receive another event or replay the draft. Readers of the published view see no draft fields. |
| C6. Queue two prompts, cancel one and change the source | A stale reply requires a fresh diff. Applying twice makes one edit. With AI off, the manual rehearsal still works. |
| C7. Save from two tabs, then repeat with an outside revision | The first run writes one revision. The second preserves both sources and requires reconciliation. |
| C8. Open an offline export and the ordinary team link | The export stays offline. The ordinary link shows authorized readers only. Both exclude unpublished text, draft conversation and credentials. |

### Existing code and checks

- Use `apps/teams/public/` for the browser, `apps/api/workspace.mjs` for access and
  saved changes, `apps/api/store.mjs` for SQLite and PostgreSQL and
  `apps/api/compiler.mjs` for bounded compilation. Preserve the existing model style
  in `apps/teams/public/model.js`, for example
  `export const canEdit = (role) => role === "owner" || role === "editor";`.
  Enforce permissions independently on the server.
- Use Node 24 or later. Run `pnpm install --frozen-lockfile`, then
  `pnpm --filter @chart-pp/api test` and `node --test apps/teams/client-tests/*.test.mjs`.
  Add cases under `apps/api/test/` and `apps/teams/client-tests/`. Exercise both stores
  and repeat the rehearsal in separate browsers using the
  [team server guide](../../operations/run-a-team-server.md). Run `make docs` for the
  design and `make check` before committing an implementation.
- Preserve the [editor's transaction rules](05-transactions.md) for structured changes.
  Keep collaboration outside the language, compiler and player clock. Decide on storage,
  dependencies and any public protocol in a separate review before implementation.
  This draft changes no default, schema, command or permission.

## 6. Open questions for the owner

1. Should local Studio connect to a team server as a client after the wiki delivery?
2. Should the team server have its own assistant? Manual collaboration works without a provider.
3. How long should a team server retain prior draft discussions after saving?
