import { TextInput } from "@mantine/core";
import { useRef, useState } from "react";

/** その場で名前を書く欄。Enter か欄の外で決まり、Esc でやめる。変えていなければ何もしない。 */
export function NameField(props: {
  label: string;
  initial: string;
  onDone: (name: string | null) => void;
}) {
  const [name, setName] = useState(props.initial);
  const done = useRef(false);

  function finish(next: string | null): void {
    if (done.current) {
      return;
    }
    done.current = true;
    const trimmed = next?.trim() ?? "";
    props.onDone(trimmed.length === 0 || trimmed === props.initial ? null : trimmed);
  }

  return (
    <TextInput
      autoFocus
      aria-label={props.label}
      placeholder={props.label}
      value={name}
      onChange={(event) => setName(event.currentTarget.value)}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={() => finish(name)}
      onKeyDown={(event) => {
        // 日本語の変換を決める Enter と Esc では閉じない。
        if (event.nativeEvent.isComposing) {
          return;
        }
        if (event.key === "Enter") {
          finish(name);
        }
        if (event.key === "Escape") {
          finish(null);
        }
      }}
    />
  );
}
