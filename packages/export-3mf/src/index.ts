import { zipSync, strToU8 } from "fflate";

import { type MeshData } from "@matterpainter/engine-core";

export interface MaterialDefinition {
  id: number;
  name: string;
  color: string;
}

export interface ThreeMfExport {
  fileName: string;
  bytes: Uint8Array;
}

export interface ThreeMfMetadataFile {
  path: string;
  content: string;
}

const defaultMaterials: MaterialDefinition[] = [
  { id: 1, name: "T0", color: "#F5F5F5" },
  { id: 2, name: "T1", color: "#2563EB" },
  { id: 3, name: "T2", color: "#EF4444" },
  { id: 4, name: "T3", color: "#10B981" }
];

export function exportMeshTo3mf(
  mesh: MeshData,
  fileName = "matterpainter-export.3mf",
  materials: MaterialDefinition[] = defaultMaterials,
  metadataFiles: ThreeMfMetadataFile[] = []
): ThreeMfExport {
  const verticesXml = mesh.vertices
    .map(
      (vertex) =>
        `<vertex x="${vertex.x.toFixed(4)}" y="${vertex.y.toFixed(4)}" z="${vertex.z.toFixed(4)}" />`
    )
    .join("");

  const trianglesXml = mesh.faces
    .map((face) => {
      const materialId = Math.min(
        materials.length,
        Math.max(1, (face.filamentIndex ?? 0) + 1)
      );
      return `<triangle v1="${face.v0}" v2="${face.v1}" v3="${face.v2}" pid="1" p1="${materialId}" p2="${materialId}" p3="${materialId}" />`;
    })
    .join("");

  const materialsXml = materials
    .map(
      (material) =>
        `<base name="${material.name}" displaycolor="${material.color}" />`
    )
    .join("");

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <basematerials id="1">${materialsXml}</basematerials>
    <object id="2" type="model">
      <mesh>
        <vertices>${verticesXml}</vertices>
        <triangles>${trianglesXml}</triangles>
      </mesh>
    </object>
  </resources>
  <build>
    <item objectid="2" />
  </build>
</model>`;

  const includesTextMetadata = metadataFiles.some((file) => file.path.endsWith(".txt"));

  const archiveEntries: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
  ${includesTextMetadata ? '<Default Extension="txt" ContentType="text/plain" />' : ""}
</Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`),
    "3D/3dmodel.model": strToU8(modelXml)
  };

  for (const file of metadataFiles) {
    archiveEntries[file.path] = strToU8(file.content);
  }

  const archive = zipSync(archiveEntries);

  return {
    fileName,
    bytes: archive
  };
}
