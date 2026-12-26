import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { TechStatus } from "../../shared/labels";
import { MAX_STARS } from "../../shared/stars";
import { useMarkBarPlace, useMarkBarView, type MarkBarPlace } from "../markBarView";
import { followPointer } from "../pointerDrag";
import { starStyle } from "../starColor";
import { useStatuses } from "../statuses";
import { StatusIcon } from "./StatusIcon";

/** 技術に付けるもの。 */
export type Mark = { status: TechStatus } | { stars: number };

const STARS = Array.from({ length: MAX_STARS }, (_, index) => index + 1);

/** 画面の端とバーの間に空ける幅。 */
const EDGE = 8;

/** 浮いたバー。アイコンか色をつかみ、技術の上で放すと付く。左端をつかむと、バーごと動く。 */
export function MarkBar(props: { onMark: (techId: string, mark: Mark) => void }) {
  const [view, setView] = useMarkBarView();
  const [place, setPlace] = useMarkBarPlace();
  const grabbed = useRef<{ x: number; y: number } | null>(null);
  const { items } = useStatuses();
  const stop = useRef<(() => void) | null>(null);
  const onMark = useRef(props.onMark);
  useEffect(() => {
    onMark.current = props.onMark;
  }, [props.onMark]);
  useEffect(() => () => stop.current?.(), []);

  if (view === "off") {
    return null;
  }
  if (view === "small") {
    return (
      <button type="button" className="mark-bar-open" title="状態とスターのバーを出す" aria-label="状態とスターのバーを出す" onClick={() => setView("open")}>
        <StickerIcon />
      </button>
    );
  }

  function pick(event: ReactPointerEvent<HTMLElement>, mark: Mark): void {
    if (event.button !== 0 || stop.current !== null) {
      return;
    }
    const element = event.currentTarget;
    stop.current = followPointer(
      event,
      { element, ghost: element.cloneNode(true), locate: techAt, fromEdge: true },
      (techId) => {
        stop.current = null;
        if (techId !== null) {
          onMark.current(techId, mark);
        }
      },
    );
  }

  function grab(event: ReactPointerEvent<HTMLElement>): void {
    const bar = event.currentTarget.parentElement?.getBoundingClientRect();
    if (event.button !== 0 || !event.isPrimary || bar === undefined) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    grabbed.current = { x: event.clientX - bar.left, y: event.clientY - bar.top };
  }

  function move(event: ReactPointerEvent<HTMLElement>): void {
    const bar = event.currentTarget.parentElement;
    if (grabbed.current === null || !event.isPrimary || bar === null) {
      return;
    }
    const screen = document.documentElement;
    setPlace({
      x: shareOf(event.clientX - grabbed.current.x, screen.clientWidth - bar.offsetWidth),
      y: shareOf(event.clientY - grabbed.current.y, screen.clientHeight - bar.offsetHeight),
    });
  }

  return (
    <div className="mark-bar" role="group" aria-label="状態とスターのバー" style={place === null ? undefined : placeStyle(place)}>
      {/* 見た目の場所を変えるだけなので、読み上げとキーボードには出さない。 */}
      <span
        className="mark-bar-grip"
        aria-hidden="true"
        title="つかんでバーを動かす"
        onPointerDown={grab}
        onPointerMove={move}
        onLostPointerCapture={() => {
          grabbed.current = null;
        }}
      />
      {/* つかむ操作だけなので、読み上げとキーボードには出さない。同じことは「⋯」の窓でできる。 */}
      <div className="mark-bar-items" aria-hidden="true">
        {items.map(({ id: status, name }) => (
          <span
            key={status}
            className="mark-bar-item"
            data-mark={status}
            title={`${name}。技術の上へ運んで付ける`}
            onPointerDown={(event) => pick(event, { status })}
          >
            <StatusIcon status={status} />
          </span>
        ))}
        <span className="mark-bar-line" />
        {STARS.map((stars) => (
          <span
            key={stars}
            className="mark-bar-item"
            data-mark={stars}
            title={`スター ${stars}。技術の上へ運んで付ける`}
            onPointerDown={(event) => pick(event, { stars })}
          >
            <span className="mark-bar-star" style={starStyle(stars)} />
          </span>
        ))}
      </div>
      <button type="button" className="mark-bar-close" title="小さくする" aria-label="バーを小さくする" onClick={() => setView("small")}>
        ×
      </button>
    </div>
  );
}

/** 角のめくれたシール。状態に選べるアイコンや星とは別の形にする。 */
function StickerIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 13V7a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h6zM13 20v-4a3 3 0 0 1 3-3h4" />
    </svg>
  );
}

/** 端から start の所に置いたとき、room の空きのどの割合に当たるか。 */
function shareOf(start: number, room: number): number {
  const free = room - EDGE * 2;
  return free <= 0 ? 0.5 : Math.min(1, Math.max(0, (start - EDGE) / free));
}

function placeStyle({ x, y }: MarkBarPlace): CSSProperties {
  const along = (share: number) => `calc(${EDGE}px + (100% - ${EDGE * 2}px) * ${share})`;
  return { left: along(x), top: along(y), bottom: "auto", transform: `translate(${-x * 100}%, ${-y * 100}%)` };
}

function techAt(x: number, y: number): string | null {
  const tech = document.elementFromPoint(x, y)?.closest(".tech-cell")?.querySelector<HTMLElement>("[data-tech]");
  tech?.setAttribute("data-drop", "over");
  return tech?.dataset.tech ?? null;
}
