import { describe, expect, it } from "vitest";

import { parseTemplatePackage } from "./index";
import { classicNameplatePackage } from "@matterpainter/sample-templates";

describe("template schema", () => {
  it("parses the sample template package", () => {
    const parsed = parseTemplatePackage(classicNameplatePackage);

    expect(parsed.manifest.id).toBe("classic-nameplate");
    expect(parsed.graph.nodes.length).toBeGreaterThan(0);
    expect(parsed.tests.length).toBeGreaterThan(0);
  });
});
