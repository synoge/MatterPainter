import {
  blendHexOverBase,
  estimateFilamentOpacity,
  getFilamentPresetById,
  getPrinterProfileById,
  loadTemplatePackage,
  type DAGGraph,
  type EvaluationResult,
  type MeshData,
  type PortValue,
  type PrinterProfile
} from "@matterpainter/engine-core";
import {
  createMockMarketplaceSession,
  summarizeTemplate,
  type TemplateSummary
} from "@matterpainter/backend-contracts";
import { exportMeshTo3mf } from "@matterpainter/export-3mf";
import { getSupportedPrinters } from "@matterpainter/printer-connect";
import { sampleTemplatePackages } from "@matterpainter/sample-templates";
import { detectInstalledSlicers } from "@matterpainter/slicer-bridge";
import {
  parseTemplatePackage,
  type TemplatePackage,
  type TemplateTestAssertion
} from "@matterpainter/template-schema";

export interface EngineSnapshot {
  templateId: string;
  printerId: string;
  manifest: TemplatePackage["manifest"];
  workflow: {
    supportsImageUpload: boolean;
    supportsAuthoring: boolean;
    recommendedActions: string[];
  };
  graph: {
    version: string;
    nodeCount: number;
    edgeCount: number;
    nodes: Array<{
      id: string;
      type: string;
      label: string;
      skillTier: number;
      zoneId: string;
      bindings: string[];
    }>;
    edges: Array<{
      source: string;
      sourcePort: string;
      target: string;
      targetPort: string;
    }>;
  };
  tests: TemplatePackage["tests"];
  parameters: Record<string, unknown>;
  mesh: MeshData | null;
  measurements: {
    width: number;
    height: number;
    depth: number;
    faceCount: number;
    vertexCount: number;
  };
  printEstimate: {
    printTimeMinutes: number;
    humanReadableTime: string;
    humanReadableSize: string;
    filamentUsageMm: number;
  };
  palette: Array<{
    slot: number;
    materialId: string;
    label: string;
    hex: string;
    role: string;
    coveragePercent?: number;
    opacity?: number;
    clusterLightness?: number;
    transmissionDistanceMm?: number;
    recommendedLayers?: number;
    visibleHex?: string;
  }>;
  layerPlan: {
    totalLayers: number;
    baseLayers: number;
    swapCount: number;
    optimizerScore: number;
    focus: string;
    layers: Array<{
      index: number;
      zHeight: number;
      kind: "base" | "color" | "finish";
      title: string;
      detail: string;
      activeSlots: number[];
      compositeHex: string;
      opacity: number;
    }>;
  } | null;
  printInstructions: string[];
  zoneSummary: Array<{
    slot: number;
    faceCount: number;
    zoneIds: string[];
  }>;
  imageAnalysis: {
    sourceName: string;
    pixelWidth: number;
    pixelHeight: number;
    sampleColumns: number;
    sampleRows: number;
    toneCount: number;
    aspectRatio: number;
    matchError: number;
  } | null;
  slicerHints: string[];
  warnings: string[];
}

export interface ValidationSummary {
  valid: boolean;
  issues: string[];
}

export interface TemplateTestResult {
  id: string;
  label: string;
  passed: boolean;
  failures: string[];
}

export type EngineWorkerRequest =
  | { id: string; type: "init" }
  | { id: string; type: "loadTemplate"; templateId: string; printerId?: string }
  | { id: string; type: "setParameters"; values: Record<string, unknown> }
  | { id: string; type: "evaluatePreview" }
  | { id: string; type: "evaluateExport"; fileName?: string }
  | { id: string; type: "validateTemplate" }
  | { id: string; type: "runTemplateTests" };

export type EngineWorkerResponse =
  | {
      id: string;
      success: true;
      type: "init";
      templates: TemplateSummary[];
      printers: ReturnType<typeof getSupportedPrinters>;
      slicers: ReturnType<typeof detectInstalledSlicers>;
      session: ReturnType<typeof createMockMarketplaceSession>;
    }
  | {
      id: string;
      success: true;
      type: "loadTemplate" | "evaluatePreview" | "setParameters";
      snapshot: EngineSnapshot;
    }
  | {
      id: string;
      success: true;
      type: "evaluateExport";
      snapshot: EngineSnapshot;
      exportFileName: string;
      exportBytes: Uint8Array;
    }
  | {
      id: string;
      success: true;
      type: "validateTemplate";
      validation: ValidationSummary;
    }
  | {
      id: string;
      success: true;
      type: "runTemplateTests";
      results: TemplateTestResult[];
    }
  | {
      id: string;
      success: false;
      type: EngineWorkerRequest["type"];
      error: string;
    };

