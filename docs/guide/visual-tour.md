---
title: "A visual tour of chart++"
type: guide
area: guide
date: 2026-12-28
summary: "Watch a packet cross a network, open the story in Studio, inspect a tangent, enter a Kubernetes Pod and follow synthetic candles."
---

# A visual tour of chart++

Watch four stories from the example collection. Each GIF shows a short part of the player. Stop an animation to inspect the still image or download the GIF for a presentation. If your device requests reduced motion, choose **Play animation** to start one.

Want to animate your own canvas? [Compare sixty effects in the motion gallery](motion-gallery.md).

## Follow a message

Open **The OSI model, and what TCP/IP implements**. In **Down the sender** each layer adds information to the message. Watch it cross the cable as bits. At the receiver, the layers remove the information in reverse order.

![A message descends the sender’s network stack, crosses the cable as bits and rises through the receiver’s layers.](../assets/tour/packet.png)

[Download GIF](../assets/tour/packet.gif)

In the [player](player/play-a-story.md), drag the time control under the canvas to examine a single step. The blue outline marks the active layer.

[![Player paused on Down the sender with Transport highlighted and the time control below the diagram.](../assets/tour/packet-player.jpg)](../assets/tour/packet-player.jpg)

## Edit the model

Choose **Open in the studio** beside the OSI story. Turn on **Code** to compare the XML on the left with the rendered layers. Select **Two hosts** in the storyboard to see how the next scene uses the same model.

[![Studio with the OSI source on the left, the seven layers on the canvas and the six scene cards below.](../assets/tour/source.jpg)](../assets/tour/source.jpg)

See [the Studio guide](studio/open-a-document-in-the-studio.md) to learn how to check edits before saving.

## Bring two points together

Open **Essence of Derivatives** and select **The tangent at one**. The orange point approaches the blue point on the parabola. As the horizontal step approaches zero, the slope approaches 1.

![The secant through two points on a parabola approaches the tangent at x = 1 as h decreases from 2 to 0.](../assets/tour/slope.png)

[Download GIF](../assets/tour/slope.gif)

Move **Horizontal step h** to 2 and then to 0. The line at zero uses the derivative. [Build a mathematics study](language/write-a-mathematics-study.md) explains how the formula and the plot stay in sync.

## Look inside a Pod

Open **Kubernetes internals, from a Deployment to a running container**. In **Into a node**, the camera follows the second worker. **Into a Pod** reveals the web container and its log agent. Watch the status change as the containers start.

![The camera moves inside worker-2 and then into web-2, revealing the web and log-agent containers.](../assets/tour/pods.png)

[Download GIF](../assets/tour/pods.gif)

In the player, choose **What if a container crashes?** to explore recovery. [Take a choice](player/play-a-story.md#take-a-choice) explains how to return to the main story.

## Replay synthetic candles

Open **Market Structure and Trading**. Follow the blue marker above the fifth candle, then watch the next candles reverse direction. The example uses a synthetic series and simulated fills. The GIF speeds up the replay.

![A synthetic series of thirteen candles shows an initial breakout, a reversal and a second attempt.](../assets/tour/candles.png)

[Download GIF](../assets/tour/candles.gif)

Use **Completed candles** in the [interactive study](player/play-a-story.md#explore-the-two-studies) to compare the fifth and seventh candles without revealing the later ones.

## Run these examples

Follow the [quick start](quick-start.md) to build the command. From the repository root, serve the example collection.

```sh
target/release/chart-pp serve examples/golden --port 0
```

Open the first address printed in your terminal. Choose a title to play it or **Open in the studio** to inspect the source. Keep the address private and stop the server with Ctrl+C when finished.

## History

| Date | What changed |
|---|---|
| 2026-12-28 | Linked the motion gallery. |
| 2026-12-28 | Add four animated examples and compare the OSI player with Studio. |
