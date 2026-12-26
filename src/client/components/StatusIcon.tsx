import type { ReactNode } from "react";
import type { TechStatus } from "../../shared/labels";
import type { StatusIconName } from "../../shared/statuses";
import { iconColorOn } from "../starColor";
import { statusColor } from "../statusColor";
import { useStatuses } from "../statuses";

const SHAPES: Record<StatusIconName, ReactNode> = {
  check: <path d="M4 12.5l5.5 5.5L20 6.5" />,
  flask: (
    <path d="M8.5 3h7M10 3v6L4.6 18.2A1.9 1.9 0 0 0 6.3 21h11.4a1.9 1.9 0 0 0 1.7-2.8L14 9V3M7.5 15h9" />
  ),
  eye: (
    <>
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  ban: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M5.8 5.8l12.4 12.4" />
    </>
  ),
  heart: <path d="M12 20.5C5 15.5 3 12 3 8.8A4.8 4.8 0 0 1 12 6.5a4.8 4.8 0 0 1 9 2.3c0 3.2-2 6.7-9 11.7z" />,
  bookmark: <path d="M6 3h12v18l-6-4.5L6 21z" />,
  flag: <path d="M5 21V4h13l-3 4.5L18 13H5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </>
  ),
  bolt: <path d="M13 2L5 13.5h6L10 22l9-12h-6.5z" />,
  book: <path d="M12 6c-2-1.5-5-2-9-2v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2zM12 6v14" />,
  pause: <path d="M8 5v14M16 5v14" />,
  ask: <path d="M8 8.5a4 4 0 1 1 5.8 3.6c-1.2.6-1.8 1.4-1.8 2.9M12 19.5v.1" />,
  swap: <path d="M4 8h15l-4-4M20 16H5l4 4" />,
  coin: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 7l3.5 5 3.5-5M12 12v5.5M9 13.5h6" />
    </>
  ),
  home: <path d="M3.5 11.5L12 4l8.5 7.5M6 10v10h12V10" />,
  team: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.2.8 3.5 2.6 3.5 5.5" />
    </>
  ),
};

/** 状態のアイコン。未評価には何も出さない。stars は、下に敷いた背景のスターの数。横に状態の名前を文字で出すときは labelled を付けない。 */
export function StatusIcon(props: { status: TechStatus; stars?: number; labelled?: boolean }) {
  const { status, stars = 0, labelled = false } = props;
  const item = useStatuses().find(status);
  if (item === undefined) {
    return null;
  }
  return <IconShape icon={item.icon} color={iconColorOn(statusColor(item), stars)} label={labelled ? item.name : undefined} />;
}

/** 状態に結び付いていないアイコン。label が無ければ、読み上げに出さない。 */
export function IconShape(props: { icon: StatusIconName; color: string; label?: string | undefined }) {
  return (
    <svg
      className="status-icon"
      width={17}
      height={17}
      viewBox="0 0 24 24"
      fill="none"
      stroke={props.color}
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(props.label === undefined ? { "aria-hidden": true } : { role: "img", "aria-label": props.label })}
    >
      {SHAPES[props.icon]}
    </svg>
  );
}
