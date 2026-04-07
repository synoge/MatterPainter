import { type ImageData, type MeshData, type TriangleFace, type Vec3 } from "./types";

export interface QuantizeResult {
  palette: Array<[number, number, number]>;
  clusterLightness: number[];
  colorIndexMap: Int32Array;
  pixelCounts: Int32Array;
  width: number;
  height: number;
  matchError: number;
}

export interface ChromaForgeMeshResult {
  mesh: MeshData;
  gridWidth: number;
  gridHeight: number;
  printWidth: number;
  printDepth: number;
}

type Lab = [number, number, number];

export function rgbToLab(r: number, g: number, b: number): Lab {
  let rr = r / 255;
  let gg = g / 255;
  let bb = b / 255;

  rr = rr > 0.04045 ? Math.pow((rr + 0.055) / 1.055, 2.4) : rr / 12.92;
  gg = gg > 0.04045 ? Math.pow((gg + 0.055) / 1.055, 2.4) : gg / 12.92;
  bb = bb > 0.04045 ? Math.pow((bb + 0.055) / 1.055, 2.4) : bb / 12.92;

  let x = (rr * 0.4124 + gg * 0.3576 + bb * 0.1805) / 0.95047;
  let y = (rr * 0.2126 + gg * 0.7152 + bb * 0.0722) / 1.0;
  let z = (rr * 0.0193 + gg * 0.1192 + bb * 0.9505) / 1.08883;

  x = x > 0.008856 ? Math.pow(x, 1 / 3) : 7.787 * x + 16 / 116;
  y = y > 0.008856 ? Math.pow(y, 1 / 3) : 7.787 * y + 16 / 116;
  z = z > 0.008856 ? Math.pow(z, 1 / 3) : 7.787 * z + 16 / 116;

  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function labToRgb(l: number, a: number, b: number): [number, number, number] {
  let y = (l + 16) / 116;
  let x = a / 500 + y;
  let z = y - b / 200;

  x = x * x * x > 0.008856 ? x * x * x : (x - 16 / 116) / 7.787;
  y = y * y * y > 0.008856 ? y * y * y : (y - 16 / 116) / 7.787;
  z = z * z * z > 0.008856 ? z * z * z : (z - 16 / 116) / 7.787;

  x *= 0.95047;
  y *= 1.0;
  z *= 1.08883;

  let rr = x * 3.2406 + y * -1.5372 + z * -0.4986;
  let gg = x * -0.9689 + y * 1.8758 + z * 0.0415;
  let bb = x * 0.0557 + y * -0.204 + z * 1.057;

  rr = rr > 0.0031308 ? 1.055 * Math.pow(rr, 1 / 2.4) - 0.055 : 12.92 * rr;
  gg = gg > 0.0031308 ? 1.055 * Math.pow(gg, 1 / 2.4) - 0.055 : 12.92 * gg;
  bb = bb > 0.0031308 ? 1.055 * Math.pow(bb, 1 / 2.4) - 0.055 : 12.92 * bb;

  return [
    clampByte(rr * 255),
    clampByte(gg * 255),
    clampByte(bb * 255)
  ];
}

export function quantizeImageToPalette(
  image: ImageData,
  numColors: number,
  maxIterations = 12
): QuantizeResult {
  const samples = collectSamples(image);
  if (samples.length === 0) {
    return {
      palette: Array.from({ length: numColors }, () => [255, 255, 255]),
      clusterLightness: Array.from({ length: numColors }, () => 100),
      colorIndexMap: new Int32Array(image.width * image.height),
      pixelCounts: new Int32Array(numColors),
      width: image.width,
      height: image.height,
      matchError: 0
    };
  }

  const centroids = initializeCentroids(samples, numColors);
  const assignments = new Int32Array(samples.length);

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    for (let index = 0; index < samples.length; index++) {
      assignments[index] = nearestCentroid(samples[index], centroids);
    }

    const sums = Array.from({ length: numColors }, () => [0, 0, 0]);
    const counts = new Int32Array(numColors);

    for (let index = 0; index < samples.length; index++) {
      const centroidIndex = assignments[index];
      counts[centroidIndex] += 1;
      sums[centroidIndex][0] += samples[index][0];
      sums[centroidIndex][1] += samples[index][1];
      sums[centroidIndex][2] += samples[index][2];
    }

    for (let centroidIndex = 0; centroidIndex < numColors; centroidIndex++) {
      if (counts[centroidIndex] === 0) {
        continue;
      }

      centroids[centroidIndex] = [
        sums[centroidIndex][0] / counts[centroidIndex],
        sums[centroidIndex][1] / counts[centroidIndex],
        sums[centroidIndex][2] / counts[centroidIndex]
      ];
    }
  }

  const palette = centroids.map((centroid) => labToRgb(centroid[0], centroid[1], centroid[2]));
  const clusterLightness = centroids.map((centroid) => centroid[0]);
  const colorIndexMap = new Int32Array(image.width * image.height);
  const pixelCounts = new Int32Array(numColors);
  let errorTotal = 0;
  let opaquePixels = 0;

  for (let pixelIndex = 0; pixelIndex < image.width * image.height; pixelIndex++) {
    const rgbaIndex = pixelIndex * 4;
    const alpha = image.pixels[rgbaIndex + 3] ?? 0;
    if (alpha < 128) {
      colorIndexMap[pixelIndex] = 0;
      continue;
    }

    const lab = rgbToLab(
      image.pixels[rgbaIndex] ?? 0,
      image.pixels[rgbaIndex + 1] ?? 0,
      image.pixels[rgbaIndex + 2] ?? 0
    );
    const centroidIndex = nearestCentroid(lab, centroids);
    colorIndexMap[pixelIndex] = centroidIndex;
    pixelCounts[centroidIndex] += 1;
    errorTotal += squaredDistance(lab, centroids[centroidIndex]);
    opaquePixels += 1;
  }

  return {
    palette,
    clusterLightness,
    colorIndexMap,
    pixelCounts,
    width: image.width,
    height: image.height,
    matchError: opaquePixels > 0 ? errorTotal / opaquePixels : 0
  };
}