interface WorkerState {
  template: TemplatePackage;
  graph: DAGGraph;
  printer: PrinterProfile;
}

export class MatterPainterWorkerRuntime {
  private readonly catalog = new Map(
    sampleTemplatePackages.map((template) => [template.manifest.id, template] as const)
  );

  private state: WorkerState | null = null;

  async handle(request: EngineWorkerRequest): Promise<EngineWorkerResponse> {
    try {
      switch (request.type) {
        case "init":
          return {
            id: request.id,
            success: true,
            type: "init",
            templates: sampleTemplatePackages.map((template) => summarizeTemplate(template)),
            printers: getSupportedPrinters(),
            slicers: detectInstalledSlicers(),
            session: createMockMarketplaceSession()
          };

        case "loadTemplate": {
          const template =
            this.catalog.get(request.templateId) ?? sampleTemplatePackages[0];
          const printer = getPrinterProfileById(request.printerId ?? "bambu_a1_mini");
          const loaded = loadTemplatePackage(template, printer);
          this.state = {
            template: loaded.template,
            graph: loaded.graph,
            printer
          };

          return {
            id: request.id,
            success: true,
            type: "loadTemplate",
            snapshot: this.createSnapshot()
          };
        }

        case "setParameters": {
          const state = this.requireState();
          for (const [key, value] of Object.entries(request.values)) {
            state.graph.setParameter(key, value as PortValue);
          }

          return {
            id: request.id,
            success: true,
            type: "setParameters",
            snapshot: this.createSnapshot()
          };
        }

        case "evaluatePreview":
          return {
            id: request.id,
            success: true,
            type: "evaluatePreview",
            snapshot: this.createSnapshot("preview")
          };

        case "evaluateExport": {
          const snapshot = this.createSnapshot("export");
          const fileName = request.fileName ?? `${snapshot.templateId}.3mf`;
          const exportData = exportMeshTo3mf(
            snapshot.mesh ?? emptyMesh(),
            fileName,
            snapshot.palette.map((material, index) => ({
              id: index + 1,
              name: material.label,
              color: material.hex
            })),
            [
              ...(snapshot.slicerHints.length > 0
                ? [{ path: "Metadata/slicer_hints.txt", content: snapshot.slicerHints.join("\n") }]
                : []),
              ...(snapshot.printInstructions.length > 0
                ? [{ path: "Metadata/print_plan.txt", content: snapshot.printInstructions.join("\n") }]
                : [])
            ]
          );

          return {
            id: request.id,
            success: true,
            type: "evaluateExport",
            snapshot,
            exportFileName: exportData.fileName,
            exportBytes: exportData.bytes
          };
        }

        case "validateTemplate": {
          const state = this.requireState();
          return {
            id: request.id,
            success: true,
            type: "validateTemplate",
            validation: validateTemplate(state.template)
          };
        }

        case "runTemplateTests": {
          const state = this.requireState();
          return {
            id: request.id,
            success: true,
            type: "runTemplateTests",
            results: runTemplateTests(state.template, state.printer)
          };
        }
      }
    } catch (error) {
      return {
        id: request.id,
        success: false,
        type: request.type,
        error: error instanceof Error ? error.message : "Unknown worker error"
      };
    }
  }

  private requireState(): WorkerState {
    if (!this.state) {
      const fallback = sampleTemplatePackages[0];
      const printer = getPrinterProfileById("bambu_a1_mini");
      const loaded = loadTemplatePackage(fallback, printer);
      this.state = {
        template: loaded.template,
        graph: loaded.graph,
        printer
      };
    }

    return this.state;
  }

  private createSnapshot(lod: "preview" | "export" = "preview"): EngineSnapshot {
    const state = this.requireState();
    const result = state.graph.evaluate(lod);

    return createSnapshotFromEvaluation(state.template, state.printer, state.graph, result);
  }
}

