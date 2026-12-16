import { Stack, Text, Title } from "@mantine/core";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { RelationKind } from "../../shared/relations";
import { layoutRelations } from "../relation-layout";
import { requestJson } from "../api";

type RelationGraph = {
  nodes: { id: string; name: string }[];
  edges: { fromId: string; toId: string; kind: RelationKind }[];
};

const FALLBACK_WIDTH = 640;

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

  return (
    <Stack gap="lg">
      <Title order={1}>関係</Title>
      <RelationBody graph={graph} loadError={loadError} />
    </Stack>
  );
}

function RelationBody(props: { graph: RelationGraph | null; loadError: string | null }) {
  if (props.loadError !== null) {
    return <Text className="note">{props.loadError}</Text>;
  }
  if (props.graph === null) {
    return <Text className="meta">読み込み中</Text>;
  }
  if (props.graph.nodes.length === 0) {
    return <Text>関係はまだありません</Text>;
  }
  return <RelationMap graph={props.graph} />;
}

function RelationMap(props: { graph: RelationGraph }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(FALLBACK_WIDTH);

  useLayoutEffect(() => {
    const element = boxRef.current;
    if (element === null) {
      return;
    }
    const apply = () => {
      const next = element.clientWidth;
      if (next > 0) {
        setWidth(next);
      }
    };
    apply();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(apply);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  const layout = layoutRelations(props.graph.nodes, props.graph.edges, width);

  return (
    <div className="section-card">
      <div className="relation-map" ref={boxRef}>
        <svg
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          role="group"
          aria-label="技術の関係"
        >
          <defs>
            <marker
              id="relation-arrow"
              markerWidth="8"
              markerHeight="8"
              refX="8"
              refY="4"
              orient="auto"
            >
              <path d="M0,0 L8,4 L0,8 Z" fill="currentColor" />
            </marker>
          </defs>
          {layout.edges.map((edge) => (
            <polyline
              key={`${edge.fromId}:${edge.toId}:${edge.kind}:line`}
              points={edge.points.map((point) => `${point.x},${point.y}`).join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              markerEnd="url(#relation-arrow)"
            />
          ))}
          {layout.nodes.map((node) => (
            <Link key={node.id} to={`/techs/${node.id}`}>
              <rect
                x={node.x}
                y={node.y}
                width={node.width}
                height={node.height}
                rx={node.height / 2}
                fill="var(--mantine-color-white)"
                stroke="var(--mantine-color-default-border)"
              />
              <text
                x={node.x + node.width / 2}
                y={node.y + node.height / 2}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize="14"
                fill="var(--mantine-color-accent-6)"
              >
                {node.name}
              </text>
            </Link>
          ))}
          {layout.edges.map((edge) => (
            <text
              key={`${edge.fromId}:${edge.toId}:${edge.kind}`}
              x={edge.labelX}
              y={edge.labelY}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize="12"
              fill="currentColor"
              stroke="var(--mantine-color-white)"
              strokeWidth="3"
              paintOrder="stroke"
            >
              {edge.kind}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}
