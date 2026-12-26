import { useEffect, useState } from "react";
import { requestJson } from "../api";
import type { TechNote } from "../techNote";

export type LoadedNote = TechNote | "failed" | null;

/** 技術の説明とメモ。読み込み中は null。 */
export function useTechNote(techId: string): LoadedNote {
  const [note, setNote] = useState<LoadedNote>(null);
  useEffect(() => {
    let current = true;
    const load = () => {
      void requestJson<TechNote>(`/api/techs/${techId}`).then((result) => {
        if (current) {
          setNote((shown) => (result.success ? result.data : (shown ?? "failed")));
        }
      });
    };
    // 新しいタブで開いた詳細で直した内容を、戻ったときに取り込む。
    const refresh = () => {
      if (document.visibilityState === "visible") {
        load();
      }
    };
    load();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [techId]);
  return note;
}
