import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigationType, useSearchParams } from "react-router";

/** 打っている間は問い合わせず、手が止まってから探す。 */
export const TYPING_PAUSE_MS = 200;

type Changes = Record<string, string | null>;

// 絞り込みを URL に残す。履歴を増やさないよう、いつも置き換える。
export function useUrlState(): [URLSearchParams, (changes: Changes) => void] {
  const [params, setParams] = useSearchParams();
  const update = useCallback(
    (changes: Changes) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(changes)) {
            if (value === null || value === "") {
              next.delete(key);
            } else {
              next.set(key, value);
            }
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return [params, update];
}

// URL の反映は遅れて届く。入力欄に使うと、カーソルや変換中の文字が崩れるので値を別に持つ。
export function useUrlText(urlValue: string): [string, (value: string) => void] {
  const [value, setValue] = useState(urlValue);
  const location = useLocation();
  const navigation = useNavigationType();
  useEffect(() => {
    // 画面が書く URL は REPLACE だけ。それ以外は、メニューや戻る操作で変わったとき。
    if (navigation !== "REPLACE") {
      setValue(urlValue);
    }
  }, [location.key, navigation, urlValue]);
  return [value, setValue];
}
