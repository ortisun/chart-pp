---
title: "The owner asks for shared authoring in wiki++ and chart++"
type: brief
area: project
date: 2026-12-28
summary: "The owner asks for a specification for writing a wiki or preparing a chart++ story together, with Pi Roam as a reference."
---

# The owner asks for shared authoring in wiki++ and chart++

## The request, as received

> Quero especificar nova funcionalidade para o wikipp e chartpp. Quero uma feature que deixe a wiki, ou a preparacao do chart colaborativo. Algo como o pi roam.

In English, the owner wants to specify a feature for collaborating on a wiki or preparing
a chart++ story together, along the lines of Pi Roam.

The owner clarified the interaction and the scope.

> NAo ficou legal. Queria algo mais interativo igual o piroam, quero ver o ponteiro do mouse, dos outros colaboradores e assim por diante

> O conteúdo da wiki também deve ser colaborativo

> Nao precisa de sala. Quero uma experiencia semelhante ao piroam ou figma

## How it is read

The [Pi Roam announcement](https://earendil.com/posts/pi-roam/) describes people joining
an agent session and choosing their own view of the shared work. Consider the moment
before there is a revision ready for [team review](../../reference/team-workspaces.md).
Can one person try the next scene while another writes, then leave the draft and the
reason for the change for a third person?

[Design 31](../../architecture/designs/31-shared-authoring.md) proposes an answer for review.
Start with wiki++. Presence and pointers belong on the document itself. The assistant remains optional.
