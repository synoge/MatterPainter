import { useEffect, useMemo, useRef, useState } from "react";

import { type EngineSnapshot } from "@matterpainter/engine-worker";

type GraphEditorProps = {
  snapshot: EngineSnapshot;
};

type Point = {
  x: number;
  y: number;
};

const cardWidth = 180;
const cardHeight = 84;

export function GraphEditor({ snapshot }: GraphEditorProps) {
  const layout = useMemo(() => buildLayout(snapshot), [snapshot]);
  const [positions, setPositions] = useState<Record<string, Point>>(layout.positions);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    snapshot.graph.nodes[0]?.id ?? null
  );
  const dragState = useRef<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  useEffect(() => {
    setPositions(layout.positions);
    setSelectedNodeId((current) =>
      current && snapshot.graph.nodes.some((node) => node.id === current)
        ? current
        : snapshot.graph.nodes[0]?.id ?? null
    );
  }, [layout.positions, snapshot.graph.nodes]);

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      if (!dragState.current) {
        return;
      }

      const { id, offsetX, offsetY } = dragState.current;
      setPositions((current) => ({
        ...current,
        [id]: {
          x: Math.max(24, event.clientX - offsetX),
          y: Math.max(24, event.clientY - offsetY)
        }
      }));
    };

    const handlePointerUp = () => {
      dragState.current = null;
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, []);

  const selectedNode =
    snapshot.graph.nodes.find((node) => node.id === selectedNodeId) ?? snapshot.graph.nodes[0];

  return (
    <div className="graph-editor">
      <div className="graph-stage">
        <svg className="graph-edges" viewBox={`0 0 ${layout.width} ${layout.height}`}>
          {snapshot.graph.edges.map((edge) => {
            const source = positions[edge.source];
            const target = positions[edge.target];
            if (!source || !target) {
              return null;
            }

            const startX = source.x + cardWidth;
            const startY = source.y + cardHeight / 2;
            const endX = target.x;
            const endY = target.y + cardHeight / 2;
            const midX = startX + (endX - startX) / 2;

            return (
              <path
                key={`${edge.source}-${edge.target}-${edge.targetPort}`}
                d={`M ${startX} ${startY} C ${midX} ${startY}, ${midX} ${endY}, ${endX} ${endY}`}
              />
            );
          })}
        </svg>

        {snapshot.graph.nodes.map((node) => {
          const position = positions[node.id];
          if (!position) {
            return null;
          }

          return (
            <button
              key={node.id}
              type="button"
              className={`graph-node ${node.id === selectedNodeId ? "is-selected" : ""}`}
              style={{ left: position.x, top: position.y }}
              onClick={() => setSelectedNodeId(node.id)}
              onPointerDown={(event) => {
                const rect = (event.currentTarget as HTMLButtonElement).getBoundingClientRect();
                dragState.current = {
                  id: node.id,
                  offsetX: event.clientX - rect.left,
                  offsetY: event.clientY - rect.top
                };
              }}
            >
              <strong>{node.label || node.id}</strong>
              <span>{node.type}</span>
              <small>tier {node.skillTier}</small>
            </button>
          );
        })}
      </div>

      {selectedNode ? (
        <div className="graph-detail">
          <div className="panel-header">
            <h2>Node Detail</h2>
            <span>{selectedNode.type}</span>
          </div>
          <div className="note-list">
            <p>
              <strong>{selectedNode.label || selectedNode.id}</strong>
            </p>
            <p>Id: {selectedNode.id}</p>
            <p>Skill tier: {selectedNode.skillTier}</p>
            <p>Zone: {selectedNode.zoneId || "none"}</p>
            <p>
              Bindings: {selectedNode.bindings.length > 0 ? selectedNode.bindings.join(", ") : "none"}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function buildLayout(snapshot: EngineSnapshot) {
  const incoming = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  const layerMap = new Map<string, number>();

  for (const node of snapshot.graph.nodes) {
    incoming.set(node.id, 0);
    outgoing.set(node.id, []);
  }

  for (const edge of snapshot.graph.edges) {
    outgoing.get(edge.source)?.push(edge.target);
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
  }

  const queue = snapshot.graph.nodes
    .filter((node) => (incoming.get(node.id) ?? 0) === 0)
    .map((node) => node.id);

  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentLayer = layerMap.get(current) ?? 0;
    for (const neighbor of outgoing.get(current) ?? []) {
      const nextLayer = Math.max(layerMap.get(neighbor) ?? 0, currentLayer + 1);
      layerMap.set(neighbor, nextLayer);
      incoming.set(neighbor, (incoming.get(neighbor) ?? 1) - 1);
      if ((incoming.get(neighbor) ?? 0) <= 0) {
        queue.push(neighbor);
      }
    }
  }

  const columns = new Map<number, string[]>();
  for (const node of snapshot.graph.nodes) {
    const layer = layerMap.get(node.id) ?? 0;
    const column = columns.get(layer) ?? [];
    column.push(node.id);
    columns.set(layer, column);
  }

  const positions: Record<string, Point> = {};
  for (const [layer, nodeIds] of columns.entries()) {
    nodeIds.forEach((id, index) => {
      positions[id] = {
        x: 36 + layer * 240,
        y: 36 + index * 120
      };
    });
  }

  return {
    positions,
    width: Math.max(800, columns.size * 240 + 240),
    height: Math.max(360, Math.max(...Array.from(columns.values()).map((column) => column.length), 1) * 120 + 120)
  };
}
