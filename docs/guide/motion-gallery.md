---
title: "Motion gallery"
type: guide
area: guide
date: 2026-12-28
summary: "Compare sixty entrance and exit effects, preview them in the inspector and time them in XML or YAML."
---

# Motion gallery

Choose a movement by what you want the viewer to follow. **Travel** brings a new service into the diagram. **Wipes** can uncover one part of a drawing at a time. For a quiet change, keep **Fade only**.

## Try an effect in Studio

1. Open a canvas and choose a moment in **Inspector → In this scene**. Select one box.
2. Under **Entrance effect** for a hidden box or **Exit effect** for a visible one, choose a family and an effect. Choose **Preview** to watch it again.
3. Choose **Show it** or **Hide it** to add the action. Open that action in the inspector to change its duration or easing. The initial duration for a preset is 900 ms.

[![The inspector shows Rotation and Spiral selected, a preview and the Show it button.](../assets/tour/effects.jpg)](../assets/tour/effects.jpg)

Each of the six clips below shows ten entrances, a pause, then the same motions in reverse. The text stays in place so you can compare them. Choose **Stop animation** for a still or **Download GIF** to keep a clip. Reduced motion starts with stills.

## Travel

Move Salesforce, Jira and other marks into their places. The direction names describe the entrance. The chevron stretches as it glides and the shield grows as it launches.

![Travel effects in two rows, from left to right. Rise, Drop, Slide left, Slide right, North east, North west, South east, South west, Glide, Launch.](../assets/tour/travel.png)

[Download GIF](../assets/tour/travel.gif)

`rise` · `drop` · `slide-left` · `slide-right` · `north-east` · `north-west` · `south-east` · `south-west` · `glide` · `launch`

## Scale

Compare the size changes of ten infrastructure symbols. Flip X compresses height and Flip Y compresses width. These are flat projections.

![Scale effects in two rows, from left to right. Pop, Zoom, Grow, Flip X, Flip Y, Stretch X, Stretch Y, Corner, Unfold, Squeeze.](../assets/tour/scale.png)

[Download GIF](../assets/tour/scale.gif)

`pop` · `zoom` · `grow` · `flip-x` · `flip-y` · `stretch-x` · `stretch-y` · `corner` · `unfold` · `squeeze`

## Rotation

Follow the pivot of a UML symbol or arrow. Roll rotates during travel, while Hinge keeps the left edge’s midpoint fixed.

![Rotation effects in two rows, from left to right. Spin, Spiral, Roll, Swing, Tilt, Hinge, Cartwheel, Pendulum, Tumble, Corkscrew.](../assets/tour/rotation.png)

[Download GIF](../assets/tour/rotation.gif)

`spin` · `spiral` · `roll` · `swing` · `tilt` · `hinge` · `cartwheel` · `pendulum` · `tumble` · `corkscrew`

## Elastic

Watch the outline of a star settle. Spring overshoots the final size. Rubber widens as it shortens. Shake moves only sideways.

![Elastic effects in two rows, from left to right. Bounce, Spring, Rubber, Jelly, Shake, Wobble, Pulse, Heartbeat, Ricochet, Snap.](../assets/tour/elastic.png)

[Download GIF](../assets/tour/elastic.gif)

`bounce` · `spring` · `rubber` · `jelly` · `shake` · `wobble` · `pulse` · `heartbeat` · `ricochet` · `snap`

## Paths

Follow ten BPMN symbols along different paths. Arc crosses the scene in a curve, Orbit approaches the center in a spiral and Loop returns to its starting point.

![Paths effects in two rows, from left to right. Arc, Vault, Orbit, Wave, Zigzag, Loop, Drift, Float, Swoop, Boomerang.](../assets/tour/paths.png)

[Download GIF](../assets/tour/paths.gif)

`arc` · `vault` · `orbit` · `wave` · `zigzag` · `loop` · `drift` · `float` · `swoop` · `boomerang`

## Wipes

Watch a mask uncover each diagram symbol. Curtain opens from the center toward the sides. Shutter opens toward the top and bottom.

![Wipes effects in two rows, from left to right. Wipe left, Wipe right, Wipe up, Wipe down, Iris, Diamond, Curtain, Shutter, Diagonal, Pinhole.](../assets/tour/wipes.png)

[Download GIF](../assets/tour/wipes.gif)

`wipe-left` · `wipe-right` · `wipe-up` · `wipe-down` · `iris` · `diamond` · `curtain` · `shutter` · `diagonal` · `pinhole`

## Write a motion

Here the box named `worker` rises, stays for a second and leaves with a wipe. Add these actions to a scene where the view contains that box.

```xml
<actions>
  <reveal target="worker" duration="900ms" motion="rise" easing="cubic-out"/>
  <wait duration="1s"/>
  <hide target="worker" duration="700ms" motion="wipe-right" easing="sine-in"/>
</actions>
```

The same scene accepts YAML.

```yaml
actions:
  - reveal: {target: worker, motion: rise, duration: 900ms, easing: cubic-out}
  - wait: 1s
  - hide: {target: worker, motion: wipe-right, duration: 700ms, easing: sine-in}
```

Each effect adds motion to a fade. Omit `motion` to keep just the fade. Lines and connectors fade in place and stay routed to the settled positions. **Reduce motion** in the player keeps the timing and removes the transforms and masks. The inspector respects the device setting when previewing.

Choose `linear` for even progress. The original `ease-in`, `ease-out` and `ease-in-out` remain available. For the new curves, append `-in`, `-out` or `-in-out` to `sine`, `cubic` or `quint`. The larger powers concentrate the change into a shorter interval. See [the plan](../reference/plan.md).

## Play the whole gallery

Open **Assets → Motion gallery** in the [showroom](player/browse-the-showroom.md) or run this command from the repository root after the [quick start](quick-start.md).

```bash
chart-pp serve examples
```

Open **Motion gallery** in the browser. The [source document](https://github.com/ortisun/chart-pp/blob/develop/examples/motion-gallery/document.lcl.xml) is ready to copy. Use the arrow keys to compare scenes. Find marks under **Assets → Logos** and diagrams under **Assets → Shapes**. The [asset drawer guide](studio/place-an-asset-from-the-drawer.md) covers search and placement. Follow each owner's usage guidelines when publishing a diagram that includes a mark.

## History

| Date | What changed |
|---|---|
| 2026-12-28 | Added a reusable six-scene example, sixty presets and nine additional timing curves. |
