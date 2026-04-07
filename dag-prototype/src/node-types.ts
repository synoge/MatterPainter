// ══════════════════════════════════════════════════════════════
// PrintForge DAG Engine — Built-in Node Types
// ══════════════════════════════════════════════════════════════

import { registerNodeType, ComputeContext } from './dag-engine';
import {
  PortType, PortValue, MeshData, Vec3, Path2DData, TriangleFace
} from './types';

// ══════════════════════════════════════════════
// INPUT NODES
// ══════════════════════════════════════════════

registerNodeType({
  type: 'TextParameter',
  category: 'input',
  inputs: [
    { name: 'value', type: PortType.Text, defaultValue: '' }
  ],
  outputs: [
    { name: 'output', type: PortType.Text }
  ],
  compute: (inputs) => ({ output: inputs.value ?? '' })
});

registerNodeType({
  type: 'NumberParameter',
  category: 'input',
  inputs: [
    { name: 'value', type: PortType.Number, defaultValue: 0 }
  ],
  outputs: [
    { name: 'output', type: PortType.Number }
  ],
  compute: (inputs) => ({ output: inputs.value ?? 0 })
});

registerNodeType({
  type: 'EnumParameter',
  category: 'input',
  inputs: [
    { name: 'value', type: PortType.Enum, defaultValue: '' }
  ],
  outputs: [
    { name: 'output', type: PortType.Enum }
  ],
  compute: (inputs) => ({ output: inputs.value ?? '' })
});

registerNodeType({
  type: 'ColorParameter',
  category: 'input',
  inputs: [
    { name: 'value', type: PortType.Number, defaultValue: 0 }
  ],
  outputs: [
    { name: 'output', type: PortType.Number }
  ],
  compute: (inputs) => ({ output: inputs.value ?? 0 })
});

registerNodeType({
  type: 'BooleanParameter',
  category: 'input',
  inputs: [
    { name: 'value', type: PortType.Boolean, defaultValue: false }
  ],
  outputs: [
    { name: 'output', type: PortType.Boolean }
  ],
  compute: (inputs) => ({ output: inputs.value ?? false })
});

// ══════════════════════════════════════════════
// PROCESSING NODES
// ══════════════════════════════════════════════

registerNodeType({
  type: 'ExpressionNode',
  category: 'processing',
  inputs: [
    { name: 'a', type: PortType.Number, defaultValue: 0 },
    { name: 'b', type: PortType.Number, defaultValue: 0 },
    { name: 'c', type: PortType.Number, defaultValue: 0 },
    { name: 'd', type: PortType.Number, defaultValue: 0 },
  ],
  outputs: [
    { name: 'output', type: PortType.Number }
  ],
  compute: (inputs) => {
    // Generic expression node — the real work is in expression bindings
    // This node passes through its first input by default
    return { output: inputs.a ?? 0 };
  }
});

registerNodeType({
  type: 'MeasureTextNode',
  category: 'processing',
  inputs: [
    { name: 'text', type: PortType.Text, defaultValue: '' },
    { name: 'fontSize', type: PortType.Number, defaultValue: 8 },
    { name: 'fontFamily', type: PortType.Text, defaultValue: 'Arial' },
  ],
  outputs: [
    { name: 'width', type: PortType.Number },
    { name: 'height', type: PortType.Number },
    { name: 'charCount', type: PortType.Number },
  ],
  compute: (inputs) => {
    const text = (inputs.text as string) || '';
    const fontSize = (inputs.fontSize as number) || 8;
    // Approximate text width: average character width ≈ 0.6 × font size
    // This is a placeholder — production uses opentype.js for precise metrics
    const avgCharWidth = fontSize * 0.6;
    const width = text.length * avgCharWidth;
    const height = fontSize * 1.2; // line height
    return { width, height, charCount: text.length };
  }
});

