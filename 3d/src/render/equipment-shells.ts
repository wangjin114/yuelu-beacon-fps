import * as THREE from "three";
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
    uv.setXY(i, pos.getX(i) < 0 ? u : 1 - u, (pos.getY(i) - bounds.min.y) / (bounds.max.y - bounds.min.y));
  }
  return new THREE.Mesh(geometry, finish);
}

export function finishEquipment(
  rifle: THREE.Group, scatter: THREE.Group, pulse: THREE.Group, launcher: THREE.Group,
  dagger: THREE.Group, mats: MaterialLibrary
): void {
  const enamel = new THREE.MeshStandardMaterial({ color: "#af9e81", roughness: 0.48, metalness: 0.25 });
  const ceramic = panelFinish("#c2cfcb", "PULSE");
  const copper = panelFinish("#ab7355", "ARC");

  const fieldPaint = panelFinish("#a99a7d", "YL / 01");
  // The reflecting surfaces occupy a small part of the viewport.
  for (const finish of [fieldPaint, ceramic, copper, enamel]) {
    finish.envMap = mats.daylight;
    finish.envMapIntensity = 0.65;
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

  // A braided wrap follows the palm grip, leaving the illuminated blade unobstructed.
  const wraps: THREE.BufferGeometry[] = [];
  for (const winding of [-1, 1]) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 64; i++) {
      const t = i / 64, angle = winding * t * Math.PI * 8;
      points.push(new THREE.Vector3(0.015 * Math.cos(angle), 0.019 * Math.sin(angle), -0.045 + 0.115 * t));
    }
    wraps.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),64,0.0024,5,false));
  }
  dagger.add(new THREE.Mesh(mergeGeometries(wraps)!, mats.fdeTan));
}
