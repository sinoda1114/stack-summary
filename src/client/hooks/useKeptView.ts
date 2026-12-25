import { useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

type KeptView = { scrollY: number; openRows: string[] };

// 履歴の 1 件ごとに覚える。メニューから開き直したときは新しい履歴になり、先頭から始まる。
const keptViews = new Map<string, KeptView>();

/** 別の画面から「戻る」で帰ったとき、開いていた行とスクロールの位置を元に戻す。 */
export function useKeptView(ready: boolean): [string[], (openRows: string[]) => void] {
  const { key } = useLocation();
  const [initial] = useState(() => keptViews.get(key));
  const [openRows, setOpenRows] = useState(initial?.openRows ?? []);
  // 一度そろったら、その後の読み込み中も「そろった」とみなす。位置を戻すのは最初の 1 回だけ。
  const [settled, setSettled] = useState(ready);
  if (ready && !settled) {
    setSettled(true);
  }
  const latest = useRef({ key, openRows });
  useLayoutEffect(() => {
    latest.current = { key, openRows };
  }, [key, openRows]);

  useLayoutEffect(() => {
    if (!settled) {
      return;
    }
    if (initial !== undefined) {
      window.scrollTo(0, initial.scrollY);
    }
    return () => {
      keptViews.set(latest.current.key, {
        scrollY: window.scrollY,
        openRows: latest.current.openRows,
      });
    };
  }, [initial, settled]);

  return [openRows, setOpenRows];
}
