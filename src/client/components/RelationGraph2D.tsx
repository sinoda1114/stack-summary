import { useReducedMotion } from "@mantine/hooks";
import { useCallback, useEffect, useRef, useState } from "react";
import ForceGraph2D, { type ForceGraphMethods } from "react-force-graph-2d";
import {
  type Box,
  byLabelPriority,
  claimSpace,
  endId,
  GRAPH_COLORS,
  type GraphLink,
  type GraphNode,
  gatherByColor,
  hasArrow,
  linkDistance,
  linkStrength,
  pullToCenter,
  type RelationCanvasProps,
} from "../relation-graph";

const FIT_PADDING = 48;
const LABEL_PX = 12;
const FOCUS_SCALE = 2.5;

function hasRing(node: GraphNode, selectedId: string | null): boolean {
  return node.ring || node.id === selectedId;
}

// 全体を縮めて見せるときも、点が潰れない大きさを保つ。
function drawnRadius(node: GraphNode, scale: number): number {
  return node.radius * Math.max(1, 1.1 / scale);
}

export default function RelationGraph2D(props: RelationCanvasProps) {
  const { data, width, height, selectedId, isActive } = props;
  const graphRef = useRef<ForceGraphMethods<GraphNode, GraphLink> | undefined>(undefined);
  const placed = useRef(false);
  const still = useReducedMotion();
  const [aspect] = useState(() => Math.sqrt(width / height));

  const frame = useCallback(
    (duration: number) => {
      const graph = graphRef.current;
      if (graph === undefined) {
        return;
      }
      const node = data.nodes.find((item) => item.id === selectedId);
      if (node?.x === undefined || node.y === undefined) {
        graph.zoomToFit(duration, FIT_PADDING);
        return;
      }
      const { x, y } = graph.getGraphBbox((item) => isActive(item));
      const reach = {
        x: Math.max(node.x - x[0], x[1] - node.x, 1),
        y: Math.max(node.y - y[0], y[1] - node.y, 1),
      };
      graph.centerAt(node.x, node.y, duration);
      graph.zoom(
        Math.min(
          FOCUS_SCALE,
          (width / 2 - FIT_PADDING) / reach.x,
          (height / 2 - FIT_PADDING) / reach.y,
        ),
        duration,
      );
    },
    // 絞り込みだけでは画角を動かさない。isActive は選択と一緒に変わる。
    [data, selectedId, width, height],
  );

  useEffect(() => {
    const graph = graphRef.current;
    if (graph === undefined) {
      return;
    }
    placed.current = false;
    graph.d3Force("charge")?.strength(-130);
    graph.d3Force("link")?.distance(linkDistance).strength(linkStrength);
    graph.d3Force("gather", data.gather ? gatherByColor(0.35) : null);
    graph.d3Force("pull", pullToCenter({ x: 0.1 / aspect, y: 0.1 * aspect, z: 0 }));
  }, [data, aspect]);

  useEffect(() => {
    if (placed.current) {
      frame(still ? 0 : 500);
    }
  }, [frame, still]);

  const isLit = (link: GraphLink) => {
    const from = endId(link.source);
    const to = endId(link.target);
    if (selectedId !== null) {
      return from === selectedId || to === selectedId;
    }
    return [link.source, link.target].every((end) => typeof end === "string" || isActive(end));
  };

  function drawLabels(context: CanvasRenderingContext2D, scale: number) {
    const fontSize = LABEL_PX / scale;
    context.textAlign = "center";
    context.textBaseline = "top";
    context.lineJoin = "round";
    context.lineWidth = 3 / scale;
    context.strokeStyle = GRAPH_COLORS.surface;
    context.fillStyle = GRAPH_COLORS.label;
    const taken: Box[] = [];
    for (const node of data.nodes.filter(isActive).sort(byLabelPriority(selectedId))) {
      if (node.x === undefined || node.y === undefined) {
        continue;
      }
      context.font = `${node.hub ? 600 : 400} ${fontSize}px "IBM Plex Sans JP", sans-serif`;
      const textWidth = context.measureText(node.name).width;
      const top = node.y + drawnRadius(node, scale) + (hasRing(node, selectedId) ? 7 : 3) / Math.min(scale, 1);
      const box = { x: node.x - textWidth / 2, y: top, width: textWidth, height: fontSize * 1.3 };
      if (claimSpace(taken, box)) {
        context.strokeText(node.name, node.x, top);
        context.fillText(node.name, node.x, top);
      }
    }
  }

  return (
    <ForceGraph2D<GraphNode, GraphLink>
      ref={graphRef}
      graphData={data}
      width={width}
      height={height}
      backgroundColor={GRAPH_COLORS.surface}
      minZoom={0.2}
      maxZoom={8}
      warmupTicks={200}
      cooldownTicks={0}
      onEngineStop={() => {
        if (!placed.current) {
          placed.current = true;
          frame(0);
        }
      }}
      nodeLabel="name"
      nodeCanvasObject={(node, context, scale) => {
        const x = node.x ?? 0;
        const y = node.y ?? 0;
        const radius = drawnRadius(node, scale);
        const active = isActive(node);
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fillStyle = active ? node.color : GRAPH_COLORS.mutedNode;
        context.fill();
        if (active && hasRing(node, selectedId)) {
          context.beginPath();
          context.arc(x, y, radius + 2.5 / Math.min(scale, 1), 0, Math.PI * 2);
          context.lineWidth = 1.5 / Math.min(scale, 1);
          context.strokeStyle = node.id === selectedId ? GRAPH_COLORS.label : node.color;
          context.stroke();
        }
      }}
      nodePointerAreaPaint={(node, color, context, scale) => {
        context.fillStyle = color;
        context.beginPath();
        context.arc(
          node.x ?? 0,
          node.y ?? 0,
          Math.max(drawnRadius(node, scale) + 3, 14 / scale),
          0,
          Math.PI * 2,
        );
        context.fill();
      }}
      linkCurvature={0.12}
      linkColor={(link) => (isLit(link) ? GRAPH_COLORS.link : GRAPH_COLORS.mutedLink)}
      linkWidth={(link) => (selectedId !== null && isLit(link) ? 2 : 1)}
      linkDirectionalArrowLength={(link) => (hasArrow(link.kind) && isLit(link) ? 4 : 0)}
      linkDirectionalArrowRelPos={0.6}
      onRenderFramePost={drawLabels}
      onNodeClick={(node) => props.onSelect(node.id)}
      onBackgroundClick={() => props.onSelect(null)}
    />
  );
}
