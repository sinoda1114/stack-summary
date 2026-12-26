import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";
import { ignoreNextClick } from "../pointerDrag";

const HOLD_MS = 500;
const MOVE_LIMIT = 10;
/** 指を離してから click が来るまでの長さの見込み。 */
const TAP_CLICK_MS = 100;

/** 右クリックと、指での長押し。iPad の Safari は長押しで contextmenu を出さないので、時間を計る。 */
export function useLongPress(onPress: (at: { x: number; y: number }) => void) {
  const held = useRef<{ x: number; y: number; timer: number } | null>(null);
  const byTouch = useRef(false);
  const open = (at: { x: number; y: number }) => {
    if (byTouch.current) {
      // 指を離したときの click で、スターを付けない。
      const released = new AbortController();
      const options = { signal: released.signal };
      window.addEventListener(
        "pointerup",
        () => {
          released.abort();
          ignoreNextClick(TAP_CLICK_MS);
        },
        options,
      );
      // 指がずれて画面送りに変わると click は来ない。次に押したものを無視しない。
      window.addEventListener("pointercancel", () => released.abort(), options);
    }
    onPress(at);
  };
  const cancel = () => {
    window.clearTimeout(held.current?.timer);
    held.current = null;
  };
  useEffect(() => cancel, []);

  return {
    onContextMenu(event: MouseEvent): void {
      event.preventDefault();
      // Android では長押しの途中に来る。二重に開かない。
      cancel();
      open({ x: event.clientX, y: event.clientY });
    },
    onPointerDown(event: PointerEvent): void {
      cancel();
      byTouch.current = event.pointerType === "touch";
      if (!byTouch.current) {
        return;
      }
      const at = { x: event.clientX, y: event.clientY };
      const timer = window.setTimeout(() => {
        held.current = null;
        open(at);
      }, HOLD_MS);
      held.current = { ...at, timer };
    },
    onPointerMove(event: PointerEvent): void {
      if (held.current !== null && Math.hypot(event.clientX - held.current.x, event.clientY - held.current.y) > MOVE_LIMIT) {
        cancel();
      }
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
  };
}
