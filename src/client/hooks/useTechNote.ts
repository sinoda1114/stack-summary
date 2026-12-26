import { useEffect, useState } from "react";
import { requestJson } from "../api";
import type { TechNote } from "../techNote";

export type LoadedNote = TechNote | "failed" | null;

/** 技術の説明とメモ。読み込み中は null。 */
export function useTechNote(techId: string): LoadedNote {
  const [note, setNote] = useState<LoadedNote>(null);
  useEffect(() => {
    let current = true;
    void requestJson<TechNote>(`/api/techs/${techId}`).then((result) => {
      if (current) {
        setNote(result.success ? result.data : "failed");
      }
    });
    return () => {
      current = false;
    };
  }, [techId]);
  return note;
}
