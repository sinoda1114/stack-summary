import { useEffect, useState } from "react";
import { requestJson } from "../api";
import { onTabReturn } from "../tabReturn";
import type { TechNote } from "../techNote";

export type LoadedNote = TechNote | "failed" | null;

/** 技術の説明とメモ。読み込み中は null。 */
export function useTechNote(techId: string): LoadedNote {
  const [note, setNote] = useState<LoadedNote>(null);
  useEffect(() => {
    // 読み直しが重なったら、最後に頼んだものだけを出す。
    let latest = 0;
    const load = () => {
      latest += 1;
      const mine = latest;
      void requestJson<TechNote>(`/api/techs/${techId}`).then((result) => {
        if (mine === latest) {
          setNote((shown) => (result.success ? result.data : (shown ?? "failed")));
        }
      });
    };
    load();
    const stop = onTabReturn(load);
    return () => {
      latest = -1;
      stop();
    };
  }, [techId]);
  return note;
}
