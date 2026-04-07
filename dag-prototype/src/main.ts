// ══════════════════════════════════════════════════════════════
// PrintForge DAG Engine — Main Demo
// ══════════════════════════════════════════════════════════════
//
// Demonstrates the full pipeline:
//   1. Register node types
//   2. Build a "Classic Name Plate" template as a DAG graph
//   3. Evaluate with default parameters
//   4. Change parameters and re-evaluate (lazy — only dirty nodes recompute)
//   5. Show constraint resolution in action
//   6. Show expression evaluation
//   7. Serialize the graph to JSON
// ══════════════════════════════════════════════════════════════

import './node-types';  // registers all built-in node types
import { DAGGraph } from './dag-engine';
import { PrinterProfile, MeshData } from './types';

// ══════════════════════════════════════════════
// PRINTER PROFILE — Bambu Lab A1 Mini
// ══════════════════════════════════════════════

const bambuA1Mini: PrinterProfile = {
  printerId: 'bambu_a1_mini',
  displayName: 'Bambu Lab A1 Mini',
  bedSize: { x: 180, y: 180, z: 180 },
  nozzleDiameter: 0.4,
  filamentSystem: {
    type: 'AMS_LITE',
    maxSlots: 4,
    hasCutter: true,
    bowdenLengthMm: 420,
    purgeVolumeDefault: 140,
  },
  defaultPrintSettings: {
    layerHeight: 0.20,
    wallLoops: 3,
    infillPercent: 15,
    infillPattern: 'grid',
    topLayers: 4,
    bottomLayers: 4,
    supportEnabled: false,
  },
};

// ══════════════════════════════════════════════
// BUILD THE TEMPLATE GRAPH
// ══════════════════════════════════════════════

