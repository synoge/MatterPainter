import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import { type EngineSnapshot } from "@matterpainter/engine-worker";

export function MeshPreview({
  snapshot,
  activeLayerIndex
}: {
  snapshot: EngineSnapshot | null;
  activeLayerIndex?: number | null;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = containerRef.current;
    if (!host) {
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0b0d11");

    const camera = new THREE.PerspectiveCamera(
      45,
      host.clientWidth / Math.max(host.clientHeight, 1),
      0.1,
      2000
    );
    camera.position.set(90, 90, 140);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(host.clientWidth, host.clientHeight);
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 0, 12);

    const ambient = new THREE.AmbientLight("#ffffff", 1.5);
    const key = new THREE.DirectionalLight("#c4dcff", 2.4);
    key.position.set(120, 100, 150);
    const fill = new THREE.DirectionalLight("#ffcf9d", 1.25);
    fill.position.set(-90, -40, 60);
    scene.add(ambient, key, fill);

    const grid = new THREE.GridHelper(260, 18, "#2b3340", "#18202a");
    grid.position.set(0, 0, 0);
    scene.add(grid);

    if (snapshot?.mesh && snapshot.mesh.faces.length > 0) {
      const palette = new Map(
        snapshot.palette.map((entry) => [
          entry.slot,
          { hex: entry.hex, visibleHex: entry.visibleHex ?? entry.hex }
        ] as const)
      );
      const activeStep =
        activeLayerIndex && snapshot.layerPlan
          ? snapshot.layerPlan.layers.find((layer) => layer.index === activeLayerIndex) ?? null
          : null;
      const activeSlots = activeStep ? new Set(activeStep.activeSlots) : null;
      const positions: number[] = [];
      const colors: number[] = [];

      for (const face of snapshot.mesh.faces) {
        const vertices = [
          snapshot.mesh.vertices[face.v0],
          snapshot.mesh.vertices[face.v1],
          snapshot.mesh.vertices[face.v2]
        ];

        const paletteEntry = palette.get(face.filamentIndex);
        const swatch =
          activeSlots && activeStep
            ? activeSlots.size === 0
              ? face.zoneId === "base" || face.zoneId === "wall"
                ? "#F4F1EA"
                : "#1A212B"
              : activeSlots.has(face.filamentIndex)
              ? activeStep.compositeHex
              : "#1A212B"
            : paletteEntry?.hex ?? "#9CA3AF";
        const color = new THREE.Color(swatch);

        for (const vertex of vertices) {
          positions.push(vertex.x, vertex.y, vertex.z);
          colors.push(color.r, color.g, color.b);
        }
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3)
      );
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      geometry.computeVertexNormals();

      const material = new THREE.MeshStandardMaterial({
        vertexColors: true,
        metalness: 0.08,
        roughness: 0.78
      });

      const mesh = new THREE.Mesh(geometry, material);
      const box = new THREE.Box3().setFromObject(mesh);
      const center = box.getCenter(new THREE.Vector3());
      mesh.position.sub(center);
      scene.add(mesh);

      const helper = new THREE.Box3Helper(box, new THREE.Color("#374151"));
      helper.position.sub(center);
      scene.add(helper);
    }

    const resizeObserver = new ResizeObserver(() => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      camera.aspect = width / Math.max(height, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    });
    resizeObserver.observe(host);

    let frameId = 0;
    const render = () => {
      controls.update();
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(render);
    };
    render();

    return () => {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
      host.removeChild(renderer.domElement);
    };
  }, [snapshot]);

  return <div className="preview-canvas" ref={containerRef} />;
}
