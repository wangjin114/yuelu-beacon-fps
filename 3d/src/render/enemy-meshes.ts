import * as THREE from "three";
import { panel, reactorHousing, shutterFace } from "./machinery.ts";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { EnemyInstance, EnergyOrb } from "../types.ts";
import type { MaterialLibrary } from "./materials.ts";

export interface EnemyMeshHandle {
  id: number;
  root: THREE.Group;
  leftLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
  rotors: THREE.Object3D[];
  visorMat: THREE.MeshStandardMaterial;
  hullMat: THREE.MeshStandardMaterial;
  coreMesh?: THREE.Object3D;
  coreMat?: THREE.MeshStandardMaterial;
  shutterLeft?: THREE.Object3D;
  shutterRight?: THREE.Object3D;
  clawLeft?: THREE.Object3D;
  clawRight?: THREE.Object3D;
  laserLine: THREE.Line;
}

function bevelPlate(outline: number[][], depth: number, bevel: number, mat: THREE.Material): THREE.Mesh {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1
  });
  geo.translate(0, 0, -depth / 2);
  return new THREE.Mesh(geo, mat);
}

function makeFanRotor(radius: number, mat: THREE.Material): THREE.Group {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (let blade = 0; blade < 5; blade++) {
    const angle = blade * Math.PI * 2 / 5;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    // Each ribbon widens and sweeps back as it reaches the fan duct.
    const start = vertices.length / 3;
    for (const [x, y, z] of [
      [0.12, 0.04, -0.04], [0.12, -0.03, 0.08],
      [0.66, 0.06, -0.07], [0.61, -0.035, 0.17],
      [0.98, 0.04, 0.10], [0.91, -0.02, 0.30]
    ]) {
      vertices.push((x * cos - z * sin) * radius, y * radius, (x * sin + z * cos) * radius);
    }
    // Give the underside its own vertices and normals for views from below.
    vertices.push(...vertices.slice(start * 3, (start + 6) * 3));
    for (const index of [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4,
                         6, 8, 7, 7, 8, 9, 8, 10, 9, 9, 10, 11]) indices.push(start + index);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const uv: number[] = [];
  for (let i = 0; i < vertices.length; i += 3) {
    uv.push(0.5 + vertices[i] / (2 * radius), 0.5 + vertices[i + 2] / (2 * radius));
  }
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const rotor = new THREE.Group();
  rotor.add(new THREE.Mesh(geo, mat));
  return rotor;
}

// Batch rigid siblings by material, keeping leg joints and rotors as independent pivots.
function batchRigidParts(group: THREE.Group): void {
  const byMaterial = new Map<THREE.Material, THREE.Mesh[]>();
  for (const part of group.children) {
    if (!(part instanceof THREE.Mesh) || Array.isArray(part.material) || part.castShadow) continue;
    const parts = byMaterial.get(part.material) ?? [];
    parts.push(part);
    byMaterial.set(part.material, parts);
  }
  for (const [mat, parts] of byMaterial) {
    if (parts.length < 2) continue;
    const geos = parts.map(part => {
      part.updateMatrix();
      const geo = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
      return geo.applyMatrix4(part.matrix);
    });
    const merged = mergeGeometries(geos);
    geos.forEach(geo => geo.dispose());
    if (!merged) continue;
    group.remove(...parts);
    parts.forEach(part => part.geometry.dispose());
    group.add(new THREE.Mesh(merged, mat));
  }
}

// At this distance a unit occupies only a few pixels. Keep its outline and luminous sensor.
function addDistantModel(handle: EnemyMeshHandle, body: THREE.BufferGeometry[], lens: THREE.BufferGeometry): void {
  const detailed = new THREE.Group();
  detailed.add(...handle.root.children.slice());
  const silhouette = new THREE.Group();
  const hull = mergeGeometries(body)!;
  body.forEach(part => part.dispose());
  silhouette.add(new THREE.Mesh(hull, handle.hullMat), new THREE.Mesh(lens, handle.visorMat));
  const lod = new THREE.LOD();
  lod.addLevel(detailed, 0);
  lod.addLevel(silhouette, 60, 0.12);
  handle.root.add(lod);
}

export function createEnemyMesh(
  enemy: EnemyInstance,
  stageIndex: number,
  mats: MaterialLibrary
): EnemyMeshHandle {
  const root = new THREE.Group();
  const rotors: THREE.Object3D[] = [];

  const hullMat = new THREE.MeshStandardMaterial({
    color: enemy.type === "target" ? "#9d6a50" : "#75333b",
    map: mats.enamel.map, normalMap: mats.enamel.normalMap,
    roughnessMap: mats.enamel.roughnessMap, metalnessMap: mats.enamel.metalnessMap,
    roughness: 0.52, metalness: 0.48
  });

  const visorMat = new THREE.MeshStandardMaterial({
    color: "#ff473d",
    emissive: "#ff2a1f",
    emissiveIntensity: 1.9,
    roughness: 0.18,
    metalness: 0.35
  });

  // Infrared lowAim lock-on laser line (world space vertices updated per frame)
  const laserGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3()
  ]);
  const laserMat = new THREE.LineBasicMaterial({
    color: "#ff3b2f",
    transparent: true,
    opacity: 0.92
  });
  const laserLine = new THREE.Line(laserGeo, laserMat);
  laserLine.visible = false;
  laserLine.frustumCulled = false;

  const handle: EnemyMeshHandle = {
    id: enemy.id,
    root,
    rotors,
    visorMat,
    hullMat,
    laserLine
  };

  // =========================================================================
  // 1. Tactical Pop-Up Range Silhouette Target (target)
  // =========================================================================
  if (enemy.type === "target") {
    // Weighted baseplate + hydraulic struts
    const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 0.12, 8), mats.darkSteel);
    basePlate.position.set(0, -1.04, 0);
    const ballast = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.64), mats.sandbag);
    ballast.position.set(0.14, -0.92, 0);
    for (const sz of [-0.22, 0.22]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.9, 8), mats.steel);
      strut.position.set(0.04, -0.56, sz);
      const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.22, 8), mats.gunmetal);
      spring.position.set(0.04, -0.84, sz);
      root.add(strut, spring);
    }

    // Stamped shield with a neck recess, clipped shoulders and a visible steel edge.
    const shield = [
      [-0.27, -0.54], [0.27, -0.54], [0.42, -0.36], [0.45, 0.10],
      [0.32, 0.21], [0.14, 0.25], [0.19, 0.32], [0.16, 0.48],
      [0.09, 0.53], [-0.09, 0.53], [-0.16, 0.48], [-0.19, 0.32],
      [-0.14, 0.25], [-0.32, 0.21], [-0.45, 0.10], [-0.42, -0.36]
    ];
    const borderFrame = bevelPlate(shield, 0.07, 0.014, hullMat);
    borderFrame.rotation.y = -Math.PI / 2;
    const torsoBoard = bevelPlate(shield, 0.06, 0.008, mats.oliveArmor);
    torsoBoard.rotation.copy(borderFrame.rotation);
    torsoBoard.scale.set(0.89, 0.93, 1);
    torsoBoard.position.x = -0.033;

    // Concentric scoring rings & glowing bullseye sensor (2x Crit Weakspot at 0,0,0)
    const outerRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.15, 16),
      mats.fdeTan
    );
    outerRing.rotation.z = Math.PI / 2;
    const innerBezel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.17, 16),
      mats.darkSteel
    );
    innerBezel.rotation.z = Math.PI / 2;
    const bullseye = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.15, 0.2, 16),
      visorMat
    );
    bullseye.rotation.z = Math.PI / 2;

    for (const sign of [-1, 1]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.036, 0.17), mats.fdeTan);
      stripe.position.set(-0.074, -0.32, 0.25 * sign);
      stripe.rotation.x = sign * 0.64;
      root.add(stripe);
    }
    root.add(basePlate, ballast, borderFrame, torsoBoard, outerRing, innerBezel, bullseye);
    batchRigidParts(root);
    return handle;
  }

  let badgeMat: THREE.MeshBasicMaterial;
  const badgeMaterial = () => badgeMat ??= new THREE.MeshBasicMaterial(
    mats.hnuBadgeTex ? { map: mats.hnuBadgeTex } : { color: "#b5343c" }
  );

  // =========================================================================
  // 2. Reverse-Jointed Bipedal Military Assault UGV (walker)
  // =========================================================================
  if (enemy.type === "walker") {
    const buildWalkerLeg = (sideSign: number): THREE.Group => {
      const leg = new THREE.Group();
      leg.position.set(0, 0.86, sideSign * 0.32);

      // Hip servo drum
      const hipDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.22, 10), mats.gunmetal);
      hipDrum.rotation.x = Math.PI / 2;

      // Angled upper femur armor
      const femur = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.44, 0.16), mats.darkSteel);
      femur.position.set(-0.08, -0.2, 0);
      femur.rotation.z = -0.34;

      // Knee joint & silver hydraulic piston
      const kneeHub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.2, 10), mats.steel);
      kneeHub.rotation.x = Math.PI / 2;
      kneeHub.position.set(-0.16, -0.4, 0);
      const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.38, 8), mats.brass);
      piston.position.set(0.02, -0.34, 0);
      piston.rotation.z = 0.25;

      // Forward-angled shin & armor greave
      const shin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.48, 0.17), hullMat);
      shin.position.set(-0.04, -0.62, 0);
      shin.rotation.z = 0.38;

      // 3-toed mechanical talon foot
      const ankle = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.24), mats.darkSteel);
      ankle.position.set(0.06, -0.81, 0);
      for (const tz of [-0.08, 0.08]) {
        const frontToe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.07), mats.gunmetal);
        frontToe.position.set(0.22, -0.82, tz);
        frontToe.rotation.z = -0.12;
        leg.add(frontToe);
      }
      const rearSpur = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.08), mats.gunmetal);
      rearSpur.position.set(-0.14, -0.82, 0);

      const greave = new THREE.Mesh(panel(0.21, 0.31, 0.064, 0.04), mats.enamel);
      greave.rotation.y = Math.PI / 2;
      greave.rotateX(-0.38);
      greave.position.set(0.088, -0.637, 0);
      const bearing = new THREE.Mesh(new THREE.CylinderGeometry(0.069, 0.069, 0.24, 10), mats.darkSteel);
      bearing.rotation.x = Math.PI / 2;
      bearing.position.copy(kneeHub.position);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.247, 6), mats.brass);
      cap.rotation.copy(bearing.rotation);
      cap.position.copy(bearing.position);
      leg.add(greave, bearing, cap);
      leg.add(hipDrum, femur, kneeHub, piston, shin, ankle, rearSpur);
      batchRigidParts(leg);
      return leg;
    };

    const leftLeg = buildWalkerLeg(-1);
    const rightLeg = buildWalkerLeg(1);
    root.add(leftLeg, rightLeg);
    handle.leftLeg = leftLeg;
    handle.rightLeg = rightLeg;

    // Pelvis & waist turntable
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.22, 0.52), mats.darkSteel);
    pelvis.position.set(0, 0.86, 0);
    const waistRing = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.14, 12), mats.gunmetal);
    waistRing.position.set(0, 0.99, 0);

    // Sloped faceted armored hull + ERA reactive armor blocks + rear exhausts
    const mainHull = bevelPlate([
      [-0.38, -0.22], [-0.23, -0.36], [0.16, -0.38], [0.34, -0.23],
      [0.34, 0.23], [0.16, 0.38], [-0.23, 0.36], [-0.38, 0.22]
    ], 0.36, 0.075, hullMat);
    mainHull.rotation.x = -Math.PI / 2;
    mainHull.position.set(0.02, 1.24, 0);
    mainHull.castShadow = true;
    const glacisPlate = new THREE.Mesh(panel(0.78, 0.42, 0.24, 0.08).rotateY(Math.PI / 2), mats.oliveArmor);
    glacisPlate.position.set(0.4, 1.2, 0);
    glacisPlate.rotation.z = 0.32;
    const rearPack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.48, 0.68), mats.darkSteel);
    rearPack.position.set(-0.46, 1.26, 0);
    for (const ez of [-0.2, 0.2]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.38, 8), mats.gunmetal);
      pipe.position.set(-0.56, 1.54, ez);
      root.add(pipe);
    }
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.016, 0.65, 6), mats.steel);
    antenna.position.set(-0.42, 1.82, -0.28);
    antenna.rotation.z = 0.18;

    // Chest HNU defense emblem medallion
    const emblem = new THREE.Mesh(new THREE.CircleGeometry(0.13, 16), badgeMaterial());
    emblem.position.set(0.528, 1.243, 0);
    emblem.rotation.y = Math.PI / 2;
    emblem.rotateX(-0.32);

    const surround = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.012, 5, 24), mats.alloy);
    surround.position.copy(emblem.position);
    surround.rotation.copy(emblem.rotation);
    root.add(surround);
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(panel(0.18, 0.355, 0.082, 0.046), mats.enamel);
      cheek.rotation.copy(emblem.rotation);
      cheek.position.set(0.532, 1.244, side * 0.263);
      root.add(cheek);
      for (let i = -1; i <= 1; i++) {
        const slot = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.026, 0.015), mats.darkSteel);
        slot.position.set(0.578 - 0.018 * i, 1.26 + 0.053 * i, side * 0.264);
        slot.rotation.copy(emblem.rotation);
        slot.rotateZ(side * 0.19);
        root.add(slot);
      }
      const conduit = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.36, 1.35, side * 0.31), new THREE.Vector3(-0.29, 1.61, side * 0.425),
        new THREE.Vector3(0.05, 1.59, side * 0.485), new THREE.Vector3(0.14, 1.45, side * 0.48)
      ]);
      root.add(new THREE.Mesh(new THREE.TubeGeometry(conduit, 12, 0.028, 6), mats.ochre));
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.103, 0.103, 0.081, 12), mats.alloy);
      ear.rotation.x = Math.PI / 2;
      ear.position.set(0.033, 1.708, side * 0.267);
      root.add(ear);
    }
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.109, 0.113, 0.094, 16), mats.darkSteel);
    bezel.rotation.z = Math.PI / 2;
    bezel.position.set(0.365, 1.68, 0);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.012, 5, 20), mats.alloy);
    rim.rotation.y = Math.PI / 2;
    rim.position.set(0.416, 1.68, 0);
    root.add(bezel, rim);

    // Armored Optical Sensor Turret Head (2x Crit Weakspot at y ~ 1.48..1.92)
    const headBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.1, 12), mats.darkSteel);
    headBase.position.set(0.06, 1.54, 0);
    const cowl = [
      [-0.23, -0.14], [-0.14, -0.23], [0.14, -0.23], [0.25, -0.12],
      [0.25, 0.12], [0.14, 0.23], [-0.14, 0.23], [-0.23, 0.14]
    ];
    const headHousing = bevelPlate(cowl, 0.19, 0.032, mats.gunmetal);
    headHousing.rotation.x = -Math.PI / 2;
    headHousing.position.set(0.08, 1.7, 0);
    const browHood = bevelPlate(cowl, 0.05, 0.027, mats.fdeTan);
    browHood.rotation.x = -Math.PI / 2;
    browHood.scale.set(1.16, 1.12, 1);
    browHood.position.set(0.1, 1.835, 0);
    const visorBand = bevelPlate(cowl, 0.037, 0.004, visorMat);
    visorBand.rotation.x = -Math.PI / 2;
    visorBand.scale.set(1.17, 1.18, 1);
    visorBand.position.set(0.08, 1.73, 0);
    const eyeLens = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.07, 12), visorMat);
    eyeLens.rotation.z = Math.PI / 2;
    eyeLens.position.set(0.39, 1.68, 0);

    // Right Shoulder 3-Barrel Rotary Gatling Pod
    const gunMount = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, 0.24), mats.darkSteel);
    gunMount.position.set(0.12, 1.38, 0.56);
    for (const [by, bz] of [
      [1.43, 0.56],
      [1.34, 0.51],
      [1.34, 0.61]
    ]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.58, 8), mats.steel);
      b.rotation.z = Math.PI / 2;
      b.position.set(0.46, by, bz);
      root.add(b);
    }
    const barrelClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 10), mats.gunmetal);
    barrelClamp.rotation.z = Math.PI / 2;
    barrelClamp.position.set(0.64, 1.37, 0.56);

    // Left Shoulder 4-Cell Micro-Missile Pod
    const missilePod = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.26, 0.26), mats.oliveArmor);
    missilePod.position.set(0.08, 1.4, -0.56);
    for (const my of [1.45, 1.35]) {
      for (const mz of [-0.51, -0.61]) {
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.08, 8), visorMat);
        tip.rotation.z = -Math.PI / 2;
        tip.position.set(0.32, my, mz);
        root.add(tip);
      }
    }

    root.add(
      pelvis,
      waistRing,
      mainHull,
      glacisPlate,
      rearPack,
      antenna,
      emblem,
      headBase,
      headHousing,
      browHood,
      visorBand,
      eyeLens,
      gunMount,
      barrelClamp,
      missilePod
    );
    batchRigidParts(root);
    addDistantModel(handle, [
      new THREE.BoxGeometry(0.86, 0.49, 0.78).translate(0, 1.24, 0),
      new THREE.BoxGeometry(0.42, 0.25, 0.52).translate(0.08, 1.7, 0),
      new THREE.BoxGeometry(0.48, 0.24, 1.33).translate(0.1, 1.39, 0),
      ...[-0.27, 0.27].map(z => new THREE.BoxGeometry(0.2, 1.05, 0.2).translate(0, 0.52, z))
    ], new THREE.CylinderGeometry(0.27, 0.27, 0.045, 8).translate(0.08, 1.73, 0));
    return handle;
  }

  // =========================================================================
  // 3. Quadrotor Ducted-Fan Hunter Drone (drone)
  // =========================================================================
  if (enemy.type === "drone") {
    const upperDeck = bevelPlate([
      [-0.44, -0.09], [-0.21, -0.27], [0.23, -0.27], [0.40, -0.17],
      [0.40, 0.17], [0.23, 0.27], [-0.21, 0.27], [-0.44, 0.09]
    ], 0.12, 0.042, hullMat);
    upperDeck.rotation.x = -Math.PI / 2;
    upperDeck.position.set(0.04, 0.08, 0);
    const noseCone = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.46), mats.gunmetal);
    noseCone.position.set(-0.42, 0.06, 0);
    const bellyPod = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.18, 0.44), mats.darkSteel);
    bellyPod.position.set(0.04, -0.1, 0);

    // Tubular landing skids & twin vertical tail fins
    for (const side of [-1, 1]) {
      const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.78, 8), mats.steel);
      skid.rotation.z = Math.PI / 2;
      skid.position.set(0.02, -0.28, side * 0.26);
      const tailFin = bevelPlate([
        [-0.17, -0.11], [0.11, -0.11], [0.12, 0.17], [0.055, 0.15]
      ], 0.021, 0.006, mats.fdeTan);
      tailFin.position.set(0.46, 0.18, side * 0.22);
      tailFin.rotation.x = side * 0.24;
      root.add(skid, tailFin);
    }

    // Gimbaled Electro-Optical Sensor Turret + Under-Slung Carbine (2x Crit Weakspot)
    const gimbal = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), mats.darkSteel);
    gimbal.position.set(-0.44, -0.02, 0);
    const eyeLens = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 8), visorMat);
    eyeLens.scale.x = 0.42;
    eyeLens.position.set(-0.64, -0.02, 0);
    const gunBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.46, 8), mats.steel);
    gunBarrel.rotation.z = Math.PI / 2;
    gunBarrel.position.set(-0.46, -0.22, 0);

    const opticRim = new THREE.Mesh(new THREE.TorusGeometry(0.151, 0.023, 6, 22), mats.alloy);
    opticRim.rotation.y = Math.PI / 2;
    opticRim.position.set(-0.633, -0.02, 0);
    root.add(opticRim);
    for (const s of [-1, 1]) {
      const cover = new THREE.Mesh(panel(0.188, 0.45, 0.056, 0.046), mats.enamel);
      cover.rotation.x = -Math.PI / 2;
      cover.position.set(0.071, 0.18, s * 0.124);
      root.add(cover);
    }
    // 4 Shrouded Ducted-Fan Rotors
    const ductProfile = [
      [0.305, 0.071], [0.302, -0.055], [0.32, -0.073],
      [0.352, -0.047], [0.36, 0.049], [0.344, 0.08], [0.305, 0.071]
    ].map(([r, y]) => new THREE.Vector2(r, y));
    for (const sx of [-0.54, 0.55]) {
      for (const sz of [-0.55, 0.55]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(sx, sz) * 0.8, 0.06, 0.08), mats.darkSteel);
        arm.position.set(sx * 0.6, 0.08, sz * 0.6);
        arm.rotation.y = -Math.atan2(sz, sx);

        const shroud = new THREE.Mesh(
          new THREE.LatheGeometry(ductProfile, 16),
          mats.gunmetal
        );
        shroud.position.set(sx, 0.12, sz);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.14, 10), mats.steel);
        hub.position.set(sx, 0.12, sz);

        const prop = makeFanRotor(0.30, mats.fdeTan);
        prop.position.set(sx, 0.14, sz);
        rotors.push(prop);

        const lip = new THREE.Mesh(new THREE.TorusGeometry(0.337, 0.015, 5, 20), mats.ochre);
        lip.rotation.x = Math.PI / 2;
        lip.position.set(sx, 0.054, sz);
        for (const angle of [0.55, -0.55]) {
          const brace = new THREE.Mesh(new THREE.BoxGeometry(0.631, 0.021, 0.027), mats.alloy);
          brace.position.set(sx, 0.057, sz);
          brace.rotation.y = angle;
          root.add(brace);
        }
        root.add(arm, shroud, hub, prop, lip);
      }
    }

    root.add(upperDeck, noseCone, bellyPod, gimbal, eyeLens, gunBarrel);
    batchRigidParts(root);
    const silhouette: THREE.BufferGeometry[] = [new THREE.BoxGeometry(1.02, 0.27, 0.52).translate(-0.05, 0, 0)];
    for (const sx of [-0.54, 0.55]) {
      for (const sz of [-0.55, 0.55]) {
        silhouette.push(new THREE.CylinderGeometry(0.35, 0.32, 0.13, 8).translate(sx, 0.12, sz));
      }
    }
    addDistantModel(handle, silhouette, new THREE.SphereGeometry(0.145, 8, 4)
      .scale(0.42, 1, 1).translate(-0.64, -0.02, 0));
    return handle;
  }

  // =========================================================================
  // Armored Units (Bridge Warden & 4 Stage Bosses) with Detailed Blast Shutters
  // =========================================================================
  const coreMat = new THREE.MeshStandardMaterial({
    color: "#198366",
    emissive: "#0df3a3",
    emissiveIntensity: 2.5,
    roughness: 0.15,
    metalness: 0.22
  });
  handle.coreMat = coreMat;

  function installShutters(x: number, y: number, height: number) {
    const left = shutterFace(mats, height, -1), right = shutterFace(mats, height, 1);
    left.position.set(x, y, -0.5);
    right.position.set(x, y, 0.5);
    const frame = reactorHousing(mats, stageIndex, enemy.type === "warden");
    frame.position.set(x + 0.18, y, 0);
    root.add(left, right, frame);
    handle.shutterLeft = left;
    handle.shutterRight = right;
    // Keep the luminous insert in front of the hull, behind the sliding rails.
    const rotor = new THREE.Group();
    rotor.position.set(x - 0.064, y, 0);
    const radius = Math.min(0.55, height * 0.44);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.178, 32), mats.darkSteel);
    socket.rotation.z = Math.PI / 2;
    const lens = stageIndex === 3
      ? new THREE.OctahedronGeometry(radius * 0.74, enemy.type === "warden" ? 1 : 0)
      : new THREE.SphereGeometry(radius * 0.71, 24, 12);
    const glass = new THREE.Mesh(lens, coreMat);
    glass.scale.x = 0.38;
    glass.position.x = -0.093;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.8, 0.031, 6, 28), mats.alloy);
    rim.rotation.y = Math.PI / 2;
    rim.position.x = -0.107;
    rotor.add(socket, glass, rim);
    const segments = enemy.type === "warden" ? 6 : [10, 12, 3, 8][stageIndex];
    for (let i = 0; i < segments; i++) {
      const angle = i * 2 * Math.PI / segments;
      const notch = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.048, segments === 3 ? 0.3 : 0.124), coreMat);
      notch.rotation.x = angle;
      notch.position.set(-0.1, Math.cos(angle) * radius * 0.92, Math.sin(angle) * radius * 0.92);
      rotor.add(notch);
    }
    batchRigidParts(rotor);
    rotor.visible = false;
    root.add(rotor);
    handle.coreMesh = rotor;
  }

  // Stage 4 Mid-Boss: 浮桥涡翼巡卫 (Heavy Tilt-Rotor Escort Gunship)
  if (enemy.type === "warden") {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.15, 2.8), mats.darkSteel);
    const dorsalSpine = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.42, 1.2), hullMat);
    dorsalSpine.position.set(0.15, 0.72, 0);
    const chinTurret = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.32, 0.55), mats.gunmetal);
    chinTurret.position.set(-0.95, -0.68, 0);
    for (const cz of [-0.14, 0.14]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.75, 8), mats.steel);
      barrel.rotation.z = Math.PI / 2;
      barrel.position.set(-1.45, -0.68, cz);
      root.add(barrel);
    }

    root.add(hull, dorsalSpine, chinTurret);
    installShutters(-1.16, 0, 1.12);

    // Twin Heavy Turbofan Nacelles
    const glowMat = new THREE.MeshBasicMaterial({ color: "#7ef2ff" });
    for (const side of [-1, 1]) {
      const wingPylon = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.24, 1.2), mats.gunmetal);
      wingPylon.position.set(0, 0.18, side * 1.65);
      const cowling = new THREE.Mesh(
        new THREE.CylinderGeometry(0.76, 0.72, 0.85, 18, 1, true),
        mats.darkSteel
      );
      cowling.position.set(0, 0.18, side * 2.25);
      const thrusterGlow = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.66, 18), glowMat);
      thrusterGlow.rotation.x = Math.PI / 2;
      thrusterGlow.position.set(0, -0.2, side * 2.25);

      const fan = makeFanRotor(0.68, mats.steel);
      fan.position.set(0, 0.35, side * 2.25);
      rotors.push(fan);

      for (const y of [-0.2, 0.55]) {
        const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.745, 0.052, 6, 24), mats.ochre);
        cuff.rotation.x = Math.PI / 2;
        cuff.position.set(0, y, side * 2.25);
        root.add(cuff);
      }
      root.add(wingPylon, cowling, thrusterGlow, fan);
    }
    return handle;
  }

  // =========================================================================
  // Stage 1 Boss: 履带破门机 (Heavy Siege Breacher Tank)
  // =========================================================================
  if (stageIndex === 0) {
    const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 14);
    wheelGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const trackBody = new THREE.Mesh(new THREE.BoxGeometry(3.85, 0.78, 0.76), mats.polymer);
      trackBody.position.set(0, 0.44, side * 1.86);
      const sideSkirt = new THREE.Mesh(new THREE.BoxGeometry(3.92, 0.46, 0.14), mats.oliveArmor);
      sideSkirt.position.set(0, 0.72, side * 2.26);
      root.add(trackBody, sideSkirt);

      for (const wx of [-1.45, -0.72, 0, 0.72, 1.45]) {
        const wheel = new THREE.Mesh(wheelGeo, mats.gunmetal);
        wheel.position.set(wx, 0.36, side * 2.15);
        root.add(wheel);
      }
    }

    // Front V-Plow Siege Bulldozer Blade + Steel Ripper Teeth
    const plowBlade = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.88, 3.9), mats.hazard);
    plowBlade.position.set(-2.05, 0.56, 0);
    plowBlade.rotation.z = 0.26;
    root.add(plowBlade);
    for (let z = -1.6; z <= 1.61; z += 0.64) {
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.36, 4), mats.steel);
      tooth.rotation.z = Math.PI / 2;
      tooth.position.set(-2.28, 0.22, z);
      root.add(tooth);
    }

    // Sloped Armored Casemate + Top Turret + Twin Autocannons + Rotating Radar
    const hull = new THREE.Mesh(panel(3.2, 1.75, 3.5, 0.29).rotateY(Math.PI / 2), hullMat);
    hull.position.set(0.1, 1.55, 0);
    const upperTurret = new THREE.Mesh(panel(2.2, 0.68, 2.1, 0.19).rotateY(Math.PI / 2), mats.darkSteel);
    upperTurret.position.set(0.25, 2.68, 0);
    for (const cz of [-0.45, 0.45]) {
      const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 1.85, 10), mats.gunmetal);
      cannon.rotation.z = Math.PI / 2;
      cannon.position.set(-1.35, 2.68, cz);
      root.add(cannon);
    }
    const strobe = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.32, 12), visorMat);
    strobe.position.set(-0.45, 3.16, 0);
    const radarBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 1.35), mats.steel);
    radarBar.position.set(0.55, 3.22, 0);
    rotors.push(radarBar);

    for (const side of [-1, 1]) {
      const badge = new THREE.Mesh(new THREE.CircleGeometry(0.46, 22), badgeMaterial());
      badge.position.set(-1.67, 1.95, side * 1.12);
      badge.rotation.y = -Math.PI / 2;
      root.add(badge);
    }

    root.add(hull, upperTurret, strobe, radarBar);
    installShutters(-1.82, 1.45, 1.32);
    return handle;
  }

  // =========================================================================
  // Stage 2 Boss: 回收巨臂 (Refinery Dual-Claw Industrial Goliath)
  // =========================================================================
  if (stageIndex === 1) {
    // Stabilizer base + 4 heavy outrigger pads
    const basePlinth = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.65, 3.8), mats.gunmetal);
    basePlinth.position.set(0, 0.32, 0);
    root.add(basePlinth);
    for (const ox of [-1.5, 1.5]) {
      for (const oz of [-2.0, 2.0]) {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.32, 8), mats.hazard);
        pad.position.set(ox, 0.16, oz);
        root.add(pad);
      }
    }

    const torso = new THREE.Mesh(panel(3.4, 2.45, 3, 0.35).rotateY(Math.PI / 2), mats.darkSteel);
    torso.position.set(0.1, 1.82, 0);
    const visorCrown = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.34, 2.4), visorMat);
    visorCrown.position.set(-0.65, 2.95, 0);

    // Dorsal Smokestacks & Pressurized Orange Coolant Drums
    for (const sz of [-1.1, 1.1]) {
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1.45, 12), mats.gunmetal);
      stack.position.set(0.85, 3.55, sz);
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.35, 14), mats.coolant);
      tank.position.set(1.35, 1.85, sz * 0.85);
      root.add(stack, tank);
    }

    // Articulated Hydraulic Crusher Arms + 3-Jaw Industrial Pincers
    for (const side of [-1, 1]) {
      const claw = new THREE.Group();
      claw.position.set(-0.8, 1.45, side * 2.35);

      const shoulderDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.62, 12), mats.gunmetal);
      shoulderDrum.rotation.x = Math.PI / 2;
      const boom = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.54, 0.58), hullMat);
      boom.position.set(-1.15, 0.06, 0);
      const hydroPiston = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.9, 10), mats.steel);
      hydroPiston.rotation.z = Math.PI / 2;
      hydroPiston.position.set(-1.1, -0.28, 0);

      const wrist = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.78, 0.68), mats.hazard);
      wrist.position.set(-2.25, -0.04, 0);
      const upperJaw = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.22, 0.42), mats.steel);
      upperJaw.position.set(-2.78, 0.28, 0);
      upperJaw.rotation.z = 0.22;
      const lowerJaw = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.22, 0.42), mats.steel);
      lowerJaw.position.set(-2.78, -0.34, 0);
      lowerJaw.rotation.z = -0.22;

      claw.add(shoulderDrum, boom, hydroPiston, wrist, upperJaw, lowerJaw);
      root.add(claw);
      if (side < 0) handle.clawLeft = claw;
      else handle.clawRight = claw;
    }

    root.add(torso, visorCrown);
    installShutters(-1.72, 1.5, 1.42);
    return handle;
  }

  // =========================================================================
  // Stage 3 Boss: 悬浮指挥机 (Heavy Stealth VTOL Command Gunship)
  // =========================================================================
  if (stageIndex === 2) {
    const fuselage = new THREE.Mesh(panel(2.6, 1.45, 3.8, 0.41).rotateY(Math.PI / 2), mats.darkSteel);
    // Split fairing leaves the central shutter travel unobstructed.
    for (const side of [-1, 1]) {
      const fairing = new THREE.Mesh(panel(0.49, 1.22, 0.62, 0.18), mats.alloy);
      fairing.rotation.y = -Math.PI / 2;
      fairing.position.set(-1.39, 0, side * 1.16);
      root.add(fairing);
    }

    // Stepped Tandem Armored Canopies
    const frontCanopy = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.44, 1.25), visorMat);
    frontCanopy.position.set(-1.35, 0.58, 0);
    frontCanopy.rotation.z = 0.18;
    const rearCanopy = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.48, 1.45), visorMat);
    rearCanopy.position.set(-0.25, 0.78, 0);

    // Swept Gull Wings + Rocket Pods + Shrouded Lift-Fan Nacelles
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.22, 2.45), hullMat);
      wing.position.set(0.1, 0.24, side * 2.2);
      wing.rotation.x = side * -0.08;

      const rocketPod = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.35, 12), mats.oliveArmor);
      rocketPod.rotation.z = Math.PI / 2;
      rocketPod.position.set(-0.2, -0.22, side * 1.95);

      const fanDuct = new THREE.Mesh(
        new THREE.CylinderGeometry(1.08, 1.02, 0.55, 18, 1, true),
        mats.gunmetal
      );
      fanDuct.position.set(0.1, 0.28, side * 3.45);
      const fanRotor = makeFanRotor(0.98, mats.steel);
      fanRotor.position.set(0.1, 0.36, side * 3.45);
      rotors.push(fanRotor);

      const tailBoom = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.28, 0.28), mats.darkSteel);
      tailBoom.position.set(2.3, 0.35, side * 1.15);
      const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.05, 0.12), hullMat);
      vFin.position.set(3.1, 0.82, side * 1.15);

      root.add(wing, rocketPod, fanDuct, fanRotor, tailBoom, vFin);
    }

    root.add(fuselage, frontCanopy, rearCanopy);
    installShutters(-1.9, -0.12, 1.22);
    return handle;
  }

  // =========================================================================
  // Stage 4 Final Boss: 双塔守卫 (Twin-Tower Broadcast Fortress)
  // =========================================================================
  const lowerEmitterMat = new THREE.MeshBasicMaterial({ color: "#ffc36f" });
  const midEmitterMat = new THREE.MeshBasicMaterial({ color: "#ff9da9" });
  const upperEmitterMat = new THREE.MeshBasicMaterial({ color: "#e0a4ff" });

  for (const side of [-1, 1]) {
    const zPos = side * 3.85;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.65, 2.8), mats.gunmetal);
    plinth.position.set(0, 0.32, zPos);
    const towerShaft = new THREE.Mesh(new THREE.BoxGeometry(2.65, 5.9, 2.25), mats.darkSteel);
    towerShaft.position.set(0.1, 3.25, zPos);

    // 3-Tier Wave/Laser Emitter Apertures matching actual attack lane heights!
    const lowEmit = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 1.75), lowerEmitterMat);
    lowEmit.position.set(-1.3, 0.42, zPos);
    const midEmit = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 1.75), midEmitterMat);
    midEmit.position.set(-1.3, 1.42, zPos);
    const upEmit = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 1.75), upperEmitterMat);
    upEmit.position.set(-1.3, 2.55, zPos);

    // Rooftop Parabolic Microwave Dish + Spire
    const dish = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.22, 0.42, 16, 1, true),
      mats.steel
    );
    dish.rotation.z = Math.PI / 2;
    dish.position.set(-0.95, 5.4, zPos);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 1.6, 8), mats.steel);
    spire.position.set(0.1, 6.9, zPos);

    const badge = new THREE.Mesh(new THREE.CircleGeometry(0.55, 22), badgeMaterial());
    badge.position.set(-1.26, 3.75, zPos);
    badge.rotation.y = -Math.PI / 2;

    root.add(plinth, towerShaft, lowEmit, midEmit, upEmit, dish, spire, badge);
  }

  const centerHub = new THREE.Mesh(panel(5.4, 3.35, 2.9, 0.28).rotateY(Math.PI / 2), hullMat);
  centerHub.position.set(0.25, 1.68, 0);
  const skyGantry = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.65, 6.2), mats.gunmetal);
  skyGantry.position.set(0.2, 4.9, 0);

  root.add(centerHub, skyGantry);
  installShutters(-1.56, 1.5, 1.68);

  return handle;
}