export function buildChromaForgeFlatMesh(
  quantized: QuantizeResult,
  printWidth: number,
  baseHeight: number,
  colorLayerHeight: number,
  maxResolution = 200
): ChromaForgeMeshResult {
  const aspect = quantized.width / Math.max(quantized.height, 1);
  let gridWidth =
    aspect >= 1
      ? Math.min(maxResolution, quantized.width)
      : Math.round(Math.min(maxResolution, quantized.height) * aspect);
  let gridHeight =
    aspect >= 1
      ? Math.round(gridWidth / Math.max(aspect, 0.0001))
      : Math.min(maxResolution, quantized.height);

  gridWidth = Math.max(2, gridWidth);
  gridHeight = Math.max(2, gridHeight);

  const printDepth = printWidth / Math.max(aspect, 0.0001);
  const topZ = baseHeight + colorLayerHeight;
  const cellWidth = printWidth / gridWidth;
  const cellHeight = printDepth / gridHeight;
  const grid = new Int32Array(gridWidth * gridHeight);

  for (let y = 0; y < gridHeight; y++) {
    for (let x = 0; x < gridWidth; x++) {
      const sourceX = Math.min(
        quantized.width - 1,
        Math.floor((x / gridWidth) * quantized.width)
      );
      const sourceY = Math.min(
        quantized.height - 1,
        Math.floor((y / gridHeight) * quantized.height)
      );
      grid[y * gridWidth + x] = quantized.colorIndexMap[sourceY * quantized.width + sourceX] ?? 0;
    }
  }

  const vertices: Vec3[] = [];
  const faces: TriangleFace[] = [];

  pushQuad(
    vertices,
    faces,
    { x: 0, y: 0, z: 0 },
    { x: printWidth, y: 0, z: 0 },
    { x: printWidth, y: printDepth, z: 0 },
    { x: 0, y: printDepth, z: 0 },
    0,
    "base"
  );

  pushQuad(
    vertices,
    faces,
    { x: 0, y: 0, z: 0 },
    { x: printWidth, y: 0, z: 0 },
    { x: printWidth, y: 0, z: topZ },
    { x: 0, y: 0, z: topZ },
    0,
    "wall"
  );
  pushQuad(
    vertices,
    faces,
    { x: 0, y: printDepth, z: 0 },
    { x: printWidth, y: printDepth, z: 0 },
    { x: printWidth, y: printDepth, z: topZ },
    { x: 0, y: printDepth, z: topZ },
    0,
    "wall"
  );
  pushQuad(
    vertices,
    faces,
    { x: 0, y: 0, z: 0 },
    { x: 0, y: printDepth, z: 0 },
    { x: 0, y: printDepth, z: topZ },
    { x: 0, y: 0, z: topZ },
    0,
    "wall"
  );
  pushQuad(
    vertices,
    faces,
    { x: printWidth, y: 0, z: 0 },
    { x: printWidth, y: printDepth, z: 0 },
    { x: printWidth, y: printDepth, z: topZ },
    { x: printWidth, y: 0, z: topZ },
    0,
    "wall"
  );

  const topVertexOffset = vertices.length;
  for (let y = 0; y <= gridHeight; y++) {
    for (let x = 0; x <= gridWidth; x++) {
      vertices.push({ x: x * cellWidth, y: y * cellHeight, z: topZ });
    }
  }

  for (let y = 0; y < gridHeight; y++) {
    for (let x = 0; x < gridWidth; x++) {
      const materialIndex = grid[y * gridWidth + x];
      const topLeft = topVertexOffset + y * (gridWidth + 1) + x;
      const topRight = topLeft + 1;
      const bottomLeft = topLeft + gridWidth + 1;
      const bottomRight = bottomLeft + 1;
      faces.push(
        {
          v0: topLeft,
          v1: bottomLeft,
          v2: topRight,
          filamentIndex: materialIndex,
          zoneId: `palette-${materialIndex}`
        },
        {
          v0: topRight,
          v1: bottomLeft,
          v2: bottomRight,
          filamentIndex: materialIndex,
          zoneId: `palette-${materialIndex}`
        }
      );
    }
  }

  return {
    mesh: {
      vertices,
      faces,
      boundingBox: {
        min: { x: 0, y: 0, z: 0 },
        max: { x: printWidth, y: printDepth, z: topZ }
      }
    },
    gridWidth,
    gridHeight,
    printWidth,
    printDepth
  };
}

