# Parametric Template Engine Architecture
## From Ground Up — Novice to Expert

---

## 1. Foundational Abstraction: The Scene Graph

Everything in the engine is a **node** in a directed acyclic graph (DAG). Every template, every user input, every geometric operation is a node. Changes propagate downstream automatically.

```
RootNode
├── ParameterNode("text", "ABEN")
├── ParameterNode("font_style", "modern")
├── GeometryNode("base_plate")
│   ├── ShapeNode("rounded_rect", width=f(text_length), height=40mm)
│   └── ExtrudeNode(depth=3mm)
├── GeometryNode("text_body")
│   ├── TextToPathNode(font=f(font_style), content=f(text))
│   └── ExtrudeNode(depth=1.5mm)
├── BooleanNode("union", base_plate, text_body)
├── FilamentAssignmentNode
│   ├── Zone("base" → T0)
│   └── Zone("text" → T1)
└── ExportNode("3mf")
```

When the user changes the text from "ABEN" to "CHARLIE," only the nodes downstream of that parameter recompute. This is **lazy evaluation with dependency tracking** — identical to how a spreadsheet recalculates. Each node caches its output and invalidates only when an upstream input changes.

### Node Types

| Type | Role |
|---|---|
| `ParameterNode` | Holds a user-facing value (text, number, enum, color, image) |
| `ShapeNode` | Generates 2D primitives (rect, circle, polygon, path) |
| `TextToPathNode` | Converts string + font → 2D vector outlines |
| `ExtrudeNode` | 2D → 3D via linear extrusion, with optional draft angle |
| `RevolveNode` | 2D → 3D via rotation around an axis |
| `SweepNode` | 2D profile along a 3D path |
| `BooleanNode` | CSG operations: union, subtract, intersect |
| `TransformNode` | Translate, rotate, scale, mirror |
| `FilletNode` | Edge rounding (critical for printability) |
| `ChamferNode` | Edge beveling |
| `PatternNode` | Linear or circular array of child geometry |
| `ImageToGeometryNode` | Heightmap or multi-color face assignment from raster |
| `FilamentAssignmentNode` | Maps geometry regions → extruder indices |
| `ConstraintNode` | Enforces printability rules |
| `ExportNode` | Serializes to 3MF/STL |

### Why a DAG, Not a Linear Pipeline

A linear pipeline would recompute everything on any change. The DAG lets you:

- Change a color without recomputing geometry
- Change text without recomputing the base plate shape (unless width depends on text length — and even then, only the width-dependent branch recomputes)
- Run filament assignment in parallel with constraint validation since they're independent branches

This is the same architecture used by Blender's geometry nodes, Grasshopper/Rhino, and Unreal's material editor. The difference is that in this engine, **the DAG is authored by template designers, not end users.** Users only interact with the ParameterNodes.

---

## 2. The Parameter System

### Parameter Definition Schema

Each template exposes a set of parameters. A parameter is not just a value — it's a richly typed contract between the template and the UI.

```json
{
  "id": "main_text",
  "type": "text",
  "label": "Your Text",
  "default": "HELLO",
  "constraints": {
    "min_length": 1,
    "max_length": 20,
    "allowed_chars": "A-Za-z0-9 !&'-"
  },
  "affects_geometry": true,
  "skill_tier": 0
}
```

```json
{
  "id": "base_thickness",
  "type": "number",
  "label": "Base Thickness",
  "default": 3.0,
  "constraints": {
    "min": 1.2,
    "max": 8.0,
    "step": 0.4,
    "unit": "mm"
  },
  "affects_geometry": true,
  "skill_tier": 2
}
```

```json
{
  "id": "color_scheme",
  "type": "enum",
  "label": "Style",
  "default": "classic",
  "options": [
    { "value": "classic", "preview": "preview_classic.png" },
    { "value": "bold", "preview": "preview_bold.png" },
    { "value": "pastel", "preview": "preview_pastel.png" }
  ],
  "affects_geometry": false,
  "skill_tier": 0
}
```