export function syncEnemyMesh(
  handle: EnemyMeshHandle,
  enemy: EnemyInstance,
  stageIndex: number,
  timeSec: number
): void {
  handle.root.visible = enemy.hp > 0;
  if (enemy.hp <= 0) {
    handle.laserLine.visible = false;
    return;
  }

  const flinch = enemy.flinch ?? 0;
  handle.root.position.set(enemy.pos.x + flinch * 0.16, enemy.pos.y, enemy.pos.z);

  if (enemy.type === "walker") {
    handle.root.rotation.set(flinch * 0.14, -enemy.yaw, -flinch * 0.24);
    const swing = Math.sin(enemy.gait) * 0.52;
    if (handle.leftLeg) handle.leftLeg.rotation.z = swing;
    if (handle.rightLeg) handle.rightLeg.rotation.z = -swing;
  } else if (enemy.type === "drone") {
    handle.root.rotation.set(
      enemy.bank + flinch * 0.22,
      0,
      Math.sin(timeSec * 3 + enemy.id) * 0.06 - flinch * 0.28
    );
  } else {
    handle.root.rotation.set(0, 0, -flinch * 0.07);
  }

  for (const r of handle.rotors) {
    r.rotation.y = timeSec * 24;
  }

  // Hit flash & alert visor glow
  if (enemy.hitFlash > 0) {
    handle.hullMat.emissive.setHex(0x885544);
    handle.visorMat.emissive.setHex(0xffffff);
  } else {
    handle.hullMat.emissive.setHex(0x000000);
    const warningFlash =
      (enemy.phase === "warning" || enemy.alert > 0.35) && Math.sin(timeSec * 18) > 0;
    handle.visorMat.emissive.setHex(warningFlash ? 0xffbe55 : 0xff2a1f);
  }

  // Boss / Warden exposed core shutters & claw sweep
  const exposed = enemy.phase === "exposed";
  if (handle.shutterLeft && handle.shutterRight) {
    const openOffset = exposed ? 0.72 : 0;
    handle.shutterLeft.position.z = -0.5 - openOffset;
    handle.shutterRight.position.z = 0.5 + openOffset;
  }
  if (handle.coreMesh && handle.coreMat) {
    handle.coreMesh.visible = exposed;
    handle.coreMesh.rotation.x = timeSec * 2.4;
    handle.coreMat.emissiveIntensity = exposed ? 1.14 + Math.sin(timeSec * 14) * 0.25 : 0.35;
  }
  if (stageIndex === 1 && handle.clawLeft && handle.clawRight) {
    const reach = enemy.phase === "sweep" ? Math.sin(Math.min(1, enemy.clock / 1.42) * Math.PI) * 1.65 : 0;
    handle.clawLeft.position.x = -0.8 - reach;
    handle.clawRight.position.x = -0.8 - reach;
  }

  // Infrared lowAim laser sightline
  if (enemy.lowAim) {
    handle.laserLine.visible = true;
    const muzzleY = enemy.type === "drone" ? enemy.pos.y : enemy.pos.y + 1.68;
    const posAttr = handle.laserLine.geometry.getAttribute("position") as THREE.BufferAttribute;
    posAttr.setXYZ(0, enemy.pos.x, muzzleY, enemy.pos.z);
    posAttr.setXYZ(1, enemy.lowAim.target.x, enemy.lowAim.target.y, enemy.lowAim.target.z);
    posAttr.needsUpdate = true;
  } else {
    handle.laserLine.visible = false;
  }
}

