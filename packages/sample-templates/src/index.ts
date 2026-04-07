import {
  DAGGraph,
  bambuA1MiniProfile,
  getFilamentPresetOptions,
  type PrinterProfile
} from "@matterpainter/engine-core";
import {
  type TemplatePackage,
  type TemplateParameterSchema
} from "@matterpainter/template-schema";

function parameterSchema(): TemplateParameterSchema[] {
  return [
    {
      id: "main_text",
      type: "text",
      label: "Your Text",
      description: "Main label text rendered onto the plate.",
      default: "ABEN",
      constraints: { minLength: 1, maxLength: 24 },
      skillTier: 0,
      affectsGeometry: true,
      group: "Content",
      order: 0
    },
    {
      id: "font_style",
      type: "enum",
      label: "Font Style",
      description: "Preset font style for the nameplate.",
      default: "modern",
      constraints: {
        options: [
          { value: "modern", label: "Modern" },
          { value: "bold", label: "Bold" }
        ]
      },
      skillTier: 0,
      affectsGeometry: false,
      group: "Appearance",
      order: 1
    },
    {
      id: "base_color",
      type: "color",
      label: "Background Color",
      description: "Filament slot used for the base plate.",
      default: 0,
      constraints: { min: 0, max: 3, step: 1 },
      skillTier: 0,
      affectsGeometry: false,
      group: "Appearance",
      order: 2
    },
    {
      id: "text_color",
      type: "color",
      label: "Text Color",
      description: "Filament slot used for the raised text.",
      default: 1,
      constraints: { min: 0, max: 3, step: 1 },
      skillTier: 0,
      affectsGeometry: false,
      group: "Appearance",
      order: 3
    },
    {
      id: "plate_height",
      type: "number",
      label: "Plate Height",
      description: "Overall height of the plate in millimeters.",
      default: 25,
      constraints: { min: 15, max: 60, step: 1 },
      skillTier: 1,
      affectsGeometry: true,
      group: "Dimensions",
      order: 4
    },
    {
      id: "font_size",
      type: "number",
      label: "Font Size",
      description: "Text height in millimeters.",
      default: 10,
      constraints: { min: 6, max: 24, step: 1 },
      skillTier: 1,
      affectsGeometry: true,
      group: "Dimensions",
      order: 5
    },
    {
      id: "base_thickness",
      type: "number",
      label: "Base Thickness",
      description: "Extrusion depth of the base plate.",
      default: 3,
      constraints: { min: 1.2, max: 8, step: 0.2 },
      skillTier: 2,
      affectsGeometry: true,
      group: "Manufacturing",
      order: 6
    },
    {
      id: "text_depth",
      type: "number",
      label: "Text Depth",
      description: "Raised text depth above the base plate.",
      default: 1.5,
      constraints: { min: 0.6, max: 4, step: 0.1 },
      skillTier: 2,
      affectsGeometry: true,
      group: "Manufacturing",
      order: 7
    },
    {
      id: "padding",
      type: "number",
      label: "Padding",
      description: "Horizontal padding around the text.",
      default: 8,
      constraints: { min: 2, max: 20, step: 1 },
      skillTier: 2,
      affectsGeometry: true,
      group: "Dimensions",
      order: 8
    }
  ];
}

export function buildClassicNameplateGraph(
  graph: DAGGraph,
  defaults: Record<string, string | number> = {}
): void {
  const textParam = graph.addNode("main_text", "TextParameter");
  textParam.bindLiteral("value", defaults.main_text ?? "ABEN");
  textParam.label = "Your Text";
  textParam.skillTier = 0;

  const fontParam = graph.addNode("font_style", "EnumParameter");
  fontParam.bindLiteral("value", defaults.font_style ?? "modern");
  fontParam.label = "Font Style";
  fontParam.skillTier = 0;

  const baseColorParam = graph.addNode("base_color", "ColorParameter");
  baseColorParam.bindLiteral("value", defaults.base_color ?? 0);
  baseColorParam.label = "Background Color";
  baseColorParam.skillTier = 0;

  const textColorParam = graph.addNode("text_color", "ColorParameter");
  textColorParam.bindLiteral("value", defaults.text_color ?? 1);
  textColorParam.label = "Text Color";
  textColorParam.skillTier = 0;

  const baseThickness = graph.addNode("base_thickness", "NumberParameter");
  baseThickness.bindLiteral("value", defaults.base_thickness ?? 3);
  baseThickness.label = "Base Thickness";
  baseThickness.skillTier = 2;

  const textDepth = graph.addNode("text_depth", "NumberParameter");
  textDepth.bindLiteral("value", defaults.text_depth ?? 1.5);
  textDepth.label = "Text Depth";
  textDepth.skillTier = 2;

  const plateHeight = graph.addNode("plate_height", "NumberParameter");
  plateHeight.bindLiteral("value", defaults.plate_height ?? 25);
  plateHeight.label = "Plate Height";
  plateHeight.skillTier = 1;

  const padding = graph.addNode("padding", "NumberParameter");
  padding.bindLiteral("value", defaults.padding ?? 8);
  padding.label = "Padding";
  padding.skillTier = 2;

  const fontSize = graph.addNode("font_size", "NumberParameter");
  fontSize.bindLiteral("value", defaults.font_size ?? 10);
  fontSize.label = "Font Size";
  fontSize.skillTier = 1;

  const textMeasure = graph.addNode("text_measure", "MeasureTextNode");
  graph.connect("main_text", "output", "text_measure", "text");
  graph.connect("font_size", "output", "text_measure", "fontSize");

  const plateWidthClamp = graph.addNode("plate_width_clamp", "ConstraintClamp");
  plateWidthClamp.bindExpression("value", "node.text_measure.width + node.padding.output * 2");
  plateWidthClamp.bindLiteral("min", 30);
  plateWidthClamp.bindExpression("max", "printer.bed_x - 20");

  const baseShape = graph.addNode("base_shape", "RoundedRectangle");
  baseShape.bindExpression("width", "node.plate_width_clamp.output");
  baseShape.bindExpression("height", "node.plate_height.output");
  baseShape.bindExpression("cornerRadius", "node.base_thickness.output * 0.5");

  const baseExtrude = graph.addNode("base_extrude", "Extrude");
  baseExtrude.zoneId = "base";
  graph.connect("base_shape", "output", "base_extrude", "profile");
  baseExtrude.bindExpression("depth", "node.base_thickness.output");
  baseExtrude.bindLiteral("zoneId", "base");

  const textPaths = graph.addNode("text_paths", "TextToPath");
  graph.connect("main_text", "output", "text_paths", "text");
  graph.connect("font_size", "output", "text_paths", "fontSize");

  const textExtrude = graph.addNode("text_extrude", "Extrude");
  textExtrude.zoneId = "text";
  graph.connect("text_paths", "output", "text_extrude", "profile");
  textExtrude.bindExpression("depth", "node.text_depth.output");
  textExtrude.bindLiteral("zoneId", "text");

  const textPosition = graph.addNode("text_position", "Transform");
  graph.connect("text_extrude", "output", "text_position", "geometry");
  textPosition.bindExpression("translateX", "-(node.text_paths.width / 2)");
  textPosition.bindExpression("translateY", "-(node.text_paths.height / 2)");
  textPosition.bindExpression("translateZ", "node.base_thickness.output");

  const finalUnion = graph.addNode("final_union", "BooleanUnion");
  graph.connect("base_extrude", "output", "final_union", "a");
  graph.connect("text_position", "output", "final_union", "b");

  const filamentAssign = graph.addNode("filament_assign", "FilamentAssign");
  graph.connect("final_union", "output", "filament_assign", "geometry");
  filamentAssign.bindLiteral("zones", { base: 0, text: 1 } as never);

  const measure = graph.addNode("measure", "MeasureNode");
  graph.connect("filament_assign", "output", "measure", "geometry");

  const estimate = graph.addNode("print_estimate", "PrintEstimate");
  graph.connect("filament_assign", "output", "print_estimate", "geometry");
  graph.connect("filament_assign", "zoneCount", "print_estimate", "zoneCount");
}

