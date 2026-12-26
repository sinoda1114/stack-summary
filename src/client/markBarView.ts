import { useCallback, useState } from "react";

/** 全体図の浮いたバーの出し方。small は隅の丸いボタン、off は何も出さない。 */
export type MarkBarView = "open" | "small" | "off";

const KEY = "stack.overview.markBar";

/** 端末ごとに覚える。保存を使えないブラウザでは、毎回開いた形から始める。 */
export function useMarkBarView(): [MarkBarView, (view: MarkBarView) => void] {
  const [view, setView] = useState(read);
  const change = useCallback((next: MarkBarView) => {
    setView(next);
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // 覚えられなくても、この画面では選んだ形にする。
    }
  }, []);
  return [view, change];
}

function read(): MarkBarView {
  try {
    const saved = window.localStorage.getItem(KEY);
    return saved === "small" || saved === "off" ? saved : "open";
  } catch {
    return "open";
  }
}
