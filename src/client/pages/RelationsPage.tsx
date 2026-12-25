import { Button, CloseButton, SegmentedControl, Stack, Text, TextInput, Title } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import {
  Component,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link, useLocation, useNavigationType, useSearchParams } from "react-router";
import { TECH_STATUS_LABELS } from "../../shared/labels";
import type { RelationGraph, RelationNode } from "../../shared/relations";
import { requestJson } from "../api";
import {
  categoryColor,
  categoryKey,
  connectionsOf,
  listCategories,
  toGraphData,
} from "../relation-graph";

const RelationGraph2D = lazy(() => import("../components/RelationGraph2D"));
const RelationGraph3D = lazy(() => import("../components/RelationGraph3D"));

export function RelationsPage() {
  const [graph, setGraph] = useState<RelationGraph | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void requestJson<RelationGraph>("/api/relations").then((result) => {
      if (!current) {
        return;
      }
      if (!result.success) {
        setGraph(null);
        setLoadError(result.error.message);
        return;
      }
      setLoadError(null);
      setGraph(result.data);
    });
    return () => {
      current = false;
    };
  }, []);

  if (graph !== null && graph.nodes.length > 0) {
    return <RelationExplorer graph={graph} />;
  }
  return (
    <Stack gap="lg">
      <Title order={1}>関係</Title>
      {loadError !== null ? (
        <Text className="note">{loadError}</Text>
      ) : graph === null ? (
        <Text className="meta">読み込み中</Text>
      ) : (
        <Text>関係はまだありません</Text>
      )}
    </Stack>
  );
}

function RelationExplorer(props: { graph: RelationGraph }) {
  const { nodes, edges } = props.graph;
  const [params, setParams] = useSearchParams();
  const { ref, width, height } = useElementSize();
  const data = useMemo(() => toGraphData(props.graph), [props.graph]);
  const categories = useMemo(() => listCategories(nodes), [nodes]);

  const view = params.get("view") === "3d" ? "3d" : "2d";
  const category = params.get("category");
  // URL の反映は遅れて届く。入力欄に使うと、カーソルや変換中の文字が崩れるので別に持つ。
  const urlQ = params.get("q") ?? "";
  const [q, setQ] = useState(urlQ);
  const location = useLocation();
  const navigation = useNavigationType();
  useEffect(() => {
    // この画面が書く URL は REPLACE だけ。それ以外は、メニューや戻る操作で変わったとき。
    if (navigation !== "REPLACE") {
      setQ(urlQ);
    }
  }, [location.key, navigation, urlQ]);
  const selected = nodes.find((node) => node.id === params.get("tech")) ?? null;
  const selectedId = selected?.id ?? null;

  const update = useCallback(
    (changes: Record<string, string | null>) => {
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
  const select = useCallback((id: string | null) => update({ tech: id }), [update]);

  const matches = useMemo(() => {
    const word = q.trim().toLowerCase();
    return nodes.filter(
      (node) =>
        (category === null || categoryKey(node) === category) &&
        node.name.toLowerCase().includes(word),
    );
  }, [nodes, category, q]);
  const connections = useMemo(
    () => (selectedId === null ? [] : connectionsOf(selectedId, nodes, edges)),
    [selectedId, nodes, edges],
  );
  const activeIds = useMemo(
    () =>
      new Set(
        selectedId === null
          ? matches.map((node) => node.id)
          : [selectedId, ...connections.map((connection) => connection.node.id)],
      ),
    [selectedId, matches, connections],
  );
  const isActive = useCallback((node: { id: string }) => activeIds.has(node.id), [activeIds]);

  const Canvas = view === "3d" ? RelationGraph3D : RelationGraph2D;

  return (
    <Stack gap="md">
      <div className="relation-toolbar">
        <Title order={1}>関係</Title>
        <SegmentedControl
          aria-label="表示"
          radius={8}
          value={view}
          onChange={(value) => update({ view: value === "3d" ? "3d" : null })}
          data={[
            { value: "2d", label: "2D" },
            { value: "3d", label: "3D" },
          ]}
        />
        <TextInput
          aria-label="技術を探す"
          placeholder="技術を探す"
          radius={8}
          value={q}
          onChange={(event) => {
            setQ(event.currentTarget.value);
            update({ q: event.currentTarget.value, tech: null });
          }}
        />
      </div>
      <div className="relation-filters" role="group" aria-label="大分類">
        {categories.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={category === item.key}
            onClick={() =>
              update({ category: category === item.key ? null : item.key, tech: null })
            }
          >
            <Dot color={categoryColor(item.key)} />
            {item.name}
            <span className="relation-count">{item.count}</span>
          </button>
        ))}
      </div>
      <div className="relation-stage">
        <div className="relation-canvas" ref={ref} role="img" aria-label="技術の関係の図">
          <GraphBoundary key={view} onUse2D={view === "3d" ? () => update({ view: null }) : null}>
            <Suspense fallback={<Text className="meta relation-message">図を読み込み中</Text>}>
              {width > 0 && height > 0 ? (
                <Canvas
                  data={data}
                  width={width}
                  height={height}
                  selectedId={selectedId}
                  isActive={isActive}
                  onSelect={select}
                />
              ) : null}
            </Suspense>
          </GraphBoundary>
        </div>
        <aside className="relation-side" aria-label="技術">
          {selected === null ? (
            <TechList nodes={matches} onSelect={select} />
          ) : (
            <>
              <div className="relation-side-head">
                <Title order={2}>{selected.name}</Title>
                <CloseButton aria-label="選択を解除" onClick={() => select(null)} />
              </div>
              <Text className="meta">
                <Dot color={categoryColor(categoryKey(selected))} />
                {selected.category?.name ?? "未分類"}・{TECH_STATUS_LABELS[selected.status]}
              </Text>
              <Link to={`/techs/${selected.id}`}>技術の詳細を開く</Link>
              <ul>
                {connections.map((connection) => (
                  <li key={connection.node.id}>
                    <button type="button" onClick={() => select(connection.node.id)}>
                      <Dot color={categoryColor(categoryKey(connection.node))} />
                      <span>{connection.node.name}</span>
                      <small>{connection.label}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </Stack>
  );
}

function TechList(props: { nodes: readonly RelationNode[]; onSelect: (id: string) => void }) {
  if (props.nodes.length === 0) {
    return <Text className="meta">当てはまる技術はありません</Text>;
  }
  return (
    <>
      <Text className="meta">{props.nodes.length} 件。選ぶとつながりを表示します</Text>
      <ul>
        {props.nodes.map((node) => (
          <li key={node.id}>
            <button type="button" onClick={() => props.onSelect(node.id)}>
              <Dot color={categoryColor(categoryKey(node))} />
              <span>{node.name}</span>
              {node.status === "unrated" ? null : <small>{TECH_STATUS_LABELS[node.status]}</small>}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Dot(props: { color: string }) {
  return <i className="relation-dot" style={{ background: props.color }} aria-hidden="true" />;
}

// WebGL の無い端末や、描画部品の読み込み失敗で、画面全体を落とさない。
class GraphBoundary extends Component<
  { children: ReactNode; onUse2D: (() => void) | null },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) {
      return this.props.children;
    }
    return (
      <Stack className="relation-message" align="center">
        <Text>この端末では図を表示できませんでした。一覧からつながりを見られます。</Text>
        {this.props.onUse2D === null ? null : (
          <Button onClick={this.props.onUse2D}>2D で表示</Button>
        )}
      </Stack>
    );
  }
}
