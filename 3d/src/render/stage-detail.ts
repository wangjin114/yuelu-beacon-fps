import * as THREE from "three";
import type { MaterialLibrary } from "./materials.ts";
import type { StageConfig } from "../types.ts";

// Stage-local geometry is released by the scene manager. Repeated details are
// instanced by material and by section, keeping the draw cost independent of density.
export function dressStage(stage: StageConfig, spans: [number, number][], m: MaterialLibrary) {
  const group = new THREE.Group();
  const box = new THREE.BoxGeometry();
  const quad = new THREE.PlaneGeometry().rotateX(-Math.PI / 2);
  const batches = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material; matrices: THREE.Matrix4[] }>();
  const pose = new THREE.Object3D();
  const { halfWidthZ: edge, theme } = stage;
  const factory = theme === "factory", river = theme === "river";
  function put(mat: THREE.Material, x: number, y: number, z: number,
    w: number, h: number, d: number, rz = 0, geo: THREE.BufferGeometry = box, rx = 0) {
    const key = [mat.id, geo.id, Math.floor(x / 88)].join("/");
    let batch = batches.get(key);
    if (!batch) {
      batch = { geometry: geo, material: mat, matrices: [] };
      batches.set(key, batch);
    }
    pose.position.set(x, y, z);
    pose.rotation.set(rx, 0, rz);
    pose.scale.set(w, h, d);
    pose.updateMatrix();
    batch.matrices.push(pose.matrix.clone());
  }
  function pool(mat: THREE.Material, x: number, z: number, w: number, d: number) {
    put(mat, x, 0.007, z, w, 1, d, 0, quad);
  }
  function halo(x: number, y: number, z: number, scale: number, cool = false) {
    const glow = new THREE.Sprite(cool ? m.coolGlow : m.glow);
    glow.position.set(x, y, z);
    glow.scale.set(scale, scale, 1);
    group.add(glow);
  }

  for (const b of stage.boxes) {
    if (b.minY > 0.01) continue;
    pool(m.shade, (b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2,
      2.6 * (b.maxX - b.minX) + 0.8, 1.6 * (b.maxZ - b.minZ) + 0.8);
  }
  for (const [lo, hi] of spans) {
    const length = hi - lo, center = (lo + hi) / 2;
    for (const side of [-1, 1]) {
      const z = side * (edge - 0.75);
      put(m.alloy, center, 0.83, side * (edge + 0.39), length, 0.046, 0.126);
      put(m.alloy, center, 0.604, side * (edge + 0.39), length, 0.046, 0.126);
      put(m.darkSteel, center, 0.014, z, length, 0.022, 0.37);
      put(m.alloy, center, 0.022, z - side * 0.18, length, 0.018, 0.034);
      put(m.ochre, center, 0.009, z - side * 0.55, length, 0.013, 0.092);
      for (let x = lo + 2; x < hi - 1; x += 6.5) {
        put(m.alloy, x, 0.048, z, 1.12, 0.061, 0.32);
        put(river || theme === "ridge" ? m.ice : m.lamp, x, 0.744, side * (edge + 0.363), 0.46, 0.075, 0.072);
        put(m.darkSteel, x, 0.414, side * (edge + 0.01), 0.24, 0.79, 0.22, 0, box, side * 0.52);
        if (factory || river) {
          for (const dx of [-0.28, 0, 0.28]) put(m.darkSteel, x + dx, 0.086, z, 0.14, 0.015, 0.252);
        }
      }
      if (factory || river) {
        const lane = side * (factory ? 5.73 : 7.25);
        put(m.ochre, center, 0.005, lane, length, 0.008, 0.098);
        for (let x = lo + 0.6; x < hi - 0.6; x += 2.4)
          put(m.enamel, x, 0.006, lane + side * 0.195, 1.05, 0.009, 0.064);
      }
    }
  }

  if (factory) {
    // Folded steel portal frames, suspended service trays and paired work lights.
    for (let x = 6; x < stage.endX; x += 18) {
      for (const side of [-1, 1]) {
        const z = side * (edge + 0.33);
        put(m.alloy, x, 4.98, z, 0.91, 9.96, 0.19);
        put(m.darkSteel, x, 4.86, z - side * 0.12, 0.6, 8.8, 0.11);
        put(m.ochre, x, 2.18, z - side * 0.22, 0.21, 3.82, 0.12);
        put(m.alloy, x, 7.76, side * 11.45, 0.66, 0.52, 5.87, 0, box, -side * 0.79);
        put(m.darkSteel, x, 7.47, side * 11.55, 0.42, 0.27, 5.34, 0, box, -side * 0.79);
        put(m.ice, x - 0.35, 7.76, side * 11.45, 0.052, 0.13, 3.62, 0, box, -side * 0.79);
        for (const y of [2.4, 4.6, 6.7, 8.45]) put(m.darkSteel, x, y, z, 1.21, 0.16, 0.75);
        for (const sx of [-1, 1]) {
          put(m.darkSteel, x + sx * 0.43, 8.66, side * 5.4, 0.062, 0.62, 0.062);
          put(m.darkSteel, x + sx * 0.21, 8.33, side * 5.4, 0.125, 0.26, 4.3);
          put(m.lamp, x + sx * 0.21, 8.183, side * 5.4, 0.123, 0.056, 4.11);
        }
        halo(x - 0.19, 8.04, side * 5.4, 4.7);
        if (spans.some(([a, b]) => x > a + 5 && x < b - 5)) pool(m.spill, x, side * 5.4, 12, 9);
        put(m.darkSteel, x + 9, 8.29, side * 8.78, 18, 0.34, 0.94);
        put(m.ochre, x + 9, 8.27, side * 8.29, 18, 0.07, 0.064);
        // Recessed louvers in the alternate bays interrupt the brick wall.
        if ((x - 6) % 36 === (side < 0 ? 18 : 0)) {
          for (let k = 0; k < 4; k++) {
            const sx = x + 3 + 4 * k;
            put(m.darkSteel, sx, 2.54, side * 14.86, 3.76, 4.87, 0.36);
            put(m.alloy, sx, 2.5, side * 14.65, 3.42, 4.28, 0.12);
            for (let j = 0; j < 7; j++) put(m.darkSteel, sx, 0.92 + j * 0.46, side * 14.52, 3.12, 0.11, 0.19);
            put(m.ice, sx, 4.37, side * 14.52, 2.91, 0.094, 0.07);
          }
        }
      }
    }
  }

  if (theme === "mountain") {
    const hallX = stage.goalX + 8.5;
    // Warm transoms behind timber mullions and a narrow handrail along the portico.
    for (const z of [-6, 0, 6]) {
      for (let i = -2; i <= 2; i++) put(m.crimsonTrim, hallX - 4.36, 4.1, z + i * 0.39, 0.08, 2.3, 0.069);
      for (let i = 0; i < 4; i++) put(m.crimsonTrim, hallX - 4.36, 3.25 + i * 0.55, z, 0.083, 0.064, 1.66);
      put(m.goldTrim, hallX - 4.32, 5.51, z, 0.18, 0.15, 2.85);
      put(m.crimsonTrim, hallX - 4.33, 6.45, z, 0.36, 1.51, 3.11);
      for (let j = -3; j <= 3; j++) put(m.lamp, hallX - 4.525, 6.45, z + j * 0.36, 0.053, 1.09, 0.237);
    }
    for (let step = 0; step < 7; step++) {
      put(m.stone, hallX - 9.45 + step * 0.48, (step + 1) * 0.086, 0, 0.5, (step + 1) * 0.172, 11.6);
      put(m.goldTrim, hallX - 9.7 + step * 0.48, (step + 1) * 0.172 - 0.02, 0, 0.018, 0.029, 11.62);
    }
    // Elliptical stadium glazing and its continuous roof line.
    for (let i = 0; i < 64; i++) {
      const t = i * Math.PI / 32;
      const x = 65 + 17.17 * Math.cos(t), z = -edge - 20 + 10.04 * Math.sin(t);
      put(m.darkSteel, x, 4.38, z, 0.15, 4.66, 0.15);
      put(m.lamp, x, 6.35, z, 0.17, 0.45, 0.17);
    }
    for (let x = 8; x < Math.min(238, stage.endX); x += 26) {
      for (const side of [-1, 1]) halo(x, 5.84, side * (edge - 1.03), 2.6);
    }
    const x = stage.goalX + 8.5;
    for (let i = -22; i <= 22; i++) {
      put(m.crimsonTrim, x - 4.91, 9.01, i * 0.5, 1.27, 0.26, 0.23);
      put(m.goldTrim, x - 5.56, 9.01, i * 0.5, 0.061, 0.17, 0.174);
    }
    for (const z of [-8.2, -5, -2, 2, 5, 8.2]) {
      put(m.crimsonTrim, x - 4.6, 8.79, z, 1.28, 0.34, 1.65);
      put(m.lamp, x - 5.25, 8.68, z, 0.092, 0.09, 1.38);
      halo(x - 5.5, 8.49, z, 3.2);
    }
  }

  if (theme === "mountain" || theme === "ridge") {
    const rock = new THREE.DodecahedronGeometry(1, 0);
    for (const side of [-1, 1]) {
      for (let i = 0; i < stage.endX / 3; i++) {
        const x = i * 3 + 1.8 * Math.cos(i * 2.75);
        if (side < 0 && x > 24 && x < (theme === "ridge" ? 45 : 89)) continue;
        const h = 0.48 + 1.47 * Math.sin(i * 3.73 + side) ** 2;
        put(m.stone, x, -0.45, side * (edge + 3.15 + Math.sin(i)), 1.83, h, 1.65, 0.44 * Math.cos(x), rock);
      }
    }
  }

  if (theme === "ridge") {
    const lantern = new THREE.SphereGeometry(1, 12, 8);
    const z0 = -edge - 7.2;
    for (const side of [-1, 1]) {
      for (const y of [3.91, 4.12]) {
        put(m.crimsonTrim, 35, y, z0 + side * 2.13, 5.38, 0.17, 0.23);
        put(m.crimsonTrim, 35 + side * 2.13, y, z0, 0.23, 0.17, 5.38);
      }
      for (let i = -7; i <= 7; i++) {
        put(m.goldTrim, 35 + 0.326 * i, 4.06, z0 + side * 2.36, 0.11, 0.09, 0.62);
        put(m.crimsonTrim, 35 + side * 2.4, 4.06, z0 + 0.326 * i, 0.62, 0.115, 0.11);
      }
      for (const dir of [-1, 1]) {
        const x = 35 + side * 2.58, z = z0 + dir * 2.59;
        put(m.goldTrim, x, 3.81, z, 0.032, 0.73, 0.032);
        put(m.lamp, x, 3.38, z, 0.21, 0.31, 0.21, 0, lantern);
        put(m.crimsonTrim, x, 3.035, z, 0.085, 0.37, 0.085);
        for (const y of [3.13, 3.64]) put(m.crimsonTrim, x, y, z, 0.29, 0.086, 0.29);
        halo(x, 3.38, z + 0.24, 3.62);
      }
    }
  }

  if (river) {
    // Retaining walls and a low quay anchor the skyline to the riverbanks.
    for (const side of [-1, 1]) {
      const x = stage.goalX + 5.5, z = side * 5.4;
      put(m.stone, stage.endX / 2, -1.56, side * 59, stage.endX + 130, 2.01, 25);
      put(m.darkSteel, stage.endX / 2, -0.51, side * 46.47, stage.endX + 130, 0.35, 0.29);
      for (let i = -25; i <= stage.endX + 50; i += 12) {
        put(m.alloy, i, 0.81, side * 47, 0.16, 2.86, 0.16);
        put(m.lamp, i, 2.24, side * 47, 0.36, 0.33, 0.36);
      }
      for (const s of [-1, 1]) {
        put(m.alloy, x - 1.78, 7.88, z + s * 1.47, 0.21, 11.42, 0.35);
        put(side < 0 ? m.ice : m.lamp, x - 1.898, 7.88, z + s * 1.47, 0.04, 10.9, 0.091);
      }
      for (let h = 3; h < 13.2; h += 1.37) {
        put(m.alloy, x - 1.78, h, z, 0.18, 0.135, 2.92);
        put(m.gunmetal, x - 1.79, h + 0.6, z, 0.19, 0.112, 2.96, 0, box, -side * 0.4);
      }
      halo(x - 1.43, 20.1, z, 5, side < 0);
    }
    for (const center of [48, 136, 212]) {
      for (const side of [-1, 1]) {
        const z = side * (edge + 0.95);
        for (let i = 1; i < 24; i++) {
          const a = i * Math.PI / 24;
          put(m.ice, center + 26.4 * Math.cos(a), 26.4 * Math.sin(a) - 1.5, z - side * 0.24,
            3.34, 0.078, 0.086, a - Math.PI / 2);
        }
        for (let dx = -20; dx <= 20; dx += 8) {
          const y = Math.sqrt(784 - dx * dx) - 1.5;
          put(m.alloy, center + dx, y - 0.8, z, 0.48, 1.75, 0.76);
          put(m.darkSteel, center + dx, -0.07, z, 0.77, 2.47, 0.89);
          put(m.ochre, center + dx, 1.25, z, 0.45, 1.86, 0.48);
          put(m.ice, center + dx, 2.28, z, 0.37, 0.11, 0.43);
          halo(center + dx, 2.28, z - side * 0.26, 2.25, true);
        }
      }
    }
  }

  for (const { geometry, material, matrices } of batches.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}
