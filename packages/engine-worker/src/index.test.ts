import { describe, expect, it } from "vitest";

import { MatterPainterWorkerRuntime } from "./index";

describe("MatterPainterWorkerRuntime", () => {
  it("loads a template and evaluates a preview", async () => {
    const runtime = new MatterPainterWorkerRuntime();

    const loadResponse = await runtime.handle({
      id: "1",
      type: "loadTemplate",
      templateId: "classic-nameplate",
      printerId: "bambu_a1_mini"
    });

    expect(loadResponse.success).toBe(true);
    if (!loadResponse.success || loadResponse.type !== "loadTemplate") {
      return;
    }

    expect(loadResponse.snapshot.measurements.faceCount).toBeGreaterThan(0);

    const testResponse = await runtime.handle({
      id: "2",
      type: "runTemplateTests"
    });

    expect(testResponse.success).toBe(true);
    if (!testResponse.success || testResponse.type !== "runTemplateTests") {
      return;
    }

    expect(testResponse.results.every((result) => result.passed)).toBe(true);
  });

  it("applies parameter-driven filament assignments", async () => {
    const runtime = new MatterPainterWorkerRuntime();

    await runtime.handle({
      id: "3",
      type: "loadTemplate",
      templateId: "classic-nameplate",
      printerId: "bambu_a1_mini"
    });

    const response = await runtime.handle({
      id: "4",
      type: "setParameters",
      values: {
        base_color: 3,
        text_color: 2
      }
    });

    expect(response.success).toBe(true);
    if (!response.success || response.type !== "setParameters" || !response.snapshot.mesh) {
      return;
    }

    const assignedIndices = new Set(
      response.snapshot.mesh.faces.map((face) => face.filamentIndex)
    );

    expect(assignedIndices.has(3)).toBe(true);
    expect(assignedIndices.has(2)).toBe(true);
  });

  it("builds an image-driven filament panel from an uploaded image", async () => {
    const runtime = new MatterPainterWorkerRuntime();

    await runtime.handle({
      id: "5",
      type: "loadTemplate",
      templateId: "filament-photo-panel",
      printerId: "bambu_a1_mini"
    });

    const image = {
      width: 2,
      height: 2,
      pixels: Uint8Array.from([
        0, 0, 0, 255,
        255, 255, 255, 255,
        128, 128, 128, 255,
        220, 220, 220, 255
      ]),
      name: "test.png"
    };

    const response = await runtime.handle({
      id: "6",
      type: "setParameters",
      values: {
        source_image: image,
        resolution: 12
      }
    });

    expect(response.success).toBe(true);
    if (!response.success || response.type !== "setParameters" || !response.snapshot.mesh) {
      return;
    }

    expect(response.snapshot.measurements.faceCount).toBeGreaterThan(0);
    expect(response.snapshot.measurements.depth).toBeGreaterThan(1.5);
    expect(response.snapshot.imageAnalysis?.pixelWidth).toBe(2);
    expect(response.snapshot.imageAnalysis?.sampleColumns).toBe(12);
    expect(response.snapshot.imageAnalysis?.matchError).toBeGreaterThanOrEqual(0);
    expect(response.snapshot.workflow.supportsImageUpload).toBe(true);
    expect(response.snapshot.palette.length).toBeGreaterThan(0);
  });

  it("builds a chromaforge flat panel with palette coverage and slicer hints", async () => {
    const runtime = new MatterPainterWorkerRuntime();

    await runtime.handle({
      id: "7",
      type: "loadTemplate",
      templateId: "chromaforge-flat-panel",
      printerId: "bambu_a1_mini"
    });

    const image = {
      width: 2,
      height: 2,
      pixels: Uint8Array.from([
        15, 20, 25, 255,
        240, 240, 235, 255,
        180, 50, 50, 255,
        60, 110, 210, 255
      ]),
      name: "flat-test.png"
    };

    const setResponse = await runtime.handle({
      id: "8",
      type: "setParameters",
      values: {
        source_image: image,
        num_colors: 4,
        opacity_1: 0.5
      }
    });

    expect(setResponse.success).toBe(true);
    if (!setResponse.success || setResponse.type !== "setParameters") {
      return;
    }

    expect(setResponse.snapshot.measurements.faceCount).toBeGreaterThan(0);
    expect(setResponse.snapshot.palette.length).toBe(4);
    expect(setResponse.snapshot.palette.some((entry) => entry.coveragePercent !== undefined)).toBe(true);
    expect(setResponse.snapshot.imageAnalysis?.toneCount).toBe(4);

    const exportResponse = await runtime.handle({
      id: "9",
      type: "evaluateExport"
    });

    expect(exportResponse.success).toBe(true);
    if (!exportResponse.success || exportResponse.type !== "evaluateExport") {
      return;
    }

    expect(exportResponse.snapshot.slicerHints.length).toBeGreaterThan(0);
    expect(exportResponse.snapshot.printInstructions.length).toBeGreaterThan(0);
    expect(exportResponse.snapshot.layerPlan?.layers.length ?? 0).toBeGreaterThan(0);
    expect(exportResponse.exportBytes.length).toBeGreaterThan(0);
  });

  it("builds an auto-paint layer plan with transmission-aware instructions", async () => {
    const runtime = new MatterPainterWorkerRuntime();

    await runtime.handle({
      id: "10",
      type: "loadTemplate",
      templateId: "auto-paint-panel",
      printerId: "bambu_a1_mini"
    });

    const image = {
      width: 3,
      height: 2,
      pixels: Uint8Array.from([
        20, 24, 30, 255,
        80, 90, 110, 255,
        220, 210, 200, 255,
        180, 70, 70, 255,
        70, 125, 220, 255,
        240, 236, 228, 255
      ]),
      name: "auto-paint.png"
    };

    const response = await runtime.handle({
      id: "11",
      type: "setParameters",
      values: {
        source_image: image,
        num_colors: 4,
        base_layers: 4,
        max_color_layers: 5,
        optimizer_focus: "detail"
      }
    });

    expect(response.success).toBe(true);
    if (!response.success || response.type !== "setParameters") {
      return;
    }

    expect(response.snapshot.layerPlan?.totalLayers ?? 0).toBeGreaterThan(4);
    expect(response.snapshot.layerPlan?.swapCount ?? 0).toBeGreaterThan(0);
    expect(response.snapshot.printInstructions.length).toBeGreaterThan(0);
    expect(response.snapshot.palette.some((entry) => entry.recommendedLayers !== undefined)).toBe(true);
    expect(response.snapshot.slicerHints.length).toBeGreaterThan(0);
  });
});
