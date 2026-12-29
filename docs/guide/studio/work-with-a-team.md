---
title: "Work with a team"
type: guide
area: studio
date: 2026-12-29
summary: "How to share editable stories in a workspace, review scenes together, follow a presenter, restore a revision and keep repositories, libraries and traces beside the story."
---

# Work with a team

Use a team workspace when several people need the same stories, review and evidence. This
guide starts with sign-in, adds a story, follows a presenter, saves without overwriting
another revision and restores an earlier one. It also shows where a workspace keeps its
members, repositories, libraries and observed traces.

The team page offers three views of a story. **Preview** plays the compiled story in an
isolated frame. Editors can also arrange objects on **Canvas** and edit the XML in
**Source**. Both write to the same draft. A workspace gives the team one durable revision history and one review.

## Open a workspace

Open the address of the teams server. Single sign-on opens the page directly when the server
receives a session. If the server asks for a token, paste it into **Bearer token** and choose
**Continue**. The token stays in the memory of that browser tab. Closing the tab removes it.

Choose a workspace in the top bar. The left panel lists its stories and the people who are
present. Your role appears under the workspace name.

| Role | Read and comment | Edit stories and records | Present | Change members |
|---|---:|---:|---:|---:|
| Owner | Yes | Yes | Yes | Yes |
| Editor | Yes | Yes | Yes | No |
| Viewer | Yes | No | No | No |

Choose **New workspace** to make one. A new workspace starts empty and the person who makes
it is its owner.

## Add and edit a story

Choose **Add a story**, give the story a title and paste an LCL document in XML. The form
starts with the checked blank template. Choose **Add story**. The preview opens the first
scene and the source becomes revision 1.

Choose **Copy link** and share the address with another workspace member. Opening the
story starts collaboration. The link grants no additional access. Move over a layer in
the OSI Model preview and click it. Anyone looking at the same scene and version sees
your named pointer and a brief ring. Choose **Live pointers** to stop sending and seeing
positions. You still appear under **Here now**.

## Arrange a scene together

Open the OSI Model and choose **Two hosts** from **Scene**. Choose **Canvas** and then
**Copy link**. Another editor opening that link starts on the same drawing. A viewer
opens the saved preview. The canvas shows the end of the scene, with hidden objects
faintly visible. Each editor can zoom or switch scenes independently.

Drag **Transport** away from the sender. A colleague with **Live pointers** on sees
the box and its frame move while you drag. Press Escape to cancel or release to write
the position to the draft. Open **Source** to see the changed position. When an
animation places the box, the edit changes the destination of that move.

| To do this | Use this control |
|---|---|
| Select another object | Click it, or focus the drawing and press Tab or Shift+Tab |
| Move precisely | Press an arrow key for one unit or hold Shift for ten |
| Resize | Drag a square handle. Hold Shift on a corner to keep proportions |
| Rotate | Drag the round handle. Shift snaps to 15 degrees. Turn the box back to zero to resize it |
| See a detail | Select the object and choose a zoom level. Drag the background to pan. Choose **Fit** to reset |
| Undo or redo a canvas edit | Use **Undo** or **Redo**, or Command+Z or Control+Z with the drawing focused. Add Shift to redo |

A group moves its members together. A connector follows its boxes. Locked objects and
positions computed from expressions stay fixed. For a generated view, edit its source.
If the XML is incomplete, fix it in **Source** before continuing on the canvas.

Two editors can move different boxes at once. If both change the same position, the
first accepted drop stays in the draft and the other editor sees a message. Check the
result before trying again. Canvas undo follows your own gestures in the current scene
and skips a change that a colleague has since replaced. Text undo is separate. The undo
history ends when you leave the story or a new revision opens.

Choose **Save changes** on either editing tab to publish the shared draft to viewers.

## Add boxes and edit labels together

In **Canvas**, choose **Box** or **Text**. Click a spot in the drawing or press Enter
to place the object at the center of your visible area. Type the caption in the field.
Press Enter or choose **Apply**. The new object appears at the end of this scene.
Each addition creates a visual annotation with its own name and a reveal action.
Use **Source** if the box should represent a new entity in the model.

To edit existing words, double-click the object. You can also select it and press Enter
or choose **Edit label**. Check the message above the field before changing a shared name.

| Message | What changes |
|---|---|
| Text in this view | The words on this appearance |
| Entity title | Every appearance that uses the entity title |
| Relation label | Connectors that show that relation label |

For example, change **Transport** on the sender in **Two hosts**. That box has its own
text. The receiver and the original **Seven layers** label stay the same.

While **Live pointers** is on, editors on the same drawing can see unfinished words
inside a dashed outline. Escape or **Cancel** dismisses this preview. **Apply** writes
one undoable change to the shared draft. **Save changes** publishes it to viewers.
Another editor saving while you type leaves the field open. If someone changes the same
words first, copy your proposed label before closing the field and review the newer text.

## Write together

Choose **Source**. Owners and editors share the title and XML. Try changing the title
while a colleague edits a label. Both edits appear in each editor. Press Command+Z on
macOS or Control+Z elsewhere to undo your own change. Add Shift to redo it. When both
people have Source open, their pointers also appear over the XML.

