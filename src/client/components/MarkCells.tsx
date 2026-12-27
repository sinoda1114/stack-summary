import { hasMark, sameMark, STAR_MARKS, type Mark } from "../mark";
import type { OverviewTech } from "../shelf";
import { starStyle } from "../starColor";
import { useStatuses } from "../statuses";
import { StatusIcon } from "./StatusIcon";

/** 選べるもの。スターの後に、状態を並べる。 */
export function useMarks(): readonly { mark: Mark; name: string }[] {
  const { items } = useStatuses();
  return [
    ...STAR_MARKS.map((mark) => ({ mark, name: `スター ${mark.stars}` })),
    ...items.map(({ id, name }) => ({ mark: { status: id }, name })),
  ];
}

/** スターと状態のマス。今付いているものは枠で囲む。hot は、指を滑らせて重ねているもの。 */
export function MarkCells(props: { tech: OverviewTech; hot: Mark | null; onPick: (mark: Mark) => void }) {
  const { tech, hot, onPick } = props;
  return (
    <div className="mark-cells">
      {useMarks().map(({ mark, name }, index) => (
        <button
          key={"stars" in mark ? mark.stars : mark.status}
          type="button"
          className="mark-cell"
          data-mark={index}
          data-star={"stars" in mark || undefined}
          data-hot={(hot !== null && sameMark(hot, mark)) || undefined}
          aria-label={name}
          aria-pressed={hasMark(tech, mark)}
          style={"stars" in mark ? starStyle(mark.stars) : undefined}
          onClick={() => onPick(mark)}
        >
          {"stars" in mark ? (
            `★${mark.stars}`
          ) : (
            <>
              <StatusIcon status={mark.status} />
              <span>{name}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}
