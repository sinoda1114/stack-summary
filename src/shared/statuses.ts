import { TECH_STATUS_LABELS, type BuiltInStatus, type TechStatus } from "./labels";

/** 状態に選べるアイコン。値は読み上げと、選ぶときの説明に使う。 */
export const STATUS_ICONS = {
  check: "チェック",
  flask: "フラスコ",
  eye: "目",
  ban: "斜線の丸",
  heart: "ハート",
  bookmark: "しおり",
  flag: "旗",
  clock: "時計",
  bolt: "稲妻",
  book: "本",
  pause: "一時停止",
  ask: "はてな",
  swap: "入れ替え",
  coin: "お金",
  home: "家",
  team: "人",
} as const;

export type StatusIconName = keyof typeof STATUS_ICONS;

/** 名前とアイコンを変えられる状態。未評価は含まない。 */
export type StatusItem = { id: TechStatus; name: string; icon: StatusIconName; sortOrder: number };

/** 画面と API でやり取りする形。count は、その状態が付いた技術の数。 */
export type CountedStatus = StatusItem & { count: number };

export const STATUS_NAME_MAX = 12;
export const STATUS_LIMIT = 12;

const BUILT_IN_ICONS: Record<Exclude<BuiltInStatus, "unrated">, StatusIconName> = {
  adopted: "check",
  want_to_try: "flask",
  watching: "eye",
  rejected: "ban",
};

/** はじめからある状態。名前とアイコンを読み込むまでの表示にも使う。 */
export const BUILT_IN_STATUSES: readonly StatusItem[] = (
  Object.keys(BUILT_IN_ICONS) as (keyof typeof BUILT_IN_ICONS)[]
).map((id, sortOrder) => ({ id, name: TECH_STATUS_LABELS[id], icon: BUILT_IN_ICONS[id], sortOrder }));

export function isStatusIcon(value: unknown): value is StatusIconName {
  return typeof value === "string" && Object.hasOwn(STATUS_ICONS, value);
}
