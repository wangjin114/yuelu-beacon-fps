import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { MaterialLibrary } from "./materials.ts";

// Shared local coordinates for the glove, the artwork and the viewmodel trail.
export const clawWrist = new THREE.Euler(1.34, -0.26, 0.54);
export const clawPivot = new THREE.Vector3(-0.014, -0.015, -0.062);
export const clawCuff = new THREE.Vector3(0, -0.015, 0).sub(clawPivot)
  .applyQuaternion(new THREE.Quaternion().setFromEuler(clawWrist).invert());
export const clawHeel = new THREE.Vector3(-0.018, 0, 0.042);
export const clawTip = new THREE.Vector3(-0.155, 0, 0.090);

// Two independent silhouette curves meet at one vertex. The return path goes
// around the opposite face so the crescent remains solid when the wrist rolls.
function crescent() {
  const inner = new THREE.CubicBezierCurve3(clawHeel, new THREE.Vector3(-0.044,0,0.091),
    new THREE.Vector3(-0.093,0,0.114), clawTip);
  const outer = new THREE.CubicBezierCurve3(new THREE.Vector3(0.012,0,0.042),
    new THREE.Vector3(-0.012,0,0.118), new THREE.Vector3(-0.072,0,0.145), clawTip);
  const pos: number[] = [], colors: number[] = [], ids: number[] = [], uv: number[] = [];
  const steps = 128, bands = 32, count = 2 * bands;
  const blue = new THREE.Color("#1641c8"), azure = new THREE.Color("#4fbaff");
  const indigo = new THREE.Color("#251380"), rim = new THREE.Color("#d8e8f8");
  const shade = new THREE.Color(), bronze = new THREE.Color("#e39957");
  for (let i = 0; i < steps; i++) {
    const t = i / steps, a = inner.getPoint(t), b = outer.getPoint(t);
    for (let j = 0; j < count; j++) {
      // Keep the highlight on a single row even as the facet tapers.
      const s = 1 - Math.abs(1 - j / bands);
      const bevel = 0.68 - 0.43 * t;
      const u = s <= 0.5 ? 2 * bevel * s : bevel + (2 * s - 1) * (1 - bevel);
      const point = a.clone().lerp(b, u);
      const facet = Math.min(u / bevel, 1 + 0.16 * (u - bevel), (1 - u) * 10);
      point.y = (j < bands ? 1 : -1) * facet * 0.0046 * (1 - t ** 2);
      pos.push(point.x, point.y, point.z);
      uv.push(t * 1.65, u * 0.58);

      // The long satin facet and the narrow, polished spine catch light differently.
      const grain = Math.sin(179*t + 3*Math.cos(97*u)) * Math.sin(74*u - 109*t);
      const wave = Math.sin(19*t + 2*Math.sin(6*u + 13*t) + grain*0.57);
      const glint = Math.exp(-(((t - 0.48 + u*0.12) * 6) ** 2));
      shade.copy(blue).lerp(azure, 0.26 + 0.21*wave + glint*0.38);
      shade.lerp(indigo, 0.25 * (1-wave) * (1-glint));
      shade.multiplyScalar(1.02 + 0.14*grain + 0.07*Math.sin(u*201 + t*9));
      if (s > 0.5) shade.multiplyScalar(0.52);
      if (s === 0.5) shade.lerp(azure, 0.83);
      if (s < 0.07) shade.lerp(rim, 0.32);
      if (s > 0.93) {
        shade.lerp(rim, 0.24);
        const fleck = Math.sin(wave * 1.6 + grain) + 0.47 * grain;
        if (fleck > 0.9) shade.lerp(bronze, (fleck - 0.9) * 1.6);
      }
      if (s === 0 || s === 1) shade.lerp(rim, 0.93);
      colors.push(shade.r, shade.g, shade.b);
      const k = i * count + j, next = i * count + (j + 1) % count;
      if (i > 0) ids.push(k - count, next - count, k, next - count, next, k);
      else ids.push(steps * count + 1, next, k);
      if (i === steps - 1) ids.push(k, next, steps * count);
    }
  }
  pos.push(...clawTip.toArray(), -0.001, 0, clawHeel.z);
  uv.push(1.65, 0.29, 0, 0.29);
  colors.push(rim.r, rim.g, rim.b, blue.r, blue.g, blue.b);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ids.reverse());
  g.computeVertexNormals();
  return g;
}

export function beaconClaw(m: MaterialLibrary) {
  const root = new THREE.Group();
  const blueSteel = new THREE.MeshStandardMaterial({
    color: "#365388", metalness: 0.62, roughness: 0.31
  });
  const face = new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: 0.6, roughness: 0.24, emissive: "#01051c",
    roughnessMap: m.gunmetal.roughnessMap, normalMap: m.gunmetal.normalMap,
    normalScale: new THREE.Vector2(0.29, 0.5)
  });
  root.add(new THREE.Mesh(crescent(), face));
  const grip = new THREE.Mesh(new RoundedBoxGeometry(0.029, 0.021, 0.079, 3, 0.007), m.polymer);
  grip.position.z = 0.01;
  root.add(grip);

  // Scalloped graphite cheek with a recessed blue liner.
  const cheek = new THREE.Shape();
  cheek.moveTo(-0.013, 0.02);
  cheek.quadraticCurveTo(-0.01, 0.036, -0.026, 0.043);
  cheek.lineTo(-0.026, 0.046);
  cheek.quadraticCurveTo(-0.017, 0.046, -0.006, 0.061);
  cheek.lineTo(0.002, 0.06);
  cheek.lineTo(0.015, 0.038);
  cheek.lineTo(0.013, 0.02);
  cheek.closePath();
  const shell = new THREE.ExtrudeGeometry(cheek, {
    depth: 0.016, bevelThickness: 0.002, bevelSize: 0.0015, bevelSegments: 3
  }).translate(0,0,-0.008).rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(shell, m.darkSteel));
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0045,0.0045,0.024,24), m.gunmetal);
  pin.position.set(-0.004,0,0.046);
  pin.add(new THREE.Mesh(new THREE.CylinderGeometry(0.0026,0.0026,0.025,6), m.polymer));
  root.add(pin);
  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.0057,0.0057,0.023,32), blueSteel);
  bezel.position.copy(pin.position);
  root.add(bezel);
  for (const side of [-1,1]) {
    const inset = new THREE.Mesh(shell, m.polymer);
    inset.scale.set(0.86,0.14,0.85);
    inset.position.set(0,side * 0.010,0.004);
    root.add(inset);
    // A fine blue chamfer separates the textured inset from the dark chassis.
    const lip = new THREE.Mesh(shell, blueSteel);
    lip.scale.set(0.92,0.08,0.92);
    lip.position.set(0,side * 0.0101,0.002);
    root.add(lip);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.018,0.004,12,56), m.gunmetal);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(-0.014,0,-0.040);
  ring.add(new THREE.Mesh(new THREE.TorusGeometry(0.014,0.0016,8,56), blueSteel));
  for (const side of [-1, 1]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.017,0.00065,6,56), m.alloy);
    rim.position.z = side * 0.0038;
    ring.add(rim);
  }
  root.add(ring);
  return root;
}