registerNodeType({
  type: 'ConstraintClamp',
  category: 'processing',
  inputs: [
    { name: 'value', type: PortType.Number, defaultValue: 0 },
    { name: 'min', type: PortType.Number, defaultValue: 0 },
    { name: 'max', type: PortType.Number, defaultValue: 100 },
  ],
  outputs: [
    { name: 'output', type: PortType.Number },
    { name: 'wasClamped', type: PortType.Boolean },
    { name: 'originalValue', type: PortType.Number },
  ],
  compute: (inputs) => {
    const val = inputs.value as number;
    const min = inputs.min as number;
    const max = inputs.max as number;
    const clamped = Math.min(Math.max(val, min), max);
    return {
      output: clamped,
      wasClamped: clamped !== val,
      originalValue: val,
    };
  }
});

// ══════════════════════════════════════════════
// GEOMETRY NODES (simplified for prototype)
// ══════════════════════════════════════════════

/**
 * Helper: generate a rounded rectangle Path2D
 */
function makeRoundedRect(width: number, height: number, radius: number, segments: number = 8): Path2DData {
  const points: { x: number; y: number }[] = [];
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw, hh);

  // Generate corners with arc approximation
  const corners = [
    { cx: hw - r,  cy: hh - r  },  // top-right
    { cx: -hw + r, cy: hh - r  },  // top-left
    { cx: -hw + r, cy: -hh + r },  // bottom-left
    { cx: hw - r,  cy: -hh + r },  // bottom-right
  ];

  for (let i = 0; i < 4; i++) {
    const startAngle = (i * Math.PI) / 2;
    for (let j = 0; j <= segments; j++) {
      const angle = startAngle + (j / segments) * (Math.PI / 2);
      points.push({
        x: corners[i].cx + r * Math.cos(angle),
        y: corners[i].cy + r * Math.sin(angle),
      });
    }
  }

  return { points, closed: true };
}

registerNodeType({
  type: 'RoundedRectangle',
  category: 'geometry',
  inputs: [
    { name: 'width', type: PortType.Number, defaultValue: 60 },
    { name: 'height', type: PortType.Number, defaultValue: 20 },
    { name: 'cornerRadius', type: PortType.Number, defaultValue: 3 },
  ],
  outputs: [
    { name: 'output', type: PortType.Path2D },
  ],
  compute: (inputs) => {
    const w = (inputs.width as number) || 60;
    const h = (inputs.height as number) || 20;
    const r = (inputs.cornerRadius as number) || 3;
    return { output: makeRoundedRect(w, h, r) };
  }
});

registerNodeType({
  type: 'Circle',
  category: 'geometry',
  inputs: [
    { name: 'radius', type: PortType.Number, defaultValue: 10 },
    { name: 'segments', type: PortType.Number, defaultValue: 64 },
  ],
  outputs: [
    { name: 'output', type: PortType.Path2D },
  ],
  compute: (inputs) => {
    const r = (inputs.radius as number) || 10;
    const segs = (inputs.segments as number) || 64;
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i < segs; i++) {
      const angle = (i / segs) * Math.PI * 2;
      points.push({ x: r * Math.cos(angle), y: r * Math.sin(angle) });
    }
    return { output: { points, closed: true } };
  }
});

registerNodeType({
  type: 'TextToPath',
  category: 'geometry',
  inputs: [
    { name: 'text', type: PortType.Text, defaultValue: 'HELLO' },
    { name: 'fontSize', type: PortType.Number, defaultValue: 8 },
    { name: 'fontFamily', type: PortType.Text, defaultValue: 'Arial' },
  ],
  outputs: [
    { name: 'output', type: PortType.Path2D },   // simplified: returns bounding box outline
    { name: 'width', type: PortType.Number },
    { name: 'height', type: PortType.Number },
  ],
  compute: (inputs) => {
    const text = (inputs.text as string) || 'HELLO';
    const fontSize = (inputs.fontSize as number) || 8;
    // Placeholder: in production, this uses opentype.js to generate actual glyph outlines
    // For the prototype, we return a bounding rectangle representing the text block
    const charWidth = fontSize * 0.6;
    const totalWidth = text.length * charWidth;
    const totalHeight = fontSize;
    const path: Path2DData = {
      points: [
        { x: 0, y: 0 },
        { x: totalWidth, y: 0 },
        { x: totalWidth, y: totalHeight },
        { x: 0, y: totalHeight },
      ],
      closed: true
    };
    return { output: path, width: totalWidth, height: totalHeight };
  }
});

