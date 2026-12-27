---
title: "Correct a generated story"
type: guide
area: repository
date: 2026-12-12
summary: "Keep what discovery writes as a generated layer, correct it from a document of your own, and regenerate it after the code changes without losing a correction."
---

# Correct a generated story

What discovery writes is right about the code and plain about everything else: a box named
`capturePayment`, an arrow labeled `calls`, every endpoint on one canvas. This page shows
how to correct it without editing the file discovery wrote. That file stays a generated
layer, and your corrections and your story live in a document of your own that reads it.
The page builds such a document over the sample payment platform, regenerates the layer
after a function is renamed, and shows what the compiler reports when a correction names
nothing.

## Start with one command

From the repository root, choose a folder that does not exist.

```bash
lonely-chart init examples/repositories/payment-platform --out target/payments --form overview
lonely-chart build --html target/payments/document.lcl.xml
```

Open `target/payments/document.html`. To change its title, edit the `document` element of
`target/payments/document.lcl.xml` and build again. This file belongs to you. Its
`generated` element names the layer where discovery wrote the model and the scenes.

When the source changes, repeat the presentation options and update only that layer.

```bash
lonely-chart discover examples/repositories/payment-platform --form overview --regenerate --out target/payments/generated/payment-platform.lcl.xml
lonely-chart validate target/payments
```

Validation reports `Checked 2 files: no problems.` The following sections show how to
make the same arrangement by hand and add your own overrides and scenes.

## How the files are laid out

A story's folder holds two kinds of file:

```text
payment-lifecycle/
  document.lcl                     yours: the story, and what you correct
  generated/
    payment-platform.lcl.xml       discovery's: the layer of the repository
```

```mermaid
flowchart LR
    layer["generated/payment-platform.lcl.xml<br/>written by discover"] -- "read by its repository" --> composed["one composed document"]
    author["document.lcl<br/>written by you"] -- "generated: and overrides:" --> composed
    composed --> checked["checked and lowered<br/>as one document"]
```

The diagram shows the two files becoming one document before any check. Your document
names the layer under `generated`. The compiler reads it from
`generated/<repository>.lcl.xml`, in XML, the spelling discovery writes, or from
`generated/<repository>.lcl`, a layer of YAML that an earlier discovery wrote, applies your
`overrides`, and checks and plays the result as one document. You never edit
the layer. Discovery owns it, and `discover --regenerate` writes over it when the code
changes ([decision record 34](../../architecture/decisions/0034-an-authors-document-reads-a-generated-layer-and-overrides-it-by-id.md)).

## Write the layer

From an empty folder, write the layer of the sample with `discover`. `--out` names the
file, and `discover` makes the folder `generated` when it is missing:

```bash
lonely-chart discover ../lonely-chart/examples/repositories/payment-platform \
  --revision 076d833c88aebe2da6ed245dddd7b36daf2badcd \
  --id payment-platform --out generated/payment-platform.lcl.xml
```

```text
Read 11 files of `payment-platform` at 076d833. Wrote `generated/payment-platform.lcl.xml`: 29 entities, 28 relations and 37 records of evidence, each `unverified` or `documented` until a person or a test checks it. 6 tests call no exported function and are left out.
```

