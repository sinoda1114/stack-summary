import type { TechStatus } from "../shared/labels";
import { TECH_STATUS_COLOR } from "./statusColor";
import { theme } from "./theme";

/** スター 1 から 5 の背景。一番上だけ、文字が白に変わる濃さにする。色を替えるときは、ここだけを変える。文字の色は背景から決まる。 */
export const STAR_BACKGROUNDS = ["#e3efff", "#bfdbff", "#8fc0ff", "#569dfb", "#1366ee"] as const;

const DARK = "#14181f";
const LIGHT = "#ffffff";
/** WCAG 2.2 の達成基準 1.4.3 が、普通の大きさの文字に求める比。 */
export const READABLE_RATIO = 4.5;

export type StarStyle = { background: string; color: string };

export function starStyle(stars: number): StarStyle | undefined {
  const background = STAR_BACKGROUNDS[stars - 1];
  return background === undefined ? undefined : { background, color: readableText(background) };
}

/** 状態のアイコンの色。背景の上で見えにくくなる段階では、名前と同じ色にする。 */
export function statusIconColor(status: TechStatus, stars: number): string {
  const own = theme.colors?.[TECH_STATUS_COLOR[status]]?.[7] ?? DARK;
  const style = starStyle(stars);
  return style === undefined || contrast(own, style.background) >= READABLE_RATIO ? own : style.color;
}

export function readableText(background: string): string {
  return contrast(DARK, background) >= READABLE_RATIO ? DARK : LIGHT;
}

/** 2 つの色の明暗の比。1 から 21 で、大きいほど読みやすい。 */
export function contrast(first: string, second: string): number {
  const [low = 0, high = 0] = [luminance(first), luminance(second)].sort((left, right) => left - right);
  return (high + 0.05) / (low + 0.05);
}

function luminance(hex: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
