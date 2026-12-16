import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { MaterialLibrary } from "./materials.ts";

type Row = [number, number, number]; // distance from wrist, transverse and dorsal radii

export function operatorArm(right: boolean, m: MaterialLibrary) {
  const root = new THREE.Group(), side = right ? 1 : -1;
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  function add(mat: THREE.Material, part: THREE.BufferGeometry) {
    if (mat.vertexColors && !part.hasAttribute("color")) {
      part.setAttribute("color",new THREE.Float32BufferAttribute(
        new Float32Array(part.getAttribute("position").count * 3).fill(1),3));
    }
    const batch = batches.get(mat);
    if (batch) batch.push(part);
    else batches.set(mat,[part]);
  }

  // An elliptical forearm, with a separate compression cuff. The ridges of
  // each fabric fold wander around the arm and taper off on the inner elbow.
  function shell(mat: THREE.Material, rows: Row[], drape = false) {
    const vertices: number[] = [], indices: number[] = [], uv: number[] = [], colors: number[] = [];
    const slices = drape ? 64 : 48, stride = slices + 1;
    if (drape) {
      // Round each ridge without flattening out the larger pleats.
      const profile = new THREE.CatmullRomCurve3(rows.map(row => new THREE.Vector3(...row)));
      rows = profile.getPoints((rows.length-1)*3).map(p => [p.x,p.y,p.z]);
    }
    const start = rows[0][0], length = rows[rows.length-1][0] - start;
    rows.forEach(([z, width, height], i) => {
      for (let j = 0; j <= slices; j++) {
        const u = j / slices, a = u * Math.PI * 2;
        const sn = Math.sin(a), cs = Math.cos(a);
        let r = 0, dz = 0, ao = 1;
        if (drape) {
          const falloff = THREE.MathUtils.smoothstep(z,37,67) * (1 - THREE.MathUtils.smoothstep(z,255,360));
          const theta = a + side * 0.34;
          dz = falloff * (8.2 * Math.sin(2*theta + z*0.026) + 3.9 * Math.cos(3*theta - z*0.032));
          const bias = z * 0.061 + 2.1 * Math.sin(theta * 2 + 0.017 * z);
          const fold = 0.54 + 0.46 * Math.sin(a*3.0 - 0.038*z);
          r = falloff * (1.5 * Math.cos(theta*5 + z*0.032) + 0.95 * Math.sin(9*a - z*0.04)
            - (3.6 + 1.3 * fold) * Math.pow(Math.max(0, Math.cos(bias)), 7)
            + 1.6 * Math.sin(theta*3 + 0.075*z) * fold);
          ao = THREE.MathUtils.clamp(0.97 + 0.043 * (r + width - 48 - z*0.048), 0.46, 1.13);
        }
        const x = (width+r)*cs, y = (height+r)*sn;
        vertices.push((x + side*(z*0.17 + 4*Math.sin(z/61))) / 1000,
          (y - 15 - z*0.12) / 1000, (z + dz - side*x*0.16 + y*0.12)/1000);
        uv.push(u, drape ? z/510 : (z-start)/length);
        colors.push(ao,ao,ao);
        if (!i || !j) continue;
        const k = i * stride + j;
        indices.push(k-stride-1,k-stride,k-1,k-1,k-stride,k);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
    geo.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
    if (drape) geo.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const normals = geo.getAttribute("normal");
    for (let i = 0; i < rows.length; i++) {
      const k = i * stride;
      const n = new THREE.Vector3().fromBufferAttribute(normals,k)
        .add(new THREE.Vector3().fromBufferAttribute(normals,k+slices)).normalize();
      normals.setXYZ(k,n.x,n.y,n.z); normals.setXYZ(k+slices,n.x,n.y,n.z);
    }
    add(mat, geo);
  }
  shell(m.gloveLeather,[[-12,27,21],[-7,30,23],[0,32,25],[9,33,26],[24,34,27],[40,36,30],[58,38,33]]);
  shell(m.webbing,[[1,31,24],[2,34,27],[4,35,28],[27,36,29],[30,36,28],[32,33,26]]);
  shell(m.sleeveFabric,[
    [29,32,26],[31,37,31],[35,40,34],[42,41,35],[46,39,33],[48,40,34],
    [51,46,39],[56,49,41],[63,50,43],[70,47,40],[74,45,38],
    [79,48,40],[88,52,44],[97,51,44],[104,49,42],[110,47,41],[115,50,44],
    [123,55,48],[136,56,49],[145,54,46],[151,50,44],[159,55,48],[170,58,51],
    [183,59,52],[194,57,51],[204,54,49],[211,57,53],[223,60,54],
    [245,61,55],[262,58,53],[281,61,55],[314,63,56],[338,61,55],[390,62,55],[600,68,59]
  ],true);

  // Hardware follows the tilt of the wrist, with a glove tab on the right
  // and a recessed field watch on the left.
  const mount = (g: THREE.BufferGeometry) => {
    if (!right) return g.rotateX(0.18).rotateZ(0.19).translate(-0.009,0.011,0.018);
    // Wrap the fastening tab around the same ellipse as the woven strap.
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const angle = 2.16 - p.getX(i) / 0.033;
      const z = p.getZ(i) + 0.016, h = p.getY(i) + 0.0019;
      const x = (0.0355 + h) * Math.cos(angle), y = (0.0285 + h) * Math.sin(angle);
      p.setXYZ(i, x + 0.235*z, y - 0.015 - 0.12*z, z - 0.16*x + 0.12*y);
    }
    g.computeVertexNormals();
    return g;
  };
  const block = (x: number, y: number, z: number, w: number, h: number, d: number) =>
    new RoundedBoxGeometry(w,h,d,right ? 4 : 2,0.0015).translate(x,y,z);
  if (right) {
    add(m.polymer,mount(block(0,0,0,0.032,0.006,0.021)));
    add(m.gloveSuede,mount(block(0,0.003,0,0.028,0.002,0.016)));
    for (let i = -1; i <= 1; i++)
      add(i === 1 ? m.ochre : m.polymer,mount(block(0,0,0,0.004,0.0016,0.012)
        .rotateY(-0.48).translate(0.007*i,0.004,0)));
  } else {
    add(m.polymer,mount(block(0,0,0,0.044,0.009,0.029)));
    add(m.darkSteel,mount(new THREE.CylinderGeometry(0.019,0.020,0.009,48).translate(0,0.005,0)));
    add(m.fieldDial,mount(new THREE.CircleGeometry(0.0165,48).rotateX(-Math.PI/2).translate(0,0.0096,0)));
    add(m.gunmetal,mount(new THREE.TorusGeometry(0.0176,0.0014,10,52).rotateX(Math.PI/2).translate(0,0.01,0)));
    add(m.alloy,mount(new THREE.TorusGeometry(0.0163,0.00036,6,56).rotateX(Math.PI/2).translate(0,0.0102,0)));
    for (const z of [-0.009,0,0.009]) {
      add(z ? m.gunmetal : m.ochre, mount(block(0.019,0.005,z,0.004,0.004,0.005)));
    }
    for (let i = 0; i < 36; i++)
      add(m.polymer,mount(block(0,0.006,0.0195,0.0017,0.005,0.0016).rotateY(i*Math.PI/18)));
  }
  for (const [mat, parts] of batches) {
    // Keep continuous cloth indexed. Only convert batches that combine
    // indexed shapes with the non-indexed hard-surface details.
    const batch = parts.some(g => !g.index) ? parts.map(g => g.index ? g.toNonIndexed() : g) : parts;
    root.add(new THREE.Mesh(batch.length === 1 ? batch[0] : mergeGeometries(batch),mat));
  }
  return root;
}
