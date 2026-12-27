---
title: "A team and a repository"
type: record
area: verification
date: 2026-12-27
---

# A team and a repository

**Date:** 2026-12-27.

**What was run:** the team service tests with SQLite and PostgreSQL, one Chrome session
with two pages, an independent reading of the payment sample and a scoped discovery of
the TypeScript core of Lonely Wiki at revision `89b9dc8ba6aacf5a7658d8d9b95532b958bbd65f`.

**On what:** macOS, Node.js, Chrome, PostgreSQL 18, the OSI Model story and two
separate account keys. The presenter used a window 1350 pixels wide and the viewer 390.

**The result:** the viewer followed the presenter to scene three. The presenter's page
received the viewer's comment on that scene. The three sets of answers from a separate
agent passed the audience checks. Discovery read nine files and 1051 lines in
`packages/core/src`, found 35 entities and 21 relations and wrote a story that built as
offline HTML and passed validation as a package.

**What it does not cover:** five people using the studio, a different model family,
a production identity proxy, or a public deployment. The independent agent used the
same model family and its recorded answers are a regression input.

## How to repeat it

From the repository root with Chrome installed and the service dependencies available,
run the browser exercise and check the answers against the current sample.

```sh
node apps/api/test/browser.mjs
LCL_AUDIENCE_ANSWERS="$PWD/apps/agent-kit/evaluations/independent.json" make agent-kit
```

For discovery use `lonely-chart init ../lonely-wiki --scope packages/core/src --out wiki-story --id lonely-wiki`
with a clean checkout of the revision above, then build the document with
`--html --package` and validate the resulting package.
