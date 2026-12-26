import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { OverviewTech } from "../shelf";

/** 指やキーボードで最後に押してから、並べ直すまでの時間。 */
export const STAR_ORDER_PAUSE_MS = 1500;

/**
 * スターの多い順の並べ直しを、押し終わるまで待つ。
 * 押すたびに位置が動くと、続けて押したときに別の技術へ当たる。
 * マウスは行から離れたとき、指とキーボードは最後に押してから少し後に並べ直す。「⋯」の窓が開いている間は待つ。
 */
export function useStarOrder() {
  // 並べ直すまでは、押し始める前のスターの数で並べておく。
  const [before, setBefore] = useState<ReadonlyMap<string, number>>(new Map());
  const timer = useRef<number | undefined>(undefined);
  const mouseInRow = useRef(false);
  const panelOpen = useRef(false);

  const settle = useCallback(() => {
    window.clearTimeout(timer.current);
    if (panelOpen.current) {
      return;
    }
    const focused = document.activeElement;
    const row = focused?.closest("[data-row]");
    flushSync(() => setBefore((current) => (current.size === 0 ? current : new Map())));
    if (focused?.isConnected === false) {
      // 「ほか n」の中へ下がって消えた。キーボードの位置を失わないようにする。
      row?.querySelector<HTMLElement>(".shelf-more")?.focus({ preventScroll: true });
    }
  }, []);

  const settleSoon = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(settle, STAR_ORDER_PAUSE_MS);
  }, [settle]);

  const onPanel = useCallback(
    (open: boolean) => {
      panelOpen.current = open;
      // 窓は、別の技術を押し始めたときにも閉じる。その場で並べ直すと、押した先が入れ替わる。
      if (!open && !mouseInRow.current) {
        settleSoon();
      }
    },
    [settleSoon],
  );

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return {
    /** 並びを決めるスターの数。 */
    starsForOrder: (tech: OverviewTech) => before.get(tech.id) ?? tech.stars,
    /** スターを変える前に呼ぶ。 */
    hold(tech: OverviewTech, byKeyboard: boolean): void {
      setBefore((current) => (current.has(tech.id) ? current : new Map(current).set(tech.id, tech.stars)));
      window.clearTimeout(timer.current);
      if (byKeyboard || !mouseInRow.current) {
        settleSoon();
      }
    },
    onPanel,
    /** 指を離したときにも pointerleave が来るので、マウスだけを見る。 */
    onRowPointer(pointerType: string, inside: boolean): void {
      if (pointerType !== "mouse") {
        return;
      }
      mouseInRow.current = inside;
      if (inside) {
        // 窓を閉じた後などの待ち時間が残っていても、触れている間は動かさない。
        window.clearTimeout(timer.current);
      } else {
        settle();
      }
    },
  };
}

export type StarOrder = ReturnType<typeof useStarOrder>;
