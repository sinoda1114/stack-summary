import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { TECH_STATUS_LABELS, TECH_STATUSES, type TechStatus } from "../../shared/labels";
import { MAX_STARS } from "../../shared/stars";
import { useMarkBarView } from "../markBarView";
import { followPointer } from "../pointerDrag";
import { starStyle } from "../starColor";
import { StatusIcon } from "./StatusIcon";

/** 技術に付けるもの。 */
export type Mark = { status: TechStatus } | { stars: number };

const STATUSES = TECH_STATUSES.filter((status) => status !== "unrated");
const STARS = Array.from({ length: MAX_STARS }, (_, index) => index + 1);

/** 画面の下に浮くバー。アイコンか色をつかみ、技術の上で放すと付く。 */
export function MarkBar(props: { onMark: (techId: string, mark: Mark) => void }) {
  const [view, setView] = useMarkBarView();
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
        <StatusIcon status="adopted" />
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

  return (
    <div className="mark-bar" role="group" aria-label="状態とスターのバー">
      {/* つかむ操作だけなので、読み上げとキーボードには出さない。同じことは「⋯」の窓でできる。 */}
      <div className="mark-bar-items" aria-hidden="true">
        {STATUSES.map((status) => (
          <span
            key={status}
            className="mark-bar-item"
            data-mark={status}
            title={`${TECH_STATUS_LABELS[status]}。技術の上へ運んで付ける`}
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

function techAt(x: number, y: number): string | null {
  const tech = document.elementFromPoint(x, y)?.closest(".tech-cell")?.querySelector<HTMLElement>("[data-tech]");
  tech?.setAttribute("data-drop", "over");
  return tech?.dataset.tech ?? null;
}
