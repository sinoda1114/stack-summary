import type { ReactNode } from "react";
import { TECH_STATUS_LABELS, type TechStatus } from "../../shared/labels";
import { statusIconColor } from "../starColor";

type RatedStatus = Exclude<TechStatus, "unrated">;

const SHAPES: Record<RatedStatus, ReactNode> = {
  adopted: <path d="M4 12.5l5.5 5.5L20 6.5" />,
  want_to_try: (
    <path d="M8.5 3h7M10 3v6L4.6 18.2A1.9 1.9 0 0 0 6.3 21h11.4a1.9 1.9 0 0 0 1.7-2.8L14 9V3M7.5 15h9" />
  ),
  watching: (
    <>
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  rejected: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M5.8 5.8l12.4 12.4" />
    </>
  ),
};

/** 状態のアイコン。未評価には何も出さない。stars は、下に敷いた背景のスターの数。横に状態の名前を文字で出すときは labelled を付けない。 */
export function StatusIcon(props: { status: TechStatus; stars?: number; labelled?: boolean }) {
  const { status, stars = 0, labelled = false } = props;
  if (status === "unrated") {
    return null;
  }
  return (
    <svg
      className="status-icon"
      width={17}
      height={17}
      viewBox="0 0 24 24"
      fill="none"
      stroke={statusIconColor(status, stars)}
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(labelled ? { role: "img", "aria-label": TECH_STATUS_LABELS[status] } : { "aria-hidden": true })}
    >
      {SHAPES[status]}
    </svg>
  );
}