export function createClassicNameplatePackage(
  printerProfile: PrinterProfile = bambuA1MiniProfile
): TemplatePackage {
  const graph = new DAGGraph(printerProfile);
  buildClassicNameplateGraph(graph);

  return {
    manifest: {
      id: "classic-nameplate",
      version: "1.0.0",
      displayName: "Classic Nameplate",
      author: "MatterPainter",
      category: "Nameplates",
      description: "A starter multi-color nameplate template for the desktop app.",
      difficulty: "beginner",
      releaseStage: "beta",
      featured: true,
      minFilamentSlots: 2,
      maxFilamentSlots: 4,
      tags: ["nameplate", "starter", "multicolor"],
      supportedWorkflows: ["quick-customize", "export", "slicer-handoff"],
      parameters: parameterSchema(),
      constraints: [
        {
          id: "plate-width-fit",
          label: "Fit nameplate within the printer bed",
          severity: "hard",
          strategy: "clamp",
          expression: "node.plate_width_clamp.output <= printer.bed_x - 20"
        }
      ],
      filamentZones: [
        { nodeId: "base_extrude", label: "Base", defaultSlot: 0, userParam: "base_color" },
        { nodeId: "text_extrude", label: "Text", defaultSlot: 1, userParam: "text_color" }
      ]
    },
    graph: graph.serialize() as TemplatePackage["graph"],
    previews: [],
    assets: {},
    tests: [
      {
        id: "default-preview",
        label: "Default settings produce a valid mesh",
        parameters: {},
        assertions: [
          { nodeId: "measure", port: "faceCount", min: 1 },
          { nodeId: "plate_width_clamp", port: "output", min: 30 }
        ]
      },
      {
        id: "long-text-clamps",
        label: "Long text is clamped to the bed width",
        parameters: { main_text: "BARTHOLOMEW CHRISTOPHER THE THIRD" },
        assertions: [{ nodeId: "plate_width_clamp", port: "wasClamped", equals: true }]
      }
    ]
  };
}

export const classicNameplatePackage = createClassicNameplatePackage();

