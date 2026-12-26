import { Text } from "@mantine/core";
import { shorten } from "../format";
import type { LoadedNote } from "../hooks/useTechNote";
import { describeTech } from "../techNote";

/** 技術の短い説明。選び方は describeTech。 */
export function TechExcerpt({ note }: { note: LoadedNote }) {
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