Wait for **Draft synced** before leaving. The server keeps that draft for the next editor
who opens the link. **Preview** shows the compiled draft to editors. If a half-written
element prevents compilation, finish it in Source and try the preview again.

Choose **Save changes** when the group is ready. This publishes one new revision to
viewers. Until then, viewers read the last saved revision. If the draft changes while
you save, review the latest text before saving again.

Keep the tab open while the page says **Syncing…**. If another person publishes while
your changes are still on this computer, download your XML before reloading. Compare the
two versions and apply the changes you still need.

The **Download source** action saves the text in the editor as an XML file. It works for a
viewer too, while all editing controls remain disabled.

## Review a scene together

Choose a scene above the preview. The page reports that scene in your presence and shows its
comments under **Review**. Write one precise question or finding and choose **Add comment**.
Every role can comment. An owner or editor can resolve the comment and reopen it later.

An editor or owner chooses **Present** to publish the story and scene they are showing. The
other people see that person as presenting. Select **Follow presenter** to move to the same
story and scene whenever the presenter moves. Clear it to explore independently. The preview
runs in a frame with scripts and without same-origin access, so a story cannot read the teams
page or its bearer token.

The showroom uses a small payments workspace as its worked example. Ari presents revision 12
of Payment lifecycle, Sam follows the scene Capture an authorized payment and asks whether
the repeated-capture test should be cited. The client test renders the same roles and checks
that a viewer cannot edit or manage members.

## Restore an earlier revision

Choose **History**. Select a revision to read its author, time and complete XML source.
Choose **Restore this revision** and confirm that the earlier XML should replace the
shared draft. Other editors see the replacement immediately. Check the preview and choose
**Save changes** to record a revision. Intermediate revisions remain in history.

This is also the recovery path for an unwanted edit. A restore never rewrites or deletes an
earlier revision.

## Keep the evidence beside the story

Use the detail panels for the records shared by the workspace.

| Panel | What to add | What the server checks |
|---|---|---|
| Sources | A repository name, HTTPS address and exact revision | The address uses HTTPS and the revision is kept with the workspace |
| Registry | A name, semantic version, visibility and a JSON object | A version is immutable. Private libraries stay in one workspace. Community libraries can be read from another workspace |
| Traces | OpenTelemetry Protocol JSON | The size and shape are bounded. Root and child spans retain service, start and duration. Partial and failed spans remain marked |
| Team | A user and owner, editor or viewer role | Only an owner changes membership. Removing a member uses the Remove role |

The trace view orders spans by their relative start time and nests each child below its
parent. A dashed amber mark means partial. A red mark means failed. Both also have text and
do not depend on color alone. Choose **Replay** or drag the time slider. Each span
changes from pending to running at its start. Its outcome appears at the end. Playback
takes between five and sixty seconds so even short traces are readable. The clock shows
the observed milliseconds. Choose **Pause** to inspect a span.

Owners can open **Recent workspace activity** under Team. It lists the latest 100 changes.
The audit list is for accountability and does not replace the complete revision history of a
story.

## Work on a narrow screen

Below 760 CSS pixels, use **Stories**, **Story** and **Details** above the workspace to move
between the three regions. Each action remains a regular button or form control. A pointer
drag is never required.

## When the page cannot complete an action

| What you see | What it means | What to do |
|---|---|---|
| **Sign in required** | No single sign-on session or bearer token reached the server | Paste a current token. The page does not store it |
| **Not saved** and the conflict message | Another revision was saved after the one you opened | Keep the draft, inspect History and combine the changes |
| A disabled edit or present control | Your workspace role does not permit the action | Ask an owner for the editor role when you need to change shared content |
| **Could not connect** | The server refused the request or cannot be reached | Keep the tab open, check the server and retry. An unsaved source draft stays in memory |
| A library or trace JSON message | The text is not a JSON object | Correct the JSON and submit it again |

The page clears the open source and preview when access to a workspace is refused. Presence
expires on the server when a tab disappears without sending its final update.

## Limits

The client does not provide canvas editing, audio or a chat channel. Comments belong to a
story and optional scene. Presence is a live hint and not an audit record. A trace import
records the observation supplied by the caller and does not prove that a repository revision
produced it. Publishing a community library shares its JSON content with the users that the
server admits.

The page makes no request outside its origin. It loads no remote script, style or font. The
server supplies the existing design tokens at `/tokens.css` and applies its own single
sign-on policy.

## Related pages

*   [Open a document in the local studio](open-a-document-in-the-studio.md)
*   [Edit a document in code](edit-a-document-in-code.md)
*   [Team workspaces](../../reference/team-workspaces.md)
*   [The architecture](../../architecture/architecture.md)

## History

| Date | What changed |
|---|---|
| 2026-12-29 | Explain canvas gestures, annotations, live captions and undo. |
| 2026-12-28 | Explain shared drafts, pointers, publication and restoring XML with other editors. |
| 2026-12-27 | First written with shared stories, reviews, presence, permissions, registries, repositories and traces. |