export function buildHueforgePanelGraph(
  graph: DAGGraph,
  defaults: Record<string, string | number> = {}
): void {
  const imageParam = graph.addNode("source_image", "ImageParameter");
  imageParam.bindLiteral("value", null);
  imageParam.label = "Source Image";
  imageParam.skillTier = 0;

  const panelWidth = graph.addNode("panel_width", "NumberParameter");
  panelWidth.bindLiteral("value", defaults.panel_width ?? 90);
  panelWidth.label = "Panel Width";
  panelWidth.skillTier = 0;

  const baseThickness = graph.addNode("base_thickness", "NumberParameter");
  baseThickness.bindLiteral("value", defaults.base_thickness ?? 1.6);
  baseThickness.label = "Base Thickness";
  baseThickness.skillTier = 1;

  const reliefHeight = graph.addNode("relief_height", "NumberParameter");
  reliefHeight.bindLiteral("value", defaults.relief_height ?? 1.2);
  reliefHeight.label = "Relief Height";
  reliefHeight.skillTier = 1;

  const resolution = graph.addNode("resolution", "NumberParameter");
  resolution.bindLiteral("value", defaults.resolution ?? 36);
  resolution.label = "Resolution";
  resolution.skillTier = 2;

  const maxColors = graph.addNode("max_colors", "NumberParameter");
  maxColors.bindLiteral("value", defaults.max_colors ?? 4);
  maxColors.label = "Max Colors";
  maxColors.skillTier = 1;

  const darkSlot = graph.addNode("dark_slot", "ColorParameter");
  darkSlot.bindLiteral("value", defaults.dark_slot ?? 0);
  darkSlot.label = "Dark Tone Slot";
  darkSlot.skillTier = 0;

  const darkMaterial = graph.addNode("dark_material", "EnumParameter");
  darkMaterial.bindLiteral("value", defaults.dark_material ?? "charcoal");
  darkMaterial.label = "Dark Material";
  darkMaterial.skillTier = 1;

  const midDarkSlot = graph.addNode("mid_dark_slot", "ColorParameter");
  midDarkSlot.bindLiteral("value", defaults.mid_dark_slot ?? 1);
  midDarkSlot.label = "Mid-Dark Tone Slot";
  midDarkSlot.skillTier = 0;

  const midDarkMaterial = graph.addNode("mid_dark_material", "EnumParameter");
  midDarkMaterial.bindLiteral("value", defaults.mid_dark_material ?? "stone");
  midDarkMaterial.label = "Mid-Dark Material";
  midDarkMaterial.skillTier = 1;

  const midLightSlot = graph.addNode("mid_light_slot", "ColorParameter");
  midLightSlot.bindLiteral("value", defaults.mid_light_slot ?? 2);
  midLightSlot.label = "Mid-Light Tone Slot";
  midLightSlot.skillTier = 0;

  const midLightMaterial = graph.addNode("mid_light_material", "EnumParameter");
  midLightMaterial.bindLiteral("value", defaults.mid_light_material ?? "sand");
  midLightMaterial.label = "Mid-Light Material";
  midLightMaterial.skillTier = 1;

  const lightSlot = graph.addNode("light_slot", "ColorParameter");
  lightSlot.bindLiteral("value", defaults.light_slot ?? 3);
  lightSlot.label = "Light Tone Slot";
  lightSlot.skillTier = 0;

  const lightMaterial = graph.addNode("light_material", "EnumParameter");
  lightMaterial.bindLiteral("value", defaults.light_material ?? "ivory");
  lightMaterial.label = "Light Material";
  lightMaterial.skillTier = 1;

  const imagePanel = graph.addNode("image_panel", "ImageToFilamentPanel");
  graph.connect("source_image", "output", "image_panel", "image");
  graph.connect("panel_width", "output", "image_panel", "targetWidth");
  graph.connect("base_thickness", "output", "image_panel", "baseThickness");
  graph.connect("relief_height", "output", "image_panel", "reliefHeight");
  graph.connect("resolution", "output", "image_panel", "resolution");
  graph.connect("max_colors", "output", "image_panel", "maxColors");
  graph.connect("dark_slot", "output", "image_panel", "darkSlot");
  graph.connect("mid_dark_slot", "output", "image_panel", "midDarkSlot");
  graph.connect("mid_light_slot", "output", "image_panel", "midLightSlot");
  graph.connect("light_slot", "output", "image_panel", "lightSlot");
  graph.connect("dark_material", "output", "image_panel", "darkMaterial");
  graph.connect("mid_dark_material", "output", "image_panel", "midDarkMaterial");
  graph.connect("mid_light_material", "output", "image_panel", "midLightMaterial");
  graph.connect("light_material", "output", "image_panel", "lightMaterial");

  const measure = graph.addNode("measure", "MeasureNode");
  graph.connect("image_panel", "output", "measure", "geometry");

  const estimate = graph.addNode("print_estimate", "PrintEstimate");
  graph.connect("image_panel", "output", "print_estimate", "geometry");
}

