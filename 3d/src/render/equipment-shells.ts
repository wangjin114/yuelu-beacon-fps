import * as THREE from "three";
import { panel } from "./machinery.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { MaterialLibrary } from "./materials.ts";

// Paint and stamp in panel space so details keep their proportions on each face.
function panelFinish(base: string, mark: string) {
  const sheet = document.createElement("canvas");
  sheet.width = 512;
  sheet.height = 160;
  const ctx = sheet.getContext("2d")!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  for (let i = 1; i <= 2100; i++) {
    const x = ((i * 349) ^ (i >>> 2)) % 512;
    const y = ((i * 97) ^ (i >>> 3)) % 160;
    ctx.fillStyle = i % 3 ? "rgba(19,23,22,0.13)" : "rgba(242,237,211,0.3)";
    ctx.fillRect(x, y, i % 37 === 0 ? 9 : 1.4, 1);
  }
  // Layered ceramic paint, panel seams, inspection marks and worn enamel.
  ctx.fillStyle = "#202d34";
  ctx.beginPath();
  ctx.moveTo(0, 58); ctx.lineTo(105, 58); ctx.lineTo(146, 94); ctx.lineTo(265, 94);
  ctx.lineTo(305, 160); ctx.lineTo(0, 160); ctx.fill();
  ctx.fillStyle = "#e69841";
  ctx.fillRect(0, 52, 111, 5);
  for (let i = 0; i < 6; i++) ctx.fillRect(23 + 10 * i, 77, 6, 16);
  ctx.fillStyle = "#a6c9c6";
  ctx.font = "bold 17px monospace"; ctx.fillText("BEACON", 18, 127);
  ctx.strokeStyle = "#172a32"; ctx.lineWidth = 4;
  for (const x of [186, 365]) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x - 21, 65); ctx.lineTo(x + 11, 116);
    ctx.lineTo(x + 11, 160); ctx.stroke();
  }
  for (const x of [14, 175, 211, 385, 493]) for (const y of [17, 142]) {
    ctx.fillStyle = "#233039"; ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#99a49e"; ctx.fillRect(x - 3.5, y - 1, 7, 2);
  }
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = i % 3 ? "#f3eee68c" : "#21262572";
    ctx.fillRect((i * 13.745) % 512, (i * 7.51) % 6 + (i % 2) * 153, 3, 1.3);
  }
  ctx.fillStyle = "#353c39";
  ctx.beginPath();
  ctx.moveTo(10, 10); ctx.lineTo(161, 10); ctx.lineTo(130, 44); ctx.lineTo(10, 44);
  ctx.fill();
  ctx.fillStyle = "#e6dab9";
  ctx.font = "bold 21px monospace";
  ctx.fillText(mark, 22, 34);
  ctx.strokeStyle = "rgba(42,48,44,0.65)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(186, 13); ctx.lineTo(450, 13); ctx.lineTo(485, 46); ctx.stroke();
  ctx.fillStyle = "#ca7d3b";
  for (let x = 420; x < 475; x += 13) ctx.fillRect(x, 103, 7, 22);
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.28 });
}

// Cast outer panels are drawn in side elevation. Open slots reveal the darker inner body.
function sculptedPanel(profile: number[][], width: number, slots: number[][], finish: THREE.Material) {
  const outline = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(-z, y)));
  for (const [z, y, length, height] of slots) {
    const hole = new THREE.Path();
    hole.absellipse(-z, y, length / 2, height / 2, 0, Math.PI * 2, true, -0.17);
    outline.holes.push(hole);
  }
  const geometry = new THREE.ExtrudeGeometry(outline, {
    depth: width, bevelEnabled: true, bevelSegments: 2, bevelSize: 0.0022, bevelThickness: 0.0026,
    curveSegments: 8
  }).translate(0, 0, -width / 2).rotateY(Math.PI / 2);
  const bounds = new THREE.Box3().setFromBufferAttribute(geometry.attributes.position as THREE.BufferAttribute);
  const pos = geometry.attributes.position, uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getZ(i) - bounds.min.z) / (bounds.max.z - bounds.min.z);
    const face = Math.abs(geometry.attributes.normal.getX(i)) > 0.6;
    const v = face ? (pos.getY(i) - bounds.min.y) / (bounds.max.y - bounds.min.y)
      : 0.77 + 0.14 * pos.getX(i) / width;
    uv.setXY(i, face && pos.getX(i) >= 0 ? 1 - u : u, v);
  }
  return new THREE.Mesh(geometry, finish);
}

