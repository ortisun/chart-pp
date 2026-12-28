# Payment Lifecycle

Open the checkout, follow Pay through approval, and compare capture with refund.
The six scenes in `document.lcl.xml` use the generated layer of the payment sample,
the capture from fixture 118 and a BPMN drawing of the checkout. The capture shows
one successful run. The drawing follows that path and the alternative of a decline.
The generated decision diagrams show the guards, including the limits on amounts.

From the repository root run `lonely-chart build --html examples/golden/payment-lifecycle/document.lcl.xml`.
Open `document.html` and select the checkout to see the request list and the Pay button.
The layer in `generated/` is the one checked by the discovery tests, with its XSD
address relative to the checkout. The author names the actions in the overrides and
orders the scenes. Regeneration replaces only the layer and its diagrams.

[Present the flows](../../../docs/guide/repository/present-the-flows.md) explains how
to generate an overview or a walkthrough of the same sample.