export function createHueforgePanelPackage(
  printerProfile: PrinterProfile = bambuA1MiniProfile
): TemplatePackage {
  const graph = new DAGGraph(printerProfile);
  buildHueforgePanelGraph(graph);

  return {
    manifest: {
      id: "filament-photo-panel",
      version: "1.0.0",
      displayName: "Filament Photo Panel",
      author: "MatterPainter Labs",
      category: "Image Studio",
      description: "Upload an image and convert it into a multicolor filament relief panel.",
      difficulty: "intermediate",
      releaseStage: "beta",
      featured: true,
      minFilamentSlots: 2,
      maxFilamentSlots: 4,
      tags: ["image", "photo", "hueforge-style", "relief"],
      supportedWorkflows: [
        "image-relief",
        "palette-tuning",
        "export",
        "slicer-handoff"
      ],
      parameters: [
        {
          id: "source_image",
          type: "image",
          label: "Source Image",
          description: "Upload a PNG or JPG to convert into a filament relief print.",
          default: null,
          constraints: {},
          skillTier: 0,
          affectsGeometry: true,
          group: "Image",
          order: 0
        },
        {
          id: "panel_width",
          type: "number",
          label: "Panel Width",
          description: "Physical width of the generated panel in millimeters.",
          default: 90,
          constraints: { min: 30, max: 180, step: 1 },
          skillTier: 0,
          affectsGeometry: true,
          group: "Dimensions",
          order: 1
        },
        {
          id: "dark_slot",
          type: "color",
          label: "Dark Tone Slot",
          description: "Filament slot used for the darkest quantized tones.",
          default: 0,
          constraints: { min: 0, max: 3, step: 1 },
          skillTier: 0,
          affectsGeometry: false,
          group: "Palette",
          order: 2
        },
        {
          id: "dark_material",
          type: "enum",
          label: "Dark Material",
          description: "Filament preset used when matching dark image tones.",
          default: "charcoal",
          constraints: {
            options: getFilamentPresetOptions()
          },
          skillTier: 1,
          affectsGeometry: false,
          group: "Palette",
          order: 3
        },
        {
          id: "mid_dark_slot",
          type: "color",
          label: "Mid-Dark Slot",
          description: "Filament slot used for the mid-dark tones.",
          default: 1,
          constraints: { min: 0, max: 3, step: 1 },
          skillTier: 0,
          affectsGeometry: false,
          group: "Palette",
          order: 4
        },
        {
          id: "mid_dark_material",
          type: "enum",
          label: "Mid-Dark Material",
          description: "Filament preset used when matching mid-dark tones.",
          default: "stone",
          constraints: {
            options: getFilamentPresetOptions()
          },
          skillTier: 1,
          affectsGeometry: false,
          group: "Palette",
          order: 5
        },
        {
          id: "mid_light_slot",
          type: "color",
          label: "Mid-Light Slot",
          description: "Filament slot used for the mid-light tones.",
          default: 2,
          constraints: { min: 0, max: 3, step: 1 },
          skillTier: 0,
          affectsGeometry: false,
          group: "Palette",
          order: 6
        },
        {
          id: "mid_light_material",
          type: "enum",
          label: "Mid-Light Material",
          description: "Filament preset used when matching mid-light tones.",
          default: "sand",
          constraints: {
            options: getFilamentPresetOptions()
          },
          skillTier: 1,
          affectsGeometry: false,
          group: "Palette",
          order: 7
        },
        {
          id: "light_slot",
          type: "color",
          label: "Light Tone Slot",
          description: "Filament slot used for the brightest tones.",
          default: 3,
          constraints: { min: 0, max: 3, step: 1 },
          skillTier: 0,
          affectsGeometry: false,
          group: "Palette",
          order: 8
        },
        {
          id: "light_material",
          type: "enum",
          label: "Light Material",
          description: "Filament preset used when matching the brightest tones.",
          default: "ivory",
          constraints: {
            options: getFilamentPresetOptions()
          },
          skillTier: 1,
          affectsGeometry: false,
          group: "Palette",
          order: 9
        },
        {
          id: "base_thickness",
          type: "number",
          label: "Base Thickness",
          description: "Thickness of the backing plate under the image.",
          default: 1.6,
          constraints: { min: 0.8, max: 4, step: 0.1 },
          skillTier: 1,
          affectsGeometry: true,
          group: "Manufacturing",
          order: 10
        },
        {
          id: "relief_height",
          type: "number",
          label: "Relief Height",
          description: "Additional surface relief based on image luminance.",
          default: 1.2,
          constraints: { min: 0, max: 4, step: 0.1 },
          skillTier: 1,
          affectsGeometry: true,
          group: "Manufacturing",
          order: 11
        },
        {
          id: "max_colors",
          type: "number",
          label: "Max Colors",
          description: "How many luminance bands to quantize into printer slots.",
          default: 4,
          constraints: { min: 2, max: 4, step: 1 },
          skillTier: 1,
          affectsGeometry: true,
          group: "Palette",
          order: 12
        },
        {
          id: "resolution",
          type: "number",
          label: "Resolution",
          description: "Sampling resolution of the uploaded image for preview/export mesh.",
          default: 36,
          constraints: { min: 8, max: 64, step: 1 },
          skillTier: 2,
          affectsGeometry: true,
          group: "Image",
          order: 13
        }
      ],
      constraints: [],
      filamentZones: []
    },
    graph: graph.serialize() as TemplatePackage["graph"],
    previews: [],
    assets: {},
    tests: []
  };
}

export function buildChromaForgePanelGraph(
  graph: DAGGraph,
  defaults: Record<string, string | number> = {}
): void {
  const imageParam = graph.addNode("source_image", "ImageParameter");
  imageParam.bindLiteral("value", null);
  imageParam.label = "Source Image";
  imageParam.skillTier = 0;

  const printWidth = graph.addNode("print_width", "NumberParameter");
  printWidth.bindLiteral("value", defaults.print_width ?? 100);
  printWidth.label = "Print Width";
  printWidth.skillTier = 0;

  const baseHeight = graph.addNode("base_height", "NumberParameter");
  baseHeight.bindLiteral("value", defaults.base_height ?? 1.6);
  baseHeight.label = "Base Height";
  baseHeight.skillTier = 1;

  const colorLayerHeight = graph.addNode("color_layer_height", "NumberParameter");
  colorLayerHeight.bindLiteral("value", defaults.color_layer_height ?? 0.8);
  colorLayerHeight.label = "Color Layer Height";
  colorLayerHeight.skillTier = 1;

  const layerHeight = graph.addNode("layer_height", "NumberParameter");
  layerHeight.bindLiteral("value", defaults.layer_height ?? 0.2);
  layerHeight.label = "Layer Height";
  layerHeight.skillTier = 2;

  const maxTopLayers = graph.addNode("max_top_layers", "NumberParameter");
  maxTopLayers.bindLiteral("value", defaults.max_top_layers ?? 4);
  maxTopLayers.label = "Max Top Layers";
  maxTopLayers.skillTier = 2;

  const numColors = graph.addNode("num_colors", "NumberParameter");
  numColors.bindLiteral("value", defaults.num_colors ?? 4);
  numColors.label = "Quantized Colors";
  numColors.skillTier = 0;

  for (let index = 0; index < 4; index++) {
    const material = graph.addNode(`color_${index}_material`, "EnumParameter");
    material.bindLiteral(
      "value",
      defaults[`color_${index}_material`] ??
        ["ivory", "charcoal", "ember", "sky"][index] ??
        "ivory"
    );
    material.label = `Color ${index} Material`;
    material.skillTier = 1;

    const opacity = graph.addNode(`opacity_${index}`, "NumberParameter");
    opacity.bindLiteral("value", defaults[`opacity_${index}`] ?? 1);
    opacity.label = `Color ${index} Opacity`;
    opacity.skillTier = 1;
  }

  const imagePanel = graph.addNode("image_panel", "ImageToChromaForgePanel");
  graph.connect("source_image", "output", "image_panel", "image");
  graph.connect("print_width", "output", "image_panel", "printWidth");
  graph.connect("base_height", "output", "image_panel", "baseHeight");
  graph.connect("color_layer_height", "output", "image_panel", "colorLayerHeight");
  graph.connect("num_colors", "output", "image_panel", "numColors");

  const filamentAssign = graph.addNode("filament_assign", "FilamentAssign");
  graph.connect("image_panel", "output", "filament_assign", "geometry");

  const measure = graph.addNode("measure", "MeasureNode");
  graph.connect("filament_assign", "output", "measure", "geometry");

  const estimate = graph.addNode("print_estimate", "PrintEstimate");
  graph.connect("filament_assign", "output", "print_estimate", "geometry");
  estimate.bindExpression("zoneCount", "node.image_panel.toneCount");
}

