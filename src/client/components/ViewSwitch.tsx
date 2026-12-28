import { SegmentedControl } from "@mantine/core";
import { useNavigate, useSearchParams } from "react-router";

type View = "list" | "3d" | "2d";

// 一覧と図のどちらにもある絞り込み。切り替えても残す。
const SHARED = ["q", "tag", "status"];

/** 全体図の見え方。一覧は全体図、3D と 2D は関係の画面で出す。 */
export function ViewSwitch(props: { view: View }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const change = (next: View) => {
    const toList = next === "list";
    const kept = new URLSearchParams(
      [...params].filter(([key]) =>
        toList || props.view === "list" ? SHARED.includes(key) : key !== "view",
      ),
    );
    if (next === "2d") {
      kept.set("view", "2d");
    }
    void navigate({ pathname: toList ? "/" : "/relations", search: kept.toString() });
  };
  return (
    <SegmentedControl
      aria-label="見え方"
      radius={8}
      value={props.view}
      onChange={(value) => change(value as View)}
      data={[
        { value: "list", label: "一覧" },
        { value: "3d", label: "3D" },
        { value: "2d", label: "2D" },
      ]}
    />
  );
}
