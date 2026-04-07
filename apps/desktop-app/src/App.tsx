import {
  startTransition,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";

import { MeshPreview } from "./MeshPreview";
import { GraphEditor } from "./GraphEditor";

import {
  type EngineSnapshot,
  type EngineWorkerRequest,
  type EngineWorkerResponse,
  type TemplateTestResult
} from "@matterpainter/engine-worker";
import {
  createEmptyMarketplaceState,
  createMockMarketplaceSession,
  installTemplate,
  markTemplateOpened,
  type LocalMarketplaceState,
  publishTemplate,
  toggleFavoriteTemplate,
  type MatterPainterProject,
  type TemplateSummary
} from "@matterpainter/backend-contracts";
import {
  getSupportedPrinters,
  sendNativePrintJob
} from "@matterpainter/printer-connect";
import {
  detectInstalledSlicers,
  launchSlicerJob,
  type SlicerId
} from "@matterpainter/slicer-bridge";

type AppMode = "consumer" | "author";
type WorkspaceView = "studio" | "library" | "operations";
type EngineWorkerInput =
  | Omit<Extract<EngineWorkerRequest, { type: "init" }>, "id">
  | Omit<Extract<EngineWorkerRequest, { type: "loadTemplate" }>, "id">
  | Omit<Extract<EngineWorkerRequest, { type: "setParameters" }>, "id">
  | Omit<Extract<EngineWorkerRequest, { type: "evaluatePreview" }>, "id">
  | Omit<Extract<EngineWorkerRequest, { type: "evaluateExport" }>, "id">
  | Omit<Extract<EngineWorkerRequest, { type: "validateTemplate" }>, "id">
  | Omit<Extract<EngineWorkerRequest, { type: "runTemplateTests" }>, "id">;

type UploadImageValue = {
  width: number;
  height: number;
  pixels: Uint8Array;
  previewUrl?: string;
  name?: string;
};

type JobEntry = {
  id: string;
  kind:
    | "project"
    | "validation"
    | "tests"
    | "export"
    | "slicer"
    | "upload"
    | "install"
    | "publish"
    | "favorite";
  title: string;
  detail: string;
  status: "info" | "success" | "warning";
  timestamp: string;
};

type RecentProjectEntry = {
  id: string;
  label: string;
  templateId: string;
  updatedAt: string;
  projectPath: string | null;
  project: MatterPainterProject;
};

const printers = getSupportedPrinters();
const slicers = detectInstalledSlicers();
const draftStorageKey = "matterpainter-beta-draft";
const recentProjectsStorageKey = "matterpainter-recent-projects";
const marketplaceStateStorageKey = "matterpainter-marketplace-state-v1";

function isImageValue(value: unknown): value is UploadImageValue {
  return Boolean(
    value &&
      typeof value === "object" &&
      "width" in value &&
      "height" in value &&
      "pixels" in value
  );
}

function serializeProjectValues(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => {
      if (isImageValue(value)) {
        return [
          key,
          {
            ...value,
            pixels: Array.from(value.pixels)
          }
        ];
      }

      return [key, value];
    })
  );
}

function deserializeProjectValues(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => {
      if (
        value &&
        typeof value === "object" &&
        "width" in value &&
        "height" in value &&
        "pixels" in value &&
        Array.isArray((value as { pixels: unknown }).pixels)
      ) {
        const image = value as UploadImageValue & { pixels: number[] };
        return [
          key,
          {
            ...image,
            pixels: Uint8Array.from(image.pixels)
          }
        ];
      }

      return [key, value];
    })
  );
}

function safeReadRecentProjects(): RecentProjectEntry[] {
  try {
    const raw = localStorage.getItem(recentProjectsStorageKey);
    return raw ? (JSON.parse(raw) as RecentProjectEntry[]) : [];
  } catch {
    return [];
  }
}

function safeReadMarketplaceState(): LocalMarketplaceState {
  try {
    const raw = localStorage.getItem(marketplaceStateStorageKey);
    if (!raw) {
      return createEmptyMarketplaceState();
    }

    const parsed = JSON.parse(raw) as Partial<LocalMarketplaceState>;
    return {
      installed: parsed.installed ?? [],
      published: parsed.published ?? [],
      favorites: parsed.favorites ?? []
    };
  } catch {
    return createEmptyMarketplaceState();
  }
}