/**
 * Helper: extrude a 2D path into a simple 3D mesh
 */
function extrudePath(path: Path2DData, depth: number, zoneId: string = ''): MeshData {
  const pts = path.points;
  const n = pts.length;
  const vertices: Vec3[] = [];
  const faces: TriangleFace[] = [];

  // Bottom face vertices (z = 0)
  for (const p of pts) {
    vertices.push({ x: p.x, y: p.y, z: 0 });
  }
  // Top face vertices (z = depth)
  for (const p of pts) {
    vertices.push({ x: p.x, y: p.y, z: depth });
  }

  // Side faces
  for (let i = 0; i < n; i++) {
    const i2 = (i + 1) % n;
    const b0 = i, b1 = i2, t0 = i + n, t1 = i2 + n;
    faces.push({ v0: b0, v1: b1, v2: t1, filamentIndex: -1, zoneId });
    faces.push({ v0: b0, v1: t1, v2: t0, filamentIndex: -1, zoneId });
  }

  // Bottom face (simple fan triangulation)
  for (let i = 1; i < n - 1; i++) {
    faces.push({ v0: 0, v1: i + 1, v2: i, filamentIndex: -1, zoneId });
  }

  // Top face
  for (let i = 1; i < n - 1; i++) {
    faces.push({ v0: n, v1: n + i, v2: n + i + 1, filamentIndex: -1, zoneId });
  }

  // Compute bounding box
  let minV: Vec3 = { x: Infinity, y: Infinity, z: 0 };
  let maxV: Vec3 = { x: -Infinity, y: -Infinity, z: depth };
  for (const v of vertices) {
    minV = { x: Math.min(minV.x, v.x), y: Math.min(minV.y, v.y), z: Math.min(minV.z, v.z) };
    maxV = { x: Math.max(maxV.x, v.x), y: Math.max(maxV.y, v.y), z: Math.max(maxV.z, v.z) };
  }

  return { vertices, faces, boundingBox: { min: minV, max: maxV } };
}

registerNodeType({
  type: 'Extrude',
  category: 'geometry',
  inputs: [
    { name: 'profile', type: PortType.Path2D },
    { name: 'depth', type: PortType.Number, defaultValue: 3 },
    { name: 'zoneId', type: PortType.Text, defaultValue: '' },
  ],
  outputs: [
    { name: 'output', type: PortType.Mesh },
  ],
  compute: (inputs) => {
    const profile = inputs.profile as Path2DData;
    if (!profile || !profile.points || profile.points.length < 3) {
      return { output: { vertices: [], faces: [], boundingBox: { min: {x:0,y:0,z:0}, max: {x:0,y:0,z:0} } } };
    }
    const depth = (inputs.depth as number) || 3;
    const zoneId = (inputs.zoneId as string) || '';
    return { output: extrudePath(profile, depth, zoneId) };
  }
});

registerNodeType({
  type: 'Transform',
  category: 'geometry',
  inputs: [
    { name: 'geometry', type: PortType.Mesh },
    { name: 'translateX', type: PortType.Number, defaultValue: 0 },
    { name: 'translateY', type: PortType.Number, defaultValue: 0 },
    { name: 'translateZ', type: PortType.Number, defaultValue: 0 },
    { name: 'scaleX', type: PortType.Number, defaultValue: 1 },
    { name: 'scaleY', type: PortType.Number, defaultValue: 1 },
    { name: 'scaleZ', type: PortType.Number, defaultValue: 1 },
  ],
  outputs: [
    { name: 'output', type: PortType.Mesh },
  ],
  compute: (inputs) => {
    const mesh = inputs.geometry as MeshData;
    if (!mesh || !mesh.vertices) return { output: mesh };

    const tx = (inputs.translateX as number) || 0;
    const ty = (inputs.translateY as number) || 0;
    const tz = (inputs.translateZ as number) || 0;
    const sx = (inputs.scaleX as number) || 1;
    const sy = (inputs.scaleY as number) || 1;
    const sz = (inputs.scaleZ as number) || 1;

    const newVertices = mesh.vertices.map(v => ({
      x: v.x * sx + tx,
      y: v.y * sy + ty,
      z: v.z * sz + tz,
    }));

    // Recompute bounding box
    let minV: Vec3 = { x: Infinity, y: Infinity, z: Infinity };
    let maxV: Vec3 = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (const v of newVertices) {
      minV = { x: Math.min(minV.x, v.x), y: Math.min(minV.y, v.y), z: Math.min(minV.z, v.z) };
      maxV = { x: Math.max(maxV.x, v.x), y: Math.max(maxV.y, v.y), z: Math.max(maxV.z, v.z) };
    }

    return {
      output: {
        vertices: newVertices,
        faces: [...mesh.faces],
        boundingBox: { min: minV, max: maxV }
      }
    };
  }
});

