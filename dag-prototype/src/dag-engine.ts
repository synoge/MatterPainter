// ══════════════════════════════════════════════════════════════
// PrintForge DAG Engine — Core Implementation
// ══════════════════════════════════════════════════════════════

import {
  PortType, PortDefinition, PortValue, ParameterSchema,
  MeshData, Vec3, Path2DData, TriangleFace,
  ConstraintResult, ConstraintSeverity,
  PrinterProfile
} from './types';
import { Expression, ExpressionContext } from './expression';

// ══════════════════════════════════════════════
// NODE REGISTRY — Defines all available node types
// ══════════════════════════════════════════════

export interface NodeTypeDefinition {
  type: string;
  category: 'input' | 'geometry' | 'processing' | 'output';
  inputs: PortDefinition[];
  outputs: PortDefinition[];
  compute: (inputs: Record<string, PortValue>, context: ComputeContext) => Record<string, PortValue>;
}

export interface ComputeContext {
  printer: PrinterProfile;
  lod: 'preview' | 'export';
}

const nodeTypeRegistry: Map<string, NodeTypeDefinition> = new Map();

export function registerNodeType(def: NodeTypeDefinition) {
  nodeTypeRegistry.set(def.type, def);
}

export function getNodeType(type: string): NodeTypeDefinition | undefined {
  return nodeTypeRegistry.get(type);
}

// ══════════════════════════════════════════════
// DAG NODE
// ══════════════════════════════════════════════

export interface InputBinding {
  type: 'literal' | 'expression' | 'connection';
  value?: PortValue;             // for literal
  expression?: Expression;       // for expression
  sourceNodeId?: string;         // for connection
  sourcePort?: string;           // for connection
}

export class DAGNode {
  public readonly id: string;
  public readonly nodeType: string;
  public readonly typeDef: NodeTypeDefinition;

  private inputBindings: Map<string, InputBinding> = new Map();
  private cachedOutputs: Map<string, PortValue> = new Map();
  private _dirty: boolean = true;

  // Metadata
  public skillTier: number = 0;
  public label: string = '';
  public zoneId: string = '';   // for filament zone tracking

  constructor(id: string, nodeType: string) {
    this.id = id;
    this.nodeType = nodeType;
    const def = nodeTypeRegistry.get(nodeType);
    if (!def) throw new Error(`Unknown node type: ${nodeType}`);
    this.typeDef = def;
    this.label = id;

    // Set default bindings from port definitions
    for (const input of def.inputs) {
      if (input.defaultValue !== undefined) {
        this.inputBindings.set(input.name, {
          type: 'literal',
          value: input.defaultValue
        });
      }
    }
  }

  // ── Binding Management ──

  bindLiteral(inputName: string, value: PortValue) {
    this.validateInputPort(inputName);
    this.inputBindings.set(inputName, { type: 'literal', value });
    this.markDirty();
  }

  bindExpression(inputName: string, expr: string) {
    this.validateInputPort(inputName);
    this.inputBindings.set(inputName, {
      type: 'expression',
      expression: new Expression(expr)
    });
    this.markDirty();
  }

  bindConnection(inputName: string, sourceNodeId: string, sourcePort: string = 'output') {
    this.validateInputPort(inputName);
    this.inputBindings.set(inputName, {
      type: 'connection',
      sourceNodeId,
      sourcePort
    });
    this.markDirty();
  }

  getBinding(inputName: string): InputBinding | undefined {
    return this.inputBindings.get(inputName);
  }

  getAllBindings(): Map<string, InputBinding> {
    return new Map(this.inputBindings);
  }

  // ── Evaluation ──

  get isDirty(): boolean { return this._dirty; }

  markDirty() { this._dirty = true; }

  clearDirty() { this._dirty = false; }

  getOutput(portName: string = 'output'): PortValue | undefined {
    return this.cachedOutputs.get(portName);
  }

  setOutputs(outputs: Record<string, PortValue>) {
    for (const [key, val] of Object.entries(outputs)) {
      this.cachedOutputs.set(key, val);
    }
    this._dirty = false;
  }

