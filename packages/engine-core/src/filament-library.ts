export interface FilamentMaterialPreset {
  id: string;
  label: string;
  hex: string;
  lightness: number;
  lab: { l: number; a: number; b: number };
  transmissionDistanceMm: number;
  scattering: number;
  recommendedMinThicknessMm: number;
  recommendedMaxThicknessMm: number;
}

const rawPresets = [
  {
    id: "ivory",
    label: "Ivory PLA",
    hex: "#F0E8D8",
    transmissionDistanceMm: 1.65,
    scattering: 0.22,
    recommendedMinThicknessMm: 0.2,
    recommendedMaxThicknessMm: 1.1
  },
  {
    id: "charcoal",
    label: "Charcoal PLA",
    hex: "#2B2D31",
    transmissionDistanceMm: 0.4,
    scattering: 0.72,
    recommendedMinThicknessMm: 0.2,
    recommendedMaxThicknessMm: 0.8
  },
  {
    id: "sky",
    label: "Sky Blue PLA",
    hex: "#6DB8FF",
    transmissionDistanceMm: 0.88,
    scattering: 0.34,
    recommendedMinThicknessMm: 0.2,
    recommendedMaxThicknessMm: 1
  },
  {
    id: "ember",
    label: "Ember Red PLA",
    hex: "#D14D4D",
    transmissionDistanceMm: 0.68,
    scattering: 0.46,
    recommendedMinThicknessMm: 0.2,
    recommendedMaxThicknessMm: 0.9
  },
  {
    id: "mint",
    label: "Mint PLA",
    hex: "#7FD4B5",
    transmissionDistanceMm: 1.05,
    scattering: 0.28,
    recommendedMinThicknessMm: 0.2,
    recommendedMaxThicknessMm: 1
  },
  {
    id: "sun",
    label: "Sun Yellow PLA",
    hex: "#F1C74F",
    transmissionDistanceMm: 1.24,
    scattering: 0.31,
    recommendedMinThicknessMm: 0.2,
    recommendedMaxThicknessMm: 1.2
  },
  {
    id: "rose",
    label: "Rose PLA",
    hex: "#C9859C",
    transmissionDistanceMm: 0.9,
    scattering: 0.36,
    recommendedMinThicknessMm: 0.2,
    recommendedMaxThicknessMm: 1
  },
  {
    id: "denim",
    label: "Denim PLA",
    hex: "#4066A8",
    transmissionDistanceMm: 0.72,
    scattering: 0.49,
    recommendedMinThicknessMm: 0.2,
    recommendedMaxThicknessMm: 0.9
  },
  {
    id: "sand",
    label: "Sand PLA",
    hex: "#D8B78F",
    transmissionDistanceMm: 1.32,
    scattering: 0.26,
    recommendedMinThicknessMm: 0.2,
    recommendedMaxThicknessMm: 1.1
  },
  {
    id: "stone",
    label: "Stone Gray PLA",
    hex: "#8F95A0",
    transmissionDistanceMm: 0.84,
    scattering: 0.41,
    recommendedMinThicknessMm: 0.2,
    recommendedMaxThicknessMm: 0.95
  }
] as const;

export const filamentMaterialPresets: FilamentMaterialPreset[] = rawPresets.map((preset) => {
  const lab = rgbToLab(hexToRgb(preset.hex));
  return {
    ...preset,
    lab,
    lightness: lab.l
  };
});

const presetMap = new Map(filamentMaterialPresets.map((preset) => [preset.id, preset] as const));

export function getFilamentPresetById(id: string): FilamentMaterialPreset {
  return presetMap.get(id) ?? filamentMaterialPresets[0];
}

export function getFilamentPresetOptions() {
  return filamentMaterialPresets.map((preset) => ({
    value: preset.id,
    label: preset.label
  }));
}

export function estimateBeerLambertTransmittance(
  presetId: string,
  thicknessMm: number
): number {
  const preset = getFilamentPresetById(presetId);
  const adjustedDistance = Math.max(
    0.12,
    preset.transmissionDistanceMm * (1 - preset.scattering * 0.3)
  );
  return Math.exp(-Math.max(0, thicknessMm) / adjustedDistance);
}

export function estimateFilamentOpacity(
  presetId: string,
  thicknessMm: number
): number {
  return 1 - estimateBeerLambertTransmittance(presetId, thicknessMm);
}

export function blendHexOverBase(
  hex: string,
  opacity: number,
  baseHex = "#F4F1EA"
): string {
  const top = hexToRgb(hex);
  const base = hexToRgb(baseHex);
  const alpha = Math.max(0, Math.min(1, opacity));

  return rgbToHex({
    r: base.r * (1 - alpha) + top.r * alpha,
    g: base.g * (1 - alpha) + top.g * alpha,
    b: base.b * (1 - alpha) + top.b * alpha
  });
}

export function colorDistance(
  left: { l: number; a: number; b: number },
  right: { l: number; a: number; b: number }
): number {
  const dl = left.l - right.l;
  const da = left.a - right.a;
  const db = left.b - right.b;
  return Math.sqrt(dl * dl + da * da + db * db);
}

export function rgbToLab(rgb: { r: number; g: number; b: number }) {
  const xyz = rgbToXyz(rgb);
  const refX = 95.047;
  const refY = 100;
  const refZ = 108.883;

  const x = pivotLab(xyz.x / refX);
  const y = pivotLab(xyz.y / refY);
  const z = pivotLab(xyz.z / refZ);

  return {
    l: 116 * y - 16,
    a: 500 * (x - y),
    b: 200 * (y - z)
  };
}

function hexToRgb(hex: string) {
  const normalized = hex.replace("#", "");
  const value =
    normalized.length === 3
      ? normalized
          .split("")
          .map((char) => `${char}${char}`)
          .join("")
      : normalized;

  return {
    r: Number.parseInt(value.slice(0, 2), 16),
    g: Number.parseInt(value.slice(2, 4), 16),
    b: Number.parseInt(value.slice(4, 6), 16)
  };
}

function rgbToHex(rgb: { r: number; g: number; b: number }) {
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`;
}

function rgbToXyz(rgb: { r: number; g: number; b: number }) {
  const r = pivotRgb(rgb.r / 255);
  const g = pivotRgb(rgb.g / 255);
  const b = pivotRgb(rgb.b / 255);

  return {
    x: (r * 0.4124 + g * 0.3576 + b * 0.1805) * 100,
    y: (r * 0.2126 + g * 0.7152 + b * 0.0722) * 100,
    z: (r * 0.0193 + g * 0.1192 + b * 0.9505) * 100
  };
}

function pivotRgb(value: number) {
  return value > 0.04045
    ? Math.pow((value + 0.055) / 1.055, 2.4)
    : value / 12.92;
}

function pivotLab(value: number) {
  return value > 0.008856
    ? Math.pow(value, 1 / 3)
    : 7.787 * value + 16 / 116;
}

function toHex(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();
}
