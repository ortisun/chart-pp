// This module also runs in a blank Chromium page. Keep its only input serializable.
import type { Plan } from "@lonely-chart/contracts";
import { frameAt, PlanIndex } from "@lonely-chart/visual-runtime";

/** Collect a story's step boundaries, including the waits that the compiler folds into a scene. */
export function schedule(plan: Plan) {
  let elapsed = 0;
  const starts = new Set<number>();
  for (const scene of plan.stories[0]!.scenes) {
    starts.add(elapsed);
    for (const step of scene.steps) {
      starts.add(elapsed + step.startMs);
      if (step.startMs + step.durationMs < scene.durationMs) starts.add(elapsed + step.startMs + step.durationMs);
    }
    elapsed += scene.durationMs;
  }
  return { starts: [...starts], duration: elapsed };
}

/** Convert the gallery's absolute time into the path and scene time used by the player. */
export function frames(plan: Plan, samples: number[]) {
  const index = new PlanIndex(plan);
  const story = plan.stories[0]!;
  return samples.map((time) => {
    const path: string[] = [];
    for (const scene of story.scenes) {
      path.push(scene.id);
      if (time <= scene.durationMs) {
        return [...frameAt(index, { story: story.id, path, timeMs: time }).marks].sort((a, b) => a.key.localeCompare(b.key));
      }
      time -= scene.durationMs;
    }
    throw new Error("Time outside the study.");
  });
}