registerNodeType({
  type: 'BooleanUnion',
  category: 'geometry',
  inputs: [
    { name: 'a', type: PortType.Mesh },
    { name: 'b', type: PortType.Mesh },
  ],
  outputs: [
    { name: 'output', type: PortType.Mesh },
  ],
  compute: (inputs) => {
    const a = inputs.a as MeshData;
    const b = inputs.b as MeshData;

    if (!a || !a.vertices?.length) return { output: b || { vertices: [], faces: [], boundingBox: { min: {x:0,y:0,z:0}, max: {x:0,y:0,z:0} } } };
    if (!b || !b.vertices?.length) return { output: a };

    // Simplified union: merge vertex arrays and offset face indices
    // In production, this uses Manifold for proper CSG with face provenance
    const offset = a.vertices.length;
    const mergedVertices = [...a.vertices, ...b.vertices];
    const mergedFaces = [
      ...a.faces,
      ...b.faces.map(f => ({
        v0: f.v0 + offset,
        v1: f.v1 + offset,
        v2: f.v2 + offset,
        filamentIndex: f.filamentIndex,
        zoneId: f.zoneId,  // preserves zone provenance
      }))
    ];

    // Merged bounding box
    const minV: Vec3 = {
      x: Math.min(a.boundingBox.min.x, b.boundingBox.min.x),
      y: Math.min(a.boundingBox.min.y, b.boundingBox.min.y),
      z: Math.min(a.boundingBox.min.z, b.boundingBox.min.z),
    };
    const maxV: Vec3 = {
      x: Math.max(a.boundingBox.max.x, b.boundingBox.max.x),
      y: Math.max(a.boundingBox.max.y, b.boundingBox.max.y),
      z: Math.max(a.boundingBox.max.z, b.boundingBox.max.z),
    };

    return {
      output: { vertices: mergedVertices, faces: mergedFaces, boundingBox: { min: minV, max: maxV } }
    };
  }
});

registerNodeType({
  type: 'BooleanSubtract',
  category: 'geometry',
  inputs: [
    { name: 'a', type: PortType.Mesh },
    { name: 'b', type: PortType.Mesh },
  ],
  outputs: [
    { name: 'output', type: PortType.Mesh },
  ],
  compute: (inputs) => {
    const a = inputs.a as MeshData;
    // In production, uses Manifold CSG subtraction
    // For prototype, return A unchanged (subtraction is a visual operation)
    return { output: a || { vertices: [], faces: [], boundingBox: { min: {x:0,y:0,z:0}, max: {x:0,y:0,z:0} } } };
  }
});

// ══════════════════════════════════════════════
// OUTPUT NODES
// ══════════════════════════════════════════════

registerNodeType({
  type: 'FilamentAssign',
  category: 'output',
  inputs: [
    { name: 'geometry', type: PortType.Mesh },
    { name: 'zones', type: PortType.Any },  // zone mapping object
  ],
  outputs: [
    { name: 'output', type: PortType.Mesh },
    { name: 'zoneCount', type: PortType.Number },
    { name: 'faceCount', type: PortType.Number },
  ],
  compute: (inputs) => {
    const mesh = inputs.geometry as MeshData;
    if (!mesh || !mesh.faces?.length) {
      return {
        output: mesh || { vertices: [], faces: [], boundingBox: { min: {x:0,y:0,z:0}, max: {x:0,y:0,z:0} } },
        zoneCount: 0,
        faceCount: 0
      };
    }

    const zones = (inputs.zones as unknown as Record<string, number>) || {};
    const uniqueZones = new Set<string>();

    // Apply zone-to-filament mapping
    const assignedFaces = mesh.faces.map(f => {
      const filamentIdx = zones[f.zoneId] ?? f.filamentIndex;
      uniqueZones.add(f.zoneId || 'default');
      return { ...f, filamentIndex: filamentIdx >= 0 ? filamentIdx : 0 };
    });

    return {
      output: { ...mesh, faces: assignedFaces },
      zoneCount: uniqueZones.size,
      faceCount: assignedFaces.length,
    };
  }
});