function createSnapshotFromEvaluation(
  template: TemplatePackage,
  printer: PrinterProfile,
  graph: DAGGraph,
  result: EvaluationResult
): EngineSnapshot {
  const rawMesh = getNodeOutput<MeshData>(result, "filament_assign", "output") ?? null;
  const parameters = graph.getParamValues();
  const mesh = rawMesh
    ? applyTemplateZoneAssignments(rawMesh, template, parameters)
    : null;
  const warnings: string[] = [];

  if (getNodeOutput<boolean>(result, "plate_width_clamp", "wasClamped")) {
    warnings.push("Nameplate width was clamped to fit the selected printer bed.");
  }

  if (
    template.manifest.parameters.some((parameter) => parameter.type === "image") &&
    !Object.values(parameters).some(
      (value) =>
        Boolean(
          value &&
            typeof value === "object" &&
            "width" in value &&
            "height" in value
        )
    )
  ) {
    warnings.push(
      template.manifest.id === "chromaforge-flat-panel"
        ? "Upload an image to generate the flat color panel geometry."
        : template.manifest.id === "auto-paint-panel"
        ? "Upload an image to generate the auto-paint layer plan."
        : "Upload an image to generate the relief panel geometry."
    );
  }

  const measuredWidth = getNodeOutput<number>(result, "measure", "width") ?? 0;
  const measuredHeight = getNodeOutput<number>(result, "measure", "height") ?? 0;
  if (measuredWidth > printer.bedSize.x || measuredHeight > printer.bedSize.y) {
    warnings.push("The current geometry exceeds the selected printer bed footprint.");
  }

  const palette = buildPalette(template, parameters, result);
  const layerPlan = buildLayerPlan(template, parameters, result, palette);
  const printInstructions = buildPrintInstructions(template, palette, layerPlan);
  const slicerHints = buildSlicerHints(template, parameters, result, palette, layerPlan);

  if (layerPlan && layerPlan.swapCount > printer.filamentSystem.maxSlots) {
    warnings.push(
      "The planned color sequence exceeds the current printer's simultaneous slot count and will require manual swap management."
    );
  }

  if (template.manifest.id === "auto-paint-panel") {
    warnings.push(
      "Auto Paint is a beta planner: validate the layer order and swap notes in your slicer before printing."
    );
  }

  return {
    templateId: template.manifest.id,
    printerId: printer.printerId,
    manifest: template.manifest,
    workflow: {
      supportsImageUpload: template.manifest.parameters.some(
        (parameter) => parameter.type === "image"
      ),
      supportsAuthoring: template.tests.length > 0 || template.graph.nodes.length > 0,
      recommendedActions: buildRecommendedActions(template, parameters)
    },
    graph: {
      version: template.graph.version,
      nodeCount: template.graph.nodes.length,
      edgeCount: template.graph.edges.length,
      nodes: template.graph.nodes.map((node) => ({
        id: node.id,
        type: node.type,
        label: node.label,
        skillTier: node.skillTier,
        zoneId: node.zoneId,
        bindings: Object.keys(node.bindings)
      })),
      edges: template.graph.edges
    },
    tests: template.tests,
    parameters,
    mesh,
    measurements: {
      width: getNodeOutput<number>(result, "measure", "width") ?? 0,
      height: getNodeOutput<number>(result, "measure", "height") ?? 0,
      depth: getNodeOutput<number>(result, "measure", "depth") ?? 0,
      faceCount: getNodeOutput<number>(result, "measure", "faceCount") ?? 0,
      vertexCount: getNodeOutput<number>(result, "measure", "vertexCount") ?? 0
    },
    printEstimate: {
      printTimeMinutes: getNodeOutput<number>(result, "print_estimate", "printTimeMinutes") ?? 0,
      humanReadableTime:
        getNodeOutput<string>(result, "print_estimate", "humanReadableTime") ??
        "Not available",
      humanReadableSize:
        getNodeOutput<string>(result, "print_estimate", "humanReadableSize") ??
        "Not available",
      filamentUsageMm:
        getNodeOutput<number>(result, "print_estimate", "filamentUsageMm") ?? 0
    },
    palette,
    layerPlan,
    printInstructions,
    zoneSummary: buildZoneSummary(mesh),
    imageAnalysis: buildImageAnalysis(result, parameters),
    slicerHints,
    warnings
  };
}

