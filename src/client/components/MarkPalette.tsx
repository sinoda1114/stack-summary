import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { hasMark, sameMark, toggledMark, type Mark } from "../mark";
import type { OverviewTech } from "../shelf";
import { MarkCells, useMarks } from "./MarkCells";

/** 押した所からこれ以上動かしたら、滑らせて選んでいるとみなす。 */
const SLIDE_START = 14;
/** 指がマスからずれていても、この近さなら選んだことにする。 */
const REACH = 26;
const EDGE = 8;
/** 技術の名前とパレットの間。近いほど、指を動かす長さが短い。 */
const GAP = 8;

type Point = { x: number; y: number };

/** 長押しした技術のそばに出すパレット。指を離さず滑らせて選ぶか、離してからタップして選ぶ。 */
export function MarkPalette(props: {
  tech: OverviewTech;
  at: Point;
  /** closed は、滑らせて離したとき。選ぶと同時に閉じている。 */
  onPick: (mark: Mark, closed: boolean) => void;
  onClose: () => void;
}) {
  const { tech, at } = props;
  const marks = useMarks();
  const panel = useRef<HTMLDivElement>(null);
  const [hot, setHot] = useState<Mark | null>(null);
  const latest = useRef({ ...props, marks });
  latest.current = { ...props, marks };

  useLayoutEffect(() => {
    const element = panel.current;
    if (element === null) {
      return;
    }
    const pressed = document.querySelector("[data-held]")?.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = element;
    const above = (pressed?.top ?? at.y) - GAP - height;
    const below = (pressed?.bottom ?? at.y) + GAP;
    const left = clamp(at.x - width / 2, EDGE, document.documentElement.clientWidth - EDGE - width);
    element.dataset.side = above >= EDGE ? "above" : "below";
    element.style.left = `${left}px`;
    element.style.top = `${above >= EDGE ? above : clamp(below, EDGE, window.innerHeight - EDGE - height)}px`;
    element.style.transformOrigin = `${at.x - left}px ${above >= EDGE ? "100%" : "0"}`;
  }, [at]);

  useEffect(() => {
    const open = new AbortController();
    const held = new AbortController();
    const options = { signal: held.signal };
    let slid = false;
    let over: Mark | null = null;
    const follows = (event: PointerEvent) => event.isPrimary && event.pointerType !== "mouse";
    const slideTo = (event: PointerEvent) => {
      slid ||= Math.hypot(event.clientX - at.x, event.clientY - at.y) > SLIDE_START;
      if (!slid || panel.current === null) {
        return;
      }
      const next = markNear(panel.current, latest.current.marks, { x: event.clientX, y: event.clientY });
      if (next !== null && (over === null || !sameMark(over, next))) {
        vibrate(6);
      }
      over = next;
      setHot(next);
    };
    window.addEventListener("pointermove", (event) => follows(event) && slideTo(event), options);
    window.addEventListener(
      "pointerup",
      (event) => {
        if (!follows(event)) {
          return;
        }
        // 最初に離した後は、普通のボタンとしてタップで選ぶ。
        held.abort();
        slideTo(event);
        if (!slid) {
          return;
        }
        latest.current.onClose();
        if (over !== null) {
          latest.current.onPick(over, true);
        }
      },
      options,
    );
    window.addEventListener("pointercancel", (event) => follows(event) && latest.current.onClose(), options);
    window.addEventListener("keydown", (event) => event.key === "Escape" && latest.current.onClose(), { signal: open.signal });
    // 向きを変えると、出した場所が画面の外になることがある。
    window.addEventListener("resize", () => latest.current.onClose(), { signal: open.signal });
    vibrate(12);
    return () => {
      held.abort();
      open.abort();
    };
  }, [at]);

  const hotMark = hot === null ? undefined : marks.find(({ mark }) => sameMark(mark, hot));
  const hotName = hotMark && (removes(tech, hotMark.mark) ? `${hotMark.name} を外す` : hotMark.name);
  return (
    <>
      <div className="mark-veil" onClick={props.onClose} onContextMenu={(event) => event.preventDefault()} />
      <div ref={panel} className="mark-palette" role="dialog" aria-label={`${tech.name} のスターと状態`} onContextMenu={(event) => event.preventDefault()}>
        <MarkCells
          tech={tech}
          hot={hot}
          onPick={(mark) => {
            props.onPick(mark, false);
            if ("status" in mark) {
              props.onClose();
            }
          }}
        />
        <p className="mark-palette-name">{hotName ?? tech.name}</p>
      </div>
    </>
  );
}

function removes(tech: OverviewTech, mark: Mark): boolean {
  return hasMark(tech, mark) && !sameMark(mark, toggledMark(tech, mark));
}

function markNear(panel: HTMLElement, marks: readonly { mark: Mark }[], { x, y }: Point): Mark | null {
  let nearest: Mark | null = null;
  let distance = REACH;
  for (const cell of panel.querySelectorAll<HTMLElement>("[data-mark]")) {
    const { left, right, top, bottom } = cell.getBoundingClientRect();
    const away = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
    if (away < distance) {
      distance = away;
      nearest = marks[Number(cell.dataset.mark)]?.mark ?? null;
    }
  }
  return nearest;
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

/** iPhone の Safari には無い。 */
function vibrate(ms: number): void {
  if ("vibrate" in navigator) {
    navigator.vibrate(ms);
  }
}