registerNodeType({
  type: 'MeasureNode',
  category: 'processing',
  inputs: [
    { name: 'geometry', type: PortType.Mesh },
  ],
  outputs: [
    { name: 'width', type: PortType.Number },
    { name: 'height', type: PortType.Number },
    { name: 'depth', type: PortType.Number },
    { name: 'faceCount', type: PortType.Number },
    { name: 'vertexCount', type: PortType.Number },
  ],
  compute: (inputs) => {
    const mesh = inputs.geometry as MeshData;
    if (!mesh || !mesh.vertices?.length) {
      return { width: 0, height: 0, depth: 0, faceCount: 0, vertexCount: 0 };
    }
    const bb = mesh.boundingBox;
    return {
      width: bb.max.x - bb.min.x,
      height: bb.max.y - bb.min.y,
      depth: bb.max.z - bb.min.z,
      faceCount: mesh.faces.length,
      vertexCount: mesh.vertices.length,
    };
  }
});

registerNodeType({
  type: 'PrintEstimate',
  category: 'output',
  inputs: [
    { name: 'geometry', type: PortType.Mesh },
    { name: 'zoneCount', type: PortType.Number, defaultValue: 1 },
  ],
  outputs: [
    { name: 'printTimeMinutes', type: PortType.Number },
    { name: 'filamentUsageMm', type: PortType.Number },
    { name: 'humanReadableTime', type: PortType.Text },
    { name: 'humanReadableSize', type: PortType.Text },
  ],
  compute: (inputs, ctx) => {
    const mesh = inputs.geometry as MeshData;
    if (!mesh || !mesh.vertices?.length) {
      return { printTimeMinutes: 0, filamentUsageMm: 0, humanReadableTime: '0 minutes', humanReadableSize: 'empty' };
    }

    const bb = mesh.boundingBox;
    const w = bb.max.x - bb.min.x;
    const h = bb.max.y - bb.min.y;
    const d = bb.max.z - bb.min.z;
    const volume = w * h * d; // rough volume in mm³

    // Rough estimation model
    const layerHeight = ctx.printer.defaultPrintSettings.layerHeight;
    const layers = Math.ceil(d / layerHeight);
    const zones = (inputs.zoneCount as number) || 1;
    const swapsPerLayer = Math.max(0, zones - 1);
    const purgeTimePerSwap = 0.5; // minutes per swap

    // Base print time: ~1 minute per 1000mm³ at typical speed
    const basePrintMinutes = volume / 1000;
    const purgeMinutes = layers * swapsPerLayer * purgeTimePerSwap;
    const totalMinutes = Math.round(basePrintMinutes + purgeMinutes);

    // Filament usage: ~1mm per 2.4mm³ (1.75mm filament)
    const filamentMm = Math.round(volume / 2.4);

    // Human readable
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    const timeStr = hours > 0 ? `about ${hours}h ${mins}m` : `about ${mins} minutes`;

    // Size comparison
    let sizeStr: string;
    if (w < 30 && h < 30) sizeStr = 'smaller than a credit card';
    else if (w < 80 && h < 80) sizeStr = 'about the size of your palm';
    else if (w < 150 && h < 150) sizeStr = 'about as wide as your hand';
    else sizeStr = `${Math.round(w)}mm × ${Math.round(h)}mm`;

    return {
      printTimeMinutes: totalMinutes,
      filamentUsageMm: filamentMm,
      humanReadableTime: timeStr,
      humanReadableSize: sizeStr,
    };
  }
});

console.log('✓ Built-in node types registered');