export interface OrbMeshHandle {
  id: number;
  group: THREE.Group;
  laser: THREE.Line;
}

export function createOrbMesh(): OrbMeshHandle {
  const group = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 14, 14),
    new THREE.MeshBasicMaterial({ color: "#f2dcff" })
  );
  const ringA = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.03, 6, 20),
    new THREE.MeshBasicMaterial({ color: "#b67eff" })
  );
  const ringB = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.025, 6, 20),
    new THREE.MeshBasicMaterial({ color: "#7ceeff" })
  );
  ringB.rotation.x = Math.PI / 2;
  group.add(core, ringA, ringB);

  const laserGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3()
  ]);
  const laser = new THREE.Line(
    laserGeo,
    new THREE.LineBasicMaterial({ color: "#ffb076", transparent: true, opacity: 0.88 })
  );
  laser.frustumCulled = false;
  laser.visible = false;

  return { id: -1, group, laser };
}

export function syncOrbMesh(handle: OrbMeshHandle, orb: EnergyOrb, timeSec: number): void {
  handle.group.position.set(orb.pos.x, orb.pos.y, orb.pos.z);
  handle.group.rotation.y = timeSec * 4.8;
  handle.group.rotation.x = timeSec * 3.4;

  if (orb.target && !orb.launched) {
    handle.laser.visible = true;
    const attr = handle.laser.geometry.getAttribute("position") as THREE.BufferAttribute;
    attr.setXYZ(0, orb.pos.x, orb.pos.y, orb.pos.z);
    attr.setXYZ(1, orb.target.x, orb.target.y, orb.target.z);
    attr.needsUpdate = true;
  } else {
    handle.laser.visible = false;
  }
}
