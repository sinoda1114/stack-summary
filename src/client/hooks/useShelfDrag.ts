import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { followPointer } from "../pointerDrag";

export type ShelfDrop =
  | { kind: "tech"; techId: string; fromId: string | null; toId: string }
  | { kind: "subcategory"; id: string; categoryId: string; afterId: string | null };

type Held = { kind: "tech" | "subcategory"; id: string; fromId: string | null; label: string; element: HTMLElement };

/**
 * 棚の中の技術([data-tech])と小分類の取っ手([data-grip])を、マウスでつかんで動かす。
 * 数百件の技術を動かすたびに描き直さないよう、つかんでいる間の印は DOM の属性で付ける。
 * 指の操作は画面のスクロールと区別できないので扱わない。
 */
export function useShelfDrag(onDrop: (drop: ShelfDrop) => void): (event: ReactPointerEvent<HTMLElement>) => void {
  const drop = useRef(onDrop);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => {
    drop.current = onDrop;
  }, [onDrop]);
  useEffect(() => () => stop.current?.(), []);

  return (event) => {
    if (event.button !== 0 || event.pointerType === "touch" || stop.current !== null) {
      return;
    }
    const held = heldBy(event.target as Element);
    if (held === null) {
      return;
    }
    const shelves = event.currentTarget;
    stop.current = followPointer(
      event,
      { element: held.element, ghost: held.label, locate: (x, y) => locate(shelves, held, x, y) },
      (result) => {
        stop.current = null;
        if (result !== null) {
          drop.current(result);
        }
      },
    );
  };
}

function heldBy(target: Element): Held | null {
  const row = target.closest<HTMLElement>("[data-row]");
  const tech = target.closest<HTMLElement>("[data-tech]");
  if (row === null) {
    return null;
  }
  if (tech !== null) {
    return {
      kind: "tech",
      id: tech.dataset.tech ?? "",
      fromId: row.dataset.row || null,
      label: tech.firstElementChild?.textContent ?? "",
      element: tech,
    };
  }
  if (target.closest("[data-grip]") === null) {
    return null;
  }
  return {
    kind: "subcategory",
    id: row.dataset.row ?? "",
    fromId: null,
    label: row.querySelector(".shelf-label")?.textContent ?? "",
    element: row,
  };
}

/** 今の位置で放したときの置き場所。置けるときは、そこに印を付ける。 */
function locate(shelves: HTMLElement, held: Held, x: number, y: number): ShelfDrop | null {
  const under = document.elementFromPoint(x, y);
  if (under === null || !shelves.contains(under)) {
    return null;
  }
  const row = under.closest<HTMLElement>("[data-row]");
  if (held.kind === "tech") {
    const toId = row?.dataset.row;
    // 行の中の並びはスターで決まるので、動かせるのは別の行だけにする。
    if (row === null || !toId || toId === held.fromId) {
      return null;
    }
    row.setAttribute("data-drop", "over");
    return { kind: "tech", techId: held.id, fromId: held.fromId, toId };
  }
  const shelf = under.closest<HTMLElement>("[data-category]");
  const categoryId = shelf?.dataset.category;
  if (shelf === null || !categoryId) {
    return null;
  }
  const rows = [...shelf.querySelectorAll<HTMLElement>("[data-row]")].filter(
    (item) => item !== held.element && item.dataset.row !== "",
  );
  const after = lastBefore(rows, (box) => y > box.top + box.height / 2);
  mark(after, rows[0]);
  return { kind: "subcategory", id: held.id, categoryId, afterId: after?.dataset.row ?? null };
}

function lastBefore(items: readonly HTMLElement[], isBefore: (box: DOMRect) => boolean): HTMLElement | undefined {
  const next = items.findIndex((item) => !isBefore(item.getBoundingClientRect()));
  return next === -1 ? items.at(-1) : items[next - 1];
}

function mark(after: HTMLElement | undefined, first: HTMLElement | undefined): void {
  if (after === undefined) {
    first?.setAttribute("data-drop", "before");
  } else {
    after.setAttribute("data-drop", "after");
  }
}
