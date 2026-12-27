import { hasMark, sameMark, STAR_MARKS, type Mark } from "../mark";
import type { OverviewTech } from "../shelf";
import { starStyle } from "../starColor";
import { useStatuses } from "../statuses";
import { StatusIcon } from "./StatusIcon";

/** 選べるもの。スターの後に、状態を並べる。スターは 0 も直接選べる。 */
export function useMarks(): readonly { mark: Mark; name: string }[] {
  const { items } = useStatuses();
  return [
    ...[{ stars: 0 }, ...STAR_MARKS].map((mark) => ({ mark, name: `スター ${mark.stars}` })),
    ...items.map(({ id, name }) => ({ mark: { status: id }, name })),
  ];
}

/** スターの段と、状態の段。今付いているものは枠で囲む。hot は、指を滑らせて重ねているもの。 */
export function MarkCells(props: { tech: OverviewTech; hot: Mark | null; onPick: (mark: Mark) => void }) {
  const { tech, hot, onPick } = props;
  const cells = useMarks().map(({ mark, name }, index) => ({
    isStar: "stars" in mark,
    cell: (
      <button
        key={"stars" in mark ? mark.stars : mark.status}
        type="button"
        className="mark-cell"
        data-mark={index}
        data-hot={(hot !== null && sameMark(hot, mark)) || undefined}
        aria-label={name}
        aria-pressed={hasMark(tech, mark)}
        style={"stars" in mark ? starStyle(mark.stars) : undefined}
        onClick={() => onPick(mark)}
      >
        {"stars" in mark ? (
          `${mark.stars === 0 ? "☆" : "★"}${mark.stars}`
        ) : (
          <>
            <StatusIcon status={mark.status} />
            <span>{name}</span>
          </>
        )}
      </button>
    ),
  }));
  return (
    <>
      <div className="mark-cells mark-cells-stars">{cells.filter(({ isStar }) => isStar).map(({ cell }) => cell)}</div>
      <div className="mark-cells">{cells.filter(({ isStar }) => !isStar).map(({ cell }) => cell)}</div>
    </>
  );
}
