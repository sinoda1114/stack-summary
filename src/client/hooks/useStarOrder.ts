import { useCallback, useEffect, useRef, useState } from "react";
import type { OverviewTech } from "../shelf";

/** 指やキーボードで最後に押してから、並べ直すまでの時間。 */
export const STAR_ORDER_PAUSE_MS = 1500;

/**
 * スターの多い順の並べ直しを、押し終わるまで待つ。
 * 押すたびに位置が動くと、続けて押したときに別の技術へ当たる。
 * マウスは行から離れたとき、指とキーボードは最後に押してから少し後、「⋯」の窓は閉じたときに並べ直す。
 */
export function useStarOrder() {
  // 並べ直すまでは、押し始める前のスターの数で並べておく。
  const [before, setBefore] = useState<ReadonlyMap<string, number>>(new Map());
  const timer = useRef<number | undefined>(undefined);
  const mouseInRow = useRef(false);
  const panelOpen = useRef(false);

  const settle = useCallback(() => {
    window.clearTimeout(timer.current);
    if (!panelOpen.current) {
      setBefore((current) => (current.size === 0 ? current : new Map()));
    }
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return {
    /** 並びを決めるスターの数。 */
    starsForOrder: (tech: OverviewTech) => before.get(tech.id) ?? tech.stars,
    /** スターを変える前に呼ぶ。 */
    hold(tech: OverviewTech, byKeyboard: boolean): void {
      setBefore((current) => (current.has(tech.id) ? current : new Map(current).set(tech.id, tech.stars)));
      window.clearTimeout(timer.current);
      if (byKeyboard || !mouseInRow.current) {
        timer.current = window.setTimeout(settle, STAR_ORDER_PAUSE_MS);
      }
    },
    onPanel(open: boolean): void {
      panelOpen.current = open;
      if (!open) {
        settle();
      }
    },
    /** 指を離したときにも pointerleave が来るので、マウスだけを見る。 */
    onRowPointer(pointerType: string, inside: boolean): void {
      if (pointerType !== "mouse") {
        return;
      }
      mouseInRow.current = inside;
      if (!inside) {
        settle();
      }
    },
  };
}

export type StarOrder = ReturnType<typeof useStarOrder>;
