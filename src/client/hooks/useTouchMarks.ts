import { useCallback, useEffect, useRef, useState } from "react";
import type { TouchActions } from "../components/TouchTechItem";
import type { TechStatus } from "../../shared/labels";

const NONE: ReadonlySet<string> = new Set();

/** スマホ幅で付けている途中の形。同時には 1 つだけ。 */
export type TouchMarking =
  | { kind: "palette"; techId: string; at: { x: number; y: number }; itemId: string }
  | { kind: "sheet"; techId: string };

/** スマホ幅での付け方。長押しでパレット、タップで下から開く窓を出す。 */
export function useTouchMarks(options: {
  enabled: boolean;
  /** 状態の絞り込み。無ければ null。 */
  filter: TechStatus | null;
  /** 付けている間は true。描くたびに変わらない関数を渡す。 */
  onPanel: (open: boolean) => void;
}) {
  const { enabled, filter, onPanel } = options;
  const [marking, begin] = useState<TouchMarking | null>(null);
  // 下から開いた窓で付けている間、絞り込みから外れても消さない技術。絞り込みを変えたら残さない。
  const [kept, setKept] = useState({ filter, ids: NONE });
  const setMarking = useCallback((next: TouchMarking | null) => {
    begin(next);
    setKept((current) => ({ ...current, ids: NONE }));
  }, []);
  if (kept.filter !== filter) {
    setKept({ filter, ids: NONE });
  }
  const active = enabled && marking !== null;
  const holding = useRef(false);
  holding.current = enabled && marking?.kind === "palette";

  useEffect(() => {
    if (!active) {
      return;
    }
    onPanel(true);
    return () => onPanel(false);
  }, [active, onPanel]);

  useEffect(() => {
    if (!enabled) {
      setMarking(null);
      return;
    }
    // iPhone の Safari は、触れる前から付いていないと画面送りを止められない。
    const stopScroll = (event: TouchEvent) => {
      const inPalette = event.target instanceof Element && event.target.closest(".mark-palette") !== null;
      if (holding.current && !inPalette && event.cancelable) {
        event.preventDefault();
      }
    };
    document.addEventListener("touchmove", stopScroll, { passive: false });
    return () => document.removeEventListener("touchmove", stopScroll);
  }, [enabled, setMarking]);

  const actions: TouchActions = {
    onTap: (tech) => setMarking({ kind: "sheet", techId: tech.id }),
    onHold: (tech, at, itemId) => setMarking({ kind: "palette", techId: tech.id, at, itemId }),
    heldItem: marking?.kind === "palette" ? marking.itemId : null,
  };
  return {
    marking,
    setMarking,
    actions,
    kept: kept.ids,
    keep: (techId: string) => setKept((current) => ({ ...current, ids: new Set(current.ids).add(techId) })),
  };
}
