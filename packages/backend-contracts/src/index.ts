import { type TemplateManifest, type TemplatePackage } from "@matterpainter/template-schema";

export interface MarketplaceUser {
  id: string;
  email: string;
  displayName: string;
}

export interface MarketplaceSession {
  user: MarketplaceUser;
  canPublish: boolean;
}

export interface TemplateSummary {
  id: string;
  displayName: string;
  author: string;
  description: string;
  category: string;
  difficulty: TemplateManifest["difficulty"];
  releaseStage: TemplateManifest["releaseStage"];
  featured: boolean;
  tags: string[];
  supportedWorkflows: string[];
  estimatedMinutes: number;
  supportsImageUpload: boolean;
  supportsAuthoring: boolean;
  version: string;
}

export interface TemplateCatalogEntry {
  summary: TemplateSummary;
  template: TemplatePackage;
}

export interface InstalledTemplateRecord {
  templateId: string;
  version: string;
  installedAt: string;
  lastOpenedAt?: string;
}

export interface PublishedTemplateRecord {
  templateId: string;
  version: string;
  publishedAt: string;
  visibility: "private" | "beta";
  releaseNotes: string;
}

export interface LocalMarketplaceState {
  installed: InstalledTemplateRecord[];
  published: PublishedTemplateRecord[];
  favorites: string[];
}

export interface MatterPainterProject {
  version: string;
  templateId: string;
  printerId: string;
  mode: "consumer" | "author";
  skillTier: number;
  slicerId: string;
  parameterValues: Record<string, unknown>;
}

export function createEmptyMarketplaceState(): LocalMarketplaceState {
  return {
    installed: [],
    published: [],
    favorites: []
  };
}

export function installTemplate(
  state: LocalMarketplaceState,
  summary: TemplateSummary
): LocalMarketplaceState {
  const installedAt = new Date().toISOString();
  return {
    ...state,
    installed: [
      {
        templateId: summary.id,
        version: summary.version,
        installedAt,
        lastOpenedAt: installedAt
      },
      ...state.installed.filter((entry) => entry.templateId !== summary.id)
    ]
  };
}

export function markTemplateOpened(
  state: LocalMarketplaceState,
  templateId: string
): LocalMarketplaceState {
  return {
    ...state,
    installed: state.installed.map((entry) =>
      entry.templateId === templateId
        ? { ...entry, lastOpenedAt: new Date().toISOString() }
        : entry
    )
  };
}

export function publishTemplate(
  state: LocalMarketplaceState,
  summary: TemplateSummary,
  releaseNotes: string
): LocalMarketplaceState {
  return {
    ...state,
    published: [
      {
        templateId: summary.id,
        version: summary.version,
        publishedAt: new Date().toISOString(),
        visibility: "beta",
        releaseNotes
      },
      ...state.published.filter((entry) => entry.templateId !== summary.id)
    ]
  };
}

export function toggleFavoriteTemplate(
  state: LocalMarketplaceState,
  templateId: string
): LocalMarketplaceState {
  const favorites = state.favorites.includes(templateId)
    ? state.favorites.filter((id) => id !== templateId)
    : [...state.favorites, templateId];

  return {
    ...state,
    favorites
  };
}

export function createMockMarketplaceSession(): MarketplaceSession {
  return {
    user: {
      id: "local-user",
      email: "maker@example.com",
      displayName: "Local Maker"
    },
    canPublish: true
  };
}

export function summarizeTemplate(template: TemplatePackage): TemplateSummary {
  const supportedWorkflows =
    template.manifest.supportedWorkflows.length > 0
      ? template.manifest.supportedWorkflows
      : deriveWorkflows(template);

  return {
    id: template.manifest.id,
    displayName: template.manifest.displayName,
    author: template.manifest.author,
    description: template.manifest.description,
    category: template.manifest.category,
    difficulty: template.manifest.difficulty,
    releaseStage: template.manifest.releaseStage,
    featured: template.manifest.featured,
    tags: template.manifest.tags,
    supportedWorkflows,
    estimatedMinutes: estimateTemplateMinutes(template),
    supportsImageUpload: template.manifest.parameters.some(
      (parameter) => parameter.type === "image"
    ),
    supportsAuthoring: template.tests.length > 0 || template.graph.nodes.length > 0,
    version: template.manifest.version
  };
}

function deriveWorkflows(template: TemplatePackage): string[] {
  if (template.manifest.parameters.some((parameter) => parameter.type === "image")) {
    return ["image-relief", "export", "slicer-handoff"];
  }

  return ["quick-customize", "export", "slicer-handoff"];
}

function estimateTemplateMinutes(template: TemplatePackage): number {
  if (template.manifest.parameters.some((parameter) => parameter.type === "image")) {
    return 12;
  }

  if (template.manifest.difficulty === "advanced") {
    return 15;
  }

  return template.manifest.difficulty === "intermediate" ? 9 : 5;
}
