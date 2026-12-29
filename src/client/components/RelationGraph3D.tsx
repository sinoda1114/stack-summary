import { useReducedMotion } from "@mantine/hooks";
import { useCallback, useEffect, useRef, useState } from "react";
import ForceGraph3D, { type ForceGraphMethods } from "react-force-graph-3d";
import { Vector2 } from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import {
  type Box,
  byLabelPriority,
  claimSpace,
  EMPTY_GRAPH,
  type GraphData,
  type GraphLink,
  type GraphNode,
  flowsIdly,
  gatherByColor,
  hasArrow,
  isLit,
  LOOKS,
  linkColor,
  linkDistance,
  linkStrength,
  pullToCenter,
  type RelationCanvasProps,
} from "../relation-graph";

const FOCUS_DISTANCE = 220;
const SPHERE_SCALE = 1.4;
const STYLES = {
  // にじませる処理を通ると背景だけ明るくなる。仕上がりが 2D の背景と同じになる色を渡す。
  web: { background: "#010103", charge: -50, linkWidth: 0, curvature: 0.18, bloom: true },
  category: { background: LOOKS.category.surface, charge: -80, linkWidth: 0.5, curvature: 0, bloom: false },
  tag: { background: LOOKS.tag.surface, charge: -80, linkWidth: 0.5, curvature: 0, bloom: false },
};

/** ぼかした光なので、半分の細かさで足りる。端末の負担を減らす。 */
class SoftBloomPass extends UnrealBloomPass {
  override setSize(width: number, height: number) {
    super.setSize(width / 2, height / 2);
  }
}

function arrowLength(link: GraphLink): number {
  return hasArrow(link.kind) ? 5 : 0;
}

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
  const look = LOOKS[data.grouping];
  const style = STYLES[data.grouping];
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
    graph.d3Force("charge")?.strength(STYLES[data.grouping].charge);
    graph.d3Force("link")?.distance(linkDistance).strength(linkStrength);
    graph.d3Force("gather", gatherByColor(LOOKS[data.grouping].gather));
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

  // 点と線をにじませて光らせる。
  useEffect(() => {
    const composer = graphRef.current?.postProcessingComposer();
    if (!style.bloom || composer === undefined) {
      return;
    }
    const bloom = new SoftBloomPass(new Vector2(width, height), 0.55, 0.5, 0.1);
    composer.addPass(bloom);
    return () => {
      composer.removePass(bloom);
      bloom.dispose();
    };
    // 大きさは図の側が合わせる。
  }, [style]);

  const frame = useCallback(
    (duration: number) => {
      const graph = graphRef.current;
      if (graph === undefined) {
        return;
      }
      const { fov } = graph.camera() as unknown as PerspectiveCamera;
      const half = Math.tan((fov * Math.PI) / 360) * Math.min(1, width / height);
      const node = data.nodes.find((item) => item.id === selectedId);
      if (node === undefined) {
        const reach = Math.max(
          ...data.nodes.map((item) => Math.hypot(item.x ?? 0, item.y ?? 0, item.z ?? 0)),
          60,
        );
        graph.cameraPosition({ x: 0, y: 0, z: (reach / half) * 1.08 }, { x: 0, y: 0, z: 0 }, duration);
        return;
      }
      const { x = 0, y = 0, z = 0 } = node;
      const away = Math.hypot(x, y, z);
      // つながる点がどの向きにあっても、画面に入るところまで下がる。
      const reach = Math.max(
        ...data.nodes
          .filter(isActive)
          .map((item) => Math.hypot((item.x ?? 0) - x, (item.y ?? 0) - y, (item.z ?? 0) - z)),
      );
      const distance = Math.max(FOCUS_DISTANCE, (reach / half) * 1.1);
      const ratio = 1 + distance / away;
      // 1 つだけの点は真ん中に来て、外向きの方向が決まらない。
      const eye = away < 1 ? { x, y, z: z + distance } : { x: x * ratio, y: y * ratio, z: z * ratio };
      graph.cameraPosition(eye, { x, y, z }, duration);
    },
    [data, selectedId, isActive, width, height],
  );

  useEffect(() => {
    if (placed.current === data) {
      frame(still ? 0 : 900);
    }
  }, [data, frame, still]);

  const particles = useCallback(
    (link: GraphLink) => {
      if (!look.flows || still) {
        return 0;
      }
      return selectedId === null ? Number(flowsIdly(link)) : isLit(link, selectedId) ? 2 : 0;
    },
    [look, still, selectedId],
  );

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
        backgroundColor={style.background}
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
        nodeColor={(node) => (isActive(node) ? look.nodeColor(node.color) : look.mutedNode)}
        linkOpacity={1}
        linkCurvature={style.curvature}
        linkColor={(link) => linkColor(link, selectedId, look)}
        // 描画のたびに違う関数を渡すと線が作り直され、並べ終えた後は見えないまま残る。
        linkWidth={style.linkWidth}
        linkDirectionalArrowLength={arrowLength}
        linkDirectionalArrowRelPos={0.6}
        linkDirectionalParticles={particles}
        linkDirectionalParticleSpeed={0.004}
        linkDirectionalParticleWidth={1.6}
        linkDirectionalParticleColor={() => look.label}
        onNodeClick={(node) => props.onSelect(node.id)}
        onBackgroundClick={() => props.onSelect(null)}
      />
      <div className="relation-labels" ref={labelsRef} aria-hidden="true" />
    </div>
  );
}