export function createChromaForgePanelPackage(
  printerProfile: PrinterProfile = bambuA1MiniProfile
): TemplatePackage {
  const graph = new DAGGraph(printerProfile);
  buildChromaForgePanelGraph(graph);

  return {
    manifest: {
      id: "chromaforge-flat-panel",
      version: "1.0.0",
      displayName: "ChromaForge Flat Panel",
      author: "MatterPainter Labs",
      category: "Image Studio",
      description: "Quantize an image into flat multicolor print layers with filament overrides and translucency tuning.",
      difficulty: "intermediate",
      releaseStage: "beta",
      featured: true,
      minFilamentSlots: 2,
      maxFilamentSlots: 4,
      tags: ["chromaforge", "image", "flat-panel", "quantized", "translucent"],
      supportedWorkflows: [
        "quantized-flat-panel",
        "palette-tuning",
        "translucency-tuning",
        "export",
        "slicer-handoff"
      ],
      parameters: [
        {
          id: "source_image",
          type: "image",
          label: "Source Image",
          description: "Upload a PNG or JPG to quantize into a flat color print.",
          default: null,
          constraints: {},
          skillTier: 0,
          affectsGeometry: true,
          group: "Image",
          order: 0
        },
        {
          id: "print_width",
          type: "number",
          label: "Print Width",
          description: "Physical width of the generated print in millimeters.",
          default: 100,
          constraints: { min: 30, max: 220, step: 1 },
          skillTier: 0,
          affectsGeometry: true,
          group: "Print",
          order: 1
        },
        {
          id: "num_colors",
          type: "number",
          label: "Quantized Colors",
          description: "How many quantized filament colors to use in the panel.",
          default: 4,
          constraints: { min: 2, max: 4, step: 1 },
          skillTier: 0,
          affectsGeometry: true,
          group: "Palette",
          order: 2
        },
        {
          id: "base_height",
          type: "number",
          label: "Base Height",
          description: "Thickness of the opaque base layer below the color surface.",
          default: 1.6,
          constraints: { min: 0.4, max: 4, step: 0.1 },
          skillTier: 1,
          affectsGeometry: true,
          group: "Print",
          order: 3
        },
        {
          id: "color_layer_height",
          type: "number",
          label: "Color Layer Height",
          description: "Height of the color layer above the base.",
          default: 0.8,
          constraints: { min: 0.2, max: 2, step: 0.1 },
          skillTier: 1,
          affectsGeometry: true,
          group: "Print",
          order: 4
        },
        {
          id: "color_0_material",
          type: "enum",
          label: "Color 0 Material",
          description: "Filament preset for the darkest or first quantized color.",
          default: "charcoal",
          constraints: { options: getFilamentPresetOptions() },
          skillTier: 1,
          affectsGeometry: false,
          group: "Palette",
          order: 5
        },
        {
          id: "color_1_material",
          type: "enum",
          label: "Color 1 Material",
          description: "Filament preset for the second quantized color.",
          default: "stone",
          constraints: { options: getFilamentPresetOptions() },
          skillTier: 1,
          affectsGeometry: false,
          group: "Palette",
          order: 6
        },
        {
          id: "color_2_material",
          type: "enum",
          label: "Color 2 Material",
          description: "Filament preset for the third quantized color.",
          default: "sand",
          constraints: { options: getFilamentPresetOptions() },
          skillTier: 1,
          affectsGeometry: false,
          group: "Palette",
          order: 7
        },
        {
          id: "color_3_material",
          type: "enum",
          label: "Color 3 Material",
          description: "Filament preset for the fourth quantized color.",
          default: "ivory",
          constraints: { options: getFilamentPresetOptions() },
          skillTier: 1,
          affectsGeometry: false,
          group: "Palette",
          order: 8
        },
        {
          id: "opacity_0",
          type: "number",
          label: "Color 0 Opacity",
          description: "Translucency control for color 0. Lower values suggest fewer top layers.",
          default: 1,
          constraints: { min: 0.1, max: 1, step: 0.05 },
          skillTier: 1,
          affectsGeometry: false,
          group: "Translucency",
          order: 9
        },
        {
          id: "opacity_1",
          type: "number",
          label: "Color 1 Opacity",
          description: "Translucency control for color 1. Lower values suggest fewer top layers.",
          default: 1,
          constraints: { min: 0.1, max: 1, step: 0.05 },
          skillTier: 1,
          affectsGeometry: false,
          group: "Translucency",
          order: 10
        },
        {
          id: "opacity_2",
          type: "number",
          label: "Color 2 Opacity",
          description: "Translucency control for color 2. Lower values suggest fewer top layers.",
          default: 1,
          constraints: { min: 0.1, max: 1, step: 0.05 },
          skillTier: 1,
          affectsGeometry: false,
          group: "Translucency",
          order: 11
        },
        {
          id: "opacity_3",
          type: "number",
          label: "Color 3 Opacity",
          description: "Translucency control for color 3. Lower values suggest fewer top layers.",
          default: 1,
          constraints: { min: 0.1, max: 1, step: 0.05 },
          skillTier: 1,
          affectsGeometry: false,
          group: "Translucency",
          order: 12
        },
        {
          id: "layer_height",
          type: "number",
          label: "Layer Height",
          description: "Slicer layer height used when interpreting translucency guidance.",
          default: 0.2,
          constraints: { min: 0.08, max: 0.32, step: 0.02 },
          skillTier: 2,
          affectsGeometry: false,
          group: "Slicer",
          order: 13
        },
        {
          id: "max_top_layers",
          type: "number",
          label: "Max Top Layers",
          description: "Maximum top solid layers used to estimate translucency hints.",
          default: 4,
          constraints: { min: 1, max: 8, step: 1 },
          skillTier: 2,
          affectsGeometry: false,
          group: "Slicer",
          order: 14
        }
      ],
      constraints: [],
      filamentZones: []
    },
    graph: graph.serialize() as TemplatePackage["graph"],
    previews: [],
    assets: {},
    tests: [
      {
        id: "default-flat-panel",
        label: "Default settings stay loadable before image upload",
        parameters: {},
        assertions: [{ nodeId: "image_panel", port: "toneCount", min: 0 }]
      }
    ]
  };
}

