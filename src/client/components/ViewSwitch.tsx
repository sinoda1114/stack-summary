import { SegmentedControl } from "@mantine/core";
import { useNavigate } from "react-router";
import { useUrlState } from "../hooks/useUrlState";

type View = "list" | "3d" | "2d";

/** 全体図の見え方。一覧は全体図、3D と 2D は関係の画面で出す。 */
export function ViewSwitch(props: { view: View }) {
  const navigate = useNavigate();
  const [params, update] = useUrlState();
  const change = (next: View) => {
    const view = next === "2d" ? "2d" : null;
    if (next !== "list" && props.view !== "list") {
      update({ view });
      return;
    }
    // 全体図の言葉はメモや別名も探すので、名前だけを探す図へは引き継がない。
    const shared = next === "list" ? ["tag", "status", "q"] : ["tag", "status"];
    const kept = new URLSearchParams([...params].filter(([key]) => shared.includes(key)));
    if (view !== null) {
      kept.set("view", view);
    }
    void navigate({ pathname: next === "list" ? "/" : "/relations", search: kept.toString() });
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
