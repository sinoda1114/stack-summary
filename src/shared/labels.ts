export const TECH_STATUS_LABELS = {
  adopted: "採用中",
  want_to_try: "試したい",
  watching: "様子見",
  rejected: "見送り",
  unrated: "未評価",
} as const;

export const IMPORT_STATUS_LABELS = {
  queued: "待ち",
  processing: "処理中",
  done: "完了",
  failed: "失敗",
} as const;

export type BuiltInStatus = keyof typeof TECH_STATUS_LABELS;
/** 技術の状態の id。はじめからあるもののほかに、利用者が足した状態の id が入る。名前は statuses から引く。 */
export type TechStatus = string;
export type ImportStatusLabel = keyof typeof IMPORT_STATUS_LABELS;

export function isBuiltInStatus(value: string): value is BuiltInStatus {
  return Object.hasOwn(TECH_STATUS_LABELS, value);
}