export function buildAutoPaintPanelGraph(
  graph: DAGGraph,
  defaults: Record<string, string | number> = {}
): void {
  const imageParam = graph.addNode("source_image", "ImageParameter");
  imageParam.bindLiteral("value", null);
  imageParam.label = "Source Image";
  imageParam.skillTier = 0;

  const printWidth = graph.addNode("print_width", "NumberParameter");
  printWidth.bindLiteral("value", defaults.print_width ?? 120);
  printWidth.label = "Print Width";
  printWidth.skillTier = 0;

  const layerHeight = graph.addNode("layer_height", "NumberParameter");
  layerHeight.bindLiteral("value", defaults.layer_height ?? 0.2);
  layerHeight.label = "Layer Height";
  layerHeight.skillTier = 1;

  const baseLayers = graph.addNode("base_layers", "NumberParameter");
  baseLayers.bindLiteral("value", defaults.base_layers ?? 4);
  baseLayers.label = "Base Layers";
  baseLayers.skillTier = 1;

  const maxColorLayers = graph.addNode("max_color_layers", "NumberParameter");
  maxColorLayers.bindLiteral("value", defaults.max_color_layers ?? 5);
  maxColorLayers.label = "Max Color Layers";
  maxColorLayers.skillTier = 1;

  const numColors = graph.addNode("num_colors", "NumberParameter");
  numColors.bindLiteral("value", defaults.num_colors ?? 4);
  numColors.label = "Quantized Colors";
  numColors.skillTier = 0;

  const detailBoost = graph.addNode("detail_boost", "NumberParameter");
  detailBoost.bindLiteral("value", defaults.detail_boost ?? 0.65);
  detailBoost.label = "Detail Weight";
  detailBoost.skillTier = 2;

  const optimizerFocus = graph.addNode("optimizer_focus", "EnumParameter");
  optimizerFocus.bindLiteral("value", defaults.optimizer_focus ?? "balanced");
  optimizerFocus.label = "Optimizer Focus";
  optimizerFocus.skillTier = 2;

  for (let index = 0; index < 4; index++) {
    const material = graph.addNode(`color_${index}_material`, "EnumParameter");
    material.bindLiteral(
      "value",
      defaults[`color_${index}_material`] ??
        ["charcoal", "stone", "ember", "ivory"][index] ??
        "ivory"
    );
    material.label = `Color ${index} Material`;
    material.skillTier = 1;
  }

  const imagePanel = graph.addNode("image_panel", "ImageToChromaForgePanel");
  graph.connect("source_image", "output", "image_panel", "image");
  graph.connect("print_width", "output", "image_panel", "printWidth");
  imagePanel.bindExpression("baseHeight", "node.base_layers.output * node.layer_height.output");
  imagePanel.bindExpression(
    "colorLayerHeight",
    "node.max_color_layers.output * node.layer_height.output"
  );
  graph.connect("num_colors", "output", "image_panel", "numColors");

  const filamentAssign = graph.addNode("filament_assign", "FilamentAssign");
  graph.connect("image_panel", "output", "filament_assign", "geometry");

  const measure = graph.addNode("measure", "MeasureNode");
  graph.connect("filament_assign", "output", "measure", "geometry");

  const estimate = graph.addNode("print_estimate", "PrintEstimate");
  graph.connect("filament_assign", "output", "print_estimate", "geometry");
  estimate.bindExpression("zoneCount", "node.image_panel.toneCount");
}

