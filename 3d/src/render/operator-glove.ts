import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clawCuff } from "./beacon-claw.ts";
import type { MaterialLibrary } from "./materials.ts";

type Point = [number, number, number];
type Section = [number, number, number, number, number];

// Each section describes a centre and the two radii of a rounded cross section.
// Coordinates here are in millimetres so small seams and fingertip tapers are legible.
function loft(path: Section[], axis: Point, power = 0.81) {
  const pos: number[] = [], uv: number[] = [], indices: number[] = [];
  const guides = path.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const n = 24;
  const rounded = (v: number) => Math.sign(v) * Math.abs(v) ** power;
  for (let i = 0; i < path.length; i++) {
    const centre = guides[i];
    const tangent = guides[Math.min(path.length - 1, i + 1)].clone()
      .sub(guides[Math.max(0, i - 1)]).normalize();
    const v = tangent.clone().cross(new THREE.Vector3(...axis)).normalize();
    const u = v.clone().cross(tangent);
    for (let j = 0; j < n; j++) {
      const angle = j * Math.PI * 2 / n;
      const p = centre.clone().addScaledVector(u, rounded(Math.cos(angle)) * path[i][3])
        .addScaledVector(v, rounded(Math.sin(angle)) * path[i][4]);
      pos.push(p.x / 1000, p.y / 1000, p.z / 1000);
      uv.push(j / n, i / (path.length - 1));
      if (i === 0) continue;
      const a = (i - 1) * n + j, b = (i - 1) * n + (j + 1) % n;
      indices.push(a, b, a + n, b, b + n, a + n);
    }
  }
  const last = (path.length - 1) * n;
  for (let j = 1; j < n - 1; j++)
    indices.push(0, j + 1, j, last, last + j, last + j + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// The base flares into the palm. Two narrow accordion folds follow the
// finger joints, followed by a flatter, rounded pad at the fingertip.
function digit(points: Point[], radius: number, axis: Point) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const rings = [[0,1.09],[0.09,1.11],[0.18,1.04],[0.26,1],[0.295,0.96],
    [0.315,1.01],[0.338,0.93],[0.36,0.99],[0.387,0.95],[0.435,1],[0.52,0.98],
    [0.585,0.93],[0.628,0.9],[0.65,0.94],[0.675,0.85],[0.7,0.92],[0.74,0.9],
    [0.81,0.88],[0.885,0.84],[0.93,0.75],[0.966,0.58],[0.991,0.35],[1,0.13]];
  const sections: Section[] = rings.map(([t, scale]) => {
    const p = curve.getPointAt(t);
    return [p.x, p.y, p.z, radius * scale, radius * scale * (1.08 - 0.16 * t)];
  });
  const g = loft(sections, axis, 0.78);
  // Project across each section instead of wrapping a visible UV seam
  // around the thumb as it turns. The pattern follows the joint spacing.
  const uv = g.getAttribute("uv");
  const n = uv.count / rings.length;
  for (let i = 0; i < uv.count; i++) {
    const u = Math.cos(2 * Math.PI * (i % n) / n);
    uv.setXY(i, 0.5 + 0.49 * Math.sign(u) * Math.abs(u) ** 0.78, rings[Math.floor(i / n)][0]);
  }
  return g;
}

function dorsalPanel(rows: Section[], axis: Point) {
  const panel = loft(rows,axis,0.77);
  const p = panel.getAttribute("position"), uv = panel.getAttribute("uv");
  const n = uv.count / rows.length;
  for (let i = 0; i < uv.count; i++) {
    const u = Math.cos(2 * Math.PI * (i % n) / n);
    const edge = Math.sign(u) * Math.abs(u) ** 0.77;
    const row = rows[Math.floor(i / n)];
    // Wrap the suede down onto the sides of the glove.
    p.setY(i,p.getY(i) - 0.00016 * row[3] * edge ** 2);
    uv.setX(i,0.5 + 0.495 * edge);
  }
  panel.computeVertexNormals();
  return panel;
}

// Bake contact shadows in the neutral pose before batching. Each patch
// receives shade only from neighbouring surfaces on its outward side.
function shadeContacts(parts: THREE.BufferGeometry[]) {
  const samples: number[] = [];
  for (const part of parts) {
    const p = part.getAttribute("position");
    for (let i = 0; i < p.count; i += 7) samples.push(p.getX(i),p.getY(i),p.getZ(i));
  }
  for (const part of parts) {
    const p = part.getAttribute("position"), n = part.getAttribute("normal");
    const colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      let shadow = 0;
      for (let j = 0; j < samples.length; j += 3) {
        const dx = samples[j]-x, dy = samples[j+1]-y, dz = samples[j+2]-z;
        const d2 = dx*dx + dy*dy + dz*dz;
        if (d2 > 0.0004) continue;
        const facing = dx*nx + dy*ny + dz*nz;
        if (facing > 0) shadow += (1 - d2/0.0004) * facing / (d2 + 0.000018);
      }
      const brightness = 0.32 + 0.68 / (1 + 0.002 * shadow);
      colors.fill(brightness, i * 3, i * 3 + 3);
    }
    part.setAttribute("color", new THREE.BufferAttribute(colors,3));
  }
}