function applyTemplateZoneAssignments(
  mesh: MeshData,
  template: TemplatePackage,
  parameters: Record<string, unknown>
): MeshData {
  const zoneAssignments = new Map(
    template.manifest.filamentZones.map((zone) => [
      zone.label.toLowerCase(),
      typeof parameters[zone.userParam] === "number"
        ? Number(parameters[zone.userParam])
        : zone.defaultSlot
    ])
  );

  return {
    ...mesh,
    faces: mesh.faces.map((face) => ({
      ...face,
      filamentIndex:
        zoneAssignments.get(face.zoneId.toLowerCase()) ??
        zoneAssignments.get(face.zoneId) ??
        face.filamentIndex
    }))
  };
}

function getNodeOutput<T>(
  result: EvaluationResult,
  nodeId: string,
  portName: string
): T | null {
  return (result.outputs.get(nodeId)?.get(portName) as T | undefined) ?? null;
}

function validateTemplate(template: TemplatePackage): ValidationSummary {
  const parsed = parseTemplatePackage(template);
  const nodeIds = new Set(parsed.graph.nodes.map((node) => node.id));
  const issues: string[] = [];

  for (const zone of parsed.manifest.filamentZones) {
    if (!nodeIds.has(zone.nodeId)) {
      issues.push(`Filament zone references missing node '${zone.nodeId}'.`);
    }
  }

  for (const parameter of parsed.manifest.parameters) {
    if (!nodeIds.has(parameter.id)) {
      issues.push(`Parameter '${parameter.id}' does not have a matching graph input node.`);
    }
  }

  return {
    valid: issues.length === 0,
    issues
  };
}

function buildZoneSummary(mesh: MeshData | null): EngineSnapshot["zoneSummary"] {
  if (!mesh) {
    return [];
  }

  const summary = new Map<number, { faceCount: number; zoneIds: Set<string> }>();

  for (const face of mesh.faces) {
    const existing = summary.get(face.filamentIndex) ?? {
      faceCount: 0,
      zoneIds: new Set<string>()
    };
    existing.faceCount += 1;
    if (face.zoneId) {
      existing.zoneIds.add(face.zoneId);
    }
    summary.set(face.filamentIndex, existing);
  }

  return Array.from(summary.entries())
    .map(([slot, value]) => ({
      slot,
      faceCount: value.faceCount,
      zoneIds: Array.from(value.zoneIds).sort()
    }))
    .sort((a, b) => a.slot - b.slot);
}

function buildImageAnalysis(
  result: EvaluationResult,
  parameters: Record<string, unknown>
): EngineSnapshot["imageAnalysis"] {
  const image = Object.values(parameters).find(
    (value): value is {
      width: number;
      height: number;
      name?: string;
    } =>
      Boolean(
        value &&
          typeof value === "object" &&
          "width" in value &&
          "height" in value
      )
  );

  if (!image) {
    return null;
  }

  return {
    sourceName: image.name ?? "Uploaded image",
    pixelWidth: getNodeOutput<number>(result, "image_panel", "sourceWidth") ?? image.width,
    pixelHeight: getNodeOutput<number>(result, "image_panel", "sourceHeight") ?? image.height,
    sampleColumns: getNodeOutput<number>(result, "image_panel", "sampleColumns") ?? 0,
    sampleRows: getNodeOutput<number>(result, "image_panel", "sampleRows") ?? 0,
    toneCount: getNodeOutput<number>(result, "image_panel", "toneCount") ?? 0,
    aspectRatio: getNodeOutput<number>(result, "image_panel", "aspectRatio") ?? 0,
    matchError: getNodeOutput<number>(result, "image_panel", "matchError") ?? 0
  };
}