export function finishEquipment(
  rifle: THREE.Group, scatter: THREE.Group, pulse: THREE.Group, launcher: THREE.Group,
  mats: MaterialLibrary
): void {
  const enamel = new THREE.MeshStandardMaterial({ color: "#83918a", roughness: 0.48, metalness: 0.25 });
  const ceramic = panelFinish("#c2cfcb", "PULSE");
  const copper = panelFinish("#ab7355", "ARC");

  const fieldPaint = panelFinish("#b5bda8", "YL / 01");
  // The reflecting surfaces occupy a small part of the viewport.
  for (const finish of [fieldPaint, ceramic, copper, enamel]) {
    finish.normalMap = mats.enamel.normalMap;
    finish.roughnessMap = mats.enamel.roughnessMap;
    finish.metalnessMap = mats.enamel.metalnessMap;
  }
  rifle.add(sculptedPanel([
    [-0.08,0.044],[-0.24,0.049],[-0.34,0.04],[-0.36,0.014],
    [-0.30,-0.012],[-0.20,-0.025],[-0.10,-0.016],[-0.07,0.003]
  ], 0.059, [[-0.19,0.018,0.10,0.021]], fieldPaint));
  rifle.add(sculptedPanel([
    [-0.35,0.038],[-0.45,0.045],[-0.64,0.032],[-0.66,0.005],[-0.59,-0.012],[-0.38,-0.018]
  ], 0.058, [-0.415,-0.48,-0.545,-0.61].map(z => [z,0.014,0.039,0.02]), fieldPaint));

  scatter.add(sculptedPanel([
    [-0.105,0.036],[-0.20,0.056],[-0.37,0.048],[-0.43,0.016],
    [-0.39,-0.028],[-0.24,-0.041],[-0.12,-0.021]
  ], 0.072, [[-0.23,0.016,0.125,0.024]], copper));
  pulse.add(sculptedPanel([
    [-0.12,0.049],[-0.28,0.056],[-0.40,0.035],[-0.72,0.036],
    [-0.77,0.022],[-0.70,-0.006],[-0.49,0.004],[-0.31,-0.035],[-0.16,-0.031]
  ], 0.066, [[-0.26,0.014,0.12,0.023],[-0.49,0.02,0.069,0.012],[-0.62,0.021,0.085,0.011]], ceramic));

  // Broken circumferential pads leave short dark seams around the launcher sleeve.
  const pads: THREE.BufferGeometry[] = [];
  for (let sector = 0; sector < 6; sector++) {
    const profile = [[-0.15,0.042],[-0.125,0.048],[0.10,0.048],[0.15,0.041]];
    pads.push(new THREE.LatheGeometry(profile.map(([z, radius]) => new THREE.Vector2(radius, z)),
      8, sector * Math.PI / 3, Math.PI / 3 - 0.065).rotateX(Math.PI / 2).translate(0,0.018,-0.22));
  }
  launcher.add(new THREE.Mesh(mergeGeometries(pads)!, enamel));

  // Color bands and raised ceramic insets identify the four silhouettes at a glance.
  for (const [group, width, y, z, accent] of [
    [rifle, 0.033, 0.021, -0.146, mats.ochre], [scatter, 0.039, 0.018, -0.162, mats.brass],
    [pulse, 0.036, 0.019, -0.16, mats.ice]
  ] as const) {
    const parts = trim(group);
    for (const side of [-1, 1]) {
      parts.stripe(mats.polymer, side * width, y, z, 0.004, 0.027, 0.048);
      for (let i = 0; i < 4; i++) parts.stripe(accent, side * (width + 0.0022), y,
        z - 0.014 + i * 0.009, 0.001, 0.013, 0.004);
      parts.stripe(mats.alloy, side * width, y - 0.017, z - 0.044, 0.004, 0.005, 0.131);
    }
    parts.finish();
  }
  const bands = trim(launcher);
  for (const z of [-0.349, -0.245, -0.121, -0.094]) {
    bands.add(mats.polymer, new THREE.CylinderGeometry(0.0494, 0.0494, 0.015, 32, 1, true)
      .rotateX(Math.PI / 2).translate(0, 0.018, z));
    bands.add(mats.ochre, new THREE.TorusGeometry(0.049, 0.0016, 5, 32).translate(0, 0.018, z));
  }
  bands.finish();
}