  /**
   * Resolve all input values from bindings.
   * Connections are resolved by looking up source node outputs.
   * Expressions are evaluated against the provided context.
   */
  resolveInputs(
    nodeOutputs: Map<string, Map<string, PortValue>>,
    exprContext: ExpressionContext
  ): Record<string, PortValue> {
    const resolved: Record<string, PortValue> = {};

    for (const inputDef of this.typeDef.inputs) {
      const binding = this.inputBindings.get(inputDef.name);

      if (!binding) {
        resolved[inputDef.name] = inputDef.defaultValue ?? null;
        continue;
      }

      switch (binding.type) {
        case 'literal':
          resolved[inputDef.name] = binding.value ?? null;
          break;

        case 'expression':
          try {
            resolved[inputDef.name] = binding.expression!.evaluate(exprContext);
          } catch (err: any) {
            console.warn(`Expression eval failed for ${this.id}.${inputDef.name}: ${err.message}`);
            resolved[inputDef.name] = inputDef.defaultValue ?? null;
          }
          break;

        case 'connection': {
          const sourceOutputs = nodeOutputs.get(binding.sourceNodeId!);
          if (sourceOutputs) {
            resolved[inputDef.name] = sourceOutputs.get(binding.sourcePort!) ?? null;
          } else {
            console.warn(`Connection source not found: ${binding.sourceNodeId}`);
            resolved[inputDef.name] = inputDef.defaultValue ?? null;
          }
          break;
        }
      }
    }

    return resolved;
  }

  // ── Helpers ──

  private validateInputPort(name: string) {
    if (!this.typeDef.inputs.find(p => p.name === name)) {
      throw new Error(`Node type '${this.nodeType}' has no input port '${name}'. Valid ports: ${this.typeDef.inputs.map(p => p.name).join(', ')}`);
    }
  }
}

// ══════════════════════════════════════════════
// DAG EDGE
// ══════════════════════════════════════════════

export interface DAGEdge {
  id: string;
  sourceNodeId: string;
  sourcePort: string;
  targetNodeId: string;
  targetPort: string;
}

// ══════════════════════════════════════════════
// DAG GRAPH — The main engine
// ══════════════════════════════════════════════

export class DAGGraph {
  private nodes: Map<string, DAGNode> = new Map();
  private edges: DAGEdge[] = [];
  private evaluationOrder: string[] = [];
  private orderDirty: boolean = true;

  // Context
  public printerProfile: PrinterProfile;
  private paramValues: Record<string, any> = {};
  private derivedValues: Record<string, any> = {};

  constructor(printer: PrinterProfile) {
    this.printerProfile = printer;
  }

  // ── Node Management ──

  addNode(id: string, nodeType: string): DAGNode {
    if (this.nodes.has(id)) {
      throw new Error(`Node with id '${id}' already exists`);
    }
    const node = new DAGNode(id, nodeType);
    this.nodes.set(id, node);
    this.orderDirty = true;
    return node;
  }

  getNode(id: string): DAGNode | undefined {
    return this.nodes.get(id);
  }

  removeNode(id: string) {
    this.nodes.delete(id);
    this.edges = this.edges.filter(
      e => e.sourceNodeId !== id && e.targetNodeId !== id
    );
    this.orderDirty = true;
  }

  getAllNodes(): DAGNode[] {
    return Array.from(this.nodes.values());
  }

  // ── Edge Management ──

