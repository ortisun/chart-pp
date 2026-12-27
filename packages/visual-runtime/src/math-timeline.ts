// Record the declarative mathematics vocabulary with the same timeline engine as the
// gallery. The story runtime can also ask `mathMarks` for one sought frame directly.
import type { Math as MathStudy } from "@lonely-chart/contracts";

import type { Mark, Projection } from "./marks.ts";
import { linear } from "./math/rate.ts";
import { Mobject } from "./mobject/mobject.ts";
import { ValueTracker } from "./mobject/numbers.ts";
import { mathMarks } from "./studies.ts";
import type { Stage } from "./timeline/stage.ts";

class PlannedMark extends Mobject {
  mark: Mark | null = null;

  constructor(readonly key: string, update: () => readonly Mark[]) {
    super();
    this.name = key;
    this.mark = update().find((mark) => mark.key === key) ?? null;
    this.addUpdater((object) => {
      (object as PlannedMark).mark = update().find((mark) => mark.key === key) ?? null;
    });
  }

  override toMark(_projection: Projection, _key: string): Mark | null {
    return this.mark ? { ...this.mark } : null;
  }
}

/**
 * Put one math study on a stage. Four sections mirror the four authored scenes of Essence
 * of Derivatives, and every mark comes from the same pure frame function as the player.
 */
export function constructMathStudy(stage: Stage, study: MathStudy): void {
  const run = new ValueTracker(2);
  const formula = new ValueTracker(0);
  const current = () => mathMarks(study, run.getValue(), formula.getValue());
  const keys = new Set<string>();
  for (const h of [0, 0.2, 2]) {
    for (let at = 0; at < study.formulas.length; at += 1) {
      for (const mark of mathMarks(study, h, at)) keys.add(mark.key);
    }
  }
  const drawing = new Mobject().add(...[...keys].map((key) => new PlannedMark(key, current)));
  stage.add(drawing, run, formula);
  stage.nextSection("A line through two points");
  stage.wait(3, { caption: "The curve gives height at any horizontal position. The secant slope is the rise over the run." });
  stage.nextSection("Expand the square");
  stage.play(formula.animate.setValue(1), { runTime: 1.5, rateFunc: linear, caption: "Expand the polynomial. The identified terms move to their new occurrences." });
  stage.wait(2);
  stage.nextSection("Cancel the common factor");
  stage.play(formula.animate.setValue(2), { runTime: 1.5, rateFunc: linear, caption: "For a nonzero run, cancel the common factor and keep the condition beside the checked step." });
  stage.wait(2);
  stage.nextSection("The tangent at one");
  stage.play(run.animate.setValue(0), { runTime: 6, rateFunc: linear, caption: "As h approaches zero, the secant becomes the limiting tangent." });
  stage.wait(2);
}
