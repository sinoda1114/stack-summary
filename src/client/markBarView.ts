import { useCallback, useState } from "react";

/** 全体図の浮いたバーの出し方。small は隅の丸いボタン、off は何も出さない。 */
export type MarkBarView = "open" | "small" | "off";

/** バーの置き場所。画面の空きの中の割合で、0 が左か上の端、1 が右か下の端。画面やバーの大きさが変わっても、はみ出さない。 */
export type MarkBarPlace = { x: number; y: number };

const KEY = "stack.overview.markBar";
const PLACE_KEY = "stack.overview.markBarPlace";

/** 端末ごとに覚える。保存を使えないブラウザでは、毎回開いた形から始める。 */
export function useMarkBarView(): [MarkBarView, (view: MarkBarView) => void] {
  const [view, setView] = useState(read);
  const change = useCallback((next: MarkBarView) => {
    setView(next);
    save(KEY, next);
  }, []);
  return [view, change];
}

/** null は、まだ動かしていないとき。画面の下の真ん中に出す。 */
export function useMarkBarPlace(): [MarkBarPlace | null, (place: MarkBarPlace) => void] {
  const [place, setPlace] = useState(readPlace);
  const change = useCallback((next: MarkBarPlace) => {
    setPlace(next);
    save(PLACE_KEY, `${next.x} ${next.y}`);
  }, []);
  return [place, change];
}

function save(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 覚えられなくても、この画面では選んだ形にする。
  }
}

function readPlace(): MarkBarPlace | null {
  try {
    const [x, y] = (window.localStorage.getItem(PLACE_KEY) ?? "").split(" ").map(Number);
    return isShare(x) && isShare(y) ? { x, y } : null;
  } catch {
    return null;
  }
}

function isShare(value: number | undefined): value is number {
  return value !== undefined && value >= 0 && value <= 1;
}

function read(): MarkBarView {
  try {
    const saved = window.localStorage.getItem(KEY);
    return saved === "small" || saved === "off" ? saved : "open";
  } catch {
    return "open";
  }
}
