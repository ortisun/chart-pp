---
title: "Run your first chart++ story"
type: tutorial
area: guide
date: 2026-12-28
summary: "Build chart++ 0.1.0, validate and play the included example, open it in the studio, and export it as one offline HTML file."
---

# Run your first chart++ story

This tutorial takes chart++ 0.1.0 from a source checkout to a story that plays in a browser.
You validate the included OSI Model example, open it in the player and the studio, and export
it as one offline HTML file. The steps take about ten minutes after Rust has been installed.

## Before you start

Install Git, Rust 1.98 or later, and a current browser. You do not need Node.js to follow this
tutorial because the command carries the player and the studio.

Check Git and Rust:

```bash
git --version
rustc --version
cargo --version
```

The run used to check this tutorial printed:

```text
git version 2.50.1 (Apple Git-155)
rustc 1.98.0 (88d9e12ae 2026-08-18)
cargo 1.98.0 (797e8a9bc 2026-08-05)
```

Newer compatible versions can print different version and build identifiers.

## Step 1: Clone and build chart++

Clone the repository and build the release form of the command:

```bash
git clone --branch v0.1.0 https://github.com/ortisun/chart-pp.git
cd chart-pp
cargo build --release -p chart-pp
```

Cargo writes the command to `target/release/chart-pp`. A completed build ends with a line like
this one from the checked run:

```text
Finished `release` profile [optimized] target(s) in 0.17s
```

The time varies by machine. Keep the current directory at the root of the clone for the rest
of the tutorial.

## Step 2: Validate the example

Validate the included OSI Model document before you play it:

```bash
target/release/chart-pp validate examples/golden/osi-model
```

```text
Checked 1 file: no problems.
```

The compiler has read the document and every local file it names. A document with an error
prints a diagnostic and is not ready to play. [Check a document](language/check-a-document.md)
explains the diagnostic format and exit status.

## Step 3: Play the story

Start the local server on a free port:

```bash
target/release/chart-pp serve examples/golden/osi-model --port 0
```

The command prints two addresses with a random port and secret:

```text
Serving `examples/golden/osi-model` at http://127.0.0.1:<port>/<secret>/
Open http://127.0.0.1:<port>/<secret>/studio/ to start a story or edit one in the studio, or the first address to play the documents. Both work for this session only. Press Control-C to stop.
```

Open the first address in a browser, choose **The OSI Model**, and press **Play**. Use
**Previous** and **Next** to move between scenes. The server listens only on this computer,
and the address stops working when the command stops. [Play a story](player/play-a-story.md)
describes every player control and keyboard command.

## Step 4: Open the studio

Keep the server running and open the second address, the one that ends in `/studio/`. Choose
`document.lcl.xml` from the list. The studio shows the source beside the rendered story and
reports compiler problems as you edit.

Change the document title, wait for the preview to update, and use **Save** only if you want
to keep the change in the clone. [Open a document in the studio](studio/open-a-document-in-the-studio.md)
explains the editor, canvas, inspector, save states, and file-conflict warning.

Return to the terminal and press Control-C when you finish with the player and studio.

## Step 5: Export one offline file

Build the same story with an offline HTML file:

```bash
target/release/chart-pp build --html examples/golden/osi-model
```

```text
Wrote `examples/golden/osi-model/document.plan.json`.
Wrote `examples/golden/osi-model/document.html`.
Each offline file carries the text of its document, comments included, to edit it. Write one without it for an audience with `--play-only`.
Checked 1 file: no problems. Built 1 plan.
```

Open `examples/golden/osi-model/document.html` in a browser. It plays without the server and
makes no network request. The file includes the document source and compiler so that **Edit**
can make a new copy. Use `--play-only` with `--html` when an audience should receive the story
without its source or editor. [Share a story as one file](player/share-a-story-as-one-file.md)
explains both forms and their limits.

## What you have now

You have a release build of the chart++ 0.1.0 command, a checked source document, its JSON
plan, and an offline HTML file. You have also used the same story in the player and the
studio. The [command reference](../reference/commands.md) lists every command and option.

## Limits

*   The first build downloads Rust dependencies when they are not already cached.
*   `serve` is a local preview. It listens on `127.0.0.1` and is not a publishing server.
*   The editable offline file contains the source and its comments. Use `--play-only` before
    sharing a file whose source should stay private.
*   This tutorial uses an included example. Start from a repository with `chart-pp init` after
    reading [Discover a repository](repository/discover-a-repository.md).

## Where to go next

*   [Write a document in XML](language/write-a-document-in-xml.md) to create and structure
    your own LCL document.
*   [Preview a folder with serve](player/preview-a-folder-with-serve.md) to work on several
    stories in one folder.
*   [Build a plan](language/build-a-plan.md) to learn what the player receives from the
    compiler.

## History

| Date | What changed |
|---|---|
| 2026-12-28 | First written for chart++ 0.1.0. |