  connect(
    sourceNodeId: string, sourcePort: string,
    targetNodeId: string, targetPort: string
  ): DAGEdge {
    // Validate nodes exist
    const source = this.nodes.get(sourceNodeId);
    const target = this.nodes.get(targetNodeId);
    if (!source) throw new Error(`Source node '${sourceNodeId}' not found`);
    if (!target) throw new Error(`Target node '${targetNodeId}' not found`);

    // Validate ports exist
    if (!source.typeDef.outputs.find(p => p.name === sourcePort)) {
      throw new Error(`Source node '${sourceNodeId}' has no output port '${sourcePort}'`);
    }
    if (!target.typeDef.inputs.find(p => p.name === targetPort)) {
      throw new Error(`Target node '${targetNodeId}' has no input port '${targetPort}'`);
    }

    // Create edge
    const edge: DAGEdge = {
      id: `${sourceNodeId}.${sourcePort}->${targetNodeId}.${targetPort}`,
      sourceNodeId, sourcePort,
      targetNodeId, targetPort
    };

    // Set up the binding on the target node
    target.bindConnection(targetPort, sourceNodeId, sourcePort);

    this.edges.push(edge);
    this.orderDirty = true;

    // Cycle detection
    if (this.hasCycle()) {
      // Roll back
      this.edges.pop();
      target.bindLiteral(targetPort, null);
      this.orderDirty = true;
      throw new Error(`Adding edge ${edge.id} would create a cycle`);
    }

    return edge;
  }

  disconnect(sourceNodeId: string, targetNodeId: string, targetPort: string) {
    this.edges = this.edges.filter(
      e => !(e.sourceNodeId === sourceNodeId && e.targetNodeId === targetNodeId && e.targetPort === targetPort)
    );
    const target = this.nodes.get(targetNodeId);
    if (target) {
      const portDef = target.typeDef.inputs.find(p => p.name === targetPort);
      target.bindLiteral(targetPort, portDef?.defaultValue ?? null);
    }
    this.orderDirty = true;
  }

  // ── Cycle Detection ──

  private hasCycle(): boolean {
    const visited = new Set<string>();
    const stack = new Set<string>();

    const dfs = (nodeId: string): boolean => {
      if (stack.has(nodeId)) return true;  // cycle!
      if (visited.has(nodeId)) return false;

      visited.add(nodeId);
      stack.add(nodeId);

      // Find all downstream nodes
      for (const edge of this.edges) {
        if (edge.sourceNodeId === nodeId) {
          if (dfs(edge.targetNodeId)) return true;
        }
      }

      stack.delete(nodeId);
      return false;
    };

    for (const nodeId of this.nodes.keys()) {
      if (dfs(nodeId)) return true;
    }
    return false;
  }

  // ── Topological Sort (Kahn's Algorithm) ──

  private computeEvaluationOrder(): string[] {
    const inDegree = new Map<string, number>();
    const adjacency = new Map<string, string[]>();

    // Initialize
    for (const nodeId of this.nodes.keys()) {
      inDegree.set(nodeId, 0);
      adjacency.set(nodeId, []);
    }

    // Build adjacency and in-degree from edges
    for (const edge of this.edges) {
      adjacency.get(edge.sourceNodeId)!.push(edge.targetNodeId);
      inDegree.set(edge.targetNodeId, (inDegree.get(edge.targetNodeId) || 0) + 1);
    }

    // Also consider expression dependencies
    for (const [nodeId, node] of this.nodes) {
      for (const [, binding] of node.getAllBindings()) {
        if (binding.type === 'expression' && binding.expression) {
          const deps = binding.expression.getDependencies();
          for (const depPath of deps) {
            // References like "node.someNode.output" create implicit edges
            if (depPath[0] === 'node' && depPath.length >= 2) {
              const depNodeId = depPath[1];
              if (this.nodes.has(depNodeId)) {
                adjacency.get(depNodeId)!.push(nodeId);
                inDegree.set(nodeId, (inDegree.get(nodeId) || 0) + 1);
              }
            }
          }
        }
      }
    }

    // Kahn's algorithm
    const queue: string[] = [];
    for (const [nodeId, deg] of inDegree) {
      if (deg === 0) queue.push(nodeId);
    }

    const order: string[] = [];
    while (queue.length > 0) {
      const current = queue.shift()!;
      order.push(current);

      for (const neighbor of adjacency.get(current) || []) {
        const newDeg = (inDegree.get(neighbor) || 0) - 1;
        inDegree.set(neighbor, newDeg);
        if (newDeg === 0) queue.push(neighbor);
      }
    }

    if (order.length !== this.nodes.size) {
      throw new Error('Cycle detected in DAG — cannot compute evaluation order');
    }

    return order;
  }