### The `skill_tier` Field

This is the progressive disclosure mechanism that bridges mom-mode and expert-mode.

| Tier | Label | What's Visible |
|---|---|---|
| 0 | Beginner | Text, image upload, style/shape/color pickers |
| 1 | Intermediate | Dimensions (width, height), font selection, manual color-per-zone |
| 2 | Advanced | Thickness, fillet radius, wall count, infill, extrusion depths |
| 3 | Expert | Raw parameter overrides, custom G-code injection points, manual filament painting, direct node graph editing |

The UI reads the user's chosen tier (set once in preferences, defaults to 0) and filters the parameter list. **Every parameter has a sane default**, so tier-0 users produce great output without touching anything. Tier-3 users see everything and can override anything.

### Derived Parameters (Computed Properties)

Some parameters aren't set by the user — they're computed from other parameters and the printer profile.

```
plate_width = measure_text_width(main_text, font) + padding * 2
plate_width = clamp(plate_width, min=30mm, max=printer.bed_x - 10mm)
```

These are `DerivedParameterNode`s in the DAG. They have no UI widget but feed into geometry nodes. They're the "intelligence" of the template — the logic that makes "CHARLIE" produce a wider plate than "AL" without the user doing anything.

### Parameter Binding Expressions

Template authors write binding expressions that wire parameters to geometry. These are small, sandboxed expressions (not full code) evaluated in the DAG.

```
ExtrudeNode.depth = param("base_thickness")
ShapeNode.width = derived("plate_width")
ShapeNode.corner_radius = param("base_thickness") * 0.5
FilletNode.radius = min(param("fillet_radius"), param("base_thickness") * 0.4)
```

The expression language supports arithmetic, `min/max/clamp/lerp/step`, trigonometric functions, and conditional expressions (`if/then/else`). No loops, no side effects, no I/O. This makes expressions safe to evaluate and easy to reason about for dependency tracking.

---

## 3. The Geometry Kernel

### Choosing a Representation

The engine needs to support two representations simultaneously:

**Boundary Representation (B-Rep)** for precise CSG operations, fillets, chamfers, and export. This is what OpenCascade (OCCT), the Manifold library, or a custom half-edge mesh provides.

**Triangle Mesh** for preview rendering and filament face assignment. This is the final output format (STL/3MF).

The pipeline is: **Parametric Nodes → B-Rep Operations → Tessellation → Triangle Mesh → Filament Assignment → Export.**

### Recommended Kernel: Manifold + Custom Layer

Manifold (github.com/elalish/manifold) is a modern, fast, MIT-licensed CSG library written in C++ with WASM bindings. It operates on triangle meshes directly (no B-Rep) but guarantees manifold output — critical for 3D printing. It's significantly faster than OpenCascade for the operations this engine needs.

For operations Manifold doesn't cover (fillets, text-to-path), layer on:

- **opentype.js** or **Harfbuzz (WASM)** for font glyph → bezier path conversion
- **Clipper2** for 2D polygon boolean operations (offset, union, difference) before extrusion
- Custom fillet implementation via edge detection + chamfer approximation (true fillet on mesh is hard — approximate with subdivided chamfers at sufficient resolution)

### Tessellation Control

When converting parametric curves to meshes, tessellation quality must adapt:

- **Preview mode**: Low poly. Target 10k–50k triangles for real-time rotation on mobile. Chord tolerance ~0.2mm.
- **Export mode**: High poly. Chord tolerance 0.02mm, angular tolerance 5°. This runs once at export and can take a few seconds.

The DAG caches both tessellation levels. Preview updates instantly; export-quality mesh is computed on demand.

### Geometry Operations Detail

**Text Extrusion Pipeline:**
```
String "HELLO"
  → Font lookup (embedded subset or system font)
  → Glyph outlines as bezier curves
  → Bezier → polyline approximation (adaptive: more segments on curves, fewer on straights)
  → Per-glyph 2D polygons with holes (e.g., the interior of 'O')
  → Kerning + spacing applied (advance widths from font metrics)
  → Union all glyph polygons (Clipper2) to handle overlapping scripts/ligatures
  → Extrude each polygon (with holes) to target depth
  → Position on base surface
```

