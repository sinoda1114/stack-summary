import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";
import { ignoreNextClick } from "../pointerDrag";

const HOLD_MS = 500;
const MOVE_LIMIT = 10;
/** 指を離してから click が来るまでの長さの見込み。 */
const TAP_CLICK_MS = 100;

/** 右クリックと、指での長押し。iPad の Safari は長押しで contextmenu を出さないので、時間を計る。 */
export function useLongPress(onPress: (at: { x: number; y: number }) => void, holdMs = HOLD_MS) {
  const held = useRef<{ x: number; y: number; timer: number } | null>(null);
  const byTouch = useRef(false);
  const opened = useRef(false);
  const pointer = useRef(0);
  const open = (at: { x: number; y: number }) => {
    opened.current = true;
    if (byTouch.current) {
      // 指を離したときの click で、スターを付けない。
      const released = new AbortController();
      const options = { signal: released.signal };
      window.addEventListener(
        "pointerup",
        (event) => {
          if (event.pointerId !== pointer.current) {
            return;
          }
          released.abort();
          ignoreNextClick(TAP_CLICK_MS);
        },
        options,
      );
      // 指がずれて画面送りに変わると click は来ない。次に押したものを無視しない。
      window.addEventListener("pointercancel", (event) => event.pointerId === pointer.current && released.abort(), options);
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
      // Android では長押しの途中か、開いた後に来る。二重に開かない。
      cancel();
      if (byTouch.current && opened.current) {
        return;
      }
      open({ x: event.clientX, y: event.clientY });
    },
    onPointerDown(event: PointerEvent): void {
      cancel();
      if (!event.isPrimary) {
        return;
      }
      pointer.current = event.pointerId;
      byTouch.current = event.pointerType === "touch";
      opened.current = false;
      if (!byTouch.current) {
        return;
      }
      const at = { x: event.clientX, y: event.clientY };
      const timer = window.setTimeout(() => {
        held.current = null;
        open(at);
      }, holdMs);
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
