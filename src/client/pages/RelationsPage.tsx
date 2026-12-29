import { Button, CloseButton, Group, SegmentedControl, Select, Stack, Text, TextInput, Title } from "@mantine/core";
import { useDebouncedValue, useElementSize } from "@mantine/hooks";
import {
  Component,
  type CSSProperties,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Link } from "react-router";
import { MAX_STARS } from "../../shared/stars";
import { tagNameKey } from "../../shared/tag-name";
import type { RelationGraph, RelationNode } from "../../shared/relations";
import { requestJson } from "../api";
import { ViewSwitch } from "../components/ViewSwitch";
import { TYPING_PAUSE_MS, useUrlState, useUrlText } from "../hooks/useUrlState";
import { useStatuses } from "../statuses";
import {
  categoryColor,
  categoryKey,
  connectionsOf,
  type Grouping,
  LOOKS,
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
        <Text>技術はまだありません</Text>
      )}
    </Stack>
  );
}

function RelationExplorer(props: { graph: RelationGraph }) {
  const { choices, settled, nameOf } = useStatuses();
  const { nodes, edges } = props.graph;
  const [params, update] = useUrlState();
  const { ref, width, height } = useElementSize();

  const view = params.get("view") === "2d" ? "2d" : "3d";
  const grouping = groupingOf(params);
  const category = params.get("category");
  const tags = useMemo(() => countTags(nodes), [nodes]);
  const tag = listedTag(tags, params.get("tag"));
  // 無くなった状態の id では絞らない。足した状態は、一覧を読み終えるまで確かめられない。
  const urlStatus = params.get("status");
  const status =
    !settled || choices.some((choice) => choice.id === urlStatus) ? urlStatus : null;
  const minStars = Number(params.get("stars") ?? 0) || 0;
  const [q, setQ] = useUrlText(params.get("q") ?? "");
  // 図は作り直しに時間がかかるので、打ち終えてから絞る。
  const [searched] = useDebouncedValue(q.trim().toLowerCase(), TYPING_PAUSE_MS);

  // 大分類の件数は、大分類のほかの条件で絞った後の数にする。
  const beforeCategory = useMemo(
    () =>
      nodes.filter(
        (node) =>
          (tag === null || node.tags.includes(tag)) &&
          (status === null || node.status === status) &&
          node.stars >= minStars &&
          node.name.toLowerCase().includes(searched),
      ),
    [nodes, tag, status, minStars, searched],
  );
  const categories = useMemo(() => {
    const counts = new Map(listCategories(beforeCategory).map((item) => [item.key, item.count]));
    return listCategories(nodes).map((item) => ({ ...item, count: counts.get(item.key) ?? 0 }));
  }, [nodes, beforeCategory]);
  const shown = useMemo(
    () => beforeCategory.filter((node) => category === null || categoryKey(node) === category),
    [beforeCategory, category],
  );
  const data = useMemo(() => toGraphData(shown, edges, grouping, nodes), [shown, edges, grouping, nodes]);

  const selected = data.nodes.find((node) => node.id === params.get("tech")) ?? null;
  const selectedId = selected?.id ?? null;
  const select = useCallback((id: string | null) => update({ tech: id }), [update]);
  const connections = useMemo(
    () => (selectedId === null ? [] : connectionsOf(selectedId, data)),
    [selectedId, data],
  );
  const activeIds = useMemo(
    () =>
      selectedId === null
        ? null
        : new Set([selectedId, ...connections.map((connection) => connection.node.id)]),
    [selectedId, connections],
  );
  const isActive = useCallback(
    (node: { id: string }) => activeIds === null || activeIds.has(node.id),
    [activeIds],
  );

  const Canvas = view === "3d" ? RelationGraph3D : RelationGraph2D;
  const filtered =
    [category, tag, status].some((value) => value !== null) || minStars > 0 || q.length > 0;

  return (
    <Stack gap="md">
      <div className="relation-toolbar">
        <Title order={1}>関係</Title>
        <ViewSwitch view={view} />
        <Group gap="xs">
          <Text className="meta" id="relation-grouping">
            まとめ方
          </Text>
          <SegmentedControl
            aria-labelledby="relation-grouping"
            radius={8}
            value={grouping}
            onChange={(value) => {
              const tech = params.get("tech");
              // まとまりの点は、まとめ方が変わると無くなる。
              update({ group: value === "web" ? null : value, tech: isHubId(tech) ? null : tech });
            }}
            data={[
              { value: "web", label: "つながり" },
              { value: "category", label: "分類" },
              { value: "tag", label: "共通のタグ" },
            ]}
          />
        </Group>
      </div>
      <div className="relation-fields">
        <TextInput
          label="技術の名前"
          value={q}
          onChange={(event) => {
            setQ(event.currentTarget.value);
            update({ q: event.currentTarget.value });
          }}
        />
        <Select
          label="タグ"
          placeholder="すべて"
          clearable
          searchable
          nothingFoundMessage="タグがありません"
          data={tagChoices(tags, tag)}
          value={tag}
          onChange={(value) => update({ tag: value })}
        />
        <Select
          label="状態"
          placeholder="すべて"
          clearable
          data={choices.map((choice) => ({ value: choice.id, label: choice.name }))}
          value={status}
          onChange={(value) => update({ status: value })}
        />
        <Select
          label="スター"
          placeholder="すべて"
          clearable
          data={STAR_CHOICES}
          value={minStars > 0 ? String(minStars) : null}
          onChange={(value) => update({ stars: value })}
        />
        {filtered ? (
          <Button
            onClick={() => {
              setQ("");
              update({ q: null, tag: null, status: null, stars: null, category: null });
            }}
          >
            絞り込みを外す
          </Button>
        ) : null}
      </div>
      <div className="relation-filters" role="group" aria-label="大分類">
        {categories.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={category === item.key}
            onClick={() => update({ category: category === item.key ? null : item.key })}
          >
            <Dot color={categoryColor(item.key)} />
            {item.name}
            <span className="relation-count">{item.count}</span>
          </button>
        ))}
      </div>
      <div className="relation-stage">
        <div className="relation-canvas" ref={ref} style={graphColors(grouping)} role="img" aria-label="技術の関係の図">
          <GraphBoundary key={view} onUse2D={view === "3d" ? () => update({ view: "2d" }) : null}>
            <Suspense fallback={<Text className="relation-message">図を読み込み中</Text>}>
              {width > 0 && height > 0 && shown.length > 0 ? (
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
            <TechList nodes={shown} grouping={grouping} onSelect={select} />
          ) : (
            <>
              <div className="relation-side-head">
                <Title order={2}>{selected.name}</Title>
                <CloseButton aria-label="選択を解除" onClick={() => select(null)} />
              </div>
              {selected.tech === null ? (
                <Text className="meta">{connections.length} 件の技術</Text>
              ) : (
                <TechFacts
                  tech={selected.tech}
                  nameOf={nameOf}
                  onTag={(name) => update({ tag: name, tech: null })}
                />
              )}
              <ul>
                {connections.map((connection) => (
                  <li key={connection.node.id}>
                    <button type="button" onClick={() => select(connection.node.id)}>
                      <Dot color={connection.node.color} />
                      <span>
                        {connection.node.name}
                        {connection.names.length === 0 ? null : (
                          <small className="relation-shared">{connection.names.join("、")}</small>
                        )}
                      </span>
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

function groupingOf(params: URLSearchParams): Grouping {
  const group = params.get("group");
  if (group === "tag" || group === "category") {
    return group;
  }
  // 分類が初期値だったころに小分類を選んで保存した URL。つながりの図には小分類の点が無い。
  return isHubId(params.get("tech")) ? "category" : "web";
}

function isHubId(id: string | null): boolean {
  return /^((sub)?category|tag):/.test(id ?? "");
}

function graphColors(grouping: Grouping): CSSProperties {
  const { surface, label } = LOOKS[grouping];
  return { "--graph-surface": surface, "--graph-label": label } as CSSProperties;
}

const STAR_CHOICES = Array.from({ length: MAX_STARS }, (_, index) => ({
  value: String(index + 1),
  label: index + 1 === MAX_STARS ? `★${MAX_STARS}` : `★${index + 1} 以上`,
}));

/** タグと、付いている技術の数。多い順。 */
function countTags(nodes: readonly RelationNode[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const name of nodes.flatMap((node) => node.tags)) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return new Map(
    [...counts].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], "ja")),
  );
}

/** URL のタグを、大文字などの違いを除いて一覧の名前にそろえる。 */
function listedTag(tags: ReadonlyMap<string, number>, value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const key = tagNameKey(value);
  return [...tags.keys()].find((name) => tagNameKey(name) === key) ?? value;
}

// URL に残ったタグが、もう付いていないこともある。選んだままの名前を欄に出す。
function tagChoices(tags: ReadonlyMap<string, number>, current: string | null) {
  const listed = [...tags].map(([name, count]) => ({ value: name, label: `${name}（${count}）` }));
  return current === null || tags.has(current)
    ? listed
    : [{ value: current, label: current }, ...listed];
}

function TechFacts(props: {
  tech: RelationNode;
  nameOf: (status: string) => string;
  onTag: (name: string) => void;
}) {
  const { tech } = props;
  return (
    <>
      <Text className="meta">
        {tech.stars > 0 ? `★${tech.stars}・` : ""}
        {props.nameOf(tech.status)}
      </Text>
      <Link to={`/techs/${tech.id}`}>技術の詳細を開く</Link>
      {tech.tags.length === 0 ? null : (
        <div className="relation-tags" role="group" aria-label="タグで絞り込む">
          {tech.tags.map((name) => (
            <button key={name} type="button" onClick={() => props.onTag(name)}>
              {name}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

const LINE_NOTES: Record<Grouping, string> = {
  web: "線は、タグや小分類に共通点が多い技術と、同じメモで比べた技術をつなぎます",
  category: "太字は小分類、技術どうしの線は同じメモで比べた組です",
  tag: "太字は共通のタグ、技術どうしの線は同じメモで比べた組です",
};

function TechList(props: {
  nodes: readonly RelationNode[];
  grouping: Grouping;
  onSelect: (id: string) => void;
}) {
  const { nameOf } = useStatuses();
  if (props.nodes.length === 0) {
    return <Text className="meta">当てはまる技術はありません</Text>;
  }
  return (
    <>
      <Text className="meta">
        {props.nodes.length} 件。{LINE_NOTES[props.grouping]}。押すとつながりを表示します
      </Text>
      <ul>
        {props.nodes.map((node) => (
          <li key={node.id}>
            <button type="button" onClick={() => props.onSelect(node.id)}>
              <Dot color={categoryColor(categoryKey(node))} />
              <span>{node.name}</span>
              {node.status === "unrated" ? null : <small>{nameOf(node.status)}</small>}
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