function buildPalette(
  template: TemplatePackage,
  parameters: Record<string, unknown>,
  result: EvaluationResult
): EngineSnapshot["palette"] {
  if (
    template.manifest.id === "chromaforge-flat-panel" ||
    template.manifest.id === "auto-paint-panel"
  ) {
    const numColors = typeof parameters.num_colors === "number" ? Number(parameters.num_colors) : 4;
    const pixelCounts = getNodeOutput<number[]>(result, "image_panel", "pixelCounts") ?? [];
    const clusterLightness = getNodeOutput<number[]>(result, "image_panel", "clusterLightness") ?? [];
    const totalPixels = pixelCounts.reduce((sum, count) => sum + count, 0) || 1;

    return Array.from({ length: numColors }, (_, index) => {
      const material = getFilamentPresetById(
        typeof parameters[`color_${index}_material`] === "string"
          ? String(parameters[`color_${index}_material`])
          : ["charcoal", "stone", "sand", "ivory"][index] ?? "ivory"
      );
      const opacity =
        typeof parameters[`opacity_${index}`] === "number"
          ? Number(parameters[`opacity_${index}`])
          : 1;

      return {
        slot: index,
        materialId: material.id,
        label: material.label,
        hex: material.hex,
        role: `Quantized color ${index}`,
        coveragePercent: (pixelCounts[index] ?? 0) / totalPixels,
        opacity,
        clusterLightness: clusterLightness[index] ?? material.lightness,
        transmissionDistanceMm: material.transmissionDistanceMm
      };
    });
  }

  const roles = [
    {
      slotParam: "dark_slot",
      materialParam: "dark_material",
      fallbackMaterial: "charcoal",
      role: "Dark tone"
    },
    {
      slotParam: "mid_dark_slot",
      materialParam: "mid_dark_material",
      fallbackMaterial: "stone",
      role: "Mid-dark tone"
    },
    {
      slotParam: "mid_light_slot",
      materialParam: "mid_light_material",
      fallbackMaterial: "sand",
      role: "Mid-light tone"
    },
    {
      slotParam: "light_slot",
      materialParam: "light_material",
      fallbackMaterial: "ivory",
      role: "Light tone"
    }
  ];

  const populated = roles.map(({ slotParam, materialParam, fallbackMaterial, role }) => {
    const slot = typeof parameters[slotParam] === "number" ? Number(parameters[slotParam]) : null;
    const material = getFilamentPresetById(
      typeof parameters[materialParam] === "string"
        ? String(parameters[materialParam])
        : fallbackMaterial
    );

    return slot === null
      ? null
      : {
          slot,
          materialId: material.id,
          label: material.label,
          hex: material.hex,
          role,
          transmissionDistanceMm: material.transmissionDistanceMm
        };
  });

  if (populated.some(Boolean)) {
    return populated.filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }

  if (template.manifest.filamentZones.length > 0) {
    const fallbackMaterials = ["ivory", "denim", "ember", "mint"];
    return template.manifest.filamentZones.map((zone, index) => {
      const slot =
        typeof parameters[zone.userParam] === "number"
          ? Number(parameters[zone.userParam])
          : zone.defaultSlot;
      const material = getFilamentPresetById(
        fallbackMaterials[Math.min(slot, fallbackMaterials.length - 1)] ?? "ivory"
      );
      return {
        slot,
        materialId: material.id,
        label: material.label,
        hex: material.hex,
        role: zone.label,
        transmissionDistanceMm: material.transmissionDistanceMm
      };
    });
  }

  return [
    {
      slot: 0,
      materialId: "ivory",
      label: "Ivory PLA",
      hex: "#F0E8D8",
      role: "Slot 0",
      transmissionDistanceMm: getFilamentPresetById("ivory").transmissionDistanceMm
    }
  ];
}

function buildRecommendedActions(
  template: TemplatePackage,
  parameters: Record<string, unknown>
): string[] {
  if (template.manifest.id === "auto-paint-panel") {
    const hasImage = Object.values(parameters).some(
      (value) =>
        Boolean(
          value &&
            typeof value === "object" &&
            "width" in value &&
            "height" in value
        )
    );

    return hasImage
      ? [
          "Review the generated layer plan and swap instructions before exporting.",
          "Tune filament materials and optimizer focus to balance detail against swap count.",
          "Use the layer preview slider to inspect each planned color pass."
        ]
      : [
          "Upload a source image into Source Image.",
          "Choose layer height, base layers, and your filament presets.",
          "Generate the beta auto-paint plan and review the instruction stack."
        ];
  }

  if (template.manifest.id === "chromaforge-flat-panel") {
    const hasImage = Object.values(parameters).some(
      (value) =>
        Boolean(
          value &&
            typeof value === "object" &&
            "width" in value &&
            "height" in value
        )
    );

    return hasImage
      ? [
          "Tune the quantized filament materials and per-color opacity controls.",
          "Use slicer hints to decide top solid layers for translucent colors.",
          "Export 3MF and review the flat color plate in your slicer."
        ]
      : [
          "Upload a PNG or JPG into Source Image.",
          "Set quantized color count and print width.",
          "Adjust material overrides after the first quantized preview appears."
        ];
  }

  if (template.manifest.parameters.some((parameter) => parameter.type === "image")) {
    const hasImage = Object.values(parameters).some(
      (value) =>
        Boolean(
          value &&
            typeof value === "object" &&
            "width" in value &&
            "height" in value
        )
    );

    return hasImage
      ? [
          "Tune the filament tone slots to match your AMS or multicolor setup.",
          "Review relief depth and sampling density before exporting.",
          "Export 3MF and inspect layer transitions in the slicer."
        ]
      : [
          "Upload a PNG or JPG into Source Image.",
          "Set panel width and tone slots for your printer.",
          "Export 3MF after checking the generated relief preview."
        ];
  }

  return [
    "Adjust the visible parameters for geometry and color.",
    "Run validation and fixture tests before publishing.",
    "Export 3MF or hand the project off to a slicer."
  ];
}

