import { z } from "zod";

export const skillTierSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3)
]);

export const templateParameterTypeSchema = z.enum([
  "text",
  "number",
  "enum",
  "color",
  "image",
  "boolean"
]);

export const templateParameterSchema = z.object({
  id: z.string().min(1),
  type: templateParameterTypeSchema,
  label: z.string().min(1),
  description: z.string().default(""),
  default: z.any(),
  constraints: z
    .object({
      min: z.number().optional(),
      max: z.number().optional(),
      step: z.number().optional(),
      minLength: z.number().optional(),
      maxLength: z.number().optional(),
      pattern: z.string().optional(),
      options: z
        .array(
          z.object({
            value: z.string(),
            label: z.string(),
            previewImage: z.string().optional()
          })
        )
        .optional()
    })
    .default({}),
  skillTier: skillTierSchema,
  affectsGeometry: z.boolean().default(true),
  group: z.string().default("General"),
  order: z.number().default(0)
});

export const templateConstraintSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  severity: z.enum(["hard", "soft"]),
  strategy: z.enum(["clamp", "warn", "lock"]).default("clamp"),
  expression: z.string().min(1)
});

export const templateZoneMapSchema = z.object({
  nodeId: z.string().min(1),
  label: z.string().min(1),
  defaultSlot: z.number().int().min(0),
  userParam: z.string().min(1)
});

export const templateManifestSchema = z.object({
  id: z.string().min(1),
  version: z.string().min(1),
  displayName: z.string().min(1),
  author: z.string().min(1).default("MatterPainter"),
  category: z.string().min(1),
  description: z.string().min(1),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]),
  releaseStage: z.enum(["prototype", "beta", "stable"]).default("beta"),
  featured: z.boolean().default(false),
  minFilamentSlots: z.number().int().min(1),
  maxFilamentSlots: z.number().int().min(1),
  tags: z.array(z.string()).default([]),
  supportedWorkflows: z.array(z.string()).default([]),
  parameters: z.array(templateParameterSchema),
  constraints: z.array(templateConstraintSchema).default([]),
  filamentZones: z.array(templateZoneMapSchema).default([])
});

export const graphBindingSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("literal"),
    value: z.any()
  }),
  z.object({
    type: z.literal("expression"),
    expr: z.string()
  }),
  z.object({
    type: z.literal("connection"),
    source: z.string(),
    port: z.string().default("output")
  })
]);

export const templateGraphNodeSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  label: z.string().default(""),
  skillTier: z.number().default(0),
  zoneId: z.string().default(""),
  bindings: z.record(graphBindingSchema).default({})
});

export const templateGraphEdgeSchema = z.object({
  source: z.string().min(1),
  sourcePort: z.string().min(1),
  target: z.string().min(1),
  targetPort: z.string().min(1)
});

export const templateGraphSchema = z.object({
  version: z.string().min(1),
  nodes: z.array(templateGraphNodeSchema),
  edges: z.array(templateGraphEdgeSchema)
});

export const templateTestAssertionSchema = z.object({
  nodeId: z.string().min(1),
  port: z.string().default("output"),
  equals: z.any().optional(),
  min: z.number().optional(),
  max: z.number().optional()
});

export const templateTestCaseSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  parameters: z.record(z.any()).default({}),
  assertions: z.array(templateTestAssertionSchema).default([])
});

export const templatePackageSchema = z.object({
  manifest: templateManifestSchema,
  graph: templateGraphSchema,
  previews: z.array(z.string()).default([]),
  assets: z.record(z.string()).default({}),
  tests: z.array(templateTestCaseSchema).default([])
});

export type TemplateParameterSchema = z.infer<typeof templateParameterSchema>;
export type TemplateConstraint = z.infer<typeof templateConstraintSchema>;
export type TemplateZoneMap = z.infer<typeof templateZoneMapSchema>;
export type TemplateManifest = z.infer<typeof templateManifestSchema>;
export type GraphBinding = z.infer<typeof graphBindingSchema>;
export type TemplateGraphNode = z.infer<typeof templateGraphNodeSchema>;
export type TemplateGraphEdge = z.infer<typeof templateGraphEdgeSchema>;
export type TemplateGraph = z.infer<typeof templateGraphSchema>;
export type TemplateTestAssertion = z.infer<typeof templateTestAssertionSchema>;
export type TemplateTestCase = z.infer<typeof templateTestCaseSchema>;
export type TemplatePackage = z.infer<typeof templatePackageSchema>;

export function parseTemplatePackage(input: unknown): TemplatePackage {
  return templatePackageSchema.parse(input);
}

export function parseTemplateGraph(input: unknown): TemplateGraph {
  return templateGraphSchema.parse(input);
}
