---
title: "Present the flows of a repository"
type: guide
area: repository
date: 2026-12-26
summary: "Turn the payment sample into a walkthrough or an overview, choose a slide budget and follow an optional sequence."
---

# Present the flows of a repository

Use [discovery](discover-a-repository.md) to explain a request from its entry point to its
last decision. The story draws on the code at a particular revision. It can tell you which
calls the tracer followed. Only a test or a capture can tell you what ran.

## Make a short presentation

From the root of the checkout, choose a fresh output folder and run these commands.

```bash
lonely-chart discover examples/repositories/payment-platform --pattern flows --form overview --slides 8 --out target/tour/document.lcl.xml
lonely-chart build --html target/tour/document.lcl.xml
```

Discovery reports `Read 14 of 15 files and 620 of 620 lines of source`. The build ends with
`Checked 1 file: no problems. Built 1 plan.` Open `target/tour/document.html`. The opening
shows the revision, coverage and operation counts. Choose **Continue** to follow the
short path. At **Other operations**, choose **Follow capture** to take a detour. After that
sequence the story returns to the same destination as **Continue**. Choose **More diagrams**
to find the remaining detours when they take more than one page.

The budget counts the opening and the evidence at the end. It leaves the detours out.
The scene list includes them, so it can be longer than the budget. The overview uses at
most eight slides on its main path. A walkthrough allows more room for the decisions.

## Show the decisions

Run the same commands with `--form walkthrough`, remove `--slides 8` and change both
paths to use a fresh folder. A walkthrough defaults to twenty slides. On the payment
sample, look at the payment states. Authorization can fail. Compare the checks for capture
and refund. The former limits what the issuer can take, the latter what can go back.

The last slide lists gaps, inferred matches, unread file kinds and embedded scripts.
Read [the flows](../../reference/flows.md) for the exact call where each walk stopped.
For a presentation with an author's own words, open
[Payment Lifecycle](https://github.com/ortisun/lonely-chart/tree/develop/examples/golden/payment-lifecycle)
in the showroom. Its first story uses a capture, a BPMN process and the diagrams of the
generated layer. The layer and the author's changes stay in separate files.

## Choose another form or correct an error

| What happens | What to do |
|---|---|
| The repository has no operation with a module map | Use `--pattern code` alone to reveal the exported declarations and their calls. Discovery chooses this automatically when you give no presentation options. |
| The slide count is refused | Choose 4 to 8 for an overview or 4 to 100 for a walkthrough. |
| A file already exists | Choose a fresh folder. To replace a layer, follow [Correct a generated story](correct-a-generated-story.md) and repeat the presentation options when regenerating. |
| Several operations share a path | Look for the drawing of their different decisions. The full sequence can also appear as a choice. |

## Related pages

*   [Commands](../../reference/commands.md#discover)
*   [How discovery orders the slides](../../architecture/discovery.md#the-presentation)
*   [Work with an agent](work-with-an-agent.md)

## History

| Date | What changed |
|---|---|
| 2026-12-26 | First written for the two forms of the flows pattern. |
