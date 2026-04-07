// ══════════════════════════════════════════════════════════════
// PrintForge DAG Engine — Built-in Node Types
// ══════════════════════════════════════════════════════════════

import { registerNodeType, ComputeContext } from './dag-engine';
import {
  PortType, PortValue, MeshData, Vec3, Path2DData, TriangleFace, ImageData
} from './types';
import {
  colorDistance,
  getFilamentPresetById,
  rgbToLab
} from './filament-library';
import {
  buildChromaForgeFlatMesh,
  quantizeImageToPalette
} from './chromaforge';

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

registerNodeType({
  type: 'ImageParameter',
  category: 'input',
  inputs: [
    { name: 'value', type: PortType.Image, defaultValue: null }
  ],
  outputs: [
    { name: 'output', type: PortType.Image }
  ],
  compute: (inputs) => ({ output: (inputs.value as ImageData | null) ?? null })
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

function makeEmptyMesh(): MeshData {
  return {
    vertices: [],
    faces: [],
    boundingBox: {
      min: { x: 0, y: 0, z: 0 },
      max: { x: 0, y: 0, z: 0 }
    }
  };
}

function makeBox(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  filamentIndex: number,
  zoneId: string
): MeshData {
  const vertices: Vec3[] = [
    { x: x0, y: y0, z: z0 },
    { x: x1, y: y0, z: z0 },
    { x: x1, y: y1, z: z0 },
    { x: x0, y: y1, z: z0 },
    { x: x0, y: y0, z: z1 },
    { x: x1, y: y0, z: z1 },
    { x: x1, y: y1, z: z1 },
    { x: x0, y: y1, z: z1 }
  ];

  const face = (v0: number, v1: number, v2: number): TriangleFace => ({
    v0,
    v1,
    v2,
    filamentIndex,
    zoneId
  });

  const faces: TriangleFace[] = [
    face(0, 1, 2), face(0, 2, 3),
    face(4, 6, 5), face(4, 7, 6),
    face(0, 4, 5), face(0, 5, 1),
    face(1, 5, 6), face(1, 6, 2),
    face(2, 6, 7), face(2, 7, 3),
    face(3, 7, 4), face(3, 4, 0)
  ];

  return {
    vertices,
    faces,
    boundingBox: {
      min: { x: x0, y: y0, z: z0 },
      max: { x: x1, y: y1, z: z1 }
    }
  };
}

function mergeMeshes(meshes: MeshData[]): MeshData {
  if (meshes.length === 0) {
    return makeEmptyMesh();
  }

  const vertices: Vec3[] = [];
  const faces: TriangleFace[] = [];
  let minV: Vec3 = { x: Infinity, y: Infinity, z: Infinity };
  let maxV: Vec3 = { x: -Infinity, y: -Infinity, z: -Infinity };

  for (const mesh of meshes) {
    const offset = vertices.length;
    vertices.push(...mesh.vertices);
    faces.push(
      ...mesh.faces.map((face) => ({
        ...face,
        v0: face.v0 + offset,
        v1: face.v1 + offset,
        v2: face.v2 + offset
      }))
    );

    minV = {
      x: Math.min(minV.x, mesh.boundingBox.min.x),
      y: Math.min(minV.y, mesh.boundingBox.min.y),
      z: Math.min(minV.z, mesh.boundingBox.min.z)
    };
    maxV = {
      x: Math.max(maxV.x, mesh.boundingBox.max.x),
      y: Math.max(maxV.y, mesh.boundingBox.max.y),
      z: Math.max(maxV.z, mesh.boundingBox.max.z)
    };
  }

  return {
    vertices,
    faces,
    boundingBox: { min: minV, max: maxV }
  };
}

function sampleImagePixel(image: ImageData, x: number, y: number): [number, number, number, number] {
  const clampedX = Math.max(0, Math.min(image.width - 1, x));
  const clampedY = Math.max(0, Math.min(image.height - 1, y));
  const index = (clampedY * image.width + clampedX) * 4;
  return [
    image.pixels[index] ?? 0,
    image.pixels[index + 1] ?? 0,
    image.pixels[index + 2] ?? 0,
    image.pixels[index + 3] ?? 255
  ];
}

registerNodeType({
  type: 'ImageToFilamentPanel',
  category: 'geometry',
  inputs: [
    { name: 'image', type: PortType.Image, defaultValue: null },
    { name: 'targetWidth', type: PortType.Number, defaultValue: 90 },
    { name: 'baseThickness', type: PortType.Number, defaultValue: 1.6 },
    { name: 'reliefHeight', type: PortType.Number, defaultValue: 1.2 },
    { name: 'resolution', type: PortType.Number, defaultValue: 36 },
    { name: 'maxColors', type: PortType.Number, defaultValue: 4 },
    { name: 'darkSlot', type: PortType.Number, defaultValue: 0 },
    { name: 'midDarkSlot', type: PortType.Number, defaultValue: 1 },
    { name: 'midLightSlot', type: PortType.Number, defaultValue: 2 },
    { name: 'lightSlot', type: PortType.Number, defaultValue: 3 },
    { name: 'darkMaterial', type: PortType.Text, defaultValue: 'charcoal' },
    { name: 'midDarkMaterial', type: PortType.Text, defaultValue: 'stone' },
    { name: 'midLightMaterial', type: PortType.Text, defaultValue: 'sand' },
    { name: 'lightMaterial', type: PortType.Text, defaultValue: 'ivory' },
  ],
  outputs: [
    { name: 'output', type: PortType.Mesh },
    { name: 'width', type: PortType.Number },
    { name: 'height', type: PortType.Number },
    { name: 'sampleColumns', type: PortType.Number },
    { name: 'sampleRows', type: PortType.Number },
    { name: 'toneCount', type: PortType.Number },
    { name: 'aspectRatio', type: PortType.Number },
    { name: 'sourceWidth', type: PortType.Number },
    { name: 'sourceHeight', type: PortType.Number },
    { name: 'matchError', type: PortType.Number },
  ],
  compute: (inputs) => {
    const image = inputs.image as ImageData | null;
    if (!image || !image.width || !image.height || !image.pixels?.length) {
      return {
        output: makeEmptyMesh(),
        width: 0,
        height: 0,
        sampleColumns: 0,
        sampleRows: 0,
        toneCount: 0,
        aspectRatio: 0,
        sourceWidth: 0,
        sourceHeight: 0,
        matchError: 0
      };
    }

    const targetWidth = Math.max(20, (inputs.targetWidth as number) || 90);
    const baseThickness = Math.max(0.8, (inputs.baseThickness as number) || 1.6);
    const reliefHeight = Math.max(0, (inputs.reliefHeight as number) || 1.2);
    const resolution = Math.max(8, Math.min(64, Math.round((inputs.resolution as number) || 36)));
    const maxColors = Math.max(2, Math.min(4, Math.round((inputs.maxColors as number) || 4)));
    const slots = [
      (inputs.darkSlot as number) ?? 0,
      (inputs.midDarkSlot as number) ?? 1,
      (inputs.midLightSlot as number) ?? 2,
      (inputs.lightSlot as number) ?? 3
    ];
    const materials = [
      getFilamentPresetById(String(inputs.darkMaterial ?? 'charcoal')),
      getFilamentPresetById(String(inputs.midDarkMaterial ?? 'stone')),
      getFilamentPresetById(String(inputs.midLightMaterial ?? 'sand')),
      getFilamentPresetById(String(inputs.lightMaterial ?? 'ivory'))
    ].slice(0, maxColors);

    const aspect = image.height / image.width;
    const columns = resolution;
    const rows = Math.max(8, Math.round(columns * aspect));
    const targetHeight = targetWidth * aspect;
    const cellWidth = targetWidth / columns;
    const cellHeight = targetHeight / rows;

    const meshes: MeshData[] = [
      makeBox(0, 0, 0, targetWidth, targetHeight, baseThickness, slots[0], 'base')
    ];
    let totalMatchError = 0;
    let samples = 0;

    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const srcX = Math.floor((column / Math.max(columns - 1, 1)) * (image.width - 1));
        const srcY = Math.floor((row / Math.max(rows - 1, 1)) * (image.height - 1));
        const [r, g, b, a] = sampleImagePixel(image, srcX, srcY);

        if (a < 16) {
          continue;
        }

        const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        const sampleLab = rgbToLab({ r, g, b });
        let bestIndex = 0;
        let bestScore = Number.POSITIVE_INFINITY;

        for (let index = 0; index < materials.length; index++) {
          const material = materials[index];
          const distance = colorDistance(sampleLab, material.lab);
          const luminancePenalty = Math.abs(sampleLab.l - material.lightness) * 0.35;
          const score = distance * 0.8 + luminancePenalty;
          if (score < bestScore) {
            bestScore = score;
            bestIndex = index;
          }
        }

        totalMatchError += bestScore;
        samples += 1;

        const slot = slots[Math.min(bestIndex, slots.length - 1)];
        const matchedMaterial = materials[Math.min(bestIndex, materials.length - 1)];
        const tonalAgreement = 1 - Math.min(1, Math.abs(sampleLab.l - matchedMaterial.lightness) / 100);
        const heightFactor = Math.max(0.16, Math.min(1, 0.14 + luminance * 0.62 + tonalAgreement * 0.24));
        const tileHeight = baseThickness + reliefHeight * heightFactor;
        const x0 = column * cellWidth;
        const y0 = row * cellHeight;
        const x1 = x0 + cellWidth;
        const y1 = y0 + cellHeight;

        meshes.push(
          makeBox(
            x0,
            y0,
            baseThickness,
            x1,
            y1,
            tileHeight,
            slot,
            `tone-${bestIndex}`
          )
        );
      }
    }

    return {
      output: mergeMeshes(meshes),
      width: targetWidth,
      height: targetHeight,
      sampleColumns: columns,
      sampleRows: rows,
      toneCount: maxColors,
      aspectRatio: aspect,
      sourceWidth: image.width,
      sourceHeight: image.height,
      matchError: samples > 0 ? totalMatchError / samples : 0
    };
  }
});

