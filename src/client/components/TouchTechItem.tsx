import { useEffect, useId, useRef } from "react";
import { useLongPress } from "../hooks/useLongPress";
import type { OverviewTech } from "../shelf";
import { starStyle } from "../starColor";
import { TechName } from "./TechName";

/** スマホ幅で技術を触ったときの動き。 */
export type TouchActions = {
  onTap: (tech: OverviewTech) => void;
  /** バーで付けるものを選んでいる間は、長押しを使わないので null。 */
  onHold: ((tech: OverviewTech, at: { x: number; y: number }, itemId: string) => void) | null;
  /** 長押しで選んでいる途中のボタン。同じ技術が別の小分類にも並ぶので、技術の id では見分けない。 */
  heldItem: string | null;
};

const HOLD_MS = 380;

/** スマホ幅の全体図の技術 1 件。タップと長押しで、スターと状態を付ける。 */
export function TouchTechItem({ tech, touch }: { tech: OverviewTech; touch: TouchActions }) {
  const { onTap, onHold } = touch;
  const itemId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const longPress = useLongPress((at) => onHold?.(tech, at, itemId), HOLD_MS);
  const shown = useRef(tech);
  useEffect(() => {
    const before = shown.current;
    shown.current = tech;
    const changed = before.stars !== tech.stars || before.status !== tech.status;
    if (changed && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      button.current?.animate?.({ transform: ["scale(1)", "scale(1.12)", "scale(1)"] }, 280);
    }
  }, [tech]);
  return (
    <button
      {...(onHold === null ? {} : longPress)}
      ref={button}
      type="button"
      className="tech-item touch-tech"
      data-tech={tech.id}
      data-held={touch.heldItem === itemId || undefined}
      style={starStyle(tech.stars)}
      onClick={() => onTap(tech)}
    >
      <TechName tech={tech} />
    </button>
  );
}