export function createAutoPaintPanelPackage(
  printerProfile: PrinterProfile = bambuA1MiniProfile
): TemplatePackage {
  const graph = new DAGGraph(printerProfile);
  buildAutoPaintPanelGraph(graph);

  return {
    manifest: {
      id: "auto-paint-panel",
      version: "1.0.0",
      displayName: "Auto Paint Panel",
      author: "MatterPainter Labs",
      category: "Image Studio",
      description: "Beta transmission-distance workflow that plans layer swaps and top-color stacks from an uploaded image.",
      difficulty: "advanced",
      releaseStage: "beta",
      featured: true,
      minFilamentSlots: 2,
      maxFilamentSlots: 4,
      tags: ["auto-paint", "image", "layer-plan", "transmission-distance", "beta"],
      supportedWorkflows: [
        "auto-paint",
        "layer-preview",
        "print-instructions",
        "export",
        "slicer-handoff"
      ],
      parameters: [
        {
          id: "source_image",
          type: "image",
          label: "Source Image",
          description: "Upload a PNG or JPG for auto-paint planning.",
          default: null,
          constraints: {},
          skillTier: 0,
          affectsGeometry: true,
          group: "Image",
          order: 0
        },
        {
          id: "print_width",
          type: "number",
          label: "Print Width",
          description: "Physical width of the planned print in millimeters.",
          default: 120,
          constraints: { min: 40, max: 220, step: 1 },
          skillTier: 0,
          affectsGeometry: true,
          group: "Print",
          order: 1
        },
        {
          id: "num_colors",
          type: "number",
          label: "Quantized Colors",
          description: "How many filament colors the auto-paint pass may use.",
          default: 4,
          constraints: { min: 2, max: 4, step: 1 },
          skillTier: 0,
          affectsGeometry: true,
          group: "Palette",
          order: 2
        },
        {
          id: "base_layers",
          type: "number",
          label: "Base Layers",
          description: "Opaque foundation layers below the color stack.",
          default: 4,
          constraints: { min: 2, max: 8, step: 1 },
          skillTier: 1,
          affectsGeometry: true,
          group: "Print",
          order: 3
        },
        {
          id: "max_color_layers",
          type: "number",
          label: "Max Color Layers",
          description: "Maximum stacked color layers available for the optical solver.",
          default: 5,
          constraints: { min: 2, max: 10, step: 1 },
          skillTier: 1,
          affectsGeometry: true,
          group: "Print",
          order: 4
        },
        {
          id: "layer_height",
          type: "number",
          label: "Layer Height",
          description: "Layer height used by the auto-paint planner.",
          default: 0.2,
          constraints: { min: 0.08, max: 0.32, step: 0.02 },
          skillTier: 1,
          affectsGeometry: true,
          group: "Print",
          order: 5
        },
        {
          id: "color_0_material",
          type: "enum",
          label: "Color 0 Material",
          description: "Filament preset for the darkest planned tone.",
          default: "charcoal",
          constraints: { options: getFilamentPresetOptions() },
          skillTier: 1,
          affectsGeometry: false,
          group: "Palette",
          order: 6
        },
        {
          id: "color_1_material",
          type: "enum",
          label: "Color 1 Material",
          description: "Filament preset for the second planned tone.",
          default: "stone",
          constraints: { options: getFilamentPresetOptions() },
          skillTier: 1,
          affectsGeometry: false,
          group: "Palette",
          order: 7
        },
        {
          id: "color_2_material",
          type: "enum",
          label: "Color 2 Material",
          description: "Filament preset for the third planned tone.",
          default: "ember",
          constraints: { options: getFilamentPresetOptions() },
          skillTier: 1,
          affectsGeometry: false,
          group: "Palette",
          order: 8
        },
        {
          id: "color_3_material",
          type: "enum",
          label: "Color 3 Material",
          description: "Filament preset for the brightest planned tone.",
          default: "ivory",
          constraints: { options: getFilamentPresetOptions() },
          skillTier: 1,
          affectsGeometry: false,
          group: "Palette",
          order: 9
        },
        {
          id: "detail_boost",
          type: "number",
          label: "Detail Weight",
          description: "Push the planner toward more layers in detailed shadow regions.",
          default: 0.65,
          constraints: { min: 0, max: 1, step: 0.05 },
          skillTier: 2,
          affectsGeometry: false,
          group: "Solver",
          order: 10
        },
        {
          id: "optimizer_focus",
          type: "enum",
          label: "Optimizer Focus",
          description: "Bias the beta auto-paint planner toward detail retention or fewer swaps.",
          default: "balanced",
          constraints: {
            options: [
              { value: "balanced", label: "Balanced" },
              { value: "detail", label: "Detail" },
              { value: "speed", label: "Speed" }
            ]
          },
          skillTier: 2,
          affectsGeometry: false,
          group: "Solver",
          order: 11
        }
      ],
      constraints: [],
      filamentZones: []
    },
    graph: graph.serialize() as TemplatePackage["graph"],
    previews: [],
    assets: {},
    tests: [
      {
        id: "default-auto-paint",
        label: "Default settings stay loadable before image upload",
        parameters: {},
        assertions: [{ nodeId: "image_panel", port: "toneCount", min: 0 }]
      }
    ]
  };
}

export function buildRoundBadgeGraph(
  graph: DAGGraph,
  defaults: Record<string, string | number> = {}
): void {
  const textParam = graph.addNode("main_text", "TextParameter");
  textParam.bindLiteral("value", defaults.main_text ?? "M");
  textParam.label = "Badge Text";
  textParam.skillTier = 0;

  const badgeColorParam = graph.addNode("base_color", "ColorParameter");
  badgeColorParam.bindLiteral("value", defaults.base_color ?? 2);
  badgeColorParam.label = "Badge Color";
  badgeColorParam.skillTier = 0;

  const textColorParam = graph.addNode("text_color", "ColorParameter");
  textColorParam.bindLiteral("value", defaults.text_color ?? 0);
  textColorParam.label = "Text Color";
  textColorParam.skillTier = 0;

  const radius = graph.addNode("badge_radius", "NumberParameter");
  radius.bindLiteral("value", defaults.badge_radius ?? 24);
  radius.label = "Badge Radius";
  radius.skillTier = 1;

  const badgeThickness = graph.addNode("badge_thickness", "NumberParameter");
  badgeThickness.bindLiteral("value", defaults.badge_thickness ?? 3.2);
  badgeThickness.label = "Badge Thickness";
  badgeThickness.skillTier = 2;

  const fontSize = graph.addNode("font_size", "NumberParameter");
  fontSize.bindLiteral("value", defaults.font_size ?? 18);
  fontSize.label = "Font Size";
  fontSize.skillTier = 1;

  const textDepth = graph.addNode("text_depth", "NumberParameter");
  textDepth.bindLiteral("value", defaults.text_depth ?? 1.2);
  textDepth.label = "Text Depth";
  textDepth.skillTier = 2;

  const baseShape = graph.addNode("badge_shape", "Circle");
  baseShape.bindExpression("radius", "node.badge_radius.output");
  baseShape.bindLiteral("segments", 72);

  const baseExtrude = graph.addNode("base_extrude", "Extrude");
  baseExtrude.zoneId = "base";
  graph.connect("badge_shape", "output", "base_extrude", "profile");
  baseExtrude.bindExpression("depth", "node.badge_thickness.output");
  baseExtrude.bindLiteral("zoneId", "base");

  const textPaths = graph.addNode("text_paths", "TextToPath");
  graph.connect("main_text", "output", "text_paths", "text");
  graph.connect("font_size", "output", "text_paths", "fontSize");

  const textExtrude = graph.addNode("text_extrude", "Extrude");
  textExtrude.zoneId = "text";
  graph.connect("text_paths", "output", "text_extrude", "profile");
  textExtrude.bindExpression("depth", "node.text_depth.output");
  textExtrude.bindLiteral("zoneId", "text");

  const textPosition = graph.addNode("text_position", "Transform");
  graph.connect("text_extrude", "output", "text_position", "geometry");
  textPosition.bindExpression("translateX", "-(node.text_paths.width / 2)");
  textPosition.bindExpression("translateY", "-(node.text_paths.height / 2)");
  textPosition.bindExpression("translateZ", "node.badge_thickness.output");

  const finalUnion = graph.addNode("final_union", "BooleanUnion");
  graph.connect("base_extrude", "output", "final_union", "a");
  graph.connect("text_position", "output", "final_union", "b");

  const filamentAssign = graph.addNode("filament_assign", "FilamentAssign");
  graph.connect("final_union", "output", "filament_assign", "geometry");
  filamentAssign.bindLiteral("zones", { base: 2, text: 0 } as never);

  const measure = graph.addNode("measure", "MeasureNode");
  graph.connect("filament_assign", "output", "measure", "geometry");

  const estimate = graph.addNode("print_estimate", "PrintEstimate");
  graph.connect("filament_assign", "output", "print_estimate", "geometry");
  graph.connect("filament_assign", "zoneCount", "print_estimate", "zoneCount");
}

