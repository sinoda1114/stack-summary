import { useReducedMotion } from "@mantine/hooks";
import { useCallback, useEffect, useRef, useState } from "react";
import ForceGraph3D, { type ForceGraphMethods } from "react-force-graph-3d";
import {
  type Box,
  byLabelPriority,
  claimSpace,
  EMPTY_GRAPH,
  GRAPH_COLORS,
  type GraphData,
  type GraphLink,
  type GraphNode,
  gatherByColor,
  hasArrow,
  isLit,
  linkDistance,
  linkStrength,
  pullToCenter,
  type RelationCanvasProps,
} from "../relation-graph";

const FOCUS_DISTANCE = 220;
const SPHERE_SCALE = 1.4;

type OrbitControls = { autoRotate: boolean; autoRotateSpeed: number };
type PerspectiveCamera = { fov: number };

// 既定の光は球の下側を黒く沈ませるので、環境光を強めて分類の色を保つ。
function soften(graph: ForceGraphMethods<GraphNode, GraphLink> | undefined) {
  const [ambient, directional] = graph?.lights() ?? [];
  if (ambient !== undefined && directional !== undefined) {
    ambient.intensity = Math.PI * 1.4;
    directional.intensity = Math.PI * 0.25;
  }
}

export default function RelationGraph3D(props: RelationCanvasProps) {
  const { data, width, height, selectedId, isActive } = props;
  const graphRef = useRef<ForceGraphMethods<GraphNode, GraphLink> | undefined>(undefined);
  const labelsRef = useRef<HTMLDivElement>(null);
  // 図は、データを受け取るとすぐに位置を決める。力を決めてから渡さないと、前の力で並ぶ。
  const [laid, setLaid] = useState<GraphData>(EMPTY_GRAPH);
  const placed = useRef<GraphData>(EMPTY_GRAPH);
  const still = useReducedMotion();

  useEffect(() => {
    const graph = graphRef.current;
    if (graph === undefined) {
      return;
    }
    graph.d3Force("charge")?.strength(-80);
    graph.d3Force("link")?.distance(linkDistance).strength(linkStrength);
    graph.d3Force("gather", data.grouping === "category" ? gatherByColor(0.35) : null);
    graph.d3Force("pull", pullToCenter({ x: 0.08, y: 0.1, z: 0.1 }));
    setLaid(data);
  }, [data]);

  useEffect(() => {
    const controls = graphRef.current?.controls() as OrbitControls | undefined;
    if (controls !== undefined) {
      controls.autoRotate = !still && selectedId === null;
      controls.autoRotateSpeed = 0.5;
    }
  }, [selectedId, still]);

  const frame = useCallback(
    (duration: number) => {
      const graph = graphRef.current;
      if (graph === undefined) {
        return;
      }
      const node = data.nodes.find((item) => item.id === selectedId);
      if (node === undefined) {
        const reach = Math.max(
          ...data.nodes.map((item) => Math.hypot(item.x ?? 0, item.y ?? 0, item.z ?? 0)),
          60,
        );
        const { fov } = graph.camera() as unknown as PerspectiveCamera;
        const half = Math.tan((fov * Math.PI) / 360) * Math.min(1, width / height);
        graph.cameraPosition({ x: 0, y: 0, z: (reach / half) * 1.08 }, { x: 0, y: 0, z: 0 }, duration);
        return;
      }
      const { x = 0, y = 0, z = 0 } = node;
      const away = Math.hypot(x, y, z);
      const ratio = 1 + FOCUS_DISTANCE / away;
      // 1 つだけの点は真ん中に来て、外向きの方向が決まらない。
      const eye = away < 1 ? { x, y, z: z + FOCUS_DISTANCE } : { x: x * ratio, y: y * ratio, z: z * ratio };
      graph.cameraPosition(eye, { x, y, z }, duration);
    },
    [data, selectedId, width, height],
  );

  useEffect(() => {
    if (placed.current === data) {
      frame(still ? 0 : 900);
    }
  }, [data, frame, still]);

  // 名前は WebGL ではなく HTML で重ね、文字をくっきり出す。
  useEffect(() => {
    const layer = labelsRef.current;
    if (layer === null) {
      return;
    }
    const labels = new Map<string, { element: HTMLSpanElement; width: number }>();
    for (const node of data.nodes) {
      const element = document.createElement("span");
      element.textContent = node.name;
      element.classList.toggle("relation-hub", node.tech === null);
      layer.append(element);
      labels.set(node.id, { element, width: element.offsetWidth });
    }
    const ordered = [...data.nodes].sort(byLabelPriority(selectedId));
    let frame = 0;
    const place = () => {
      frame = requestAnimationFrame(place);
      const graph = graphRef.current;
      if (graph === undefined) {
        return;
      }
      const camera = graph.camera();
      const facing = camera.getWorldDirection(camera.position.clone());
      const home = Math.max(camera.position.length(), 1);
      const taken: Box[] = [];
      for (const node of ordered) {
        const label = labels.get(node.id);
        if (label === undefined) {
          continue;
        }
        const { x = 0, y = 0, z = 0 } = node;
        const point = graph.graph2ScreenCoords(x, y, z);
        const offset = camera.position.clone().set(x, y, z).sub(camera.position);
        // 奥行き。負ならカメラの後ろにある。
        const depth = offset.dot(facing);
        const top = point.y + (SPHERE_SCALE * node.radius * height) / depth + 4;
        const inside =
          depth > 0 && point.x > 0 && point.x < width && point.y > 0 && point.y < height;
        const box = { x: point.x - label.width / 2, y: top, width: label.width, height: 18 };
        const shown = isActive(node) && inside && claimSpace(taken, box);
        label.element.style.opacity = shown ? String(Math.min(1, Math.max(node.tech === null ? 0.75 : 0.45, 1.6 - depth / home))) : "0";
        label.element.style.transform = `translate(${box.x}px, ${box.y}px)`;
      }
    };
    place();
    return () => {
      cancelAnimationFrame(frame);
      layer.replaceChildren();
    };
  }, [data, height, isActive, selectedId, width]);

  return (
    <div
      onPointerDown={() => {
        const controls = graphRef.current?.controls() as OrbitControls | undefined;
        if (controls !== undefined) {
          controls.autoRotate = false;
        }
      }}
    >
      <ForceGraph3D<GraphNode, GraphLink>
        ref={graphRef}
        controlType="orbit"
        graphData={laid}
        width={width}
        height={height}
        backgroundColor={GRAPH_COLORS.surface}
        showNavInfo={false}
        warmupTicks={200}
        cooldownTicks={0}
        onEngineStop={() => {
          if (placed.current !== laid) {
            placed.current = laid;
            soften(graphRef.current);
            frame(0);
          }
        }}
        nodeLabel={() => ""}
        nodeRelSize={SPHERE_SCALE}
        nodeVal={(node) => node.radius ** 3}
        nodeOpacity={1}
        nodeResolution={18}
        nodeColor={(node) => (isActive(node) ? node.color : GRAPH_COLORS.mutedNode)}
        linkOpacity={0.8}
        linkColor={(link) => (isLit(link, selectedId) ? GRAPH_COLORS.link : GRAPH_COLORS.mutedLink)}
        linkWidth={(link) => (selectedId !== null && isLit(link, selectedId) ? 1.4 : 0.5)}
        linkDirectionalArrowLength={(link) => (hasArrow(link.kind) && isLit(link, selectedId) ? 5 : 0)}
        linkDirectionalArrowRelPos={0.6}
        onNodeClick={(node) => props.onSelect(node.id)}
        onBackgroundClick={() => props.onSelect(null)}
      />
      <div className="relation-labels" ref={labelsRef} aria-hidden="true" />
    </div>
  );
}
