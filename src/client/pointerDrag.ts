const START_DISTANCE = 5;
const SCROLL_EDGE = 64;
const SCROLL_STEP = 14;
/** 指の下に隠れないよう、つかんだものの絵を上へずらす距離。 */
const FINGER_LIFT = 52;

type Dragged<T> = {
  /** つかんだ要素。動かしている間は data-held が付く。 */
  element: HTMLElement;
  /** 一緒に動く絵に入れる中身。 */
  ghost: Node | string;
  /** 指している所で放したときの結果。置けるときは、行き先に data-drop を付ける。 */
  locate: (x: number, y: number) => T | null;
  /** 画面の下に浮いた所からつかんだときは、一度端から離れるまで画面を送らない。 */
  fromEdge?: boolean;
};

/** つかんだ所から放す所まで、pointer を追う。途中でやめると null。返り値を呼ぶと、その場でやめる。 */
export function followPointer<T>(
  start: { clientX: number; clientY: number; pointerId: number; pointerType: string },
  dragged: Dragged<T>,
  finish: (result: T | null) => void,
): () => void {
  const listeners = new AbortController();
  const lift = start.pointerType === "touch" ? FINGER_LIFT : 0;
  let x = start.clientX;
  let y = start.clientY;
  let ghost: HTMLElement | null = null;
  let target: T | null = null;
  let frame = 0;
  let scrolls = dragged.fromEdge !== true;

  function update(): void {
    if (ghost === null) {
      return;
    }
    ghost.style.transform = `translate(${x + 12}px, ${y + 12 - lift}px)`;
    clearMarks();
    target = dragged.locate(x, y);
  }

  function tick(): void {
    const step = y < SCROLL_EDGE ? -SCROLL_STEP : y > window.innerHeight - SCROLL_EDGE ? SCROLL_STEP : 0;
    if (step === 0) {
      scrolls = true;
    } else if (scrolls) {
      window.scrollBy(0, step);
      update();
    }
    frame = requestAnimationFrame(tick);
  }

  function end(result: T | null): void {
    listeners.abort();
    cancelAnimationFrame(frame);
    clearMarks();
    ghost?.remove();
    dragged.element.removeAttribute("data-held");
    finish(result);
  }

  const options = { signal: listeners.signal };
  // 運んでいる間に別の指が触れても、つかんだ指だけを追う。
  const isOwn = (event: PointerEvent) => event.pointerId === start.pointerId;
  window.addEventListener(
    "pointermove",
    (event) => {
      if (!isOwn(event)) {
        return;
      }
      x = event.clientX;
      y = event.clientY;
      if (ghost === null) {
        if (Math.hypot(x - start.clientX, y - start.clientY) < START_DISTANCE) {
          return;
        }
        ghost = document.createElement("div");
        ghost.className = "shelf-ghost";
        ghost.append(dragged.ghost);
        document.body.append(ghost);
        dragged.element.setAttribute("data-held", "");
        frame = requestAnimationFrame(tick);
      }
      update();
    },
    options,
  );
  window.addEventListener(
    "pointerup",
    (event) => {
      if (!isOwn(event)) {
        return;
      }
      if (ghost !== null) {
        ignoreNextClick();
      }
      end(target);
    },
    options,
  );
  window.addEventListener(
    "pointercancel",
    (event) => {
      if (isOwn(event)) {
        end(null);
      }
    },
    options,
  );
  window.addEventListener("scroll", update, options);
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") {
        if (ghost !== null) {
          // やめた後にボタンを放しても、技術を押したことにしない。
          window.addEventListener("pointerup", () => ignoreNextClick(), { once: true });
        }
        end(null);
      }
    },
    options,
  );
  return () => end(null);
}

function clearMarks(): void {
  for (const element of document.querySelectorAll("[data-drop]")) {
    element.removeAttribute("data-drop");
  }
}

/** 放した所のボタンが、続く click で開かないようにする。 */
export function ignoreNextClick(within = 0): void {
  const ignore = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", ignore, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", ignore, { capture: true }), within);
}