**Image-to-Geometry Pipeline (ChromaForge Integration):**
```
Input image (RGBA)
  → Resize to target DPI relative to physical print dimensions
  → Color quantization to N colors (N = available filament slots)
     - Use k-means in CIELAB space (not RGB — perceptual uniformity matters)
     - Map each cluster centroid to nearest available filament color
  → For each quantized color, generate a binary mask
  → Convert each mask to vector polygons (marching squares → polygon simplification)
  → Two output modes:
     a) FLAT: Assign polygons to filament zones on a flat surface (face painting)
     b) RELIEF: Convert luminance to heightmap, extrude as lithophane/relief
  → Boolean-subtract or boolean-union each color layer onto the base geometry
```

---

## 4. The Constraint Engine

Constraints are the invisible guardrails that make every user-generated design printable. They operate as validation nodes in the DAG that can **modify** upstream values, not just reject them.

### Constraint Categories

**Hard Constraints (automatically enforced, user never sees them):**

- Total bounding box ≤ printer bed dimensions (with margin)
- Minimum wall thickness ≥ 2 × nozzle_diameter (typically 0.8mm)
- Minimum feature size ≥ nozzle_diameter (0.4mm)
- No non-manifold geometry (guaranteed by Manifold library)
- Hole diameter for keychain ring ≥ 3mm (functional minimum)
- Base plate thickness ≥ 3 × layer_height (minimum for structural integrity)
- Text extrusion depth ≥ 2 × layer_height (minimum to be visible/paintable)

**Soft Constraints (shown as warnings at tier 2+, auto-fixed at tier 0–1):**

- Aspect ratio checks (very long thin plates will warp)
- Overhang detection (template shapes should be supportless by design, but if an expert modifies geometry, warn at >45° overhangs)
- Print time estimation exceeding threshold (>8 hours → suggest size reduction)
- Filament swap count per layer exceeding threshold (>6 swaps/layer → suggest simplifying colors)

### Constraint Resolution Strategy

When a constraint is violated, the engine doesn't just flag it — it resolves it. Resolution follows a priority chain:

```
1. Clamp the offending parameter to its nearest valid value
2. If clamping one parameter violates another constraint, 
   use the constraint solver (a simple iterative relaxation loop)
3. If unsolvable, lock the conflicting parameter and notify 
   (tier 2+ only; tier 0-1 never sees this)
```

Example: User types "BARTHOLOMEW CHRISTOPHER WILLIAMS III" into a keychain template.

```
text_width = measure("BARTHOLOMEW CHRISTOPHER WILLIAMS III", font_size=8mm)
text_width = 187mm → exceeds bed width (256mm - margins = 240mm)

Resolution chain:
  1. Reduce font_size iteratively until text_width ≤ 240mm
  2. font_size converges to 4.1mm
  3. Check: 4.1mm font at 0.4mm nozzle → thinnest stroke ~0.8mm → OK
  4. If font_size would need to go below minimum_readable (3mm), 
     instead: split text onto two lines, recalculate plate height
  5. If two lines still exceed bounds: truncate with "..." and warn
```

The user sees none of this. The preview just shows a slightly smaller font or a two-line layout. It always looks right.

---

## 5. The Printer Profile Database

Every hidden decision depends on knowing the target printer. The profile is a structured data object:

```json
{
  "printer_id": "bambu_a1_mini",
  "display_name": "Bambu Lab A1 Mini",
  "bed_size": { "x": 180, "y": 180, "z": 180 },
  "nozzle_diameter": 0.4,
  "filament_system": {
    "type": "AMS_LITE",
    "max_slots": 4,
    "has_cutter": true,
    "bowden_length_mm": 420,
    "purge_volume_default": 140
  },
  "purge_matrix_defaults": [
    [0, 140, 200, 180],
    [120, 0, 180, 160],
    [80, 100, 0, 140],
    [100, 120, 160, 0]
  ],
  "default_print_settings": {
    "layer_height": 0.20,
    "wall_loops": 3,
    "infill_percent": 15,
    "infill_pattern": "grid",
    "top_layers": 4,
    "bottom_layers": 4,
    "support_enabled": false,
    "brim_type": "auto",
    "print_speed": 150,
    "travel_speed": 250
  },
  "network": {
    "discovery": "ssdp",
    "protocol": "bambu_mqtt",
    "file_transfer": "ftp",
    "port": 990
  }
}
```

Tier-0 users pick their printer once from a visual list. The profile drives everything. Tier-2+ users can override `default_print_settings`. Tier-3 users can edit the purge matrix.

---

## 6. Filament Assignment Pipeline (Auto-Painting)

This is the layer that eliminates manual filament painting entirely for tier 0–1, and provides it as an option for tier 2–3.

### Assignment Strategies

**Strategy 1: Boolean Zone Assignment (for parametric templates)**

Each geometric operation in the DAG implicitly defines a zone. The text body is one zone. The base plate is another. The template author declares zone-to-filament mappings:

```json
{
  "zones": [
    { "node_id": "base_plate", "default_slot": 0, "user_param": "base_color" },
    { "node_id": "text_body", "default_slot": 1, "user_param": "text_color" },
    { "node_id": "border_ring", "default_slot": 2, "user_param": "accent_color" }
  ]
}
```

After the final boolean union, the engine must propagate zone IDs onto the resulting mesh faces. This is done by tagging each face with its source operation during the boolean — Manifold supports face provenance tracking via its `MeshRelation` system. Each output triangle knows which input mesh it originated from, so zone assignment is a direct lookup.

**Strategy 2: Image-Based Face Painting (for image templates)**

After color quantization, each triangle on the target surface is assigned a filament index based on which quantized color region it falls within.

```
For each face in the mesh:
  1. Compute face centroid
  2. Project centroid onto the UV plane (or XY plane for flat surfaces)
  3. Sample the quantized image at the projected coordinate
  4. Assign the sampled color's filament index to the face
```

For faces that straddle a color boundary (centroid is in one region but the face spans two), the engine either:
- Splits the face along the boundary (higher quality, more triangles)
- Assigns based on majority area (faster, usually indistinguishable at 0.4mm nozzle resolution)

The choice is a quality parameter: tier 0–1 uses majority-area, tier 2+ can enable splitting.

**Strategy 3: Height-Range Assignment**

Simplest case. No mesh modification at all. The slicer handles it natively.

```json
{
  "height_ranges": [
    { "z_min": 0, "z_max": 1.0, "slot": 0 },
    { "z_min": 1.0, "z_max": 2.5, "slot": 1 },
    { "z_min": 2.5, "z_max": 5.0, "slot": 2 }
  ]
}
```

### Manual Painting (Tier 3)

For expert users, expose a painting interface directly on the 3D preview. This is a raycasting tool:

- Mouse/touch position → ray from camera
- Ray-mesh intersection → hit triangle
- Brush radius → select all triangles within geodesic or screen-space distance
- Assign selected triangles to active filament slot
- Handle triangle splitting at paint boundaries using constrained Delaunay (same as the slicer does internally)

This is the exact same tool PrusaSlicer/BambuStudio provides, but embedded in your app. The technical implementation requires:
- A BVH (bounding volume hierarchy) or k-d tree for fast ray-mesh intersection
- A geodesic distance computation for the brush (can approximate with screen-space Euclidean for performance)
- An incremental re-tessellation routine for boundary splitting

---

## 7. The Template Definition Format

Templates are self-contained packages. A template is a directory:

```
templates/
└── nameplate_classic/
    ├── template.json        ← metadata, parameter definitions, constraints
    ├── graph.json           ← the DAG node graph
    ├── preview.png          ← store listing thumbnail
    ├── fonts/
    │   ├── modern.ttf
    │   └── rustic.ttf
    └── assets/
        └── border_profile.svg   ← 2D profile for sweep operations
```

### template.json (abbreviated)
```json
{
  "id": "nameplate_classic",
  "version": "1.2.0",
  "display_name": "Classic Name Plate",
  "category": "signs",
  "description": "A customizable name plate with raised text",
  "difficulty": "beginner",
  "estimated_print_time_minutes": { "min": 45, "max": 180 },
  "min_filament_slots": 2,
  "max_filament_slots": 4,
  "parameters": [ ... ],
  "constraints": [ ... ],
  "filament_zones": [ ... ],
  "tags": ["gift", "home", "personalized", "name"]
}
```

### graph.json (abbreviated)

```json
{
  "nodes": [
    {
      "id": "base_shape",
      "type": "RoundedRectangle",
      "inputs": {
        "width": { "expr": "derived.plate_width" },
        "height": { "expr": "param.plate_height" },
        "corner_radius": { "expr": "param.base_thickness * 0.4" }
      }
    },
    {
      "id": "base_extrude",
      "type": "Extrude",
      "inputs": {
        "profile": { "ref": "base_shape" },
        "depth": { "expr": "param.base_thickness" }
      }
    },
    {
      "id": "text_paths",
      "type": "TextToPath",
      "inputs": {
        "text": { "ref": "param.main_text" },
        "font": { "expr": "fonts[param.font_style]" },
        "size": { "expr": "derived.font_size" }
      }
    },
    {
      "id": "text_extrude",
      "type": "Extrude",
      "inputs": {
        "profile": { "ref": "text_paths" },
        "depth": { "expr": "param.text_depth" }
      }
    },
    {
      "id": "text_positioned",
      "type": "Transform",
      "inputs": {
        "geometry": { "ref": "text_extrude" },
        "translate_z": { "expr": "param.base_thickness" },
        "translate_x": { "expr": "derived.text_x_offset" },
        "translate_y": { "expr": "derived.text_y_offset" }
      }
    },
    {
      "id": "final_union",
      "type": "BooleanUnion",
      "inputs": {
        "a": { "ref": "base_extrude" },
        "b": { "ref": "text_positioned" }
      }
    }
  ],
  "output": "final_union"
}
```

### Template Authoring Tools (Tier 3 / Developer)

Expert users and template designers get a visual node graph editor (think Blender geometry nodes). They can:

- Create new templates from scratch
- Fork existing templates and modify them
- Publish templates to a community library
- Define custom parameter UIs
- Test templates across printer profiles

This is a separate app mode / screen that tier 0–1 users never see.

---

## 8. The Export Pipeline

### Step 1: Final Geometry Generation

Run the DAG at export-quality tessellation. Validate manifoldness. Apply filament face assignments.

### Step 2: 3MF Packaging

3MF is a ZIP archive containing XML. The engine writes:

```xml
<!-- 3dmodel.model -->
<model xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <basematerials id="1">
      <base name="White" displaycolor="#FFFFFF" />
      <base name="Blue" displaycolor="#2196F3" />
    </basematerials>
    <object id="2" type="model">
      <mesh>
        <vertices>
          <vertex x="0" y="0" z="0" />
          <!-- ... all vertices ... -->
        </vertices>
        <triangles>
          <triangle v1="0" v2="1" v3="2" pid="1" p1="0" />
          <triangle v1="2" v2="3" v3="4" pid="1" p1="1" />
          <!-- pid=material group id, p1=material index within group -->
        </triangles>
      </mesh>
    </object>
  </resources>
  <build>
    <item objectid="2" />
  </build>
</model>
```

The `pid` and `p1` attributes on each triangle are the filament assignments. This is the standard way multi-color prints are encoded in 3MF and what BambuStudio/PrusaSlicer read natively.

### Step 3: Slicer Integration (Optional, for direct-to-printer)

