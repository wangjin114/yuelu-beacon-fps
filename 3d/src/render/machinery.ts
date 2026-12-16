import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { MaterialLibrary } from "./materials.ts";

type Point = [number, number, number];

// Fabricate in local XY, with the finished face pointing toward +Z. Keep moving
// assemblies separate so the scene can reuse the rigid parts without rebaking.
export function panel(w: number, h: number, d: number, cut = 0.06): THREE.BufferGeometry {
  const b = Math.min(0.018, d * 0.23, cut * 0.32, w * 0.07, h * 0.07);
  const x = w / 2 - b, y = h / 2 - b, c = Math.min(cut, x * 0.75, y * 0.75);
  const shape = new THREE.Shape();
  shape.moveTo(-x + c, -y);
  shape.lineTo(x - c, -y); shape.lineTo(x, -y + c);
  shape.lineTo(x, y - c); shape.lineTo(x - c, y);
  shape.lineTo(-x + c, y); shape.lineTo(-x, y - c);
  shape.lineTo(-x, -y + c); shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth: d - 2 * b, bevelThickness: b, bevelSize: b, bevelSegments: 1
  }).translate(0, 0, b - d / 2);
}

class Assembly {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(mat: THREE.Material, geo: THREE.BufferGeometry, x: number, y: number, z: number, angle = 0) {
    const parts = this.parts.get(mat) ?? [];
    this.parts.set(mat, parts);
    parts.push(geo.rotateZ(angle).translate(x, y, z));
  }
  plate(mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, cut = 0.06) {
    this.add(mat, panel(w, h, d, cut), x, y, z);
  }
  bar(mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, angle = 0) {
    this.add(mat, new THREE.BoxGeometry(w, h, d), x, y, z, angle);
  }
  disc(mat: THREE.Material, x: number, y: number, z: number, r: number, d: number, n = 24) {
    this.add(mat, new THREE.CylinderGeometry(r, r, d, n).rotateX(Math.PI / 2), x, y, z);
  }
  ring(mat: THREE.Material, x: number, y: number, z: number, r: number, tube: number, n = 32) {
    this.add(mat, new THREE.TorusGeometry(r, tube, 6, n), x, y, z);
  }
  hose(mat: THREE.Material, r: number, ...points: Point[]) {
    const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    this.add(mat, new THREE.TubeGeometry(path, 16, r, 6), 0, 0, 0);
  }
  finish() {
    const group = new THREE.Group();
    for (const [mat, parts] of this.parts) {
      const merged = mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g));
      if (!merged) throw new Error("Invalid machinery geometry");
      const mesh = new THREE.Mesh(merged, mat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}

export function supplyCase(m: MaterialLibrary) {
  const a = new Assembly();
  a.plate(m.darkSteel, 0, 0.615, 0, 1.24, 1.14, 1.24, 0.11);
  for (const s of [-1, 1]) {
    a.bar(m.darkSteel, s * 0.47, 0.058, 0, 0.24, 0.116, 1.32);
    a.bar(m.alloy, s * 0.48, 1.18, 0, 0.12, 0.12, 1.32);
    a.plate(m.enamel, 0, 1.125, s * 0.32, 1.34, 0.16, 0.625);
    for (const j of [-1, 1]) {
      a.plate(m.alloy, s * 0.59, 0.57, j * 0.595, 0.17, 0.94, 0.17, 0.035);
      a.plate(m.darkSteel, s * 0.57, 1.095, j * 0.594, 0.22, 0.21, 0.19, 0.04);
    }
  }
  for (let i = -2; i <= 2; i++) a.bar(m.darkSteel, i * 0.145, 1.212, 0, 0.086, 0.041, 1.03);
  const body = a.finish();
  body.children.forEach(mesh => mesh.castShadow = true);
  const face = new Assembly();
  face.plate(m.enamel, 0, 0.53, 0.626, 1.03, 0.77, 0.05, 0.09);
  face.plate(m.darkSteel, 0, 0.59, 0.657, 0.68, 0.48, 0.026);
  face.plate(m.alloy, 0, 0.59, 0.672, 0.63, 0.425, 0.018);
  face.add(m.serial, new THREE.PlaneGeometry(0.495, 0.2475), 0, 0.59, 0.683);
  face.bar(m.darkSteel, 0, 0.955, 0.625, 1.16, 0.09, 0.08);
  for (const s of [-1, 1]) {
    face.plate(m.darkSteel, s * 0.394, 0.91, 0.657, 0.147, 0.37, 0.062, 0.025);
    face.bar(m.alloy, s * 0.394, 0.917, 0.687, 0.092, 0.205, 0.022);
    face.bar(m.ochre, s * 0.394, 0.868, 0.695, 0.099, 0.068, 0.01);
    for (const y of [0.19, 0.64, 1.1]) face.disc(m.darkSteel, s * 0.595, y, 0.683, 0.033, 0.014, 6);
    for (let i = 0; i < 3; i++) face.bar(m.darkSteel, s * (0.27 + i * 0.065), 0.275, 0.653, 0.032, 0.12, 0.012, -0.42);
  }
  for (const side of face.finish().children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
    const faces = [0, 1, 2, 3].map(i => side.geometry.clone().rotateY(i * Math.PI / 2));
    body.add(new THREE.Mesh(mergeGeometries(faces), side.material));
  }
  const lod = new THREE.LOD();
  const far = new THREE.Mesh(new THREE.BoxGeometry(1.34, 1.24, 1.34).translate(0, 0.62, 0), m.enamel);
  far.castShadow = true;
  lod.addLevel(body, 0);
  lod.addLevel(far, 34, 0.1);
  return lod;
}

export function relayStation(m: MaterialLibrary, light: THREE.Material) {
  const a = new Assembly();
  a.plate(m.darkSteel, 0, 0.18, 0, 0.78, 0.36, 0.65);
  a.plate(m.alloy, 0, 1.62, 0, 0.29, 2.84, 0.25);
  a.plate(m.darkSteel, 0, 1.49, 0.14, 0.73, 1.42, 0.36, 0.11);
  a.plate(m.enamel, 0, 1.49, 0.32, 0.684, 1.34, 0.1, 0.12);
  a.plate(m.darkSteel, 0, 1.68, 0.376, 0.535, 0.426, 0.047);
  for (let i = -5; i <= 5; i++) {
    const h = 0.045 + 0.22 * Math.exp(-0.12 * i * i) * (0.75 + 0.25 * Math.cos(i * 4));
    a.bar(light, 0.039 * i, 1.68, 0.403, 0.017, h, 0.008);
  }
  a.add(m.serial, new THREE.PlaneGeometry(0.31, 0.155), 0, 1.29, 0.372);
  for (const s of [-1, 1]) {
    a.hose(s === 1 ? m.ochre : m.darkSteel, 0.035, [s * 0.22, 0.86, 0.2],
      [s * 0.25, 0.54, 0.26], [s * 0.13, 0.4, 0.23], [s * 0.1, 0.28, 0.12]);
    a.bar(m.ochre, s * 0.32, 1.32, 0.27, 0.085, 0.48, 0.21);
    a.add(m.alloy, new THREE.CylinderGeometry(0.018, 0.033, 1.1, 8), s * 0.32, 3.64, 0);
    a.bar(m.darkSteel, s * 0.235, 3.15, 0, 0.09, 0.51, 0.095, -s * 0.45);
  }
  for (const y of [0.51, 0.69, 2.28, 2.42, 2.56, 2.7, 2.84, 3.18, 3.78])
    a.add(m.darkSteel, new THREE.CylinderGeometry(0.22, 0.22, 0.072, 12), 0, y, 0);
  a.add(light, new THREE.CylinderGeometry(0.129, 0.16, 0.54, 12), 0, 3.48, 0);
  a.add(m.ochre, new THREE.CylinderGeometry(0.088, 0.19, 0.13, 12), 0, 3.88, 0);
  for (let i = 0; i < 4; i++) {
    const t = i * Math.PI / 2;
    a.bar(m.alloy, Math.sin(t) * 0.17, 3.48, Math.cos(t) * 0.17, 0.034, 0.56, 0.034);
  }
  return a.finish();
}

// Repeated recessed extraction station. Everything stays behind the road rail.
export function ventilationBay(m: MaterialLibrary, lamp: THREE.Material) {
  const a = new Assembly();
  a.plate(m.darkSteel, 0, 2.62, 0, 11.8, 5.22, 0.32, 0.45);
  a.plate(m.alloy, 0, 2.64, 0.19, 5.82, 5.06, 0.32, 0.66);
  a.plate(m.enamel, 0, 2.64, 0.37, 5.52, 4.85, 0.18, 0.66);
  a.disc(m.darkSteel, 0, 2.65, 0.49, 2.24, 0.19, 48);
  a.ring(m.alloy, 0, 2.65, 0.66, 2.13, 0.134, 48);
  a.ring(m.ochre, 0, 2.65, 0.78, 2.08, 0.043, 48);
  a.ring(m.darkSteel, 0, 2.65, 0.72, 1.94, 0.084, 48);
  for (let i = 0; i < 16; i++) {
    const t = i * Math.PI / 8;
    a.disc(m.darkSteel, Math.sin(t) * 2.14, 2.65 + Math.cos(t) * 2.14, 0.8, 0.073, 0.065, 6);
    if (i % 2 === 0) a.bar(m.darkSteel, Math.sin(t) * 1.21, 2.65 + Math.cos(t) * 1.21, 0.864, 0.065, 1.68, 0.08, -t);
  }
  const blades = new Assembly();
  for (let i = 0; i < 13; i++) {
    const t = i * Math.PI * 2 / 13;
    const vane = new THREE.BoxGeometry(0.53, 1.46, 0.053).rotateY(0.28).rotateZ(-0.33).translate(0, 1.14, 0);
    blades.add(m.alloy, vane, 0, 0, 0, t);
  }
  for (const r of [0.79, 1.21, 1.62]) a.ring(m.darkSteel, 0, 2.65, 0.904, r, 0.023, 40);
  a.disc(m.darkSteel, 0, 2.65, 0.85, 0.51, 0.26);
  a.disc(m.ochre, 0, 2.65, 0.99, 0.385, 0.12);
  a.disc(m.alloy, 0, 2.65, 1.09, 0.245, 0.15, 8);
  for (const s of [-1, 1]) {
    a.plate(m.enamel, s * 4.16, 2.56, 0.23, 2.32, 4.95, 0.32, 0.28);
    a.plate(m.darkSteel, s * 4.16, 2.23, 0.42, 1.84, 3.43, 0.3, 0.23);
    for (let i = 0; i < 12; i++) {
      a.add(m.alloy, new THREE.BoxGeometry(1.59, 0.098, 0.18).rotateX(0.36),
        s * 4.16, 0.87 + i * 0.243, 0.599);
    }
    a.plate(m.darkSteel, s * 4.16, 4.49, 0.49, 2.18, 0.46, 0.28);
    a.bar(lamp, s * 4.16, 4.45, 0.645, 1.86, 0.137, 0.04);
    for (let j = 0; j < 3; j++) {
      const x = s * (5.56 + j * 0.35);
      a.hose([m.ochre, m.alloy, m.crimsonTrim][j], 0.102, [x, 0.06, 0.63],
        [x, 3.7 + j * 0.32, 0.63], [x + s * 0.27, 4.12 + j * 0.32, 0.63],
        [s * 7.85, 4.12 + j * 0.32, 0.63]);
      for (const y of [0.46, 2.07, 3.48]) a.add(m.darkSteel,
        new THREE.CylinderGeometry(0.148, 0.148, 0.16, 10), x, y, 0.63);
    }
    a.plate(m.darkSteel, s * 7.36, 2.35, 0, 1.54, 0.91, 0.41);
    a.add(m.serial, new THREE.PlaneGeometry(1.29, 0.645), s * 7.36, 2.35, 0.21);
  }
  const fan = blades.finish();
  fan.position.set(0, 2.65, 0.696);
  const far = new Assembly();
  far.bar(m.alloy, 0, 2.62, 0, 11.8, 5.22, 0.32);
  far.disc(m.darkSteel, 0, 2.65, 0.32, 2.15, 0.2, 20);
  for (const s of [-1, 1]) {
    far.bar(m.darkSteel, s * 4.16, 2.23, 0.23, 1.84, 3.43, 0.3);
    far.bar(lamp, s * 4.16, 4.45, 0.23, 1.86, 0.137, 0.15);
  }
  return { housing: a.finish(), fan, distant: far.finish() };
}

export function shutterFace(m: MaterialLibrary, height: number, side: number) {
  const a = new Assembly();
  a.plate(m.darkSteel, 0, 0, 0, 0.998, height, 0.302, 0.078);
  a.plate(m.alloy, 0, 0, 0.15, 0.923, height - 0.09, 0.087, 0.11);
  a.plate(m.enamel, -side * 0.057, 0, 0.2, 0.73, height - 0.155, 0.094, 0.108);
  a.plate(m.darkSteel, -side * 0.05, 0, 0.255, 0.53, 0.54, 0.049, 0.097);
  for (const s of [-1, 1]) {
    a.bar(m.ochre, -side * 0.035, s * 0.088, 0.289, 0.278, 0.081, 0.034, -side * s * 0.67);
    a.bar(m.darkSteel, 0, s * (height / 2 - 0.18), 0.251, 0.46, 0.052, 0.026);
    for (const x of [-0.31, 0.31]) a.disc(m.alloy, x, s * (height / 2 - 0.21), 0.251, 0.037, 0.037, 6);
  }
  for (let i = -2; i <= 2; i++) a.bar(m.ochre, side * 0.393, i * 0.15, 0.202, 0.087, 0.089, 0.033);
  const face = a.finish();
  face.rotation.y = -Math.PI / 2;
  return face;
}
export function reactorHousing(m: MaterialLibrary, stage: number, escort: boolean) {
  const a = new Assembly();
  // The door rails sit behind the traveling leaves. Local X is the lateral axis.
  for (const s of [-1, 1]) {
    if (escort) {
      a.plate(m.alloy, s * 0.98, 0, -0.045, 0.8, 1.02, 0.17, 0.2);
      for (let i = -2; i <= 2; i++) a.bar(m.darkSteel, s * 0.99, i * 0.134, 0.062, 0.54, 0.07, 0.06);
    } else if (stage === 0) {
      a.ring(m.alloy, s * 1.12, 0.5, 0.022, 0.466, 0.041);
      a.plate(m.darkSteel, s * 0.7, 1.205, -0.36, 0.6, 0.51, 0.42, 0.09);
      for (let i = -1; i <= 1; i++) a.bar(m.alloy, s * 0.79, 1.205 + i * 0.113, -0.126, 0.31, 0.05, 0.1);
      for (let i = 0; i < 3; i++) {
        a.plate(m.alloy, s * (0.29 + 0.57 * i), -0.95, 0.685, 0.46, 0.55, 0.121, 0.086);
        for (const h of [-0.15, 0.15]) a.disc(m.darkSteel, s * (0.29 + 0.57 * i), -0.95 + h, 0.76, 0.044, 0.04, 6);
      }
    } else if (stage === 1) {
      a.plate(m.alloy, s * 1.41, 0.29, -0.07, 0.46, 2.18, 0.24, 0.11);
      a.hose(m.ochre, 0.087, [s * 0.42, 1.04, -0.01], [s * 1.16, 1.02, 0.08],
        [s * 1.42, 0.75, 0.08], [s * 1.42, 0.04, 0.08], [s * 1.4, -0.51, -0.12]);
      for (let i = 0; i < 5; i++) a.bar(m.darkSteel, s * 1.41, -0.39 + i * 0.266, 0.113, 0.34, 0.076, 0.164);
      for (let i = 0; i < 6; i++) a.bar(m.alloy, s * (0.09 + 0.158 * i), 0.985, 0.029, 0.073, 0.34, 0.161, s * 0.29);
    } else if (stage === 2) {
      a.plate(m.alloy, s * 1.06, 0.025, -0.09, 0.62, 1.17, 0.24, 0.24);
      for (let i = -2; i <= 2; i++) a.bar(m.darkSteel, s * 1.078, 0.04 + 0.141 * i, 0.056, 0.415, 0.079, 0.059, s * 0.3);
      a.bar(m.enamel, s * 0.62, 0.649, -0.01, 1.1, 0.078, 0.18, -s * 0.12);
    } else {
      a.plate(m.alloy, s * 2.13, 0.18, -0.08, 0.884, 2.87, 0.32, 0.235);
      a.plate(m.darkSteel, s * 2.13, 0.18, 0.073, 0.66, 2.42, 0.119, 0.18);
      for (let i = -5; i <= 5; i++) a.bar(m.ochre, s * 2.13, 0.18 + i * 0.194, 0.14, 0.48, 0.067, 0.068);
      for (const y of [-0.993, 0.993]) a.plate(m.alloy, s * 0.85, y, -0.1, 1.68, 0.17, 0.31);
      a.hose(m.darkSteel, 0.095, [s * 2, 1.52, 0], [s * 1.27, 1.49, 0.05],
        [s * 0.79, 1.22, -0.006], [s * 0.43, 1.09, -0.133]);
    }
  }
  const frame = a.finish();
  frame.rotation.y = -Math.PI / 2;
  return frame;
}