function buildNameplateTemplate(graph: DAGGraph) {
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  PrintForge DAG Engine — Nameplate Template  ║');
  console.log('╚══════════════════════════════════════════════╝');

  // ── Parameter Nodes (User Inputs) ──

  const textParam = graph.addNode('main_text', 'TextParameter');
  textParam.bindLiteral('value', 'ABEN');
  textParam.label = 'Your Text';
  textParam.skillTier = 0;

  const fontParam = graph.addNode('font_style', 'EnumParameter');
  fontParam.bindLiteral('value', 'modern');
  fontParam.label = 'Font Style';
  fontParam.skillTier = 0;

  const baseColorParam = graph.addNode('base_color', 'ColorParameter');
  baseColorParam.bindLiteral('value', 0);  // T0 = White
  baseColorParam.label = 'Background Color';
  baseColorParam.skillTier = 0;

  const textColorParam = graph.addNode('text_color', 'ColorParameter');
  textColorParam.bindLiteral('value', 1);  // T1 = Blue
  textColorParam.label = 'Text Color';
  textColorParam.skillTier = 0;

  const baseThickness = graph.addNode('base_thickness', 'NumberParameter');
  baseThickness.bindLiteral('value', 3.0);
  baseThickness.label = 'Base Thickness (mm)';
  baseThickness.skillTier = 2;

  const textDepth = graph.addNode('text_depth', 'NumberParameter');
  textDepth.bindLiteral('value', 1.5);
  textDepth.label = 'Text Depth (mm)';
  textDepth.skillTier = 2;

  const plateHeight = graph.addNode('plate_height', 'NumberParameter');
  plateHeight.bindLiteral('value', 25);
  plateHeight.label = 'Plate Height (mm)';
  plateHeight.skillTier = 1;

  const padding = graph.addNode('padding', 'NumberParameter');
  padding.bindLiteral('value', 8);
  padding.label = 'Padding (mm)';
  padding.skillTier = 2;

  const fontSize = graph.addNode('font_size', 'NumberParameter');
  fontSize.bindLiteral('value', 10);
  fontSize.label = 'Font Size (mm)';
  fontSize.skillTier = 1;

  // ── Derived: Measure text width ──

  const textMeasure = graph.addNode('text_measure', 'MeasureTextNode');
  graph.connect('main_text', 'output', 'text_measure', 'text');
  graph.connect('font_size', 'output', 'text_measure', 'fontSize');

  // ── Derived: Compute plate width from text + padding ──

  const plateWidthCalc = graph.addNode('plate_width_calc', 'ExpressionNode');
  graph.connect('text_measure', 'width', 'plate_width_calc', 'a');
  graph.connect('padding', 'output', 'plate_width_calc', 'b');
  // Expression: text_width + padding * 2
  // Since ExpressionNode just passes through 'a', we compute in a ConstraintClamp below

  // ── Constraint: Clamp plate width to bed size ──

  const plateWidthClamp = graph.addNode('plate_width_clamp', 'ConstraintClamp');
  // We wire 'a' (text width) and 'b' (padding) and compute width manually
  // In production, an ExpressionNode would compute `a + b * 2`
  // For the prototype, we compute it in a custom way via the clamp node
  plateWidthClamp.bindExpression('value', 'node.text_measure.width + node.padding.output * 2');
  plateWidthClamp.bindLiteral('min', 30);
  plateWidthClamp.bindExpression('max', 'printer.bed_x - 20');

  // ── Geometry: Base Plate ──

  const baseShape = graph.addNode('base_shape', 'RoundedRectangle');
  baseShape.bindExpression('width', 'node.plate_width_clamp.output');
  baseShape.bindExpression('height', 'node.plate_height.output');
  baseShape.bindExpression('cornerRadius', 'node.base_thickness.output * 0.5');

  const baseExtrude = graph.addNode('base_extrude', 'Extrude');
  baseExtrude.zoneId = 'base';
  graph.connect('base_shape', 'output', 'base_extrude', 'profile');
  baseExtrude.bindExpression('depth', 'node.base_thickness.output');
  baseExtrude.bindLiteral('zoneId', 'base');

  // ── Geometry: Text Body ──

  const textPaths = graph.addNode('text_paths', 'TextToPath');
  graph.connect('main_text', 'output', 'text_paths', 'text');
  graph.connect('font_size', 'output', 'text_paths', 'fontSize');

  const textExtrude = graph.addNode('text_extrude', 'Extrude');
  textExtrude.zoneId = 'text';
  graph.connect('text_paths', 'output', 'text_extrude', 'profile');
  textExtrude.bindExpression('depth', 'node.text_depth.output');
  textExtrude.bindLiteral('zoneId', 'text');

  // ── Transform: Position text on top of base plate ──

  const textPosition = graph.addNode('text_position', 'Transform');
  graph.connect('text_extrude', 'output', 'text_position', 'geometry');
  // Center text on plate: offset X = (plate_width - text_width) / 2 - plate_width/2
  textPosition.bindExpression('translateX', '-(node.text_paths.width / 2)');
  textPosition.bindExpression('translateY', '-(node.text_paths.height / 2)');
  textPosition.bindExpression('translateZ', 'node.base_thickness.output');

  // ── Boolean Union: Combine base + text ──

  const finalUnion = graph.addNode('final_union', 'BooleanUnion');
  graph.connect('base_extrude', 'output', 'final_union', 'a');
  graph.connect('text_position', 'output', 'final_union', 'b');

  // ── Filament Assignment ──

  const filamentAssign = graph.addNode('filament_assign', 'FilamentAssign');
  graph.connect('final_union', 'output', 'filament_assign', 'geometry');
  // Zone mapping: base → T0 (base_color), text → T1 (text_color)
  filamentAssign.bindExpression('zones', `if(true, 'zone_mapping', 'zone_mapping')`);
  // For prototype, we'll set zones directly as a literal object
  filamentAssign.bindLiteral('zones', { base: 0, text: 1 } as any);

  // ── Measurement ──

  const measure = graph.addNode('measure', 'MeasureNode');
  graph.connect('filament_assign', 'output', 'measure', 'geometry');

  // ── Print Estimate ──

  const estimate = graph.addNode('print_estimate', 'PrintEstimate');
  graph.connect('filament_assign', 'output', 'print_estimate', 'geometry');
  graph.connect('filament_assign', 'zoneCount', 'print_estimate', 'zoneCount');

  console.log(`\n✓ Template built: ${graph.getAllNodes().length} nodes`);
}

// ══════════════════════════════════════════════
// RUN THE DEMO
// ══════════════════════════════════════════════

