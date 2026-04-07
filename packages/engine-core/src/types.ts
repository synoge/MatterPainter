// ══════════════════════════════════════════════════════════════
// PrintForge DAG Engine — Type System
// ══════════════════════════════════════════════════════════════

export enum PortType {
  Number   = "number",
  Text     = "text",
  Boolean  = "boolean",
  Vec2     = "vec2",
  Vec3     = "vec3",
  Path2D   = "path2d",
  Mesh     = "mesh",
  Image    = "image",
  ColorMap = "colormap",
  Enum     = "enum",
  Any      = "any",
}

export interface Vec2 { x: number; y: number; }
export interface Vec3 { x: number; y: number; z: number; }

export interface Path2DData {
  points: Vec2[];
  closed: boolean;
}

export interface TriangleFace {
  v0: number;
  v1: number;
  v2: number;
  filamentIndex: number;   // -1 = unassigned
  zoneId: string;          // provenance tag from boolean ops
}

export interface MeshData {
  vertices: Vec3[];
  faces: TriangleFace[];
  boundingBox: { min: Vec3; max: Vec3 };
}

export interface ImageData {
  width: number;
  height: number;
  pixels: Uint8Array; // RGBA
  previewUrl?: string;
  name?: string;
}

export interface ColorMapEntry {
  zoneId: string;
  filamentIndex: number;
}

export type GenericObject = Record<string, unknown>;

export type PortValue =
  | number
  | number[]
  | string
  | string[]
  | boolean
  | Vec2
  | Vec3
  | Path2DData
  | Path2DData[]
  | MeshData
  | ImageData
  | ColorMapEntry[]
  | GenericObject
  | GenericObject[]
  | null;

// ── Port Definitions ──

export interface PortDefinition {
  name: string;
  type: PortType;
  defaultValue?: PortValue;
  description?: string;
}

// ── Parameter Schema ──

export interface EnumOption {
  value: string;
  label: string;
  previewImage?: string;
}

export interface ParameterConstraints {
  min?: number;
  max?: number;
  step?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  options?: EnumOption[];
}

export interface ParameterSchema {
  id: string;
  type: PortType;
  label: string;
  description: string;
  default: PortValue;
  constraints: ParameterConstraints;
  skillTier: 0 | 1 | 2 | 3;
  affectsGeometry: boolean;
  group: string;
  order: number;
}

// ── Printer Profile ──

export interface PrinterProfile {
  printerId: string;
  displayName: string;
  bedSize: Vec3;
  nozzleDiameter: number;
  filamentSystem: {
    type: string;
    maxSlots: number;
    hasCutter: boolean;
    bowdenLengthMm: number;
    purgeVolumeDefault: number;
  };
  defaultPrintSettings: {
    layerHeight: number;
    wallLoops: number;
    infillPercent: number;
    infillPattern: string;
    topLayers: number;
    bottomLayers: number;
    supportEnabled: boolean;
  };
}

// ── Constraint Types ──

export enum ConstraintSeverity {
  Hard = "hard",
  Soft = "soft",
}

export interface ConstraintResult {
  id: string;
  satisfied: boolean;
  severity: ConstraintSeverity;
  message: string;
  autoResolved: boolean;
  resolvedValue?: PortValue;
}

// ── Template Metadata ──

export interface FilamentZone {
  nodeId: string;
  defaultSlot: number;
  userParam: string;
  label: string;
}

export interface TemplateMetadata {
  id: string;
  version: string;
  displayName: string;
  category: string;
  description: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  minFilamentSlots: number;
  maxFilamentSlots: number;
  parameters: ParameterSchema[];
  filamentZones: FilamentZone[];
  tags: string[];
}
