---
title: "0052: A drawing override may merge generated entities and name their shape"
type: decision
area: architecture
number: 52
status: proposed
date: 2026-12-27
---

# 0052: A drawing override may merge generated entities and name their shape

Status: proposed on 2026-12-27. It extends [decision record
34](0034-an-authors-document-reads-a-generated-layer-and-overrides-it-by-id.md) with two stored
keys. The owner accepts, changes or rejects it.

**Context.** Discovery draws a stable entity for each part of code it finds. A person may
know that two of those parts are one concept for the audience, or that a class over memory
represents the store in this story. Editing the generated layer loses that judgment at the
next discovery. Hiding or renaming a box cannot express either correction.

**Problem.** The author's document needs to combine boxes and identify a store while
keeping the source model, its evidence and regeneration stable. A merge must also say what
happens to arrows, actions and references without creating a second identity silently.

**Decision.** An entity under `overrides/model/entities` may write `shape`, which changes
each canvas appearance of that generated entity, whether the canvas is authored or generated,
and `merge-into`, which names another
generated entity. `cylinder` is the shape of a store. A merge uses the receiving entity's
identifier, words and place. It redirects appearances, relations and story actions to that
identifier, removes repetitions and leaves an internal relation out of the drawing. The
receiving entity cites the union of both entities' records. Both entities, every relation
and every record remain in the model, so the discovery is still inspectable. A chain ends
at one receiving entity. A missing target, a merge into itself and a cycle are `LCL-R050`.

**Alternatives.** A generated-layer edit would be erased. A new synthetic entity would
need its own identity, evidence and regeneration rule. Hiding one box would also hide its
external arrows and would not say that the concepts are one. Treating a class name ending
in `Store` as a store would guess from source text, although the same class may be a cache,
an adapter or only test code.

**Consequences.** The proposal records the person's judgment in the author's
document and survives regeneration. Merging is global for that entity, so the agent must
name the receiving box before proposing it. The override changes the presentation of the
discovered model. It does not claim that static analysis proved the grouping or the role of
a store.