function collectSamples(image: ImageData): Lab[] {
  const sampleStep = Math.max(1, Math.floor(Math.sqrt((image.width * image.height) / 6000)));
  const samples: Lab[] = [];

  for (let index = 0; index < image.pixels.length; index += 4 * sampleStep) {
    const alpha = image.pixels[index + 3] ?? 0;
    if (alpha < 128) {
      continue;
    }

    samples.push(
      rgbToLab(
        image.pixels[index] ?? 0,
        image.pixels[index + 1] ?? 0,
        image.pixels[index + 2] ?? 0
      )
    );
  }

  return samples;
}

function initializeCentroids(samples: Lab[], count: number): Lab[] {
  const centroids: Lab[] = [[...samples[0]]];

  while (centroids.length < count) {
    let bestSample = samples[centroids.length % samples.length];
    let bestDistance = -1;

    for (const sample of samples) {
      const minDistance = Math.min(
        ...centroids.map((centroid) => squaredDistance(sample, centroid))
      );
      if (minDistance > bestDistance) {
        bestDistance = minDistance;
        bestSample = sample;
      }
    }

    centroids.push([...bestSample]);
  }

  return centroids;
}

function nearestCentroid(sample: Lab, centroids: Lab[]): number {
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let index = 0; index < centroids.length; index++) {
    const distance = squaredDistance(sample, centroids[index]);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }

  return bestIndex;
}

function squaredDistance(left: Lab, right: Lab): number {
  return (
    (left[0] - right[0]) ** 2 +
    (left[1] - right[1]) ** 2 +
    (left[2] - right[2]) ** 2
  );
}

function pushQuad(
  vertices: Vec3[],
  faces: TriangleFace[],
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  filamentIndex: number,
  zoneId: string
) {
  const offset = vertices.length;
  vertices.push(p0, p1, p2, p3);
  faces.push(
    { v0: offset, v1: offset + 1, v2: offset + 2, filamentIndex, zoneId },
    { v0: offset, v1: offset + 2, v2: offset + 3, filamentIndex, zoneId }
  );
}

function clampByte(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)));
}
