import { isBuiltInStatus, type BuiltInStatus, type ImportStatusLabel } from "../shared/labels";
import type { StatusItem } from "../shared/statuses";
import { DARK } from "./starColor";
import { theme } from "./theme";

const BUILT_IN_COLOR: Record<BuiltInStatus, string> = {
  adopted: "moss",
  want_to_try: "accent",
  watching: "ochre",
  rejected: "ash",
  unrated: "ash",
};
/** 利用者が足した状態に、足した順で割り当てる色。 */
const OWN_COLORS = ["#8a1c5c", "#0b5560", "#5b2f9e", "#8a2f0b"] as const;

/** 状態のアイコンと名札の色。 */
export function statusColor(item: Pick<StatusItem, "id" | "sortOrder">): string {
  const color = isBuiltInStatus(item.id)
    ? theme.colors?.[BUILT_IN_COLOR[item.id]]?.[7]
    : OWN_COLORS[item.sortOrder % OWN_COLORS.length];
  return color ?? DARK;
}

export const IMPORT_STATUS_COLOR: Record<ImportStatusLabel, string> = {
  queued: "ash",
  processing: "ochre",
  done: "moss",
  failed: "red",
};
