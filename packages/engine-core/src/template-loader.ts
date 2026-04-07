import {
  parseTemplateGraph,
  parseTemplatePackage,
  type TemplateGraph,
  type TemplatePackage
} from "@matterpainter/template-schema";

import { DAGGraph } from "./dag-engine";
import { type PrinterProfile } from "./types";

export function loadGraphFromTemplateGraph(
  input: TemplateGraph | unknown,
  printerProfile: PrinterProfile
): DAGGraph {
  const graphData = parseTemplateGraph(input);
  const graph = new DAGGraph(printerProfile);

  for (const nodeData of graphData.nodes) {
    const node = graph.addNode(nodeData.id, nodeData.type);
    node.label = nodeData.label || nodeData.id;
    node.skillTier = nodeData.skillTier;
    node.zoneId = nodeData.zoneId;

    for (const [inputName, binding] of Object.entries(nodeData.bindings)) {
      if (binding.type === "literal") {
        node.bindLiteral(inputName, binding.value ?? null);
      } else if (binding.type === "expression") {
        node.bindExpression(inputName, binding.expr);
      }
    }
  }

  for (const edge of graphData.edges) {
    graph.connect(edge.source, edge.sourcePort, edge.target, edge.targetPort);
  }

  return graph;
}

export function loadTemplatePackage(
  input: TemplatePackage | unknown,
  printerProfile: PrinterProfile
): { template: TemplatePackage; graph: DAGGraph } {
  const template = parseTemplatePackage(input);
  const graph = loadGraphFromTemplateGraph(template.graph, printerProfile);

  return { template, graph };
}