The layer holds the entities, such as `capture-payment`, the relations, such as
`route-calls-capture-payment`, the view `code`, the views the recipes draw, such as `map`
and `sequence-capture`, and a story `main`. The Mermaid files of those views are in
`generated/payment-platform/`
([Read the views it draws](discover-a-repository.md#read-the-views-it-draws)). Read it to find the
identifiers you correct.

## Write your document

1.  Create `document.lcl` beside the folder `generated`, with a `document` of your own.
2.  Name the layer under `generated`, by the identifier of its repository.
3.  Under `overrides`, write each object you correct with its `id` and only the keys you
    change.
4.  Tell your story under `stories`, with the generated identifiers.

```yaml
lcl: 1.0
document:
  id: payment-lifecycle
  title: Payment Lifecycle
  language: en

generated:
  - repository: payment-platform

overrides:
  model:
    entities:
      - id: capture-payment
        title: Capture the payment
        description: Takes at most the authorized amount, and only once.
        shape: cylinder
      - id: get-payment
        merge-into: capture-payment
  views:
    - id: code
      appearances:
        - {entity: capture-payment, text: Capture}
        - {entity: get-payment, hidden: true}

stories:
  - id: payment-lifecycle
    audience: developer
    objectives:
      - id: capture-after-authorize
        statement: See that a payment is captured only after it is authorized.
    scenes:
      - id: authorize-then-capture
        title: Authorize, then capture
        view: code
        covers: [capture-after-authorize]
        actions:
          - reveal: [authorize-payment, capture-payment, route, route-calls-authorize-payment, route-calls-capture-payment]
          - spotlight: capture-payment
```

Check the folder:

```bash
lonely-chart validate .
```

```text
Checked 2 files: no problems.
```

Both files are checked: the layer alone, and your document composed with it. Build the
plan:

```bash
lonely-chart build .
```

```text
Wrote `./document.plan.json`.
Checked 2 files: no problems. Built 1 plan.
```

One plan is written, for your document. The layer has none of its own, since it is played
through the document that reads it. In the plan, the entity `capture-payment` has your title
and description and its box is the cylinder of a store. `GET /payments/{id}` joins that box,
so their evidence is available on `capture-payment`, their arrows end there and a relation
between the two becomes internal. Both entities and every record remain in the model. Your
story comes first, then the generated story `main`, with the same merge and hidden
appearance.

## What an override may change

| Under `overrides` | Each item names | The keys it may change |
|---|---|---|
| `model.entities` | a generated entity, by `id` | `title`, `description`, `shape`, `merge-into` |
| `model.relations` | a generated relation, by `id` | `label` |
| `evidence` | a generated record, by `id` | `note` |
| `views` | a generated view, by `id`, and under `appearances` an appearance, by `entity` or `relation` | `text`, `hidden` |

An override wins over the generated value, and adds the key when the layer does not write
it. `hidden: true` takes the appearance out of the view, takes out the arrows that touch a
hidden box, and takes the hidden name out of the actions of the generated stories that use
that view. Nothing is deleted from the model: a hidden entity stays in the plan, and a view
of your own may still show it.

`shape` changes every canvas that shows the generated entity, including a canvas the author
writes. Use `cylinder` to say that a
class or component represents a store, and `rectangle` to restore the ordinary box. A
`merge-into` names the receiving generated entity. It redirects relations and actions,
unites the evidence on the receiving entity without repetition and leaves both discovered
entities and every relation in the model. Relations that become internal are not drawn.
Chains end at the last receiving entity; a cycle and a merge into the same entity are
refused with `LCL-R050`.

Any other key is refused by the schema, with the keys it accepts. Raising the class of a
claim, and moving or resizing a generated box, are not built.

## Regenerate after the code changes

When the repository changes, run `discover` again with `--regenerate` and the layer as
`--out`. It replaces the layer and never writes your document. Three rules keep your
document compiling:

*   **An identifier stays with what it points at.** A record keeps its identifier while it
    points at the same symbol, operation or test, an entity while its first record does, and
    a relation while it joins the same two entities. No identifier of the old layer is given
    to anything new, so an override never moves to another object without a word.
*   **What you name is kept while its code is gone.** An entity or a relation your
    documents name stays in the layer, and a record you name, or that an entity you name
    cites, stays with `stale` set to the revision where it last held. The player shows such
    a record as "Held last at" that revision.
*   **What nobody names is dropped.**

Your documents are the `.lcl.xml` and `.lcl` files beside the folder `generated` that name the repository
under `generated`.

In this run, a later commit renames `capturePayment` to `captureFunds`. The command is run
on a copy of the sample with that change, given the revision
`2222222222222222222222222222222222222222`, as the new commit's full hash:

```bash
lonely-chart discover ../repo-copy/payment-platform \
  --revision 2222222222222222222222222222222222222222 \
  --out generated/payment-platform.lcl.xml --regenerate
```

```text
Read 11 files of `payment-platform` at 2222222. Rewrote `generated/payment-platform.lcl.xml`: 31 entities, 29 relations and 38 records of evidence, each `unverified` or `documented` until a person or a test checks it. 6 tests call no exported function and are left out.
Kept what `document.lcl` names although discovery no longer finds it: the entity `capture-payment`, the relation `route-calls-capture-payment` and the record `src-payments-capture-payment`. A record kept is marked `stale` at the revision where it last held.
note: `capture-payment` may now be `capture-funds`: both cite the same operation or tests. Move what names `capture-payment` to `capture-funds`, and the next regeneration drops `capture-payment`.
Dropped 2 identifiers that no document names.
```

The identifier and the address of the repository come from the old layer. `validate .`
still prints `Checked 2 files: no problems.`: your overrides and your story still find
`capture-payment`. Follow the note: replace `capture-payment` with `capture-funds` in
`document.lcl`, and regenerate again. The old entity is dropped:

```text
Read 11 files of `payment-platform` at 2222222. Rewrote `generated/payment-platform.lcl.xml`: 30 entities, 28 relations and 37 records of evidence, each `unverified` or `documented` until a person or a test checks it. 6 tests call no exported function and are left out.
Dropped 3 identifiers that no document names.
```

A regeneration writes the layer in the spelling its name gives: a layer of YAML,
`generated/<repository>.lcl`, from a discovery before [decision record 43](../../architecture/decisions/0043-every-file-of-lcl-is-written-in-xml-and-checked-by-a-generated-xsd.md), is rewritten in YAML. To
move it to XML, run `lonely-chart convert --to xml generated/<repository>.lcl`, remove the
YAML file, and regenerate with the new name: a folder that holds both is refused with
`LCL-R049`.

A regeneration also reports, as a note, a generated value that changed under one of your
overrides, and, as a warning, an override that names an object the new layer no longer
has, which `LCL-R050` then reports in your document.

## When it refuses

| What you see | Why | What to do |
|---|---|---|
| `` error[LCL-R047]: The story's folder holds no `generated/payment-platform.lcl.xml`, ... `` | Discovery has not written the layer | Run the `discover` command the message gives |
| `` error[LCL-R048]: The generated layer `generated/payment-platform.lcl.xml` was not read: ... `` | The compiler was given the document without its folder | Compile with `validate`, `build` or `serve`, which read the folder |
| `` error[LCL-R049]: The generated layer `generated/payment-platform.lcl.xml` holds `overrides`, ... `` | The layer has a problem, or was edited by hand | Run `lonely-chart validate generated/payment-platform.lcl.xml`, and write the layer again with `discover` |
| `` error[LCL-R049]: The story's folder holds the generated layer of `payment-platform` twice, ... `` | The folder holds the layer as `.lcl.xml` and as `.lcl`, as after a `convert` | Keep the one the last discovery wrote, and remove the other |
| `` error[LCL-R050]: No generated layer has the entity `capture`. ... `` | The override names an identifier the layer does not have | Copy the identifier from the layer |
| `` error[LCL-R050]: No generated layer has the merge target entity `payments`. `` | `merge-into` names an identifier the layer does not have | Copy the receiving identifier from the layer |
| `` error[LCL-R050]: The entity `payments` cannot merge into itself. `` | The leaving and receiving boxes are the same | Remove the merge or name a different receiving box |
| `` error[LCL-R050]: Merging the entity `a` reaches a cycle at `a`. ... `` | Two or more merges lead back to the first entity | Point every merged entity toward one final box |
| `` error[LCL-R051]: The entity `issuer` is written in this document, not in a generated layer. ... `` | The override names an object of your own | Change it where you wrote it |
| `` error[LCL-R002]: The entity `capture-payment` is already overridden. ... `` | Two overrides of one object | Write its changes in one override |
| `` error: `--regenerate` replaces a generated layer: name it with `--out`. `` | `--regenerate` without the layer | Give `--out generated/<repository>.lcl.xml` |
| `` error: `document.lcl` is not a layer that discovery wrote: ... `` | `--out` names your own document | Give the layer, never your document |
| `` error: The layer replaced is the layer of `payment-platform`, not of `shop`. ... `` | `--id` names another repository | Leave `--id` out: it comes from the layer |

Here the override names `capture` in place of `capture-payment`:

```text
error[LCL-R050]: No generated layer has the entity `capture`. Check the identifier in the generated layer, or remove this override.
  --> typo.lcl:13:13
   |
13 |       - id: capture
   |             ^^^^^^^

Checked 1 file: 1 error, 0 warnings, 0 info.
```

The status is 1. A problem the compiler finds inside the layer, such as a record nothing
cites, is reported at the item of `generated` that names it, with the layer's file and line
in the message, since the layer is not yours to correct there.

An object of your own with an identifier the layer also uses is `LCL-R002`: the two files
share one set of identifiers.

## Bundles and the studio

`build --package` puts the layer into the bundle of your document, at
`generated/<repository>.lcl.xml`, or `.lcl` for a layer of YAML, and `unpack` writes it back beside the document
([Move a story to another machine](../language/move-a-story-to-another-machine.md)).
`serve` gives the studio the layer's text, so the studio compiles the same composed
document. A step of a generated story has no `source` in the plan, because its action is
not written in your file: the studio does not edit it there.

## Limits

*   **One layer for each repository, read from `generated/`.** A layer reads no other
    layer, holds no `overrides` and imports no library (`LCL-R049`).
*   **No deletion.** An override hides an appearance; it never removes an entity, a
    relation or a record.
*   **The first keys only.** The table above lists every key an override may change.
*   **A rename is suggested, not followed.** A renamed function is a new entity; the old
    one stays while you name it, and the note suggests the new identifier when the two
    share the most records. Moving your names is yours to do.
*   **A record that moves but still holds keeps its identifier.** Its lines are read again;
    only a record whose symbol, operation or test is gone becomes `stale`.
*   **One layer a run.** Each repository's layer is regenerated by its own command.

## Related pages

*   [Discover a repository](discover-a-repository.md): what discovery reads and writes.
*   [Decision record 34](../../architecture/decisions/0034-an-authors-document-reads-a-generated-layer-and-overrides-it-by-id.md):
    why the author's document reads the layer, and why overrides name objects by
    identifier.
*   [The reference of diagnostics](../../reference/diagnostics.md#lcl-r047-the-storys-folder-holds-no-generated-layer-the-document-names):
    `LCL-R047` to `LCL-R051`.
*   [How the resolution binds](../../architecture/compiler.md#how-the-resolution-binds):
    where the composition runs in the compiler.

## History

| Date | What changed |
|---|---|
| 2026-12-27 | Merge generated boxes and draw a generated class as a store without losing its records. |
| 2026-12-26 | Start an editable story with `init` and regenerate its layer. |
| 2026-12-12 | Discovery writes the layer in XML, `generated/<repository>.lcl.xml`; a layer of YAML is still read and regenerated in YAML, and a folder that holds both is refused ([decision record 43](../../architecture/decisions/0043-every-file-of-lcl-is-written-in-xml-and-checked-by-a-generated-xsd.md)). The runs were made again on 2026-12-12. |
| 2026-12-12 | A document is `.lcl.xml`, in XML, or `.lcl`, in YAML, and both are read ([decision record 39](../../architecture/decisions/0039-xml-is-the-primary-syntax-of-lcl-and-its-xsd-the-normative-contract.md)). |
| 2026-12-12 | Regenerate after the code changes, with `discover --regenerate`. |
| 2026-12-12 | First written, with generated layers and overrides. |