async function fileToImageValue(file: File): Promise<UploadImageValue> {
  const objectUrl = URL.createObjectURL(file);

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error(`Failed to decode image ${file.name}.`));
      element.src = objectUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context is unavailable.");

    ctx.drawImage(image, 0, 0);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

    return {
      width: canvas.width,
      height: canvas.height,
      pixels: new Uint8Array(imageData.data),
      previewUrl: objectUrl,
      name: file.name
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function formatTimestamp(timestamp: string): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function buildProject(
  snapshot: EngineSnapshot,
  printerId: string,
  slicerId: SlicerId,
  mode: AppMode,
  skillTier: number
): MatterPainterProject {
  return {
    version: "1.0.0",
    templateId: snapshot.templateId,
    printerId,
    mode,
    skillTier,
    slicerId,
    parameterValues: serializeProjectValues(snapshot.parameters)
  };
}

export function App() {
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const pendingRef = useRef(
    new Map<string, (response: EngineWorkerResponse) => void>()
  );

  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("classic-nameplate");
  const [selectedPrinterId, setSelectedPrinterId] = useState(printers[0]?.id ?? "");
  const [selectedSlicerId, setSelectedSlicerId] = useState<SlicerId>(
    slicers[0]?.id ?? "bambu-studio"
  );
  const [mode, setMode] = useState<AppMode>("consumer");
  const [view, setView] = useState<WorkspaceView>("studio");
  const [skillTier, setSkillTier] = useState(0);
  const [snapshot, setSnapshot] = useState<EngineSnapshot | null>(null);
  const [validationIssues, setValidationIssues] = useState<string[]>([]);
  const [testResults, setTestResults] = useState<TemplateTestResult[]>([]);
  const [statusLine, setStatusLine] = useState("Booting MatterPainter beta runtime...");
  const [selectedLayerIndex, setSelectedLayerIndex] = useState<number | null>(null);
  const [projectPath, setProjectPath] = useState<string | null>(null);
  const [templateQuery, setTemplateQuery] = useState("");
  const [jobHistory, setJobHistory] = useState<JobEntry[]>([]);
  const [recentProjects, setRecentProjects] = useState<RecentProjectEntry[]>([]);
  const [marketplaceState, setMarketplaceState] = useState<LocalMarketplaceState>(() =>
    createEmptyMarketplaceState()
  );
  const [session] = useState(() => createMockMarketplaceSession());

  useEffect(() => {
    const worker = new Worker(new URL("./engine.worker.ts", import.meta.url), {
      type: "module"
    });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<EngineWorkerResponse>) => {
      const response = event.data;
      const resolve = pendingRef.current.get(response.id);
      if (resolve) {
        pendingRef.current.delete(response.id);
        resolve(response);
      }
    };

    setRecentProjects(safeReadRecentProjects());
    void (async () => {
      try {
        const savedState = await window.matterPainter?.loadMarketplaceState();
        if (savedState) {
          const parsed = JSON.parse(savedState) as LocalMarketplaceState;
          setMarketplaceState({
            installed: parsed.installed ?? [],
            published: parsed.published ?? [],
            favorites: parsed.favorites ?? []
          });
          return;
        }
      } catch {}

      setMarketplaceState(safeReadMarketplaceState());
    })();

    void invoke({ type: "init" }).then(async (response) => {
      if (response.success && response.type === "init") {
        setTemplates(response.templates);
        try {
          const rawDraft = localStorage.getItem(draftStorageKey);
          if (rawDraft) {
            const draft = JSON.parse(rawDraft) as MatterPainterProject;
            await applyProject(draft, null, false);
            setStatusLine("Restored draft project from local storage.");
          }
        } catch {}
      }
    });

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!selectedTemplateId || !selectedPrinterId || !workerRef.current) {
      return;
    }

    setStatusLine("Loading template package...");
    void invoke({
      type: "loadTemplate",
      templateId: selectedTemplateId,
      printerId: selectedPrinterId
    }).then((response) => {
      if (response.success && response.type === "loadTemplate") {
        setSnapshot(response.snapshot);
        setValidationIssues([]);
        setTestResults([]);
        setStatusLine(`Loaded ${response.snapshot.manifest.displayName}.`);
      }
    });
  }, [selectedTemplateId, selectedPrinterId]);

  useEffect(() => {
    if (!snapshot) return;
    try {
      localStorage.setItem(
        draftStorageKey,
        JSON.stringify(buildProject(snapshot, selectedPrinterId, selectedSlicerId, mode, skillTier))
      );
    } catch {}
  }, [snapshot, selectedPrinterId, selectedSlicerId, mode, skillTier]);

  useEffect(() => {
    try {
      localStorage.setItem(marketplaceStateStorageKey, JSON.stringify(marketplaceState));
    } catch {}
    void window.matterPainter?.saveMarketplaceState(JSON.stringify(marketplaceState, null, 2));
  }, [marketplaceState]);

  useEffect(() => {
    const layerPlan = snapshot?.layerPlan;
    if (!layerPlan) {
      setSelectedLayerIndex(null);
      return;
    }

    setSelectedLayerIndex((current) =>
      current && current <= layerPlan.totalLayers
        ? current
        : layerPlan.totalLayers
    );
  }, [snapshot?.templateId, snapshot?.layerPlan?.totalLayers]);

  const deferredSnapshot = useDeferredValue(snapshot);
  const selectedTemplate = useMemo(
    () => templates.find((template) => template.id === selectedTemplateId) ?? null,
    [templates, selectedTemplateId]
  );
  const installedTemplateIds = useMemo(
    () => new Set(marketplaceState.installed.map((entry) => entry.templateId)),
    [marketplaceState.installed]
  );
  const publishedTemplateIds = useMemo(
    () => new Set(marketplaceState.published.map((entry) => entry.templateId)),
    [marketplaceState.published]
  );
  const favoriteTemplateIds = useMemo(
    () => new Set(marketplaceState.favorites),
    [marketplaceState.favorites]
  );
  const filteredTemplates = useMemo(() => {
    const query = templateQuery.trim().toLowerCase();
    return [...templates]
      .filter((template) => {
        if (!query) return true;
        return (
          template.displayName.toLowerCase().includes(query) ||
          template.category.toLowerCase().includes(query) ||
          template.author.toLowerCase().includes(query) ||
          template.tags.some((tag) => tag.toLowerCase().includes(query)) ||
          template.supportedWorkflows.some((workflow) =>
            workflow.toLowerCase().includes(query)
          )
        );
      })
      .sort((left, right) => {
        const leftScore =
          (favoriteTemplateIds.has(left.id) ? 4 : 0) +
          (installedTemplateIds.has(left.id) ? 3 : 0) +
          (left.featured ? 2 : 0);
        const rightScore =
          (favoriteTemplateIds.has(right.id) ? 4 : 0) +
          (installedTemplateIds.has(right.id) ? 3 : 0) +
          (right.featured ? 2 : 0);
        return rightScore - leftScore || left.displayName.localeCompare(right.displayName);
      });
  }, [templateQuery, templates, favoriteTemplateIds, installedTemplateIds]);
  const visibleParameters = useMemo(() => {
    const manifest = snapshot?.manifest;
    if (!manifest) return [];
    return manifest.parameters
      .filter((parameter) => parameter.skillTier <= skillTier)
      .sort((a, b) => a.order - b.order);
  }, [snapshot, skillTier]);
  const parameterGroups = useMemo(() => {
    const groups = new Map<string, typeof visibleParameters>();
    for (const parameter of visibleParameters) {
      const existing = groups.get(parameter.group) ?? [];
      existing.push(parameter);
      groups.set(parameter.group, existing);
    }
    return Array.from(groups.entries());
  }, [visibleParameters]);
  const filamentBreakdown = useMemo(() => {
    const faces = snapshot?.mesh?.faces ?? [];
    const histogram = new Map<number, number>();
    for (const face of faces) {
      histogram.set(face.filamentIndex, (histogram.get(face.filamentIndex) ?? 0) + 1);
    }
    return Array.from(histogram.entries()).sort((a, b) => a[0] - b[0]);
  }, [snapshot]);
  const imageWorkflowActive = useMemo(
    () => Boolean(snapshot?.manifest.parameters.some((parameter) => parameter.type === "image")),
    [snapshot]
  );
  const publishedTemplateCount = marketplaceState.published.length;

  function addJob(entry: Omit<JobEntry, "id" | "timestamp">) {
    const nextEntry: JobEntry = {
      id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      ...entry
    };
    setJobHistory((current) => [nextEntry, ...current].slice(0, 18));
  }

  function updateMarketplaceState(
    updater: (current: LocalMarketplaceState) => LocalMarketplaceState
  ) {
    setMarketplaceState((current) => updater(current));
  }

  function rememberProject(
    project: MatterPainterProject,
    label: string,
    nextProjectPath: string | null
  ) {
    setRecentProjects((current) => {
      const next: RecentProjectEntry[] = [
        {
          id: `${project.templateId}-${Date.now()}`,
          label,
          templateId: project.templateId,
          updatedAt: new Date().toISOString(),
          projectPath: nextProjectPath,
          project
        },
        ...current.filter(
          (entry) =>
            !(entry.templateId === project.templateId && entry.projectPath === nextProjectPath)
        )
      ].slice(0, 8);

      try {
        localStorage.setItem(recentProjectsStorageKey, JSON.stringify(next));
      } catch {}

      return next;
    });
  }

  function handleInstallTemplate(template: TemplateSummary) {
    updateMarketplaceState((current) => installTemplate(current, template));
    addJob({
      kind: "install",
      title: "Template installed",
      detail: `${template.displayName} added to the local beta library.`,
      status: "success"
    });
    setStatusLine(`${template.displayName} is now installed locally.`);
  }

  function handleFavoriteTemplate(templateId: string) {
    const nextIsFavorite = !favoriteTemplateIds.has(templateId);
    updateMarketplaceState((current) => toggleFavoriteTemplate(current, templateId));
    addJob({
      kind: "favorite",
      title: nextIsFavorite ? "Template pinned" : "Template unpinned",
      detail: nextIsFavorite
        ? "The template will float toward the top of the library."
        : "The template was removed from your pinned list.",
      status: "info"
    });
  }

  function handlePublishTemplate() {
    if (!selectedTemplate || !session.canPublish) {
      return;
    }

    const releaseNotes = snapshot?.workflow.supportsImageUpload
      ? "Beta publish: image relief workflow validated for local slicer handoff."
      : "Beta publish: parameter workflow and export path validated locally.";

    updateMarketplaceState((current) =>
      publishTemplate(current, selectedTemplate, releaseNotes)
    );
    addJob({
      kind: "publish",
      title: "Template published",
      detail: `${selectedTemplate.displayName} was published to the mock beta marketplace.`,
      status: "success"
    });
    setStatusLine(`${selectedTemplate.displayName} published to the beta catalog.`);
  }

  function invoke(input: EngineWorkerInput): Promise<EngineWorkerResponse> {
    const worker = workerRef.current;
    if (!worker) {
      return Promise.reject(new Error("Engine worker is not ready."));
    }

    const id = `req-${requestIdRef.current++}`;
    const request = { ...input, id } as EngineWorkerRequest;

    return new Promise((resolve) => {
      pendingRef.current.set(id, resolve);
      worker.postMessage(request);
    });
  }

  function handleParameterChange(parameterId: string, value: unknown) {
    startTransition(() => {
      setStatusLine(`Updating ${parameterId}...`);
    });

    void invoke({
      type: "setParameters",
      values: { [parameterId]: value }
    }).then((response) => {
      if (response.success && response.type === "setParameters") {
        setSnapshot(response.snapshot);
        setStatusLine(
          `Preview updated in ${response.snapshot.printEstimate.humanReadableTime}.`
        );
      }
    });
  }

  function handleValidate() {
    setStatusLine("Validating template package...");
    void invoke({ type: "validateTemplate" }).then((response) => {
      if (response.success && response.type === "validateTemplate") {
        setValidationIssues(response.validation.issues);
        addJob({
          kind: "validation",
          title: "Template validation",
          detail: response.validation.valid
            ? "No schema or graph issues detected."
            : `${response.validation.issues.length} issue(s) found.`,
          status: response.validation.valid ? "success" : "warning"
        });
        setStatusLine(
          response.validation.valid
            ? "Template package is valid."
            : "Template validation returned issues."
        );
      }
    });
  }

  function handleRunTests() {
    setStatusLine("Running template fixture tests...");
    void invoke({ type: "runTemplateTests" }).then((response) => {
      if (response.success && response.type === "runTemplateTests") {
        setTestResults(response.results);
        const allPassed = response.results.every((result) => result.passed);
        addJob({
          kind: "tests",
          title: "Fixture tests",
          detail: allPassed
            ? `${response.results.length} fixture test(s) passed.`
            : "One or more fixture tests failed.",
          status: allPassed ? "success" : "warning"
        });
        setStatusLine("Template fixture tests complete.");
      }
    });
  }

  function handleExport() {
    setStatusLine("Preparing 3MF export...");
    void invoke({ type: "evaluateExport" }).then(async (response) => {
      if (response.success && response.type === "evaluateExport") {
        const saveResult = await window.matterPainter?.saveFile(
          response.exportFileName,
          Array.from(response.exportBytes),
          {
            filters: [{ name: "3MF", extensions: ["3mf"] }],
            encoding: "binary"
          }
        );

        if (!saveResult || saveResult.canceled) {
          setStatusLine("Export canceled.");
          return;
        }

        setSnapshot(response.snapshot);
        addJob({
          kind: "export",
          title: "3MF export",
          detail: `${response.exportFileName} saved to disk.`,
          status: "success"
        });
        setStatusLine(`Saved ${response.exportFileName} to ${saveResult.filePath}.`);
      }
    });
  }

  function handleSendToSlicer() {
    const slicer = slicers.find((candidate) => candidate.id === selectedSlicerId);
    const printer = printers.find((candidate) => candidate.id === selectedPrinterId);
    if (!snapshot || !slicer) {
      return;
    }

    setStatusLine("Preparing slicer handoff...");
    void invoke({ type: "evaluateExport" }).then(async (response) => {
      if (response.success && response.type === "evaluateExport") {
        if (printer && slicer.supportsDirectSend) {
          const nativeResult = await sendNativePrintJob({
            printerId: printer.id,
            fileName: response.exportFileName,
            materialCount: snapshot.palette.length
          });
          addJob({
            kind: "slicer",
            title: "Native printer send",
            detail: nativeResult.summary,
            status: nativeResult.accepted ? "success" : "warning"
          });
          setStatusLine(nativeResult.summary);
          setView("operations");
          return;
        }

        const launchResult = await launchSlicerJob({
          slicerId: slicer.id,
          fileName: response.exportFileName,
          printerId: snapshot.printerId
        });
        addJob({
          kind: "slicer",
          title: "Slicer handoff",
          detail: launchResult.summary,
          status: launchResult.accepted ? "success" : "warning"
        });
        setStatusLine(launchResult.summary);
        setView("operations");
      }
    });
  }

  async function handleSaveProject() {
    if (!snapshot) return;

    const project = buildProject(
      snapshot,
      selectedPrinterId,
      selectedSlicerId,
      mode,
      skillTier
    );
    const fileName = `${snapshot.templateId}.matterpainter.json`;
    const result = await window.matterPainter?.saveFile(
      fileName,
      JSON.stringify(project, null, 2),
      {
        filters: [{ name: "MatterPainter Project", extensions: ["json"] }],
        encoding: "utf8"
      }
    );

    if (!result || result.canceled) {
      setStatusLine("Project save canceled.");
      return;
    }

    setProjectPath(result.filePath ?? null);
    rememberProject(project, snapshot.manifest.displayName, result.filePath ?? null);
    addJob({
      kind: "project",
      title: "Project saved",
      detail: `${snapshot.manifest.displayName} saved for later editing.`,
      status: "success"
    });
    setStatusLine(`Saved project to ${result.filePath}.`);
  }

  async function handleLoadProject() {
    const result = await window.matterPainter?.openFile([
      { name: "MatterPainter Project", extensions: ["json"] }
    ]);

    if (!result || result.canceled || !result.data) {
      setStatusLine("Project load canceled.");
      return;
    }

    const project = JSON.parse(result.data) as MatterPainterProject;
    await applyProject(project, result.filePath ?? null, true);
  }

  async function applyProject(
    project: MatterPainterProject,
    nextProjectPath: string | null,
    pushRecent = true
  ) {
    setMode(project.mode === "author" ? "author" : "consumer");
    setSkillTier(project.skillTier);
    setSelectedSlicerId((project.slicerId as SlicerId) || slicers[0]?.id || "bambu-studio");
    setSelectedPrinterId(project.printerId);
    setSelectedTemplateId(project.templateId);

    const loadResponse = await invoke({
      type: "loadTemplate",
      templateId: project.templateId,
      printerId: project.printerId
    });

    if (loadResponse.success && loadResponse.type === "loadTemplate") {
      const parameterResponse = await invoke({
        type: "setParameters",
        values: deserializeProjectValues(project.parameterValues)
      });

      if (parameterResponse.success && parameterResponse.type === "setParameters") {
        setSnapshot(parameterResponse.snapshot);
        setProjectPath(nextProjectPath);
        updateMarketplaceState((current) =>
          markTemplateOpened(
            current.installed.some((entry) => entry.templateId === project.templateId)
              ? current
              : installTemplate(
                  current,
                  templates.find((template) => template.id === project.templateId) ?? {
                    id: project.templateId,
                    displayName: parameterResponse.snapshot.manifest.displayName,
                    author: parameterResponse.snapshot.manifest.author,
                    description: parameterResponse.snapshot.manifest.description,
                    category: parameterResponse.snapshot.manifest.category,
                    difficulty: parameterResponse.snapshot.manifest.difficulty,
                    releaseStage: parameterResponse.snapshot.manifest.releaseStage,
                    featured: parameterResponse.snapshot.manifest.featured,
                    tags: parameterResponse.snapshot.manifest.tags,
                    supportedWorkflows:
                      parameterResponse.snapshot.manifest.supportedWorkflows,
                    estimatedMinutes: 8,
                    supportsImageUpload: parameterResponse.snapshot.workflow.supportsImageUpload,
                    supportsAuthoring: parameterResponse.snapshot.workflow.supportsAuthoring,
                    version: parameterResponse.snapshot.manifest.version
                  }
                ),
            project.templateId
          )
        );
        if (pushRecent) {
          rememberProject(project, parameterResponse.snapshot.manifest.displayName, nextProjectPath);
        }
        addJob({
          kind: "project",
          title: "Project loaded",
          detail: `${parameterResponse.snapshot.manifest.displayName} restored into the workspace.`,
          status: "info"
        });
        setStatusLine(`Loaded project from ${nextProjectPath ?? "draft storage"}.`);
      }
    }
  }

  async function handleImageParameterChange(parameterId: string, file: File | null) {
    if (!file) {
      handleParameterChange(parameterId, null);
      return;
    }

    setStatusLine(`Processing ${file.name}...`);
    try {
      const imageValue = await fileToImageValue(file);
      handleParameterChange(parameterId, imageValue);
      addJob({
        kind: "upload",
        title: "Image uploaded",
        detail: `${file.name} decoded and attached to the active template.`,
        status: "success"
      });
    } catch (error) {
      addJob({
        kind: "upload",
        title: "Image upload failed",
        detail: error instanceof Error ? error.message : "Unknown image processing failure.",
        status: "warning"
      });
      setStatusLine(
        error instanceof Error ? error.message : "Failed to process the uploaded image."
      );
    }
  }

  function handleSelectTemplate(templateId: string) {
    setSelectedTemplateId(templateId);
    setView("studio");
    updateMarketplaceState((current) =>
      current.installed.some((entry) => entry.templateId === templateId)
        ? markTemplateOpened(current, templateId)
        : current
    );
  }

  const selectedSlicerLabel =
    projectPath ?? slicers.find((slicer) => slicer.id === selectedSlicerId)?.displayName;
  const selectedInstalledRecord =
    selectedTemplate &&
    marketplaceState.installed.find((entry) => entry.templateId === selectedTemplate.id);
  const selectedPublishedRecord =
    selectedTemplate &&
    marketplaceState.published.find((entry) => entry.templateId === selectedTemplate.id);
  const selectedIsFavorite = selectedTemplate
    ? favoriteTemplateIds.has(selectedTemplate.id)
    : false;
  const isChromaForgeWorkflow = snapshot?.templateId === "chromaforge-flat-panel";
  const isAutoPaintWorkflow = snapshot?.templateId === "auto-paint-panel";
  const selectedLayerStep =
    snapshot?.layerPlan && selectedLayerIndex
      ? snapshot.layerPlan.layers.find((layer) => layer.index === selectedLayerIndex) ?? null
      : null;
  const workflowLabel = isAutoPaintWorkflow
    ? "Auto Paint"
    : isChromaForgeWorkflow
    ? "Flat quantized"
    : imageWorkflowActive
    ? "Image relief"
    : "Parametric";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-block">
          <div className="title-row">
            <div>
              <p className="eyebrow">MatterPainter</p>
              <h1>PrintForge Beta</h1>
            </div>
            <span className="beta-pill">Beta</span>
          </div>
          <p className="lede">
            Template-driven multicolor printing with image studio workflows, layer planning,
            author inspection, slicer handoff, and desktop project management.
          </p>
        </div>

        <section className="panel nav-panel">
          <div className="panel-header">
            <h2>Workspace</h2>
            <span>{mode === "author" ? "Author" : "Consumer"}</span>
          </div>
          <div className="segmented nav-segmented">
            <button className={view === "studio" ? "is-active" : ""} onClick={() => setView("studio")}>
              Studio
            </button>
            <button className={view === "library" ? "is-active" : ""} onClick={() => setView("library")}>
              Library
            </button>
            <button className={view === "operations" ? "is-active" : ""} onClick={() => setView("operations")}>
              Operations
            </button>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Marketplace</h2>
            <span>{session.user.displayName}</span>
          </div>
          <input
            className="search-input"
            type="search"
            value={templateQuery}
            placeholder="Search templates, categories, tags"
            onChange={(event) => setTemplateQuery(event.target.value)}
          />
          <div className="template-list">
            {filteredTemplates.map((template) => (
              <button
                key={template.id}
                className={`template-card ${template.id === selectedTemplateId ? "is-active" : ""}`}
                onClick={() => handleSelectTemplate(template.id)}
              >
                <strong>{template.displayName}</strong>
                <span>{template.category}</span>
                <small>{template.description}</small>
              </button>
            ))}
          </div>
        </section>

        {selectedTemplate && (
          <section className="panel">
            <div className="panel-header">
              <h2>Selected Template</h2>
              <span>{selectedTemplate.releaseStage}</span>
            </div>
            <div className="note-list">
              <strong>{selectedTemplate.displayName}</strong>
              <p>{selectedTemplate.description}</p>
              <div className="tag-row">
                <span className="tag">{selectedTemplate.author}</span>
                <span className="tag">{selectedTemplate.category}</span>
                <span className="tag">{selectedTemplate.estimatedMinutes} min setup</span>
              </div>
              <div className="tag-row">
                {selectedTemplate.supportedWorkflows.map((workflow) => (
                  <span key={workflow} className="tag">
                    {workflow}
                  </span>
                ))}
              </div>
              <div className="library-actions">
                <button
                  className="ghost"
                  onClick={() => handleFavoriteTemplate(selectedTemplate.id)}
                >
                  {selectedIsFavorite ? "Unpin" : "Pin"}
                </button>
                <button
                  className="ghost"
                  onClick={() => handleInstallTemplate(selectedTemplate)}
                >
                  {selectedInstalledRecord ? "Reinstall" : "Install"}
                </button>
                {session.canPublish && (
                  <button className="primary" onClick={handlePublishTemplate}>
                    {selectedPublishedRecord ? "Republish" : "Publish"}
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        <section className="panel compact-grid">
          <div>
            <label>Mode</label>
            <div className="segmented">
              <button className={mode === "consumer" ? "is-active" : ""} onClick={() => setMode("consumer")}>
                Consumer
              </button>
              <button className={mode === "author" ? "is-active" : ""} onClick={() => setMode("author")}>
                Author
              </button>
            </div>
          </div>

          <div>
            <label>Printer</label>
            <select value={selectedPrinterId} onChange={(event) => setSelectedPrinterId(event.target.value)}>
              {printers.map((printer) => (
                <option key={printer.id} value={printer.id}>
                  {printer.displayName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label>Slicer</label>
            <select value={selectedSlicerId} onChange={(event) => setSelectedSlicerId(event.target.value as SlicerId)}>
              {slicers.map((slicer) => (
                <option key={slicer.id} value={slicer.id}>
                  {slicer.displayName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label>Skill Tier</label>
            <div className="segmented tier-buttons">
              {[0, 1, 2, 3].map((tier) => (
                <button key={tier} className={skillTier === tier ? "is-active" : ""} onClick={() => setSkillTier(tier)}>
                  {tier}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="panel stats-panel">
          <div>
            <label>Templates</label>
            <strong>{templates.length}</strong>
          </div>
          <div>
            <label>Installed</label>
            <strong>{marketplaceState.installed.length}</strong>
          </div>
          <div>
            <label>Published</label>
            <strong>{publishedTemplateCount}</strong>
          </div>
        </section>
      </aside>

      <main className="workspace">
        <header className="workspace-header">
          <div>
            <p className="eyebrow">
              {view === "studio" ? "Studio" : view === "library" ? "Template Library" : "Operations"}
            </p>
            <h2>{snapshot?.manifest.displayName ?? selectedTemplate?.displayName ?? "Loading..."}</h2>
          </div>
          <div className="header-actions">
            <button className="ghost" onClick={handleLoadProject}>Load Project</button>
            <button className="ghost" onClick={handleSaveProject}>Save Project</button>
            <button className="ghost" onClick={handleValidate}>Validate</button>
            <button className="ghost" onClick={handleRunTests}>Run Tests</button>
            <button className="ghost" onClick={handleExport}>Export 3MF</button>
            {session.canPublish && mode === "author" && (
              <button className="ghost" onClick={handlePublishTemplate}>Publish</button>
            )}
            <button className="primary" onClick={handleSendToSlicer}>Slice / Send</button>
          </div>
        </header>

        {view === "studio" && (
          <>
            <section className="hero-panel">
              <div className="hero-copy">
                <p className="eyebrow">Beta Workflow</p>
                <h3>
                  {isAutoPaintWorkflow
                    ? "Plan a transmission-aware color stack from a single uploaded image."
                    : isChromaForgeWorkflow
                    ? "Quantize artwork into a flat multicolor print plate."
                    : imageWorkflowActive
                    ? "Upload artwork and map it into filament tones."
                    : "Customize the active template and push it to your slicer."}
                </h3>
                <p>
                  {isAutoPaintWorkflow
                    ? "Use the Auto Paint workflow to assign filament presets, generate a beta layer stack, and review swap instructions before exporting to your slicer."
                    : isChromaForgeWorkflow
                    ? "Use the ChromaForge workflow to quantize an image into flat color regions, tune per-color filament materials, and export slicer-ready translucency hints."
                    : imageWorkflowActive
                    ? "Use the image template to upload a photo, quantize it into 2-4 filament bands, and generate a relief panel suitable for multicolor printing."
                    : "Edit parameters live, validate the package, and export a multi-material 3MF with the current printer and slicer profile."}
                </p>
                {selectedTemplate && (
                  <>
                    <div className="tag-row">
                      <span className="tag">{selectedTemplate.author}</span>
                      <span className="tag">{selectedTemplate.releaseStage}</span>
                      <span className="tag">{selectedTemplate.estimatedMinutes} min setup</span>
                    </div>
                    <div className="tag-row">
                      {snapshot?.workflow.recommendedActions.map((action) => (
                        <span key={action} className="tag subtle-tag">
                          {action}
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <div className="hero-metrics">
                <div>
                  <label>Print Time</label>
                  <strong>{snapshot?.printEstimate.humanReadableTime ?? "Pending"}</strong>
                </div>
                <div>
                  <label>Output Size</label>
                  <strong>{snapshot?.printEstimate.humanReadableSize ?? "Pending"}</strong>
                </div>
                <div>
                  <label>Topology</label>
                  <strong>
                    {snapshot?.measurements.faceCount ?? 0} faces / {snapshot?.measurements.vertexCount ?? 0} verts
                  </strong>
                </div>
                <div>
                  <label>Library State</label>
                  <strong>
                    {selectedInstalledRecord ? "Installed" : "Catalog only"}
                    {selectedPublishedRecord ? " / Published" : ""}
                  </strong>
                </div>
                <div>
                  <label>Workflow</label>
                  <strong>{workflowLabel}</strong>
                </div>
                <div>
                  <label>Layer Plan</label>
                  <strong>
                    {snapshot?.layerPlan
                      ? `${snapshot.layerPlan.totalLayers} layers / ${snapshot.layerPlan.swapCount} swaps`
                      : "Not required"}
                  </strong>
                </div>
              </div>
            </section>

            <section className="preview-panel">
              <MeshPreview
                snapshot={deferredSnapshot}
                activeLayerIndex={selectedLayerIndex}
              />
              {snapshot?.layerPlan ? (
                <div className="layer-preview-toolbar">
                  <div className="layer-preview-copy">
                    <strong>
                      Layer {selectedLayerStep?.index ?? snapshot.layerPlan.totalLayers} of{" "}
                      {snapshot.layerPlan.totalLayers}
                    </strong>
                    <span>
                      {selectedLayerStep?.title ??
                        "Move the slider to inspect the planned color stack."}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={snapshot.layerPlan.totalLayers}
                    step={1}
                    value={selectedLayerIndex ?? snapshot.layerPlan.totalLayers}
                    onChange={(event) => setSelectedLayerIndex(Number(event.target.value))}
                  />
                </div>
              ) : null}
              <div className="status-bar">
                <span>{statusLine}</span>
                <span>{selectedSlicerLabel}</span>
              </div>
            </section>
          </>
        )}

        {view === "library" && (
          <section className="library-grid">
            {filteredTemplates.map((template) => (
              <article key={template.id} className="library-card">
                <div className="library-card-top">
                  <span className="library-category">{template.category}</span>
                  <strong>{template.displayName}</strong>
                  <small>
                    {template.author} · {template.releaseStage} · {template.estimatedMinutes} min
                  </small>
                </div>
                <p>{template.description}</p>
                <div className="tag-row">
                  {template.featured ? <span className="tag">featured</span> : null}
                  {favoriteTemplateIds.has(template.id) ? <span className="tag">pinned</span> : null}
                  {installedTemplateIds.has(template.id) ? <span className="tag">installed</span> : null}
                  {publishedTemplateIds.has(template.id) ? <span className="tag">published</span> : null}
                  {template.tags.map((tag) => (
                    <span key={tag} className="tag">{tag}</span>
                  ))}
                </div>
                <div className="tag-row">
                  {template.supportedWorkflows.map((workflow) => (
                    <span key={workflow} className="tag subtle-tag">
                      {workflow}
                    </span>
                  ))}
                </div>
                <div className="library-actions">
                  <button className="ghost" onClick={() => handleFavoriteTemplate(template.id)}>
                    {favoriteTemplateIds.has(template.id) ? "Unpin" : "Pin"}
                  </button>
                  <button className="ghost" onClick={() => handleInstallTemplate(template)}>
                    {installedTemplateIds.has(template.id) ? "Reinstall" : "Install"}
                  </button>
                  <button className="primary" onClick={() => handleSelectTemplate(template.id)}>
                    Open Template
                  </button>
                </div>
              </article>
            ))}
          </section>
        )}

        {view === "operations" && (
          <section className="operations-grid">
            <div className="panel">
              <div className="panel-header">
                <h2>Job Center</h2>
                <span>{jobHistory.length}</span>
              </div>
              <div className="timeline">
                {jobHistory.length > 0 ? (
                  jobHistory.map((job) => (
                    <div key={job.id} className={`timeline-item ${job.status}`}>
                      <strong>{job.title}</strong>
                      <span>{job.detail}</span>
                      <small>{formatTimestamp(job.timestamp)}</small>
                    </div>
                  ))
                ) : (
                  <p className="empty-note">Exports, test runs, slicer sends, and uploads will appear here.</p>
                )}
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <h2>Recent Projects</h2>
                <span>{recentProjects.length}</span>
              </div>
              <div className="timeline">
                {recentProjects.length > 0 ? (
                  recentProjects.map((entry) => (
                    <button
                      key={entry.id}
                      className="recent-project"
                      onClick={() => void applyProject(entry.project, entry.projectPath, false)}
                    >
                      <strong>{entry.label}</strong>
                      <span>{entry.projectPath ?? "Local draft"}</span>
                      <small>{new Date(entry.updatedAt).toLocaleString()}</small>
                    </button>
                  ))
                ) : (
                  <p className="empty-note">Saved and loaded projects will be tracked here.</p>
                )}
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <h2>Published Templates</h2>
                <span>{marketplaceState.published.length}</span>
              </div>
              <div className="timeline">
                {marketplaceState.published.length > 0 ? (
                  marketplaceState.published.map((entry) => {
                    const template = templates.find((candidate) => candidate.id === entry.templateId);
                    return (
                      <div key={`${entry.templateId}-${entry.publishedAt}`} className="timeline-item success">
                        <strong>{template?.displayName ?? entry.templateId}</strong>
                        <span>{entry.releaseNotes}</span>
                        <small>{new Date(entry.publishedAt).toLocaleString()}</small>
                      </div>
                    );
                  })
                ) : (
                  <p className="empty-note">Published beta packages will be tracked here.</p>
                )}
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <h2>Devices</h2>
                <span>{printers.length + slicers.length}</span>
              </div>
              <div className="device-grid">
                {printers.map((printer) => (
                  <div key={printer.id} className="device-card">
                    <strong>{printer.displayName}</strong>
                    <span>Printer</span>
                    <small>
                      Bed {printer.profile.bedSize.x} x {printer.profile.bedSize.y} mm · {printer.connection}
                    </small>
                  </div>
                ))}
                {slicers.map((slicer) => (
                  <div key={slicer.id} className="device-card">
                    <strong>{slicer.displayName}</strong>
                    <span>Slicer</span>
                    <small>{slicer.vendor} workflow bridge</small>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>

      <aside className="inspector">
        <section className="panel">
          <div className="panel-header">
            <h2>{mode === "consumer" ? "Customizer" : "Author Controls"}</h2>
            <span>Tier {skillTier}</span>
          </div>
          <div className="field-stack">
            {parameterGroups.map(([groupName, parameters]) => (
              <div key={groupName} className="group-block">
                <h3 className="group-title">{groupName}</h3>
                {parameters.map((parameter) => {
                  const value = snapshot?.parameters[parameter.id] ?? parameter.default;

                  return (
                    <label key={parameter.id} className="field">
                      <span>{parameter.label}</span>
                      {parameter.type === "text" && (
                        <input
                          type="text"
                          value={String(value)}
                          onChange={(event) => handleParameterChange(parameter.id, event.target.value)}
                        />
                      )}
                      {parameter.type === "number" && (
                        <input
                          type="number"
                          value={Number(value)}
                          min={parameter.constraints.min}
                          max={parameter.constraints.max}
                          step={parameter.constraints.step}
                          onChange={(event) => handleParameterChange(parameter.id, Number(event.target.value))}
                        />
                      )}
                      {(parameter.type === "enum" || parameter.type === "color") && (
                        <select
                          value={String(value)}
                          onChange={(event) =>
                            handleParameterChange(
                              parameter.id,
                              parameter.type === "color" ? Number(event.target.value) : event.target.value
                            )
                          }
                        >
                          {parameter.type === "enum"
                            ? parameter.constraints.options?.map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))
                            : [0, 1, 2, 3].map((slot) => (
                                <option key={slot} value={slot}>
                                  Slot {slot}
                                </option>
                              ))}
                        </select>
                      )}
                      {parameter.type === "image" && (
                        <>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={(event) => void handleImageParameterChange(parameter.id, event.target.files?.[0] ?? null)}
                          />
                          {isImageValue(value) && value.previewUrl ? (
                            <img className="image-preview" src={value.previewUrl} alt={parameter.label} />
                          ) : (
                            <small>No image selected yet.</small>
                          )}
                        </>
                      )}
                      <small>{parameter.description}</small>
                    </label>
                  );
                })}
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Workflow Guide</h2>
            <span>{snapshot?.workflow.recommendedActions.length ?? 0}</span>
          </div>
          <div className="note-list">
            {snapshot?.workflow.recommendedActions.map((action) => (
              <p key={action}>{action}</p>
            )) ?? <p>Load a template to see guided beta workflow steps.</p>}
          </div>
        </section>

        <section className="panel metrics-grid">
          <div>
            <label>Project</label>
            <strong>{projectPath ? "Saved" : "Unsaved"}</strong>
          </div>
          <div>
            <label>Size</label>
            <strong>
              {snapshot
                ? `${snapshot.measurements.width.toFixed(1)} x ${snapshot.measurements.height.toFixed(
                    1
                  )} x ${snapshot.measurements.depth.toFixed(1)} mm`
                : "Pending"}
            </strong>
          </div>
          <div>
            <label>Print Time</label>
            <strong>{snapshot?.printEstimate.humanReadableTime ?? "Pending"}</strong>
          </div>
          <div>
            <label>Topology</label>
            <strong>
              {snapshot?.measurements.faceCount ?? 0} faces / {snapshot?.measurements.vertexCount ?? 0} verts
            </strong>
          </div>
          <div>
            <label>Scale Cue</label>
            <strong>{snapshot?.printEstimate.humanReadableSize ?? "Pending"}</strong>
          </div>
        </section>

        <section className="panel metrics-grid">
          <div>
            <label>Installed</label>
            <strong>{selectedInstalledRecord ? "Yes" : "No"}</strong>
          </div>
          <div>
            <label>Published</label>
            <strong>{selectedPublishedRecord ? selectedPublishedRecord.visibility : "No"}</strong>
          </div>
          <div>
            <label>Pinned</label>
            <strong>{selectedIsFavorite ? "Yes" : "No"}</strong>
          </div>
          <div>
            <label>Workflow</label>
            <strong>{workflowLabel}</strong>
          </div>
        </section>

        {filamentBreakdown.length > 0 && (
          <section className="panel">
            <div className="panel-header">
              <h2>Filament Usage</h2>
              <span>{filamentBreakdown.length} slots</span>
            </div>
            <div className="histogram">
              {filamentBreakdown.map(([slot, count]) => (
                <div key={slot} className="histogram-row">
                  <span>Slot {slot}</span>
                  <div className="histogram-bar">
                    <div
                      style={{
                        width: `${Math.max(
                          8,
                          (count / Math.max(snapshot?.mesh?.faces.length || 1, 1)) * 100
                        )}%`
                      }}
                    />
                  </div>
                  <strong>{count}</strong>
                </div>
              ))}
            </div>
          </section>
        )}

        {snapshot?.palette.length ? (
          <section className="panel">
            <div className="panel-header">
              <h2>Filament Palette</h2>
              <span>{snapshot.palette.length} mapped</span>
            </div>
            <div className="test-list">
              {snapshot.palette.map((entry) => (
                <div key={`${entry.slot}-${entry.materialId}`} className="test-card">
                  <strong>
                    Slot {entry.slot} <span className="inline-meta">[{entry.role}]</span>
                  </strong>
                  <span>{entry.label}</span>
                  {entry.coveragePercent !== undefined ? (
                    <small>{(entry.coveragePercent * 100).toFixed(1)}% coverage</small>
                  ) : null}
                  {entry.opacity !== undefined ? (
                    <small>opacity {Math.round(entry.opacity * 100)}%</small>
                  ) : null}
                  {entry.recommendedLayers !== undefined ? (
                    <small>{entry.recommendedLayers} planned layer(s)</small>
                  ) : null}
                  {entry.transmissionDistanceMm !== undefined ? (
                    <small>TD {entry.transmissionDistanceMm.toFixed(2)}mm</small>
                  ) : null}
                  {entry.visibleHex ? <small>visible mix {entry.visibleHex}</small> : null}
                  <small>{entry.hex}</small>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {snapshot?.imageAnalysis && (
          <section className="panel">
            <div className="panel-header">
              <h2>Image Diagnostics</h2>
              <span>{snapshot.imageAnalysis.toneCount} tones</span>
            </div>
            <div className="metrics-grid">
              <div>
                <label>Source</label>
                <strong>{snapshot.imageAnalysis.sourceName}</strong>
              </div>
              <div>
                <label>Pixels</label>
                <strong>
                  {snapshot.imageAnalysis.pixelWidth} x {snapshot.imageAnalysis.pixelHeight}
                </strong>
              </div>
              <div>
                <label>Sampling</label>
                <strong>
                  {snapshot.imageAnalysis.sampleColumns} x {snapshot.imageAnalysis.sampleRows}
                </strong>
              </div>
              <div>
                <label>Aspect</label>
                <strong>{snapshot.imageAnalysis.aspectRatio.toFixed(2)}</strong>
              </div>
              <div>
                <label>Match Error</label>
                <strong>{snapshot.imageAnalysis.matchError.toFixed(1)}</strong>
              </div>
            </div>
          </section>
        )}

        {imageWorkflowActive && (
          <section className="panel">
            <div className="panel-header">
              <h2>Image Workflow</h2>
              <span>
                {snapshot?.templateId === "auto-paint-panel"
                  ? "KromaCut-inspired"
                  : snapshot?.templateId === "chromaforge-flat-panel"
                  ? "ChromaForge-style"
                  : "Hueforge-style"}
              </span>
            </div>
            <div className="note-list">
              {snapshot?.templateId === "auto-paint-panel" ? (
                <>
                  <p>1. Upload an image in `Source Image`.</p>
                  <p>2. Set `Base Layers`, `Max Color Layers`, and your filament presets.</p>
                  <p>3. Review the generated layer plan and material order in the preview slider.</p>
                  <p>4. Export a 3MF and keep the print plan open while setting up the slicer.</p>
                </>
              ) : snapshot?.templateId === "chromaforge-flat-panel" ? (
                <>
                  <p>1. Upload an image in `Source Image`.</p>
                  <p>2. Set `Quantized Colors`, `Print Width`, and material overrides.</p>
                  <p>3. Tune `Color N Opacity` to control slicer top-layer guidance.</p>
                  <p>4. Export a 3MF and use the slicer hints for translucent regions.</p>
                </>
              ) : (
                <>
                  <p>1. Upload a high-contrast image in `Source Image`.</p>
                  <p>2. Set `Panel Width`, `Max Colors`, and the four tone slots.</p>
                  <p>3. Increase `Relief Height` for stronger tonal depth.</p>
                  <p>4. Export a 3MF and open it in your slicer for final tuning.</p>
                </>
              )}
            </div>
          </section>
        )}

        {snapshot?.layerPlan && (
          <section className="panel">
            <div className="panel-header">
              <h2>Layer Plan</h2>
              <span>
                {snapshot.layerPlan.totalLayers} layers / {snapshot.layerPlan.swapCount} swaps
              </span>
            </div>
            <div className="layer-plan-panel">
              <input
                type="range"
                min={1}
                max={snapshot.layerPlan.totalLayers}
                step={1}
                value={selectedLayerIndex ?? snapshot.layerPlan.totalLayers}
                onChange={(event) => setSelectedLayerIndex(Number(event.target.value))}
              />
              {selectedLayerStep ? (
                <div className="layer-step-card">
                  <strong>
                    Layer {selectedLayerStep.index} · {selectedLayerStep.title}
                  </strong>
                  <span>{selectedLayerStep.detail}</span>
                  <small>
                    Z {selectedLayerStep.zHeight.toFixed(2)}mm · active slots{" "}
                    {selectedLayerStep.activeSlots.length
                      ? selectedLayerStep.activeSlots.join(", ")
                      : "base only"}
                  </small>
                  <small>predicted mix {selectedLayerStep.compositeHex}</small>
                </div>
              ) : null}
            </div>
          </section>
        )}

        {snapshot?.printInstructions.length ? (
          <section className="panel">
            <div className="panel-header">
              <h2>Print Instructions</h2>
              <span>{snapshot.printInstructions.length}</span>
            </div>
            <div className="note-list">
              {snapshot.printInstructions.map((instruction) => (
                <p key={instruction}>{instruction}</p>
              ))}
            </div>
          </section>
        ) : null}

        <section className="panel">
          <div className="panel-header">
            <h2>Warnings</h2>
            <span>{snapshot?.warnings.length ?? 0}</span>
          </div>
          <div className="note-list">
            {(snapshot?.warnings.length ?? 0) > 0 ? (
              snapshot?.warnings.map((warning) => <p key={warning}>{warning}</p>)
            ) : (
              <p>No active printability warnings.</p>
            )}
          </div>
        </section>

        {mode === "author" && (
          <>
            <section className="panel">
              <div className="panel-header">
                <h2>Graph Editor</h2>
                <span>
                  {snapshot?.graph.nodeCount ?? 0} nodes / {snapshot?.graph.edgeCount ?? 0} edges
                </span>
              </div>
              {snapshot ? <GraphEditor snapshot={snapshot} /> : null}
            </section>

            <section className="panel">
              <div className="panel-header">
                <h2>Validation</h2>
                <span>{validationIssues.length}</span>
              </div>
              <div className="note-list">
                {validationIssues.length > 0 ? (
                  validationIssues.map((issue) => <p key={issue}>{issue}</p>)
                ) : (
                  <p>Run validation to inspect graph and manifest consistency.</p>
                )}
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <h2>Fixture Tests</h2>
                <span>{testResults.length}</span>
              </div>
              <div className="test-list">
                {testResults.length > 0 ? (
                  testResults.map((result) => (
                    <div key={result.id} className={`test-card ${result.passed ? "pass" : "fail"}`}>
                      <strong>{result.label}</strong>
                      <span>{result.passed ? "Pass" : "Fail"}</span>
                      {result.failures.map((failure) => (
                        <small key={failure}>{failure}</small>
                      ))}
                    </div>
                  ))
                ) : (
                  <p className="empty-note">
                    {snapshot?.tests.length
                      ? `Template ships with ${snapshot.tests.length} fixture test${
                          snapshot.tests.length === 1 ? "" : "s"
                        }.`
                      : "No fixture tests are defined for this template yet."}
                  </p>
                )}
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <h2>Connections</h2>
                <span>{snapshot?.graph.edgeCount ?? 0}</span>
              </div>
              <div className="note-list">
                {snapshot?.graph.edges.map((edge) => (
                  <p key={`${edge.source}-${edge.target}-${edge.targetPort}`}>
                    {edge.source}.{edge.sourcePort} → {edge.target}.{edge.targetPort}
                  </p>
                ))}
              </div>
            </section>
          </>
        )}
      </aside>
    </div>
  );
}