  // ── Dirty Propagation ──

  private propagateDirty(startNodeId: string) {
    const visited = new Set<string>();
    const queue = [startNodeId];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current)) continue;
      visited.add(current);

      const node = this.nodes.get(current);
      if (node) node.markDirty();

      // Find downstream nodes
      for (const edge of this.edges) {
        if (edge.sourceNodeId === current) {
          queue.push(edge.targetNodeId);
        }
      }
    }
  }

  // ── Parameter Updates ──

  setParameter(paramId: string, value: PortValue) {
    this.paramValues[paramId] = value;

    // Find the parameter node and update it
    const node = this.nodes.get(paramId);
    if (node) {
      node.bindLiteral('value', value);
      this.propagateDirty(paramId);
    }
  }

  setDerived(key: string, value: any) {
    this.derivedValues[key] = value;
  }

  getParamValues(): Record<string, any> {
    return { ...this.paramValues };
  }

  getDerivedValues(): Record<string, any> {
    return { ...this.derivedValues };
  }

  // ── EVALUATION — The core loop ──

  evaluate(lod: 'preview' | 'export' = 'preview'): EvaluationResult {
    const startTime = performance.now();

    // Recompute topological order if graph structure changed
    if (this.orderDirty) {
      this.evaluationOrder = this.computeEvaluationOrder();
      this.orderDirty = false;
    }

    // Build the expression context
    const exprContext: ExpressionContext = {
      param: { ...this.paramValues },
      derived: { ...this.derivedValues },
      printer: this.flattenPrinterProfile(),
      node: {},
    };

    // Collect all node outputs for connection resolution
    const allOutputs = new Map<string, Map<string, PortValue>>();

    // First pass: populate existing caches for non-dirty nodes
    for (const nodeId of this.evaluationOrder) {
      const node = this.nodes.get(nodeId)!;
      if (!node.isDirty) {
        const outputs = new Map<string, PortValue>();
        for (const portDef of node.typeDef.outputs) {
          const val = node.getOutput(portDef.name);
          if (val !== undefined) outputs.set(portDef.name, val);
        }
        allOutputs.set(nodeId, outputs);

        // Make outputs available in expression context
        exprContext.node[nodeId] = {};
        for (const [k, v] of outputs) {
          exprContext.node[nodeId][k] = v;
        }
      }
    }

    const computeContext: ComputeContext = {
      printer: this.printerProfile,
      lod,
    };

    let nodesEvaluated = 0;
    let nodesSkipped = 0;
    const nodeTimings: Record<string, number> = {};

    // Evaluation pass: only evaluate dirty nodes
    for (const nodeId of this.evaluationOrder) {
      const node = this.nodes.get(nodeId)!;

      if (!node.isDirty) {
        nodesSkipped++;
        continue;
      }

      const nodeStart = performance.now();

      // Resolve inputs
      const inputs = node.resolveInputs(allOutputs, exprContext);

      // Compute
      try {
        const outputs = node.typeDef.compute(inputs, computeContext);
        node.setOutputs(outputs);

        // Store in allOutputs for downstream nodes
        const outputMap = new Map<string, PortValue>();
        for (const [k, v] of Object.entries(outputs)) {
          outputMap.set(k, v);
        }
        allOutputs.set(nodeId, outputMap);

        // Update expression context for downstream expressions
        exprContext.node[nodeId] = outputs;

        // If this is a parameter node, update param context too
        if (node.typeDef.category === 'input') {
          exprContext.param[nodeId] = outputs['output'];
          this.paramValues[nodeId] = outputs['output'];
        }

        nodesEvaluated++;
      } catch (err: any) {
        console.error(`Error evaluating node '${nodeId}' (${node.nodeType}): ${err.message}`);
        // Set null outputs to allow downstream nodes to handle gracefully
        const nullOutputs: Record<string, PortValue> = {};
        for (const p of node.typeDef.outputs) nullOutputs[p.name] = null;
        node.setOutputs(nullOutputs);
        allOutputs.set(nodeId, new Map(Object.entries(nullOutputs)));
      }

      nodeTimings[nodeId] = performance.now() - nodeStart;
    }

    const totalTime = performance.now() - startTime;

    return {
      success: true,
      totalTimeMs: totalTime,
      nodesEvaluated,
      nodesSkipped,
      nodeTimings,
      outputs: allOutputs,
    };
  }

  // ── Helpers ──

  private flattenPrinterProfile(): Record<string, any> {
    const p = this.printerProfile;
    return {
      bed_size: p.bedSize,
      bed_x: p.bedSize.x,
      bed_y: p.bedSize.y,
      bed_z: p.bedSize.z,
      nozzle: p.nozzleDiameter,
      max_slots: p.filamentSystem.maxSlots,
      layer_height: p.defaultPrintSettings.layerHeight,
      wall_loops: p.defaultPrintSettings.wallLoops,
      infill: p.defaultPrintSettings.infillPercent,
    };
  }

  // ── Graph Serialization ──

  serialize(): object {
    const nodes: any[] = [];
    for (const [id, node] of this.nodes) {
      const bindings: any = {};
      for (const [portName, binding] of node.getAllBindings()) {
        if (binding.type === 'literal') {
          bindings[portName] = { type: 'literal', value: binding.value };
        } else if (binding.type === 'expression') {
          bindings[portName] = { type: 'expression', expr: binding.expression!.source };
        } else if (binding.type === 'connection') {
          bindings[portName] = {
            type: 'connection',
            source: binding.sourceNodeId,
            port: binding.sourcePort
          };
        }
      }

      nodes.push({
        id,
        type: node.nodeType,
        label: node.label,
        skillTier: node.skillTier,
        zoneId: node.zoneId,
        bindings,
      });
    }

    return {
      version: '1.0.0',
      nodes,
      edges: this.edges.map(e => ({
        source: e.sourceNodeId,
        sourcePort: e.sourcePort,
        target: e.targetNodeId,
        targetPort: e.targetPort,
      })),
    };
  }

  // ── Diagnostic Output ──

  printGraph() {
    console.log('\n══════ DAG Graph ══════');
    console.log(`Nodes: ${this.nodes.size}  |  Edges: ${this.edges.length}`);
    console.log('');

    if (this.orderDirty) {
      this.evaluationOrder = this.computeEvaluationOrder();
      this.orderDirty = false;
    }

    for (const nodeId of this.evaluationOrder) {
      const node = this.nodes.get(nodeId)!;
      const dirty = node.isDirty ? ' [DIRTY]' : '';
      console.log(`  [${node.nodeType}] ${nodeId}${dirty}`);

      for (const [portName, binding] of node.getAllBindings()) {
        if (binding.type === 'literal') {
          const val = typeof binding.value === 'object'
            ? JSON.stringify(binding.value).slice(0, 60) : binding.value;
          console.log(`    ← ${portName} = ${val} (literal)`);
        } else if (binding.type === 'expression') {
          console.log(`    ← ${portName} = ${binding.expression!.source} (expr)`);
        } else if (binding.type === 'connection') {
          console.log(`    ← ${portName} ← ${binding.sourceNodeId}.${binding.sourcePort} (connection)`);
        }
      }

      // Show cached outputs
      for (const portDef of node.typeDef.outputs) {
        const val = node.getOutput(portDef.name);
        if (val !== undefined && val !== null) {
          const display = typeof val === 'object'
            ? `{${Object.keys(val as any).join(', ')}}` : val;
          console.log(`    → ${portDef.name} = ${display}`);
        }
      }
    }
    console.log('══════════════════════\n');
  }
}

// ── Evaluation Result ──

export interface EvaluationResult {
  success: boolean;
  totalTimeMs: number;
  nodesEvaluated: number;
  nodesSkipped: number;
  nodeTimings: Record<string, number>;
  outputs: Map<string, Map<string, PortValue>>;
}