// Curl the middle and end joints at different rates. The rings embedded
// in the palm stay fixed, including their normals, through the full blend.
function addFingerCurl(g: THREE.BufferGeometry, digits: THREE.BufferGeometry[]) {
  const bent = g.clone();
  const points = bent.getAttribute("position"), uv = bent.getAttribute("uv");
  const vertex = new THREE.Vector3(), hinge = new THREE.Vector3();
  let start = 0;
  for (const [finger, part] of digits.entries()) {
    const end = start + part.getAttribute("position").count;
    for (const [at, angle] of [[0.65, 0.26], [0.338, 0.38]]) {
      hinge.set(0,0,0);
      let count = 0;
      for (let i = start; i < end; i++) {
        if (Math.abs(uv.getY(i) - at) < 0.001) {
          hinge.add(vertex.fromBufferAttribute(points, i));
          count++;
        }
      }
      if (count === 0) throw new Error("Missing finger joint ring");
      hinge.divideScalar(count);
      for (let i = start; i < end; i++) {
        const flex = THREE.MathUtils.smoothstep(uv.getY(i), at-0.09, at+0.09);
        if (!flex) continue;
        const a = -angle * flex * [0.78, 1, 1.08, 0.94][finger];
        const y = points.getY(i) - hinge.y, z = points.getZ(i) - hinge.z;
        points.setY(i, hinge.y + y*Math.cos(a) - z*Math.sin(a));
        points.setZ(i, hinge.z + y*Math.sin(a) + z*Math.cos(a));
      }
    }
    start = end;
  }
  bent.computeVertexNormals();
  g.morphAttributes.position = [points];
  g.morphAttributes.normal = [bent.getAttribute("normal")];
}

export type GlovePose = "guard" | "claw" | "support" | "grip";