function buildLayerPlan(
  template: TemplatePackage,
  parameters: Record<string, unknown>,
  result: EvaluationResult,
  palette: EngineSnapshot["palette"]
): EngineSnapshot["layerPlan"] {
  if (
    template.manifest.id !== "chromaforge-flat-panel" &&
    template.manifest.id !== "auto-paint-panel"
  ) {
    return null;
  }

  const layerHeight =
    typeof parameters.layer_height === "number" ? Number(parameters.layer_height) : 0.2;
  const focus =
    template.manifest.id === "auto-paint-panel" &&
    typeof parameters.optimizer_focus === "string"
      ? String(parameters.optimizer_focus)
      : "balanced";
  const detailBoost =
    template.manifest.id === "auto-paint-panel" &&
    typeof parameters.detail_boost === "number"
      ? Number(parameters.detail_boost)
      : 0.5;
  const baseLayers =
    template.manifest.id === "auto-paint-panel"
      ? Math.max(2, Math.round(Number(parameters.base_layers ?? 4)))
      : Math.max(
          1,
          Math.round(
            Number(parameters.base_height ?? 1.6) / Math.max(layerHeight, 0.02)
          )
        );
  const maxColorLayers =
    template.manifest.id === "auto-paint-panel"
      ? Math.max(2, Math.round(Number(parameters.max_color_layers ?? 5)))
      : Math.max(1, Math.round(Number(parameters.max_top_layers ?? 4)));

  const activePalette = palette
    .filter((entry) => (entry.coveragePercent ?? 0) > 0);

  if (activePalette.length === 0) {
    return null;
  }

  const scoredEntries = activePalette.map((entry) => {
    const coverage = entry.coveragePercent ?? 0;
    const darkness = 1 - Math.min(1, (entry.clusterLightness ?? 50) / 100);
    const opacityTarget =
      template.manifest.id === "chromaforge-flat-panel"
        ? Math.max(0.15, Math.min(1, entry.opacity ?? 1))
        : clamp(
            0.18 +
              darkness * (focus === "detail" ? 0.54 : 0.42) +
              coverage * (focus === "speed" ? 0.18 : 0.32) +
              detailBoost * 0.2,
            0.15,
            0.98
          );
    const targetThickness = Math.max(
      layerHeight,
      (entry.transmissionDistanceMm ?? 1) * opacityTarget
    );
    const recommendedLayers = clamp(
      Math.round(targetThickness / Math.max(layerHeight, 0.02)),
      1,
      maxColorLayers
    );
    const finalOpacity = estimateFilamentOpacity(
      entry.materialId,
      recommendedLayers * layerHeight
    );
    const compositeHex = blendHexOverBase(entry.hex, finalOpacity);
    const optimizerScore =
      coverage * (focus === "speed" ? 0.6 : 0.42) +
      darkness * (focus === "detail" ? 0.42 : 0.28) +
      (1 - Math.min(1, (entry.transmissionDistanceMm ?? 1) / 1.7)) * 0.18;

    entry.recommendedLayers = recommendedLayers;
    entry.visibleHex = compositeHex;

    return {
      ...entry,
      recommendedLayers,
      compositeHex,
      finalOpacity,
      optimizerScore,
      darkness
    };
  });

  const orderedEntries =
    template.manifest.id === "chromaforge-flat-panel"
      ? scoredEntries.sort((left, right) => left.slot - right.slot)
      : scoredEntries.sort(
          (left, right) =>
            right.optimizerScore - left.optimizerScore ||
            right.coveragePercent! - left.coveragePercent! ||
            right.darkness - left.darkness
        );

  const layers: NonNullable<EngineSnapshot["layerPlan"]>["layers"] = [];

  for (let index = 0; index < baseLayers; index++) {
    layers.push({
      index: index + 1,
      zHeight: (index + 1) * layerHeight,
      kind: "base",
      title: `Foundation layer ${index + 1}`,
      detail: "Build the opaque backing before any color transitions.",
      activeSlots: [],
      compositeHex: "#F4F1EA",
      opacity: 0
    });
  }

  let layerCursor = baseLayers;
  for (const entry of orderedEntries) {
    for (let pass = 0; pass < entry.recommendedLayers; pass++) {
      const layerIndex = layerCursor + pass + 1;
      const opacity = estimateFilamentOpacity(
        entry.materialId,
        (pass + 1) * layerHeight
      );
      layers.push({
        index: layerIndex,
        zHeight: layerIndex * layerHeight,
        kind: "color",
        title:
          pass === 0
            ? `Load slot ${entry.slot} · ${entry.label}`
            : `Build ${entry.label} stack ${pass + 1}/${entry.recommendedLayers}`,
        detail:
          pass === 0
            ? `Start the ${entry.role.toLowerCase()} pass and keep it active for ${entry.recommendedLayers} layer(s).`
            : `Expected visible blend after this pass: ${Math.round(opacity * 100)}% opacity.`,
        activeSlots: [entry.slot],
        compositeHex: blendHexOverBase(entry.hex, opacity),
        opacity
      });
    }
    layerCursor += entry.recommendedLayers;
  }

  layers.push({
    index: layerCursor + 1,
    zHeight: (layerCursor + 1) * layerHeight,
    kind: "finish",
    title: "Final review layer",
    detail: "Inspect the last active color pass in the slicer before printing.",
    activeSlots: orderedEntries.length
      ? [orderedEntries[orderedEntries.length - 1].slot]
      : [],
    compositeHex:
      orderedEntries[orderedEntries.length - 1]?.compositeHex ?? "#F4F1EA",
    opacity: orderedEntries[orderedEntries.length - 1]?.finalOpacity ?? 0
  });

  return {
    totalLayers: layers.length,
    baseLayers,
    swapCount: orderedEntries.length,
    optimizerScore: Number(
      (
        orderedEntries.reduce((sum, entry) => sum + entry.optimizerScore, 0) /
        Math.max(orderedEntries.length, 1)
      ).toFixed(2)
    ),
    focus,
    layers,
  };
}

