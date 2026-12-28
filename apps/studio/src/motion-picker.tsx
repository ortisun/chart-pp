import type { Motion } from "@chart-pp/contracts";
import { Button } from "@chart-pp/design-system";
import { ease, MOTIONS, MOTION_FAMILIES, motionClip, motionTransform } from "@chart-pp/visual-runtime";
import { useEffect, useState } from "react";

/** Preview the same transform, clipping and timing as the action that will be inserted. */
export function MotionPicker({ hide, value, onChange }: {
  readonly hide: boolean;
  readonly value: Motion | undefined;
  readonly onChange: (value: Motion | undefined) => void;
}) {
  const family = Object.entries(MOTION_FAMILIES).find(([, ids]) => ids.some((id) => id === value));
  const choose = (id: Motion | undefined) => {
    onChange(id);
    replay((n) => n + 1);
  };
  const [play, replay] = useState(0);
  const [progress, setProgress] = useState(1);
  useEffect(() => {
    if (!play || typeof requestAnimationFrame === "undefined") return;
    const preference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const start = performance.now();
    let frame: number;
    function draw(now: number) {
      const time = Math.max(0, (now - start) / 900);
      const fraction = ease(hide ? "ease-in" : "ease-out", time);
      setProgress(time >= 1.25 ? 1 : hide ? 1 - fraction : fraction);
      if (time < (hide ? 1.25 : 1)) frame = requestAnimationFrame(draw);
    }
    if (preference?.matches) {
      setProgress(1);
      return;
    }
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [play, hide]);
  const pose = value && { style: value, progress };
  return (
    <>
      <strong>{hide ? "Exit effect" : "Entrance effect"}</strong>
      <div className="studio-adding-buttons" role="group" aria-label="Effect family">
        <button type="button" className="studio-category" aria-pressed={!family} onClick={() => choose(undefined)}>Fade only</button>
        {Object.entries(MOTION_FAMILIES).map(([name, ids]) => (
          <button type="button" className="studio-category" key={name} aria-pressed={family?.[0] === name}
            onClick={() => choose(ids[0])}>{name}</button>
        ))}
      </div>
      {family ? (
        <div className="studio-effects" role="group" aria-label={family[0] + " effects"}>
          {family[1].map((id) => (
            <button type="button" className="studio-category" key={id} aria-pressed={id === value}
              onClick={() => choose(id)}>{MOTIONS[id]}</button>
          ))}
        </div>
      ) : null}
      <div className="studio-motion-preview">
        <svg aria-hidden="true" viewBox="0 0 120 58" width="120" height="58">
          <g transform="translate(42 11)">
            <g opacity={progress} transform={pose ? motionTransform(pose, 36, 36) : undefined} clipPath={pose ? motionClip(pose) || undefined : undefined}>
              <rect width="36" height="36" rx="9" fill="currentColor" />
              <path d="M9 19 l6 6 12 -14" stroke="var(--lc-color-text-on-accent)" strokeWidth="3" fill="none" />
            </g>
          </g>
        </svg>
        <Button variant="quiet" onPress={() => replay((n) => n + 1)}>Preview</Button>
      </div>
    </>
  );
}