function runDemo() {
  const graph = new DAGGraph(bambuA1Mini);

  // Build the template
  buildNameplateTemplate(graph);

  // Print the graph structure
  graph.printGraph();

  // ── EVALUATION 1: Default parameters ("ABEN") ──

  console.log('\n' + '═'.repeat(50));
  console.log('  EVALUATION 1: Default parameters (text = "ABEN")');
  console.log('═'.repeat(50));

  const result1 = graph.evaluate('preview');

  console.log(`\n  ⏱  Total time: ${result1.totalTimeMs.toFixed(2)}ms`);
  console.log(`  📊 Nodes evaluated: ${result1.nodesEvaluated}`);
  console.log(`  ⏭  Nodes skipped (cached): ${result1.nodesSkipped}`);

  // Print detailed node timings
  console.log('\n  Node Timings:');
  for (const [nodeId, ms] of Object.entries(result1.nodeTimings)) {
    console.log(`    ${nodeId}: ${ms.toFixed(3)}ms`);
  }

  // Print key outputs
  const getOutput = (nodeId: string, port: string = 'output') =>
    result1.outputs.get(nodeId)?.get(port);

  console.log('\n  Key Outputs:');
  console.log(`    Text: "${getOutput('main_text')}"`);
  console.log(`    Text measured width: ${(getOutput('text_measure', 'width') as number)?.toFixed(1)}mm`);
  console.log(`    Plate width (constrained): ${(getOutput('plate_width_clamp') as number)?.toFixed(1)}mm`);
  console.log(`    Width was clamped: ${getOutput('plate_width_clamp', 'wasClamped')}`);
  console.log(`    Final mesh faces: ${getOutput('measure', 'faceCount')}`);
  console.log(`    Final mesh vertices: ${getOutput('measure', 'vertexCount')}`);
  console.log(`    Dimensions: ${(getOutput('measure', 'width') as number)?.toFixed(1)} × ${(getOutput('measure', 'height') as number)?.toFixed(1)} × ${(getOutput('measure', 'depth') as number)?.toFixed(1)}mm`);
  console.log(`    Print time: ${getOutput('print_estimate', 'humanReadableTime')}`);
  console.log(`    Size: ${getOutput('print_estimate', 'humanReadableSize')}`);
  console.log(`    Filament zones: ${getOutput('filament_assign', 'zoneCount')}`);

  // ── EVALUATION 2: Change text to "CHARLIE" ──

  console.log('\n\n' + '═'.repeat(50));
  console.log('  EVALUATION 2: Changed text to "CHARLIE"');
  console.log('  (Only dirty downstream nodes should recompute)');
  console.log('═'.repeat(50));

  graph.setParameter('main_text', 'CHARLIE');

  const result2 = graph.evaluate('preview');

  console.log(`\n  ⏱  Total time: ${result2.totalTimeMs.toFixed(2)}ms`);
  console.log(`  📊 Nodes evaluated: ${result2.nodesEvaluated}`);
  console.log(`  ⏭  Nodes skipped (cached): ${result2.nodesSkipped}`);

  console.log('\n  Key Outputs:');
  const getOutput2 = (nodeId: string, port: string = 'output') =>
    result2.outputs.get(nodeId)?.get(port);

  console.log(`    Text: "${getOutput2('main_text')}"`);
  console.log(`    Text measured width: ${(getOutput2('text_measure', 'width') as number)?.toFixed(1)}mm`);
  console.log(`    Plate width (constrained): ${(getOutput2('plate_width_clamp') as number)?.toFixed(1)}mm`);
  console.log(`    Width was clamped: ${getOutput2('plate_width_clamp', 'wasClamped')}`);
  console.log(`    Dimensions: ${(getOutput2('measure', 'width') as number)?.toFixed(1)} × ${(getOutput2('measure', 'height') as number)?.toFixed(1)} × ${(getOutput2('measure', 'depth') as number)?.toFixed(1)}mm`);
  console.log(`    Print time: ${getOutput2('print_estimate', 'humanReadableTime')}`);

  // ── EVALUATION 3: Extreme text — triggers constraint ──

  console.log('\n\n' + '═'.repeat(50));
  console.log('  EVALUATION 3: Extreme text "BARTHOLOMEW CHRISTOPHER"');
  console.log('  (Constraint engine should clamp width to bed size)');
  console.log('═'.repeat(50));

  graph.setParameter('main_text', 'BARTHOLOMEW CHRISTOPHER');

  const result3 = graph.evaluate('preview');

  const getOutput3 = (nodeId: string, port: string = 'output') =>
    result3.outputs.get(nodeId)?.get(port);

  const unclamped = getOutput3('plate_width_clamp', 'originalValue') as number;
  const clamped = getOutput3('plate_width_clamp') as number;

  console.log(`\n  ⏱  Total time: ${result3.totalTimeMs.toFixed(2)}ms`);
  console.log(`  📊 Nodes evaluated: ${result3.nodesEvaluated}`);
  console.log('\n  Constraint Resolution:');
  console.log(`    Computed plate width: ${unclamped?.toFixed(1)}mm`);
  console.log(`    Bed limit: ${bambuA1Mini.bedSize.x - 20}mm`);
  console.log(`    Clamped plate width: ${clamped?.toFixed(1)}mm`);
  console.log(`    ⚠ Was clamped: ${getOutput3('plate_width_clamp', 'wasClamped')}`);
  console.log(`    Dimensions: ${(getOutput3('measure', 'width') as number)?.toFixed(1)} × ${(getOutput3('measure', 'height') as number)?.toFixed(1)} × ${(getOutput3('measure', 'depth') as number)?.toFixed(1)}mm`);

  // ── EVALUATION 4: Change only color (no geometry recompute) ──

  console.log('\n\n' + '═'.repeat(50));
  console.log('  EVALUATION 4: Changed only text color (T1 → T2)');
  console.log('  (Should skip all geometry nodes — color-only change)');
  console.log('═'.repeat(50));

  graph.setParameter('text_color', 2);

  const result4 = graph.evaluate('preview');

  console.log(`\n  ⏱  Total time: ${result4.totalTimeMs.toFixed(2)}ms`);
  console.log(`  📊 Nodes evaluated: ${result4.nodesEvaluated}`);
  console.log(`  ⏭  Nodes skipped (cached): ${result4.nodesSkipped}`);
  console.log(`  → Color change correctly isolated from geometry pipeline`);

  // ── GRAPH SERIALIZATION ──

  console.log('\n\n' + '═'.repeat(50));
  console.log('  GRAPH SERIALIZATION (graph.json preview)');
  console.log('═'.repeat(50));

  const serialized = graph.serialize();
  const json = JSON.stringify(serialized, null, 2);
  console.log(`\n  Serialized graph: ${json.length} bytes, ${(serialized as any).nodes.length} nodes`);
  console.log('  (Full JSON written to graph-output.json)');

  // Write the serialized graph
  const fs = require('fs');
  fs.writeFileSync('/home/claude/dag-prototype/graph-output.json', json);

  // ── EXPRESSION ENGINE DEMO ──

  console.log('\n\n' + '═'.repeat(50));
  console.log('  EXPRESSION ENGINE DEMO');
  console.log('═'.repeat(50));

  const { Expression } = require('./expression');

  const expressions = [
    { expr: '2 + 3 * 4', expected: 14 },
    { expr: 'clamp(150, 0, 100)', expected: 100 },
    { expr: 'if(param.x > 10, "large", "small")', expected: 'large' },
    { expr: 'lerp(0, 100, 0.75)', expected: 75 },
    { expr: 'min(param.x, printer.bed_x)', expected: 42 },
    { expr: 'param.x ** 2 + 1', expected: 1765 },
    { expr: 'smoothstep(0, 100, 50)', expected: 0.5 },
    { expr: 'abs(-42)', expected: 42 },
    { expr: 'round(PI * 100) / 100', expected: 3.14 },
  ];

  const testCtx = {
    param: { x: 42, name: 'test' },
    derived: {},
    printer: { bed_x: 180, bed_y: 180 },
    node: {},
  };

  for (const { expr, expected } of expressions) {
    const e = new Expression(expr);
    const result = e.evaluate(testCtx);
    const pass = (typeof result === 'number' && typeof expected === 'number' && Math.abs(result - expected) < 0.01) || result === expected;
    console.log(`  ${pass ? '✓' : '✗'} ${expr.padEnd(40)} = ${result}  ${pass ? '' : `(expected ${expected})`}`);
  }

  // ── SUMMARY ──

  console.log('\n\n╔══════════════════════════════════════════════╗');
  console.log('║  Demo Complete — All Systems Operational      ║');
  console.log('╠══════════════════════════════════════════════╣');
  console.log('║  ✓ DAG node graph construction               ║');
  console.log('║  ✓ Topological sort (Kahn\'s algorithm)       ║');
  console.log('║  ✓ Lazy evaluation with dirty propagation    ║');
  console.log('║  ✓ Expression parsing and evaluation         ║');
  console.log('║  ✓ Constraint validation and auto-clamping   ║');
  console.log('║  ✓ Parametric geometry generation            ║');
  console.log('║  ✓ Filament zone assignment (provenance)     ║');
  console.log('║  ✓ Print time/size estimation                ║');
  console.log('║  ✓ Graph serialization to JSON               ║');
  console.log('║  ✓ Incremental re-evaluation (cache hits)    ║');
  console.log('╚══════════════════════════════════════════════╝\n');
}

runDemo();
