import { Stack, Switch, Text, Title } from "@mantine/core";
import { useIsMobile } from "../hooks/useIsMobile";
import { StatusEditor } from "../components/StatusEditor";
import { useMarkBarView } from "../markBarView";

export function SettingsPage() {
  const mobile = useIsMobile();
  const [view, setView] = useMarkBarView();
  return (
    <Stack gap="lg">
      <Title order={1}>全体図の設定</Title>
      {mobile ? (
        <Text>この幅では、全体図の設定を出しません。</Text>
      ) : (
        <>
          <StatusEditor />
          <div className="section-card">
            <Switch
              label="状態とスターのバーを表示しない"
              description="オンにすると、隅の丸いボタンも出しません。状態とスターは、技術の右クリックか「⋯」で付けられます。この設定は、この端末だけに残ります。"
              checked={view === "off"}
              onChange={(event) => setView(event.currentTarget.checked ? "off" : "open")}
            />
          </div>
        </>
      )}
    </Stack>
  );
}