If the app sends directly to a printer rather than exporting a file for the user to open in a slicer:

**Option A: Embedded Slicing**
- Bundle CuraEngine or PrusaSlicer engine as a library
- Feed it the 3MF + printer profile + print settings
- Receive G-code output
- Upload G-code to printer via network (FTP for Bambu, OctoPrint API for others)

**Option B: Cloud Slicing**
- Send 3MF + profile to a backend service
- Backend runs headless slicer CLI
- Returns G-code (or pre-sliced .gcode.3mf for Bambu)
- Stream to user's printer

Option A is better for offline-first architecture (aligns with your design philosophy). CuraEngine compiles to WASM and runs client-side, though slicing complex models on mobile can take 30–60 seconds. A Rust-native slicer would be ideal long-term but is a massive undertaking.

### Step 4: Printer Communication

```
Bambu printers:
  1. Discover via SSDP on local network
  2. Authenticate with printer access code
  3. Upload .gcode.3mf via FTPS (port 990)
  4. Start print via MQTT command
  5. Monitor progress via MQTT status messages

Prusa printers (with PrusaLink):
  1. Discover via mDNS/Bonjour
  2. Upload G-code via HTTP PUT to PrusaLink API
  3. Start print via HTTP POST
  4. Monitor via HTTP polling or WebSocket

OctoPrint:
  1. User provides OctoPrint URL + API key
  2. Upload via REST API
  3. Start and monitor via REST API
```

---

## 9. Architecture Layers — Full Stack

```
┌─────────────────────────────────────────────┐
│               USER INTERFACE                │
│  ┌─────────────────────────────────────┐    │
│  │  Tier 0: Card picker → Template     │    │
│  │  Tier 1: + Dimension controls       │    │
│  │  Tier 2: + Print settings panel     │    │
│  │  Tier 3: + Node graph editor        │    │
│  │          + Manual filament painter   │    │
│  │          + G-code preview            │    │
│  └─────────────────────────────────────┘    │
├─────────────────────────────────────────────┤
│            3D PREVIEW ENGINE                │
│  Three.js / Babylon.js                      │
│  - Real-time colored mesh display           │
│  - Layer scrubber (fake slice preview)      │
│  - Touch orbit / pinch zoom                 │
│  - Raycasting for filament painting (T3)    │
├─────────────────────────────────────────────┤
│          PARAMETRIC DAG ENGINE              │
│  Rust → WASM                                │
│  - Node graph evaluation                    │
│  - Dependency tracking + lazy recompute     │
│  - Expression evaluator                     │
│  - Parameter binding + constraint solver    │
├─────────────────────────────────────────────┤
│           GEOMETRY KERNEL                   │
│  Manifold (C++ → WASM)                      │
│  + Clipper2 (2D booleans)                   │
│  + opentype.js (font → paths)              │
│  + Custom: fillets, patterns, image-to-geo  │
├─────────────────────────────────────────────┤
│        FILAMENT ASSIGNMENT ENGINE           │
│  - Zone propagation from boolean provenance │
│  - Image quantization (k-means CIELAB)      │
│  - Face-to-filament mapping                 │
│  - Triangle splitting at boundaries         │
│  - 3MF material attribute writer            │
├─────────────────────────────────────────────┤
│           SLICER INTEGRATION                │
│  CuraEngine WASM / headless PrusaSlicer     │
│  - Print settings from printer profile      │
│  - G-code generation                        │
│  - Wipe tower computation                   │
│  - Time/filament usage estimation           │
├─────────────────────────────────────────────┤
│         PRINTER COMMUNICATION               │
│  - Network discovery (SSDP, mDNS)           │
│  - File transfer (FTPS, HTTP, API)          │
│  - Print control (MQTT, REST)               │
│  - Progress monitoring                      │
└─────────────────────────────────────────────┘
```

---

## 10. Progressive Disclosure — How the UI Scales

### Tier 0 (Beginner — "Mom Mode")

