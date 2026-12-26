import { Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { requestJson } from "../api";
import { shorten } from "../format";
import { describeTech, type TechNote } from "../techNote";

/** 技術の説明。選び方は describeTech。 */
export function TechExcerpt({ techId }: { techId: string }) {
  const [note, setNote] = useState<TechNote | "failed" | null>(null);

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

  if (note === null) {
    return <Text className="meta">読み込み中</Text>;
  }
  if (note === "failed") {
    return <Text className="meta">メモを読み込めませんでした</Text>;
  }
  const description = describeTech(note);
  if (description === null) {
    return (
      <Text className="meta">
        {note.memos.length === 0 ? "メモはまだありません" : "この技術だけの説明はまだありません"}
      </Text>
    );
  }
  const { text, memo } = description;
  return (
    <p className="tech-excerpt">
      {shorten(text)}
      {memo === null ? null : <small>{memo.memoDate === null ? "メモから" : `${memo.memoDate} のメモから`}</small>}
    </p>
  );
}