function buildPrintInstructions(
  template: TemplatePackage,
  palette: EngineSnapshot["palette"],
  layerPlan: EngineSnapshot["layerPlan"]
): string[] {
  if (!layerPlan) {
    return [];
  }

  const activePalette = palette.filter((entry) => (entry.coveragePercent ?? 0) > 0);
  const lines = [
    `MatterPainter ${template.manifest.displayName} Print Plan`,
    "============================================",
    `Base layers: ${layerPlan.baseLayers}`,
    `Total layers: ${layerPlan.totalLayers}`,
    `Swap phases: ${layerPlan.swapCount}`,
    `Planner focus: ${layerPlan.focus}`,
    ""
  ];

  const foundationEnd = Math.max(1, layerPlan.baseLayers);
  lines.push(`Layers 1-${foundationEnd}: print the opaque base stack.`);

  for (const entry of activePalette) {
    if (!entry.recommendedLayers) {
      continue;
    }

    const layer = layerPlan.layers.find(
      (candidate) => candidate.kind === "color" && candidate.activeSlots[0] === entry.slot
    );

    if (!layer) {
      continue;
    }

    const startLayer = layer.index;
    const endLayer = startLayer + entry.recommendedLayers - 1;
    lines.push(
      `Layers ${startLayer}-${endLayer}: load Slot ${entry.slot} (${entry.label}) for ${entry.role.toLowerCase()} at ${(entry.coveragePercent! * 100).toFixed(1)}% coverage.`
    );
  }

  lines.push("");
  lines.push(
    template.manifest.id === "auto-paint-panel"
      ? "Beta note: this plan is heuristic. Confirm purge, swap timing, and visible color balance in your slicer."
      : "Use the suggested layer counts as a starting point, then refine translucency and top-layer counts in the slicer."
  );
  return lines;
}

