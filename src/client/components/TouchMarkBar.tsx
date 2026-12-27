import { useLayoutEffect, useRef } from "react";
import { sameMark, type Mark } from "../mark";
import { useMarkBarView } from "../markBarView";
import { starStyle } from "../starColor";
import { useMarks } from "./MarkCells";
import { MarkBarOpener } from "./MarkBar";
import { StatusIcon } from "./StatusIcon";

/** スマホ幅で画面の下に出すバー。1 つ選ぶと、その後にタップした技術に付く。 */
export function TouchMarkBar(props: { chosen: Mark | null; onChoose: (mark: Mark | null) => void }) {
  const { chosen, onChoose } = props;
  const [view, setView] = useMarkBarView();
  const marks = useMarks();
  const bar = useRef<HTMLDivElement>(null);
  // 選んでいる間や状態を足したときは高くなる。AIチャットのボタンと「元に戻す」を、その上に置く。
  useLayoutEffect(() => {
    const element = bar.current;
    if (element === null) {
      return;
    }
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty("--touch-bar-height", `${element.offsetHeight}px`));
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--touch-bar-height");
    };
  }, [view]);

  if (view === "off") {
    return null;
  }
  if (view === "small") {
    return <MarkBarOpener onOpen={() => setView("open")} />;
  }

  const button = ({ mark, name }: { mark: Mark; name: string }) => {
    const on = chosen !== null && sameMark(chosen, mark);
    return (
      <button
        key={"stars" in mark ? mark.stars : mark.status}
        type="button"
        aria-label={name}
        aria-pressed={on}
        style={"stars" in mark ? starStyle(mark.stars) : undefined}
        onClick={() => onChoose(on ? null : mark)}
      >
        {"stars" in mark ? `★${mark.stars}` : <StatusIcon status={mark.status} />}
      </button>
    );
  };
  const chosenName = chosen === null ? undefined : marks.find(({ mark }) => sameMark(mark, chosen))?.name;
  return (
    <div ref={bar} className="touch-bar" role="group" aria-label="状態とスターのバー">
      <div role="status">
        {chosenName === undefined ? null : (
          <div className="touch-bar-now">
            <span>
              タップで「<b>{chosenName}</b>」を付ける
            </span>
            <button type="button" onClick={() => onChoose(null)}>
              終わる
            </button>
          </div>
        )}
      </div>
      <div className="touch-bar-row">
        <div className="touch-bar-marks">
          <div className="touch-bar-statuses">{marks.filter(({ mark }) => "status" in mark).map(button)}</div>
          <div className="touch-bar-stars">{marks.filter(({ mark }) => "stars" in mark).map(button)}</div>
        </div>
        <button
          type="button"
          className="touch-bar-close"
          aria-label="バーを小さくする"
          onClick={() => {
            onChoose(null);
            setView("small");
          }}
        >
          ×
        </button>
      </div>
    </div>
  );
}
