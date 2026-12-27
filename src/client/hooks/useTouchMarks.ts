import { useCallback, useEffect, useRef, useState } from "react";
import type { TouchActions } from "../components/TouchTechItem";
import type { Mark } from "../mark";

const NONE: ReadonlySet<string> = new Set();

/** スマホ幅で付けている途中の形。同時には 1 つだけ。 */
export type TouchMarking =
  | { kind: "palette"; techId: string; at: { x: number; y: number }; itemId: string }
  | { kind: "sheet"; techId: string }
  | { kind: "bar"; mark: Mark };

/** スマホ幅での付け方。長押しでパレット、タップで下から開く窓、バーで選んだ後のタップで直接付ける。 */
export function useTouchMarks(options: {
  enabled: boolean;
  /** 付けている間は true。描くたびに変わらない関数を渡す。 */
  onPanel: (open: boolean) => void;
  onMark: (techId: string, mark: Mark) => void;
}) {
  const { enabled, onPanel, onMark } = options;
  const [marking, begin] = useState<TouchMarking | null>(null);
  // 絞り込みから外れてもすぐには消さない技術。消すと、続けてタップした指が隣の技術に当たる。
  const [kept, setKept] = useState(NONE);
  const setMarking = useCallback((next: TouchMarking | null) => {
    begin(next);
    setKept(NONE);
  }, []);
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
    onTap: (tech) => (marking?.kind === "bar" ? onMark(tech.id, marking.mark) : setMarking({ kind: "sheet", techId: tech.id })),
    onHold: marking?.kind === "bar" ? null : (tech, at, itemId) => setMarking({ kind: "palette", techId: tech.id, at, itemId }),
    heldItem: marking?.kind === "palette" ? marking.itemId : null,
  };
  return {
    marking,
    setMarking,
    actions,
    kept,
    keep: (techId: string) => setKept((current) => new Set(current).add(techId)),
  };
}