export function createRoundBadgePackage(
  printerProfile: PrinterProfile = bambuA1MiniProfile
): TemplatePackage {
  const graph = new DAGGraph(printerProfile);
  buildRoundBadgeGraph(graph);

  return {
    manifest: {
      id: "round-badge",
      version: "1.0.0",
      displayName: "Round Badge",
      author: "MatterPainter",
      category: "Badges",
      description: "A circular medallion-style badge for initials and short labels.",
      difficulty: "beginner",
      releaseStage: "beta",
      featured: false,
      minFilamentSlots: 2,
      maxFilamentSlots: 4,
      tags: ["badge", "medallion", "starter"],
      supportedWorkflows: ["quick-customize", "export", "slicer-handoff"],
      parameters: [
        {
          id: "main_text",
          type: "text",
          label: "Badge Text",
          description: "Primary text or initial in the center of the badge.",
          default: "M",
          constraints: { minLength: 1, maxLength: 3 },
          skillTier: 0,
          affectsGeometry: true,
          group: "Content",
          order: 0
        },
        {
          id: "base_color",
          type: "color",
          label: "Badge Color",
          description: "Filament slot used for the badge body.",
          default: 2,
          constraints: { min: 0, max: 3, step: 1 },
          skillTier: 0,
          affectsGeometry: false,
          group: "Appearance",
          order: 1
        },
        {
          id: "text_color",
          type: "color",
          label: "Text Color",
          description: "Filament slot used for the central text.",
          default: 0,
          constraints: { min: 0, max: 3, step: 1 },
          skillTier: 0,
          affectsGeometry: false,
          group: "Appearance",
          order: 2
        },
        {
          id: "badge_radius",
          type: "number",
          label: "Badge Radius",
          description: "Radius of the circular badge.",
          default: 24,
          constraints: { min: 15, max: 50, step: 1 },
          skillTier: 1,
          affectsGeometry: true,
          group: "Dimensions",
          order: 3
        },
        {
          id: "font_size",
          type: "number",
          label: "Font Size",
          description: "Size of the centered badge text.",
          default: 18,
          constraints: { min: 10, max: 28, step: 1 },
          skillTier: 1,
          affectsGeometry: true,
          group: "Dimensions",
          order: 4
        },
        {
          id: "badge_thickness",
          type: "number",
          label: "Badge Thickness",
          description: "Body thickness in millimeters.",
          default: 3.2,
          constraints: { min: 1.4, max: 8, step: 0.2 },
          skillTier: 2,
          affectsGeometry: true,
          group: "Manufacturing",
          order: 5
        },
        {
          id: "text_depth",
          type: "number",
          label: "Text Depth",
          description: "Raised text depth above the badge body.",
          default: 1.2,
          constraints: { min: 0.6, max: 4, step: 0.1 },
          skillTier: 2,
          affectsGeometry: true,
          group: "Manufacturing",
          order: 6
        }
      ],
      constraints: [],
      filamentZones: [
        { nodeId: "base_extrude", label: "Base", defaultSlot: 2, userParam: "base_color" },
        { nodeId: "text_extrude", label: "Text", defaultSlot: 0, userParam: "text_color" }
      ]
    },
    graph: graph.serialize() as TemplatePackage["graph"],
    previews: [],
    assets: {},
    tests: [
      {
        id: "default-badge",
        label: "Default badge generates a printable mesh",
        parameters: {},
        assertions: [{ nodeId: "measure", port: "faceCount", min: 1 }]
      }
    ]
  };
}

export const roundBadgePackage = createRoundBadgePackage();
export const filamentPhotoPanelPackage = createHueforgePanelPackage();
export const chromaForgeFlatPanelPackage = createChromaForgePanelPackage();
export const autoPaintPanelPackage = createAutoPaintPanelPackage();
export const sampleTemplatePackages = [
  classicNameplatePackage,
  roundBadgePackage,
  filamentPhotoPanelPackage,
  chromaForgeFlatPanelPackage,
  autoPaintPanelPackage
];
