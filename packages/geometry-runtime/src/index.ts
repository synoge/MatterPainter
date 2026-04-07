import { type MeshData, type Path2DData } from "@matterpainter/engine-core";

export interface GeometryRuntimeAdapter {
  name: string;
  extrudePath(path: Path2DData, depth: number, zoneId?: string): MeshData;
  union(a: MeshData, b: MeshData): MeshData;
}

export const prototypeGeometryRuntime: GeometryRuntimeAdapter = {
  name: "prototype-mesh-runtime",
  extrudePath(path, depth, zoneId = "") {
    const vertices = [
      ...path.points.map((point) => ({ x: point.x, y: point.y, z: 0 })),
      ...path.points.map((point) => ({ x: point.x, y: point.y, z: depth }))
    ];

    return {
      vertices,
      faces: [],
      boundingBox: {
        min: { x: 0, y: 0, z: 0 },
        max: { x: 0, y: 0, z: depth }
      }
    };
  },
  union(a, b) {
    return {
      vertices: [...a.vertices, ...b.vertices],
      faces: [...a.faces, ...b.faces],
      boundingBox: {
        min: {
          x: Math.min(a.boundingBox.min.x, b.boundingBox.min.x),
          y: Math.min(a.boundingBox.min.y, b.boundingBox.min.y),
          z: Math.min(a.boundingBox.min.z, b.boundingBox.min.z)
        },
        max: {
          x: Math.max(a.boundingBox.max.x, b.boundingBox.max.x),
          y: Math.max(a.boundingBox.max.y, b.boundingBox.max.y),
          z: Math.max(a.boundingBox.max.z, b.boundingBox.max.z)
        }
      }
    };
  }
};
