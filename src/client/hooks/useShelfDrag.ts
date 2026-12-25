import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

export type ShelfDrop =
  | { kind: "tech"; techId: string; fromId: string | null; toId: string; afterId: string | null }
  | { kind: "subcategory"; id: string; categoryId: string; afterId: string | null };

type Held = { kind: "tech" | "subcategory"; id: string; fromId: string | null; label: string; element: HTMLElement };

const START_DISTANCE = 5;
const SCROLL_EDGE = 64;
const SCROLL_STEP = 14;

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
    stop.current = follow(event.currentTarget, held, event.clientX, event.clientY, (result) => {
      stop.current = null;
      if (result !== null) {
        drop.current(result);
      }
    });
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
      label: tech.textContent ?? "",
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

function follow(
  shelves: HTMLElement,
  held: Held,
  startX: number,
  startY: number,
  finish: (drop: ShelfDrop | null) => void,
): () => void {
  const listeners = new AbortController();
  let x = startX;
  let y = startY;
  let ghost: HTMLElement | null = null;
  let target: ShelfDrop | null = null;
  let frame = 0;

  function clearMarks(): void {
    for (const element of shelves.querySelectorAll("[data-drop]")) {
      element.removeAttribute("data-drop");
    }
  }

  function update(): void {
    if (ghost === null) {
      return;
    }
    ghost.style.transform = `translate(${x + 12}px, ${y + 12}px)`;
    clearMarks();
    target = locate(shelves, held, x, y);
  }

  function tick(): void {
    const step = y < SCROLL_EDGE ? -SCROLL_STEP : y > window.innerHeight - SCROLL_EDGE ? SCROLL_STEP : 0;
    if (step !== 0) {
      window.scrollBy(0, step);
      update();
    }
    frame = requestAnimationFrame(tick);
  }

  function end(result: ShelfDrop | null): void {
    listeners.abort();
    cancelAnimationFrame(frame);
    clearMarks();
    ghost?.remove();
    held.element.removeAttribute("data-held");
    finish(result);
  }

  const options = { signal: listeners.signal };
  window.addEventListener(
    "pointermove",
    (event) => {
      x = event.clientX;
      y = event.clientY;
      if (ghost === null) {
        if (Math.hypot(x - startX, y - startY) < START_DISTANCE) {
          return;
        }
        ghost = document.createElement("div");
        ghost.className = "shelf-ghost";
        ghost.textContent = held.label;
        document.body.append(ghost);
        held.element.setAttribute("data-held", "");
        frame = requestAnimationFrame(tick);
      }
      update();
    },
    options,
  );
  window.addEventListener(
    "pointerup",
    () => {
      if (ghost !== null) {
        ignoreNextClick();
      }
      end(target);
    },
    options,
  );
  window.addEventListener("pointercancel", () => end(null), options);
  window.addEventListener("scroll", update, options);
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") {
        if (ghost !== null) {
          // やめた後にボタンを放しても、技術を押したことにしない。
          window.addEventListener("pointerup", ignoreNextClick, { once: true });
        }
        end(null);
      }
    },
    options,
  );
  return () => end(null);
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
    if (row === null || !toId) {
      return null;
    }
    // 同じ技術が 2 つの小分類にあることがある。行の中の自分は、どちらも数えない。
    const techs = [...row.querySelectorAll<HTMLElement>("[data-tech]")].filter((item) => item.dataset.tech !== held.id);
    const after = lastBefore(techs, (box) => y > box.bottom || (y >= box.top && x > box.left + box.width / 2));
    mark(after, techs[0]);
    row.setAttribute("data-drop", "over");
    return { kind: "tech", techId: held.id, fromId: held.fromId, toId, afterId: after?.dataset.tech ?? null };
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

/** 放した所のボタンが、続く click で開かないようにする。 */
function ignoreNextClick(): void {
  const ignore = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", ignore, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", ignore, { capture: true }));
}