// All accent pieces are rigid decoration. Merge them within their own animated parent.
function trim(parent: THREE.Group) {
  const surfaces = new Map<THREE.Material, THREE.BufferGeometry[]>();
  function add(mat: THREE.Material, geometry: THREE.BufferGeometry) {
    const parts = surfaces.get(mat) ?? [];
    parts.push(geometry.index ? geometry.toNonIndexed() : geometry);
    surfaces.set(mat, parts);
  }
  function stripe(mat: THREE.Material, x: number, y: number, z: number,
    w: number, h: number, d: number, angle = 0) {
    add(mat, new THREE.BoxGeometry(w, h, d).rotateZ(angle).translate(x, y, z));
  }
  function finish() {
    for (const [mat, pieces] of surfaces) parent.add(new THREE.Mesh(mergeGeometries(pieces)!, mat));
  }
  return { add, stripe, finish };
}

export function finishFrame(parent: THREE.Group, m: MaterialLibrary, width: number, height: number) {
  const { add, stripe, finish } = trim(parent);
  for (const side of [-1, 1]) {
    const x = side * (width / 2 + 0.001);
    stripe(m.darkSteel, x, 0, 0.029, 0.0038, height * 0.55, 0.0019);
    for (const dir of [-1, 1]) {
      add(m.alloy, new THREE.CylinderGeometry(0.00165, 0.00165, 0.0015, 8)
        .rotateX(Math.PI / 2).translate(x, dir * height * 0.244, 0.0302));
      stripe(m.darkSteel, x, dir * height * 0.244, 0.031, 0.002, 0.00058, 0.00023, dir * 0.5);
    }
    stripe(m.polymer, side * width * 0.556, 0, -0.002, 0.0038, height * 0.54, 0.043);
    for (let i = 0; i < 4; i++)
      stripe(m.alloy, side * width * 0.593, 0, -0.012 + i * 0.007, 0.0019, height * 0.41, 0.0024);
    stripe(m.ochre, side * width * 0.28, height / 2, 0.0296, 0.006, 0.002, 0.0009);
  }
  stripe(m.polymer, 0, -height / 2 - 0.003, 0.0297, 0.031, 0.006, 0.002);
  for (let i = 0; i < 3; i++)
    stripe(m.ice, -0.008 + i * 0.004, -height / 2 - 0.003, 0.0309, 0.0025, 0.0011, 0.0006);
  finish();
}

export function finishShield(parent: THREE.Group, m: MaterialLibrary) {
  const { add, stripe, finish } = trim(parent);
  for (const side of [-1, 1]) {
    const x = 0.256 * side;
    add(m.alloy, panel(0.182, 0.315, 0.028, 0.028).translate(x, -0.142, 0.026));
    add(m.polymer, panel(0.16, 0.266, 0.019, 0.026).translate(x, -0.145, 0.037));
    stripe(m.ochre, x, -0.032, 0.047, 0.118, 0.008, 0.003);
    for (let i = 0; i < 6; i++) {
      stripe(m.alloy, x, -0.107 - i * 0.027, 0.048, 0.115, 0.009, 0.009, side * 0.115);
    }
    stripe(m.alloy, side * 0.248, 0.158, 0.038, 0.012, 0.246, 0.012);
    stripe(m.ochre, side * 0.314, 0.155, 0.035, 0.008, 0.239, 0.008);
    for (let i = 0; i < 7; i++) stripe(m.darkSteel, side * 0.28, 0.082 + i * 0.022, 0.038, 0.043, 0.004, 0.009);
    for (const y of [0.048, 0.255, -0.031, -0.226]) {
      add(m.enamel, new THREE.CylinderGeometry(0.006, 0.006, 0.004, 6)
        .rotateX(Math.PI / 2).translate(side * 0.325, y, 0.043));
    }
  }
  stripe(m.alloy, 0, 0.032, 0.024, 0.55, 0.011, 0.012);
  stripe(m.ochre, 0, 0.023, 0.024, 0.48, 0.004, 0.008);
  add(m.alloy, new THREE.TorusGeometry(0.142, 0.009, 8, 48).translate(0, -0.18, 0.028));
  for (let i = 0; i < 16; i++) {
    const t = i * Math.PI / 8;
    stripe(i % 4 ? m.alloy : m.ochre, Math.sin(t) * 0.156, -0.18 + Math.cos(t) * 0.156,
      0.026, 0.012, 0.009, 0.007, -t);
  }
  finish();
}