function buildSlicerHints(
  template: TemplatePackage,
  parameters: Record<string, unknown>,
  result: EvaluationResult,
  palette: EngineSnapshot["palette"],
  layerPlan: EngineSnapshot["layerPlan"]
): string[] {
  if (
    template.manifest.id !== "chromaforge-flat-panel" &&
    template.manifest.id !== "auto-paint-panel"
  ) {
    return [];
  }

  const width =
    typeof parameters.print_width === "number" ? Number(parameters.print_width) : 100;
  const layerHeight =
    typeof parameters.layer_height === "number" ? Number(parameters.layer_height) : 0.2;
  const gridColumns = getNodeOutput<number>(result, "image_panel", "sampleColumns") ?? 0;
  const gridRows = getNodeOutput<number>(result, "image_panel", "sampleRows") ?? 0;
  const toneCount = getNodeOutput<number>(result, "image_panel", "toneCount") ?? 0;

  const lines = [
    `MatterPainter ${template.manifest.displayName} Slicer Hints`,
    "===========================================",
    `Print width: ${width.toFixed(1)}mm`,
    `Layer height: ${layerHeight.toFixed(2)}mm`,
    `Quantized colors: ${toneCount}`,
    `Grid: ${gridColumns} x ${gridRows}`,
    ""
  ];

  if (layerPlan) {
    lines.push(
      `Base layers: ${layerPlan.baseLayers} | total planned layers: ${layerPlan.totalLayers} | swap phases: ${layerPlan.swapCount}`
    );
    lines.push(
      `Planner focus: ${layerPlan.focus} | optimizer score: ${layerPlan.optimizerScore.toFixed(2)}`
    );
    lines.push("");
  }

  for (const entry of palette.filter((candidate) => (candidate.coveragePercent ?? 0) > 0)) {
    const visibleHex = entry.visibleHex ?? entry.hex;
    lines.push(
      `Slot ${entry.slot}: ${entry.label} | coverage ${(entry.coveragePercent! * 100).toFixed(1)}% | planned layers ${entry.recommendedLayers ?? 0} | visible mix ${visibleHex}`
    );
  }

  lines.push("");
  lines.push(
    template.manifest.id === "auto-paint-panel"
      ? "Review manual purge volumes and swap order in the slicer before starting the job."
      : "Apply fewer top solid layers to let the base color bleed through translucent regions."
  );
  return lines;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function runTemplateTests(
  template: TemplatePackage,
  printer: PrinterProfile
): TemplateTestResult[] {
  return template.tests.map((testCase) => {
    const { graph } = loadTemplatePackage(template, printer);
    for (const [key, value] of Object.entries(testCase.parameters)) {
      graph.setParameter(key, value as PortValue);
    }

    const evaluation = graph.evaluate("preview");
    const failures = testCase.assertions.flatMap((assertion) =>
      evaluateAssertion(assertion, evaluation)
    );

    return {
      id: testCase.id,
      label: testCase.label,
      passed: failures.length === 0,
      failures
    };
  });
}

function evaluateAssertion(
  assertion: TemplateTestAssertion,
  evaluation: EvaluationResult
): string[] {
  const actual = getNodeOutput<unknown>(evaluation, assertion.nodeId, assertion.port);
  const failures: string[] = [];

  if (assertion.equals !== undefined && actual !== assertion.equals) {
    failures.push(
      `${assertion.nodeId}.${assertion.port} expected ${String(assertion.equals)}, received ${String(actual)}`
    );
  }

  if (assertion.min !== undefined && typeof actual === "number" && actual < assertion.min) {
    failures.push(
      `${assertion.nodeId}.${assertion.port} expected >= ${assertion.min}, received ${actual}`
    );
  }

  if (assertion.max !== undefined && typeof actual === "number" && actual > assertion.max) {
    failures.push(
      `${assertion.nodeId}.${assertion.port} expected <= ${assertion.max}, received ${actual}`
    );
  }

  if ((assertion.min !== undefined || assertion.max !== undefined) && typeof actual !== "number") {
    failures.push(`${assertion.nodeId}.${assertion.port} did not evaluate to a number.`);
  }

  return failures;
}

function emptyMesh(): MeshData {
  return {
    vertices: [],
    faces: [],
    boundingBox: {
      min: { x: 0, y: 0, z: 0 },
      max: { x: 0, y: 0, z: 0 }
    }
  };
}