export function operatorGlove(pose: GlovePose, m: MaterialLibrary) {
  const root = new THREE.Group();
  const fingers = new THREE.Group();
  const leather: THREE.BufferGeometry[] = [], padding: THREE.BufferGeometry[] = [];
  const digits: THREE.BufferGeometry[] = [], trim: THREE.BufferGeometry[] = [];
  const thumbs: THREE.BufferGeometry[] = [], panels: THREE.BufferGeometry[] = [];
  const across: Point = [1, 0, 0];
  const along: Point = [0, 0, 1];
  if (pose === "claw") {
    // Build the closed hand in the plane of its knuckles, then turn the
    // whole glove into the artwork frame. The sleeve seam stays invariant.
    const roll = -0.49;
    const wrist = clawCuff.clone().multiplyScalar(1000).applyAxisAngle(new THREE.Vector3(0,0,1), -roll);
    leather.push(loft([
      [wrist.x+6,wrist.y+3,wrist.z,24,20],[wrist.x,wrist.y,wrist.z,30,23],
      [47,23,7,33,22],[40,16,4,36,23],[34,8,1,39,21],[29,-2,0,39,17],
      [24,-10,-1,38,14],[19,-16,-1,33,10],[15,-18,-1,27,7]
    ],along));
    // The index curves through the ring and rests just under the thumb.
    digits.push(digit([[24,-4,-28],[15,-17,-34],[0,-17,-38],[-10,-9,-40],
      [-16,3,-39],[-21,14,-38],[-22,22,-32],[-16,26,-26],[-6,26,-24]],10.7,along));
    for (let i = 0; i < 3; i++) {
      const z = [-13,7,25][i], x = [-27,-25,-19][i];
      const r = [11.2,10.7,9.2][i], end = [11,9,7][i];
      const curl = [0,1,3.2][i];
      digits.push(digit([
        [26,-6,z+2],[19,-18,z],[6+curl,-22,z-1],[-9+curl,-22,z-2],
        [x+3,-15,z-2],[x,-3,z-1],[x+1,9,z],
        [x+7,19-curl,z+1],[-9+curl,24-curl,z+2],
        [2+curl,21-curl,z+2-curl],[end,13-curl,z+2-curl]
      ],r,along));
      padding.push(loft([[x+3,-22,z-2,5,1.8],[x-6,-16,z-2,7,2.8],
        [x-r,-6,z-1,7.6,2.8],[x-r,2,z,7,2.1],[x-8,9,z+1,5,1.7]],along));
      trim.push(loft([[x-r-1.5,-6,z-6,1,1],[x-r-2.8,-5,z-1,1.2,1],
        [x-r-1.5,-4,z+4,1,1]],[0,1,0]));
    }
    // Build out both palm pads. Their contours converge at the wrist,
    // leaving room for the fingers to curl in from the opposite side.
    leather.push(loft([[56,30,16,13,10],[45,28,16,17,15],[34,26,16,20,17],
      [23,24,14,20,17],[13,23,11,20,15],[5,22,10,17,12],[-3,19,8,12,7]],along));
    leather.push(loft([[51,30,-6,15,15],[40,32,-9,22,17],[29,33,-10,25,19],
      [19,34,-11,25,17],[9,35,-12,22,15],[-1,34,-14,16,11],[-10,29,-17,10,9]],along));
    thumbs.push(digit([[32,32,-17],[22,36,-23],[12,41,-28],[-1,43,-25],
      [-11,41,-17],[-17,38,-6],[-19,31,4]],13,along));
    panels.push(dorsalPanel([[50,45,2,16,2],[43,49,2,20,4],[35,51,0,21,5],
      [26,52,-4,21,5],[17,51,-9,20,5],[10,50,-14,17,4],[4,48,-20,11,2]],along));
    for (const g of [...leather,...digits,...padding,...trim,...thumbs,...panels]) g.rotateZ(roll);
  } else if (pose === "guard") {
    // Stagger the knuckles, shortening and curling the fingers towards the little finger.
    leather.push(loft([
      [0,-15,8,27,21],[0,-14,-5,30,22],[2,-13,-15,32,22],[1,-12,-24,35,22],
      [-2,-11,-43,39,21],[-3,-11,-59,40,19],[-1,-12,-69,32,14],[7,-13,-76,21,9]
    ], across));
    digits.push(digit([[22,-11,-51],[26,-6,-74],[33,1,-99],[39,-4,-121],[42,-16,-136]],9.8,across));
    digits.push(digit([[5,-11,-56],[4,-5,-82],[4,-4,-108],[6,-17,-129],[10,-33,-139]],10.2,across));
    digits.push(digit([[-14,-12,-55],[-17,-8,-80],[-18,-12,-102],[-15,-30,-119],[-9,-47,-121]],9.6,across));
    digits.push(digit([[-30,-14,-49],[-35,-14,-70],[-36,-19,-88],[-31,-33,-100],[-24,-46,-101]],8.4,across));
    // The web under the index blends back into the heel of the palm.
    leather.push(loft([[9,-16,-3,17,13],[19,-18,-18,21,17],[28,-20,-33,20,18],
      [33,-21,-48,17,14],[36,-20,-58,11,11],[35,-17,-68,6,7]],across));
    thumbs.push(digit([[20,-20,-20],[33,-21,-36],[47,-19,-48],
      [59,-14,-63],[64,-8,-77],[64,-6,-92]],12.1,[0.92,0.2,0.64]));
    panels.push(dorsalPanel([[0,5,-3,22,2],[0,7,-10,27,4],[0,8,-21,32,6],
      [-1,9,-33,35,6],[-2,9,-45,37,5],[-3,7,-54,36,4],[-3,5,-62,32,3]],across));
    for (let i = 0; i < 4; i++) {
      const x = [23,5,-14,-30][i], z = [-78,-83,-78,-70][i], y = [6,6,3,-3][i];
      const crown = [10.5,12,11,6][i];
      padding.push(loft([[x*0.91,7,z+33,5,1.6],[x*0.96,crown,z+25,7.5,4],
        [x,crown,z+19,8.2,5.7],[x,crown-0.6,z+14,8.3,5.5],
        [x,y+2,z+6,7.5,3.5],[x,y-1,z,5,1.5]],across));
      for (const offset of [16,21]) {
        trim.push(loft([[x-5,crown+3.7,z+offset,0.9,0.8],[x-3,crown+5,z+offset,1.1,0.9],
          [x,crown+5.45,z+offset,1.25,1],[x+3,crown+5,z+offset,1.1,0.9],
          [x+5,crown+3.7,z+offset,0.9,0.8]],along));
      }
    }
  } else {
    const right = pose === "grip";
    const side = right ? 1 : -1;
    // The four fingers leave the palm in a staggered arch around the contact line.
    leather.push(loft([
      [0,-15,7,28,21],[side*4,-14,-6,30,22],[side*9,-12,-23,29,24],
      [side*14,-10,-42,25,25],[side*16,-11,-61,21,22],
      [side*17,-13,-75,18,17],[side*16,-13,-83,10,10]
    ], across));
    for (let i = 0; i < 4; i++) {
      const z = [-76,-57,-38,-20][i], r = [10.2,10.4,9.8,8.9][i];
      const reach = [1,1.05,0.95,0.81][i];
      digits.push(digit([
        [side*19,-14,z],[side*17,-26,z-1],[side*4,-37,z-3],
        [-side*16,-38,z-3],[-side*34*reach,-28,z-2],
        [-side*(right ? 37 : 49)*reach,right ? -9 : -6,z],
        [-side*(right ? 30 : 57)*reach,right ? 2 : 9,z+1]
      ],r,along));
      trim.push(loft([[side*13,-37,z-3,5,1.1],[side*4,-46.7,z-3,6,1.25],
        [-side*8,-48,z-3,5.2,1.2],[-side*17,-45,z-3,4,1]],along));
      padding.push(loft([[side*28,1,z,6,3],[side*34,-10,z,8,4.1],
        [side*31,-22,z,7,3.6],[side*19,-32,z,6,2]],along));
    }
    thumbs.push(digit(right
      ? [[8,-3,-7],[-5,5,-18],[-16,10,-34],[-23,9,-54],[-22,2,-73],[-16,-3,-85]]
      : [[-7,-5,-9],[1,9,-21],[10,18,-42],[14,21,-64],[15,20,-87],[14,13,-103]],
    13.4, [0,1,0]));
    panels.push(dorsalPanel([[side*6,5,-4,15,3],[side*10,9,-15,20,5],
      [side*15,12,-29,22,5],[side*18,13,-44,21,5],[side*20,10,-58,17,4],
      [side*21,5,-70,12,3]],across));
  }
  shadeContacts([...leather, ...digits, ...thumbs, ...padding, ...panels]);
  const seams = new THREE.Mesh(mergeGeometries(trim), m.polymer);
  root.add(new THREE.Mesh(mergeGeometries(thumbs), m.fingerPanel));
  if (panels.length) root.add(new THREE.Mesh(mergeGeometries(panels), m.backPanel));
  root.add(new THREE.Mesh(mergeGeometries(leather), m.gloveLeather));
  root.add(new THREE.Mesh(mergeGeometries(padding), m.gloveSuede));
  const joint = new THREE.Vector3();
  if (pose === "support") joint.set(-0.017,-0.021,-0.05);
  if (pose === "guard") joint.set(0,-0.011,-0.059);
  fingers.position.copy(joint);
  if (pose === "guard") root.add(seams);
  else {
    seams.position.copy(joint).negate();
    fingers.add(seams);
  }
  const geometry = mergeGeometries(digits).translate(-joint.x, -joint.y, -joint.z);
  if (pose === "guard") addFingerCurl(geometry, digits);
  const digitMesh = new THREE.Mesh(geometry, m.fingerPanel);
  fingers.add(digitMesh);
  root.add(fingers);
  return { root, fingers, digitMesh };
}