registerNodeType({
  type: 'ImageToChromaForgePanel',
  category: 'geometry',
  inputs: [
    { name: 'image', type: PortType.Image, defaultValue: null },
    { name: 'printWidth', type: PortType.Number, defaultValue: 100 },
    { name: 'baseHeight', type: PortType.Number, defaultValue: 1.6 },
    { name: 'colorLayerHeight', type: PortType.Number, defaultValue: 0.8 },
    { name: 'numColors', type: PortType.Number, defaultValue: 4 },
  ],
  outputs: [
    { name: 'output', type: PortType.Mesh },
    { name: 'width', type: PortType.Number },
    { name: 'height', type: PortType.Number },
    { name: 'sampleColumns', type: PortType.Number },
    { name: 'sampleRows', type: PortType.Number },
    { name: 'toneCount', type: PortType.Number },
    { name: 'aspectRatio', type: PortType.Number },
    { name: 'sourceWidth', type: PortType.Number },
    { name: 'sourceHeight', type: PortType.Number },
    { name: 'matchError', type: PortType.Number },
    { name: 'pixelCounts', type: PortType.Any },
    { name: 'clusterLightness', type: PortType.Any },
  ],
  compute: (inputs) => {
    const image = inputs.image as ImageData | null;
    if (!image || !image.width || !image.height || !image.pixels?.length) {
      return {
        output: makeEmptyMesh(),
        width: 0,
        height: 0,
        sampleColumns: 0,
        sampleRows: 0,
        toneCount: 0,
        aspectRatio: 0,
        sourceWidth: 0,
        sourceHeight: 0,
        matchError: 0,
        pixelCounts: [],
        clusterLightness: [],
      };
    }

    const numColors = Math.max(2, Math.min(4, Math.round((inputs.numColors as number) || 4)));
    const printWidth = Math.max(30, (inputs.printWidth as number) || 100);
    const baseHeight = Math.max(0.4, (inputs.baseHeight as number) || 1.6);
    const colorLayerHeight = Math.max(0.2, (inputs.colorLayerHeight as number) || 0.8);

    const quantized = quantizeImageToPalette(image, numColors);
    const meshResult = buildChromaForgeFlatMesh(
      quantized,
      printWidth,
      baseHeight,
      colorLayerHeight
    );

    return {
      output: meshResult.mesh,
      width: meshResult.printWidth,
      height: meshResult.printDepth,
      sampleColumns: meshResult.gridWidth,
      sampleRows: meshResult.gridHeight,
      toneCount: numColors,
      aspectRatio: image.width / image.height,
      sourceWidth: image.width,
      sourceHeight: image.height,
      matchError: quantized.matchError,
      pixelCounts: Array.from(quantized.pixelCounts),
      clusterLightness: Array.from(quantized.clusterLightness),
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
      return { output: makeEmptyMesh() };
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

    if (!a || !a.vertices?.length) return { output: b || makeEmptyMesh() };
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
    return { output: a || makeEmptyMesh() };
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
        output: mesh || makeEmptyMesh(),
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