The user sees:
- A gallery of templates with photos
- 3–5 inputs per template (text, colors, maybe a shape picker)
- A live 3D preview they can spin
- A "Print" button

They never see: dimensions, layer height, infill, G-code, filament zones, nodes, constraints. Every parameter has a default. Every constraint resolves silently. The preview is always valid and printable.

### Tier 1 (Intermediate — "Hobbyist")

Adds:
- Physical dimension controls with sliders (width, height in mm)
- Font picker (not just style presets)
- Per-zone color assignment (instead of "style" presets)
- Print time estimate
- Filament usage estimate per color

### Tier 2 (Advanced — "Experienced Maker")

Adds:
- Layer height selection
- Wall count, infill percentage
- Support toggle
- Brim/raft options
- Manual fillet radius control
- Purge volume adjustment
- Multi-object plate arrangement
- Export as STL (single color) or 3MF (multi-color)

### Tier 3 (Expert — "Power User / Template Author")

Adds:
- Full node graph editor for creating/modifying templates
- Manual filament painting on mesh (raycasting brush tool)
- G-code preview with layer-by-layer toolpath visualization
- Custom G-code injection (start/end G-code, layer change hooks)
- Purge matrix editor
- Direct parameter expression editing
- Template packaging and publishing tools
- Print profile editor (full access to all slicer settings)
- API access for automation / batch generation

### How the Transition Works

The user's skill tier is a single integer stored in preferences. A toggle in settings labeled something like:

```
Experience Level
  ○ Keep it simple        (tier 0)
  ○ Show me more options  (tier 1)
  ○ I know what I'm doing (tier 2)
  ○ Full control          (tier 3)
```

Every parameter, every UI panel, every menu item has a `min_tier` attribute. The UI renders only elements where `min_tier <= user_tier`. This is a single filter pass over the parameter list — trivial to implement, powerful in effect.

The critical design principle: **upgrading tiers never changes what the lower tier does.** A tier-0 user who moves to tier-1 sees their existing design unchanged, with new controls now visible around it. Nothing moves, nothing renames, nothing resets. The experience is additive, never disruptive.

---

## 11. Performance Budget

Target performance for a mid-range mobile device (Snapdragon 7-series / A15):

| Operation | Target | Notes |
|---|---|---|
| Parameter change → preview update | < 200ms | DAG recompute + low-poly tessellation |
| Text change (short string) | < 300ms | Font → path → extrude → boolean |
| Image color quantization | < 500ms | k-means on downsampled image |
| Full export-quality mesh generation | < 3s | High-poly tessellation + face assignment |
| 3MF file writing | < 1s | XML serialization + ZIP compression |
| Client-side slicing (simple model) | 10–30s | CuraEngine WASM |
| Client-side slicing (complex model) | 30–90s | Show progress bar |

The preview loop runs at 30–60fps (Three.js handles this). The geometry recomputation is async and non-blocking — the preview shows the last valid state while the new geometry computes, then swaps atomically.

---

## 12. Template Design Principles

For template authors (internal team or community contributors):

1. **Design for printability first.** Every shape in your template should print without supports at its default parameters. Test on the lowest-tier printer profile.

2. **Make parameters proportional, not absolute.** Don't hardcode "text is 8mm tall." Instead: "text is 25% of plate height." This way the design scales gracefully.

3. **Define filament zones by geometry, not by face index.** Boolean provenance tracking means your zones survive mesh changes. Face indices are fragile.

4. **Test extremes.** The constraint engine handles edge cases, but your template should look *good* at extremes, not just be geometrically valid. A nameplate that technically prints at 30mm wide with unreadable text is a bad template even if it's valid.

5. **Provide preview images at multiple parameter combinations.** The template listing UI shows these so users know the range of what's possible before they commit.

6. **Minimize filament swaps.** Design zones as contiguous horizontal regions where possible. A design that requires 8 swaps per layer will work but will test the user's patience with a massive wipe tower and 6-hour print time.
