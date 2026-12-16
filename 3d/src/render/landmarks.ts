import * as THREE from "three";
import { dressStage } from "./stage-detail.ts";
import { relayStation, ventilationBay } from "./machinery.ts";
import type { StageConfig } from "../types.ts";
import type { MaterialLibrary } from "./materials.ts";

export interface StageLandmarkHandles {
  group: THREE.Group;
  exitPulseRing: THREE.Mesh | null;
  spotlightCones: THREE.Mesh[];
  fans: THREE.Object3D[];
  waterMesh: THREE.Mesh | null;
}

// A hipped roof slopes more steeply at the ridge and turns upward at the eave tips.
// Separate faces keep the four hip seams crisp under the stage lighting.
function hippedRoof(depth: number, span: number, rise: number): THREE.BufferGeometry {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  const ridge = Math.max(0.025, span - depth * 0.9);
  const corners = [[-depth, -span], [-depth, span], [depth, span], [depth, -span]];
  const segments = 12, rows = 4;
  for (let face = 0; face < 4; face++) {
    const a = corners[face], b = corners[(face + 1) % 4];
    const start = positions.length / 3;
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      for (let i = 0; i <= segments; i++) {
        const f = i / segments;
        const x = THREE.MathUtils.lerp(a[0], b[0], f);
        const z = THREE.MathUtils.lerp(a[1], b[1], f);
        const cornerLift = Math.pow(Math.abs(2 * f - 1), 4) * Math.pow(1 - t, 2);
        positions.push(x * (1 - t), rise * (Math.pow(t, 1.55) + 0.25 * cornerLift),
          THREE.MathUtils.lerp(z, z / span * ridge, t));
        uv.push(f, t);
        if (i < segments && row < rows) {
          const k = start + row * (segments + 1) + i;
          indices.push(k, k + 1, k + segments + 1, k + 1, k + segments + 2, k + segments + 1);
        }
      }
    }
    // The folded lip and timber soffit are visible when looking up from the road.
    const lip = positions.length / 3;
    for (let i = 0; i <= segments; i++) {
      const f = i / segments;
      const x = THREE.MathUtils.lerp(a[0], b[0], f), z = THREE.MathUtils.lerp(a[1], b[1], f);
      const y = rise * 0.25 * Math.pow(Math.abs(2 * f - 1), 4);
      positions.push(x, y, z, x, y - 0.13, z, x * 0.7, -0.16, z * 0.7);
      uv.push(f, 1, f, 0.9, f, 0);
      if (i < segments) {
        const k = lip + 3 * i;
        indices.push(k, k + 1, k + 3, k + 3, k + 1, k + 4, k + 1, k + 2, k + 4, k + 4, k + 2, k + 5);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Instance only designated static details, in short runs so off-camera scenery can be culled.
function batchScenery(group: THREE.Group, repeated: Set<THREE.BufferGeometry>): void {
  group.updateMatrixWorld(true);
  const batches = new Map<string, THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]>();
  group.traverse(node => {
    if (!(node instanceof THREE.Mesh) || Array.isArray(node.material)) return;
    const geometry = node.geometry;
    // Plain static primitives on the stage root can share a draw even when their
    // builders allocated separate geometries. Never absorb animated or custom UV parts.
    const plain = node.parent === group && !node.receiveShadow && !node.castShadow &&
      !node.children.length && !node.material.transparent && !repeated.has(geometry) &&
      (geometry instanceof THREE.BoxGeometry || geometry instanceof THREE.CylinderGeometry);
    if (!plain && !repeated.has(geometry)) return;
    const segment = Math.floor(node.matrixWorld.elements[12] / 55);
    const shape = plain ? geometry.type + JSON.stringify(geometry.parameters) : geometry.uuid;
    const key = shape + node.material.uuid + segment;
    const list = batches.get(key);
    if (list) list.push(node);
    else batches.set(key, [node]);
  });
  for (const nodes of batches.values()) {
    if (nodes.length < 2) continue;
    const first = nodes[0];
    const instances = new THREE.InstancedMesh(first.geometry, first.material, nodes.length);
    nodes.forEach((node, i) => { instances.setMatrixAt(i, node.matrixWorld); node.removeFromParent(); });
    instances.computeBoundingSphere();
    group.add(instances);
  }
}

// Two orthogonal views baked from the same tree, with a shared foot position.
function crossedFoliage(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([
    -0.5,0,0, 0.5,0,0, 0.5,1,0, -0.5,1,0,
    0,0,-0.5, 0,0,0.5, 0,1,0.5, 0,1,-0.5
  ], 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute([
    0,0, 0.5,0, 0.5,1, 0,1, 0.5,0, 1,0, 1,1, 0.5,1
  ], 2));
  geometry.setIndex([0,1,2,0,2,3,4,5,6,4,6,7]);
  return geometry;
}

function buildHills(stage: StageConfig, material: THREE.Material): THREE.Mesh {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const uvs: number[] = [];
  const distances = [0, 7, 24, 44, 68, 96];
  const ridge = stage.theme === "ridge";
  const lower = new THREE.Color(ridge ? "#383e48" : "#485044");
  const upper = new THREE.Color(ridge ? "#777c88" : "#788171");
  for (const side of [-1, 1]) {
    for (let x = -94; x < stage.endX + 135; x += 11) {
      distances.forEach((distance, j) => {
        const y = hillsideHeight(x, side, j, ridge);
        positions.push(x, y, side * (stage.halfWidthZ + 0.1 + distance));
        const shade = lower.clone().lerp(upper, THREE.MathUtils.clamp((y + 2) / 26, 0, 1));
        colors.push(0.5 + shade.r, 0.54 + shade.g, 0.46 + shade.b);
        uvs.push(x / 5, distance / 5);
        if (j > 0 && x > -94) {
          const a = positions.length / 3 - 1, b = a - distances.length;
          if (side < 0) indices.push(b - 1, a - 1, a, b - 1, a, b);
          else indices.push(b - 1, a, a - 1, b - 1, b, a);
        }
      });
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

function hillsideHeight(x: number, side: number, row: number, ridge: boolean): number {
  const wave = Math.sin(x * 0.038 + side * 1.7 + row * 0.7) + 0.47 * Math.sin(x * 0.089 + row + side);
  return row < 2 ? -0.35 : (row - 1) * (3.7 + wave * 2.2) + (ridge ? -7 : -4);
}

function strutBetween(
  geometry: THREE.BufferGeometry, material: THREE.Material, foot: THREE.Vector3, top: THREE.Vector3
): THREE.Mesh {
  const delta = top.clone().sub(foot);
  const brace = new THREE.Mesh(geometry, material);
  brace.position.copy(foot).addScaledVector(delta, 0.5);
  brace.scale.y = delta.length();
  brace.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  return brace;
}

export function buildStageLandmarks(
  stage: StageConfig,
  mats: MaterialLibrary
): StageLandmarkHandles {
  const group = new THREE.Group();
  const spotlightCones: THREE.Mesh[] = [];
  const fans: THREE.Object3D[] = [];
  let exitPulseRing: THREE.Mesh | null;
  exitPulseRing = null;
  let waterMesh: THREE.Mesh | null = null;

  // Per-stage shared geometries (disposed cleanly together when stage unloads)
  const postGeo = new THREE.BoxGeometry(0.14, 0.85, 0.14);
  const repeated = new Set<THREE.BufferGeometry>([postGeo]);
  if (stage.theme === "mountain" || stage.theme === "ridge") {
    group.add(buildHills(stage, mats.ground));
    const foliage = crossedFoliage();
    repeated.add(foliage);
    for (const side of [-1, 1]) {
      // Understory sits below the tree line, clear of the two roadside landmarks.
      for (let i = 0; i < (stage.endX + 30) / 2.2; i++) {
        const x = i * 2.2 - 10;
        if (side < 0 && x > 23 && x < (stage.theme === "ridge" ? 45 : 91)) continue;
        const shrub = new THREE.Mesh(foliage, mats.shrub);
        const h = 2.1 + 1.35 * Math.sin(i * 3.71 + side);
        shrub.position.set(x, -0.47, side * (stage.halfWidthZ + 3.32 + 1.31 * Math.cos(i)));
        shrub.rotation.y = i * 2.02;
        shrub.scale.set(h * 1.3, h, h * 1.3);
        group.add(shrub);
        if (i % 3 === 1) {
          const tree = new THREE.Mesh(foliage, mats.tree);
          tree.position.set(x, -1.17, side * (stage.halfWidthZ + 8 + 2.4 * Math.sin(i)));
          tree.rotation.y = i * 1.58;
          tree.scale.setScalar(h * 2.8 + 4);
          group.add(tree);
        }
      }
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < (stage.endX + 75) / 3.7; i++) {
        const x = -18 + i * 3.7 + 2.2 * Math.sin(i * 7.9 + side);
        const row = 2 + (i % 3);
        const tall = 5.8 + 2.6 * Math.sin(i * 3.7 + side);
        const crown = new THREE.Mesh(foliage, mats.tree);
        crown.scale.set(tall * (1.2 + 0.23 * Math.sin(i)), tall, tall * 1.22);
        crown.rotation.y = i * 1.87;
        crown.position.set(x, hillsideHeight(x, side, row, stage.theme === "ridge") - 0.45,
          side * (stage.halfWidthZ + [24, 44, 68][row - 2]));
        group.add(crown);
        const shrub = new THREE.Mesh(foliage, mats.shrub);
        shrub.scale.set(1.4, 1.1 + 0.28 * Math.cos(i), 1.4);
        shrub.rotation.y = i;
        shrub.position.set(x, -0.4, side * (stage.halfWidthZ + 2 + i % 4));
        group.add(shrub);
      }
    }
  }

  // =========================================================================
  // 1. Roadway Segments, Curbs, W-Beam Guardrails & Chasm Bulkheads
  // =========================================================================
  let cursorX = -14;
  const roadWidth = stage.halfWidthZ * 2;
  const spans: [number, number][] = [];
  for (const [gapStart, gapEnd] of stage.gaps) {
    spans.push([cursorX, gapStart]);
    cursorX = gapEnd;
  }
  spans.push([cursorX, stage.endX + 24]);

  const paint = new THREE.MeshStandardMaterial({ color: "#d0b37c", roughness: 0.96 });
  const dash = new THREE.PlaneGeometry(2.6, 0.13).rotateX(-Math.PI / 2);
  repeated.add(dash);
  for (const [x0, x1] of spans) {
    const len = x1 - x0;
    if (len <= 0.1) continue;
    const midX = x0 + len * 0.5;
    const roadMesh = new THREE.Mesh(
      new THREE.BoxGeometry(len, 1.2, roadWidth),
      stage.theme === "factory" ? mats.floor : mats.asphalt
    );
    {
      const tile = stage.theme === "factory" ? 6 : 4.5;
      const uv = roadMesh.geometry.attributes.uv, pos = roadMesh.geometry.attributes.position;
      for (let i = 8; i < 12; i++) uv.setXY(i, (pos.getX(i) + midX) / tile, pos.getZ(i) / tile);
    }
    roadMesh.position.set(midX, -0.6, 0);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);
    for (let x = Math.ceil((x0 + 1.31) / 7) * 7; x <= x1 - 1.31; x += 7) {
      const stripe = new THREE.Mesh(dash, paint);
      stripe.position.set(x, 0.012, 0);
      group.add(stripe);
    }

    // Raised concrete curbs + steel W-beam highway guardrails + posts
    for (const side of [-1, 1]) {
      const curbZ = side * (stage.halfWidthZ + 0.25);
      const curb = new THREE.Mesh(new THREE.BoxGeometry(len, 0.36, 0.58), mats.concrete);
      curb.position.set(midX, 0.18, curbZ);
      curb.receiveShadow = true;
      group.add(curb);

      const railBeam = new THREE.Mesh(new THREE.BoxGeometry(len, 0.24, 0.08), mats.steel);
      railBeam.position.set(midX, 0.72, side * (stage.halfWidthZ + 0.42));
      group.add(railBeam);

      for (let px = x0 + 2; px < x1 - 1; px += 6.5) {
        const post = new THREE.Mesh(postGeo, mats.darkSteel);
        post.position.set(px, 0.48, side * (stage.halfWidthZ + 0.48));
        group.add(post);
      }
    }
  }

  // Chasm / Trench hazard bulkheads & glowing industrial coolant channels
  for (const [gapStart, gapEnd] of stage.gaps) {
    const gapLen = gapEnd - gapStart;
    for (const edgeX of [gapStart - 0.26, gapEnd + 0.26]) {
      const bulkhead = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.9, roadWidth + 0.8), mats.darkSteel);
      bulkhead.position.set(edgeX, -0.38, 0);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.1, roadWidth + 0.8), mats.hazard);
      strip.position.set(edgeX, 0.04, 0);
      group.add(bulkhead, strip);
    }
    if (stage.theme === "factory") {
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(gapLen, roadWidth), mats.coolant);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set((gapStart + gapEnd) * 0.5, -3.1, 0);
      group.add(pool);
    }
  }

  const relay = relayStation(mats, new THREE.MeshBasicMaterial({ color: "#6ef7cf" }));
  for (const sec of stage.sections.slice(1)) {
    const cpZ = -stage.halfWidthZ + 0.75;
    const station = relay.clone();
    station.position.set(sec.x, 0, cpZ);
    station.rotation.y = -Math.PI / 4;
    const sign = mats.makeLabelSprite(`◆ 检查点 · ${sec.name}`, "#8de8ce", "rgba(10,24,32,0.9)", 0.95);
    sign.position.set(sec.x, 4.35, cpZ + 1.15);
    group.add(station, sign);
  }

  // =========================================================================
  // 2. Stage-Specific Iconic Architecture & Detailed Foliage/Props
  // =========================================================================
  if (stage.theme === "mountain") {
    // A. 中南大学 · 中南鸟巢 (CSU Bird's Nest Diagrid Stadium + Floodlight Towers)
    const stadiumGroup = new THREE.Group();
    stadiumGroup.position.set(65, 0, -(stage.halfWidthZ + 20));
    const archMat = new THREE.MeshStandardMaterial({
      color: "#c5d4df",
      roughness: 0.34,
      metalness: 0.45
    });
    const facade = new THREE.MeshStandardMaterial({
      color: "#778993", metalness: 0.12, roughness: 0.67
    });
    const bowlWall = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 0.84, 6.4, 36), facade);
    bowlWall.scale.set(17, 1, 9.9);
    bowlWall.position.y = 3.2;
    const amberGlass = new THREE.MeshStandardMaterial({
      color: "#8f8372", emissive: "#b5855b", emissiveIntensity: 0.26, roughness: 0.43
    });
    const clerestory = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.97, 1.75, 36), amberGlass);
    clerestory.scale.set(17.7, 1, 10.3);
    clerestory.position.y = 7.22;
    // Sweep a raised lip around the oval so the roofline reads from ground level.
    const canopyGeo = new THREE.LatheGeometry([
      new THREE.Vector2(0.78, 8.54), new THREE.Vector2(1, 8.16),
      new THREE.Vector2(1, 8.51), new THREE.Vector2(0.82, 9.08),
      new THREE.Vector2(0.76, 8.94), new THREE.Vector2(0.78, 8.54)
    ], 48);
    const rimPositions = canopyGeo.getAttribute("position");
    for (let i = 0; i < rimPositions.count; i++) {
      const angle = Math.atan2(rimPositions.getZ(i), rimPositions.getX(i));
      rimPositions.setY(i, rimPositions.getY(i) + 0.82 * Math.cos(2 * angle));
    }
    canopyGeo.computeVertexNormals();
    const canopy = new THREE.Mesh(canopyGeo, archMat);
    canopy.scale.set(20.2, 1, 12.5);
    stadiumGroup.add(bowlWall, clerestory, canopy);
    // Terraced entrance follows the oval; columns interrupt the recessed gallery behind it.
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.5, 60), mats.darkSteel);
    gallery.scale.set(17.1, 1, 10.1);
    gallery.position.y = 1.95;
    stadiumGroup.add(gallery);
    for (let tier = 0; tier < 3; tier++) {
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.28, 60), mats.stone);
      plinth.position.y = 0.14 + tier * 0.28;
      plinth.scale.set(20.2 - tier * 0.8, 1, 12.8 - tier * 0.65);
      stadiumGroup.add(plinth);
    }
    const pier = new THREE.BoxGeometry(0.38, 2, 0.55);
    repeated.add(pier);
    for (let i = 0; i < 32; i++) {
      const a = i * Math.PI / 16;
      const column = new THREE.Mesh(pier, facade);
      column.position.set(17.35 * Math.cos(a), 1.79, 10.24 * Math.sin(a));
      column.rotation.y = -a;
      stadiumGroup.add(column);
    }
    // Road-facing concourse: three low bays beneath a projecting metal canopy.
    const concourse = new THREE.Group();
    concourse.position.set(0, 0, 10.4);
    const canopySlab = new THREE.Mesh(new THREE.BoxGeometry(14.6, 0.24, 3.9), archMat);
    canopySlab.position.set(0, 3.4, 0.8);
    concourse.add(canopySlab);
    for (let bay = -1; bay <= 1; bay++) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(3.9, 2.28, 0.2), amberGlass);
      door.position.set(bay * 4.3, 1.85, 0.23);
      const post = new THREE.Mesh(pier, facade);
      post.scale.set(0.8, 1.4, 0.8);
      post.position.set(bay * 4.3 - 1.98, 1.87, 2.1);
      concourse.add(door, post);
    }
    stadiumGroup.add(concourse);
    const strut = new THREE.CylinderGeometry(0.135, 0.19, 1, 6);
    repeated.add(strut);
    for (let i = 0; i < 32; i++) {
      const angle = i * Math.PI / 16;
      const foot = new THREE.Vector3(16.4 * Math.cos(angle), 0.12, 9.9 * Math.sin(angle));
      for (const offset of [-0.48, 0.28]) {
        const topAngle = angle + offset;
        const top = new THREE.Vector3(19.6 * Math.cos(topAngle), 8.34 + 0.82 * Math.cos(2 * topAngle), 12.05 * Math.sin(topAngle));
        stadiumGroup.add(strutBetween(strut, archMat, foot, top));
      }
    }

    const floodBulbMat = new THREE.MeshBasicMaterial({ color: "#fff1d6" });
    for (const side of [-1, 1]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 16, 8), mats.steel);
      mast.position.set(side * 15, 8, -6.5);
      const bank = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.4, 2.4), floodBulbMat);
      bank.position.set(side * 15 + 0.3, 15.8, -6.5);
      bank.rotation.z = -0.25;
      stadiumGroup.add(mast, bank);
    }

    const csuSign = mats.makeLabelSprite("中南大学 · 中南鸟巢", "#bae8f8", "rgba(14,28,40,0.92)", 1.5);
    csuSign.position.set(0, 8.9, 10.9);
    stadiumGroup.add(csuSign);
    group.add(stadiumGroup);

    // B. Multi-Tiered Yuelu Mountain Pines, Camphor Trees, Boulders & Gooseneck Streetlamps
    const lampBulbMat = new THREE.MeshBasicMaterial({ color: "#ffd89a" });
    const roadsideTree = crossedFoliage();
    const boulderGeo = new THREE.IcosahedronGeometry(1.35, 1);
    repeated.add(roadsideTree);
    repeated.add(boulderGeo);

    for (let x = 8; x < stage.endX; x += 13) {
      for (const side of [-1, 1]) {
        if (side < 0 && x >= 22 && x <= 88) continue;
        const z = side * (stage.halfWidthZ + 3.6 + ((x * 3) % 5));
        const row = (x - 8) / 13;
        const tree = new THREE.Mesh(roadsideTree, mats.tree);
        tree.position.set(x, -0.32, z);
        tree.rotation.y = row * 1.31 + side;
        const h = 7.4 + 1.7 * Math.sin(x + side);
        tree.scale.set(h * 0.91, h, h * 0.91);
        group.add(tree);

        // Roadside Mountain Boulders
        if (x % 26 === 8) {
          const rock = new THREE.Mesh(boulderGeo, mats.stone);
          rock.position.set(x + 3.2, 0.35, side * (stage.halfWidthZ + 2.1));
          rock.scale.set(1.3, 0.75, 1.1);
          rock.rotation.set(x * 0.2, x * 0.5, 0.2);
          group.add(rock);
        }
      }

      // Detailed Gooseneck Highway Streetlamps every 26m
      if (x % 26 === 8 && x < 238) {
        for (const side of [-1, 1]) {
          const poleZ = side * (stage.halfWidthZ + 0.35);
          const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.55, 8), mats.concrete);
          plinth.position.set(x, 0.27, poleZ);
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.12, 5.6, 8), mats.darkSteel);
          pole.position.set(x, 3.05, poleZ);
          const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 1.65, 8), mats.darkSteel);
          arm.position.set(x, 5.75, poleZ - side * 0.68);
          arm.rotation.x = side * 1.18;
          const hood = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.78), mats.gunmetal);
          hood.position.set(x, 5.95, poleZ - side * 1.38);
          const lens = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.62), lampBulbMat);
          lens.position.set(x, 5.87, poleZ - side * 1.38);
          group.add(plinth, pole, arm, hood, lens);
        }
      }
    }

    // C. 湖南大学 · 大礼堂 (Detailed HNU Grand Auditorium at GoalX = 264)
    const hall = new THREE.Group();
    hall.position.set(stage.goalX + 8.5, 0, 0);

    const podium = new THREE.Mesh(new THREE.BoxGeometry(13, 1.2, 25), mats.stone);
    podium.position.set(0, 0.6, 0);
    for (const side of [-1, 1]) {
      const balustrade = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.68, 0.36), mats.stone);
      balustrade.position.set(0, 1.54, side * 12.1);
      hall.add(balustrade);
    }

    const mainBody = new THREE.Mesh(new THREE.BoxGeometry(10.2, 8.2, 21.4), mats.brick);
    mainBody.position.set(1.0, 5.3, 0);

    // Grand Crimson Entrance Doors & Illuminated Lattice Windows
    const warmWindowMat = new THREE.MeshBasicMaterial({ color: "#ffd998" });
    for (const wz of [-6.0, 0, 6.0]) {
      const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.2, 2.3), mats.crimsonTrim);
      doorFrame.position.set(-4.15, 3.3, wz);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.34, 2.2, 1.6), warmWindowMat);
      glass.position.set(-4.16, 4.1, wz);
      hall.add(doorFrame, glass);
    }

    // 6 Crimson Portico Columns with Carved Stone Bases & Gold Capitals
    for (const zOff of [-8.2, -5.0, -2.0, 2.0, 5.0, 8.2]) {
      const colBase = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.54, 0.45, 12), mats.stone);
      colBase.position.set(-4.6, 1.42, zOff);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.4, 6.8, 14), mats.crimsonTrim);
      col.position.set(-4.6, 5.0, zOff);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.35, 0.95), mats.goldTrim);
      cap.position.set(-4.6, 8.5, zOff);
      hall.add(colBase, col, cap);
    }

    // Double-Eave Green Glazed Roof + Upturned Eave Skirts + Gold Ridge Crest
    const lowerEaveDeck = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.38, 23.6), mats.glazedRoof);
    lowerEaveDeck.position.set(0.8, 9.45, 0);
    const lowerRoof = new THREE.Mesh(hippedRoof(7.1, 12.65, 3.0), mats.glazedRoof);
    lowerRoof.position.set(0.8, 9.48, 0);

    const upperTier = new THREE.Mesh(new THREE.BoxGeometry(7.4, 2.8, 14.2), mats.brick);
    upperTier.position.set(1.0, 11.8, 0);
    for (const block of [mainBody, upperTier]) {
      const { position, uv, normal } = block.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(normal.getY(i)) > 0.5) continue;
        const across = Math.abs(normal.getX(i)) > 0.5 ? position.getZ(i) : position.getX(i);
        uv.setXY(i, across / 4.2, position.getY(i) / 4.2);
      }
    }
    const upperEaveDeck = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.34, 16.4), mats.glazedRoof);
    upperEaveDeck.position.set(1.0, 13.25, 0);
    const upperRoof = new THREE.Mesh(hippedRoof(5.3, 9.0, 3.3), mats.glazedRoof);
    upperRoof.position.set(1.0, 13.26, 0);
    const ridgeCrest = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.24, 8.45), mats.goldTrim);
    ridgeCrest.position.set(1.0, 16.59, 0);

    const hnuSign = mats.makeLabelSprite("湖南大学 · 大礼堂", "#ffdbab", "rgba(48,24,22,0.92)", 1.5);
    hnuSign.position.set(-5.2, 8.9, 0);
    hall.add(
      podium,
      mainBody,
      lowerEaveDeck,
      lowerRoof,
      upperTier,
      upperEaveDeck,
      upperRoof,
      ridgeCrest,
      hnuSign
    );
    group.add(hall);
  } else if (stage.theme === "factory") {
    // Stage 2: Industrial Assembly Hangar Trusses, Overhead Cranes, Steam Pipes & Spotlights
    const coneMat = new THREE.MeshBasicMaterial({
      color: "#ffbe73",
      transparent: true,
      opacity: 0.028,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    const sconceMat = new THREE.MeshBasicMaterial({ color: "#ffcb85" });
    const clerestoryMat = new THREE.MeshStandardMaterial({
      color: "#2c434b", emissive: "#58829f", emissiveIntensity: 0.62, roughness: 0.68
    });
    const roofPanel = new THREE.BoxGeometry(1, 1, 1);
    repeated.add(roofPanel);

    const bayModel = ventilationBay(mats, sconceMat);
    // Continuous dual insulated pipelines along left & right factory walls
    for (const side of [-1, 1]) {
      const pipeZ = side * (stage.halfWidthZ + 1.15);
      const upperPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.28, stage.endX + 20, 10),
        mats.gunmetal
      );
      upperPipe.rotation.z = Math.PI / 2;
      upperPipe.position.set(stage.endX * 0.5, 6.45, pipeZ);
      const lowerPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.2, stage.endX + 20, 10),
        mats.crimsonTrim
      );
      lowerPipe.rotation.z = Math.PI / 2;
      lowerPipe.position.set(stage.endX * 0.5, 5.67, pipeZ);
      group.add(upperPipe, lowerPipe);
    }

    for (let x = 6; x < stage.endX; x += 18) {
      for (const side of [-1, 1]) {
        const colZ = side * (stage.halfWidthZ + 0.85);
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.75, 10.8, 0.75), mats.darkSteel);
        col.position.set(x, 5.4, colZ);
        const gusset = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.8, 1.8), mats.gunmetal);
        gusset.position.set(x, 9.2, colZ - side * 0.8);
        gusset.rotation.x = side * 0.65;
        const sconce = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.22, 0.18), sconceMat);
        sconce.position.set(x, 6.2, colZ - side * 0.45);
        group.add(col, gusset, sconce);
        const wallZ = side * (stage.halfWidthZ + 2.2);
        if ((x - 6) % 36 === (side < 0 ? 0 : 18)) {
          const bay = new THREE.LOD();
          bay.position.set(x + 9, 0, wallZ - side * 0.31);
          bay.rotation.y = side < 0 ? 0 : Math.PI;
          const module = bayModel.housing.clone();
          const fan = bayModel.fan.clone();
          fans.push(fan);
          module.add(fan);
          bay.addLevel(module, 0);
          bay.addLevel(bayModel.distant.clone(), 48, 0.1);
          group.add(bay);
        }
        const wall = new THREE.Mesh(roofPanel, mats.darkSteel);
        wall.scale.set(17.95, 5.4, 0.28);
        wall.position.set(x + 9, 2.7, wallZ);
        const windowBand = new THREE.Mesh(roofPanel, clerestoryMat);
        windowBand.scale.set(17.9, 3.4, 0.18);
        windowBand.position.set(x + 9, 7.15, wallZ);
        const transom = new THREE.Mesh(roofPanel, mats.darkSteel);
        transom.scale.set(17.95, 0.12, 0.29);
        transom.position.set(x + 9, 7.5, wallZ);
        group.add(wall, windowBand, transom);
        for (let bay = 1; bay < 6; bay++) {
          const mullion = new THREE.Mesh(roofPanel, mats.darkSteel);
          mullion.scale.set(0.14, 3.5, 0.29);
          mullion.position.set(x + bay * 3, 7.15, wallZ);
          group.add(mullion);
        }
      }

      const roofBeam = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.88, roadWidth + 2.4), mats.darkSteel);
      roofBeam.position.set(x, 10.4, 0);
      group.add(roofBeam);
      const lowerChord = new THREE.Mesh(roofPanel, mats.darkSteel);
      lowerChord.scale.set(0.28, 0.18, roadWidth + 1.8);
      lowerChord.position.set(x, 8.85, 0);
      group.add(lowerChord);
      for (let bay = 0; bay < 8; bay++) {
        const z = -roadWidth / 2 + bay * roadWidth / 8;
        const strut = strutBetween(roofPanel, mats.steel,
          new THREE.Vector3(x, bay % 2 ? 8.85 : 10.35, z),
          new THREE.Vector3(x, bay % 2 ? 10.35 : 8.85, z + roadWidth / 8));
        strut.scale.x = strut.scale.z = 0.17;
        group.add(strut);
      }

      // Sawtooth industrial roof, with a glazed vertical face at each high edge.
      const roof = new THREE.Mesh(roofPanel, mats.darkSteel);
      roof.scale.set(Math.hypot(18, 3.0), 0.21, roadWidth + 2.6);
      roof.rotation.z = -Math.atan2(3, 18);
      roof.position.set(x + 9, 12.3, 0);
      const glazing = new THREE.Mesh(roofPanel, clerestoryMat);
      glazing.scale.set(0.14, 2.9, roadWidth + 1.0);
      glazing.position.set(x, 12.26, 0);
      group.add(roof, glazing);
      for (let z = -roadWidth / 2; z <= roadWidth / 2; z += roadWidth / 6) {
        const mullion = new THREE.Mesh(roofPanel, mats.steel);
        mullion.scale.set(0.24, 3.0, 0.14);
        mullion.position.set(x - 0.06, 12.27, z);
        group.add(mullion);
      }

      // Overhead Yellow Gantry Crane + Hoist Trolley every 54m
      if (x % 54 === 24) {
        const craneBridge = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.65, roadWidth + 1.2), mats.hazard);
        craneBridge.position.set(x, 9.25, 0);
        const trolley = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.55, 1.8), mats.gunmetal);
        const tz = ((x * 5) % 9) - 4.5;
        trolley.position.set(x, 8.75, tz);
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), mats.steel);
        cable.position.set(x, 7.35, tz);
        const hookBlock = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.5, 0.35), mats.hazard);
        hookBlock.position.set(x, 6.1, tz);
        group.add(craneBridge, trolley, cable, hookBlock);
      }

      if (x % 36 === 6) {
        const spotZ = (x % 72 === 6 ? -1 : 1) * 2.4;
        const fixture = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 0.45, 12), mats.gunmetal);
        fixture.position.set(x, 9.9, spotZ);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(4.8, 9.8, 16, 1, true), coneMat);
        cone.position.set(x, 5.0, spotZ);
        group.add(fixture, cone);
        spotlightCones.push(cone);
      }
    }
    buildControlExitGate(group, stage.goalX + 5, "湖南大学 · 夜班检修厂", mats);
  } else if (stage.theme === "ridge") {
    // Stage 3: Valley Mist, Aiwan Pavilion (爱晚亭) Overlook & Lattice Relay Towers
    const mistMat = new THREE.MeshBasicMaterial({
      color: "#7ea8c4",
      transparent: true,
      opacity: 0.16,
      depthWrite: false
    });
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(stage.endX + 80, 130), mistMat);
    mist.rotation.x = -Math.PI / 2;
    mist.position.set(stage.endX * 0.5, -4.2, 0);
    group.add(mist);

    // Iconic 岳麓山 · 爱晚亭 (Aiwan Pavilion) perched on rocky cliffside near start!
    const pavilion = new THREE.Group();
    pavilion.position.set(35, 0.5, -(stage.halfWidthZ + 7.2));
    const cliffRock = new THREE.Mesh(new THREE.DodecahedronGeometry(5.2, 1), mats.stone);
    cliffRock.position.set(0, -4.01, 0);
    cliffRock.scale.set(1.4, 0.85, 1.2);
    pavilion.add(new THREE.Mesh(new THREE.BoxGeometry(6.12, 0.76, 6.12).translate(0, -0.36, 0), mats.stone));
    const pavDeck = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.55, 6.2), mats.stone);
    pavDeck.position.set(0, 0.28, 0);
    for (const px of [-2.1, 2.1]) {
      for (const pz of [-2.1, 2.1]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 3.4, 10), mats.crimsonTrim);
        col.position.set(px, 2.1, pz);
        pavilion.add(col);
      }
    }
    // Stone approach and timber lattice below the eaves.
    for (let i = 0; i < 4; i++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.16 * (i + 1), 0.52), mats.stone);
      step.position.set(0, 0.08 * (i + 1), 4.8 - i * 0.48);
      pavilion.add(step);
    }
    const baluster = new THREE.BoxGeometry(0.105, 0.85, 0.105);
    repeated.add(baluster);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 4.4), mats.crimsonTrim);
      rail.position.set(side * 2.1, 1.45, 0);
      pavilion.add(rail);
      for (let z = -1.8; z <= 1.81; z += 0.4) {
        const upright = new THREE.Mesh(baluster, mats.crimsonTrim);
        upright.position.set(side * 2.1, 1, z);
        pavilion.add(upright);
      }
    }
    const pavRoof1 = new THREE.Mesh(hippedRoof(3.65, 3.65, 1.49), mats.glazedRoof);
    pavRoof1.position.y = 3.69;
    const upperDrum = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.9, 2.3), mats.crimsonTrim);
    upperDrum.position.y = 4.92;
    const pavRoof2 = new THREE.Mesh(hippedRoof(2.62, 2.62, 1.48), mats.glazedRoof);
    pavRoof2.position.y = 5.12;
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 10), mats.goldTrim);
    finial.position.set(0, 6.65, 0);
    const pavSign = mats.makeLabelSprite("岳麓山 · 爱晚亭", "#ffdca8", "rgba(38,20,20,0.88)", 1.05);
    pavSign.position.set(0, 7.6, 0);
    pavilion.add(cliffRock, pavDeck, pavRoof1, upperDrum, pavRoof2, finial, pavSign);
    group.add(pavilion);

    // Detailed Lattice Radio Relay Towers with Parabolic Dishes
    const beaconMat = new THREE.MeshBasicMaterial({ color: "#ff6b6b" });
    const legGeo = new THREE.BoxGeometry(0.17, 1, 0.17);
    const braceGeo = new THREE.BoxGeometry(0.09, 1, 0.09);
    repeated.add(legGeo);
    repeated.add(braceGeo);
    const corners = [[-1,-1], [-1,1], [1,1], [1,-1]];
    const cornerAt = (corner: number, y: number) => {
      const halfWidth = THREE.MathUtils.lerp(1.82, 0.28, y / 16.4);
      return new THREE.Vector3(corners[corner][0] * halfWidth, y, corners[corner][1] * halfWidth);
    };
    for (let x = 28; x < stage.endX; x += 34) {
      const side = Math.floor(x / 34) % 2 === 0 ? 1 : -1;
      const z = side * (stage.halfWidthZ + 6.2);
      const tGroup = new THREE.Group();
      tGroup.position.set(x, -1.5, z);

      for (let face = 0; face < 4; face++) {
        const next = (face + 1) % 4;
        tGroup.add(strutBetween(legGeo, mats.steel, cornerAt(face, 0), cornerAt(face, 16.4)));
        for (let bay = 0; bay < 4; bay++) {
          const y = bay * 4.1;
          const a = cornerAt(face, y), b = cornerAt(next, y);
          const c = cornerAt(face, y + 4.1), d = cornerAt(next, y + 4.1);
          tGroup.add(strutBetween(braceGeo, mats.darkSteel, c, d),
            strutBetween(braceGeo, mats.steel, bay % 2 ? b : a, bay % 2 ? c : d));
        }
      }
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.25, 0.45, 14, 1, true), mats.steel);
      dish.rotation.z = Math.PI / 2;
      dish.position.set(-1.1, 12.2, 0);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 3.2, 8), mats.steel);
      mast.position.y = 17.6;
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 10), beaconMat);
      beacon.position.y = 19.3;

      tGroup.add(dish, mast, beacon);
      group.add(tGroup);
    }
    buildControlExitGate(group, stage.goalX + 5, "岳麓山脊 · 信号控制站", mats);
  } else {
    // Stage 4: Xiang River Water, Steel Arch Bridge Ribs, Skyline & Twin Ceasefire Tower
    waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(stage.endX + 160, 200), mats.water);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.set(stage.endX * 0.5, -2.4, 0);
    group.add(waterMesh);

    // Sweeping Steel Through-Arch Bridge Superstructure + Suspender Cables
    const tieGeo = new THREE.BoxGeometry(0.24, 1, 0.34);
    repeated.add(tieGeo);
    for (const archCenterX of [48, 136, 212]) {
      const railZ = stage.halfWidthZ + 0.95;
      for (const offset of [-16, 0, 16]) {
        const y = Math.sqrt(28 * 28 - offset * offset) - 1.5;
        const x = archCenterX + offset;
        group.add(strutBetween(tieGeo, mats.steel, new THREE.Vector3(x, y, -railZ), new THREE.Vector3(x, y, railZ)));
        if (offset < 16) {
          const nextY = Math.sqrt(28 * 28 - (offset + 16) ** 2) - 1.5;
          const side = offset < 0 ? 1 : -1;
          group.add(strutBetween(tieGeo, mats.steel, new THREE.Vector3(x, y, side * railZ),
            new THREE.Vector3(x + 16, nextY, -side * railZ)));
        }
      }
      for (const side of [-1, 1]) {
        const z = side * (stage.halfWidthZ + 0.95);
        const arch = new THREE.Mesh(
          new THREE.TorusGeometry(28, 0.42, 8, 28, Math.PI),
          mats.darkSteel
        );
        arch.position.set(archCenterX, -1.5, z);
        group.add(arch);
        const innerArch = new THREE.Mesh(new THREE.TorusGeometry(26.4, 0.23, 8, 42, Math.PI), mats.steel);
        innerArch.position.copy(arch.position);
        group.add(innerArch);
        for (let j = 0; j < 24; j++) {
          const a = j * Math.PI / 24, b = (j + 1) * Math.PI / 24;
          const point = (radius: number, angle: number) => new THREE.Vector3(
            archCenterX + radius * Math.cos(angle), -1.5 + radius * Math.sin(angle), z);
          group.add(strutBetween(tieGeo, mats.steel, point(j % 2 ? 28 : 26.4, a), point(j % 2 ? 26.4 : 28, b)));
        }

        for (let dx = -20; dx <= 20; dx += 8) {
          const h = Math.sqrt(Math.max(4, 28 * 28 - dx * dx)) - 1.5;
          const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, h, 6), mats.steel);
          cable.position.set(archCenterX + dx, h * 0.5, z);
          group.add(cable);
        }
      }
    }

    // Set-back roofs and patterned windows give the riverbank blocks a readable scale.
    const towerBody = new THREE.BoxGeometry(1, 1, 1);
    repeated.add(towerBody);
    // The top and bottom faces sample plain masonry outside the window grid.
    for (let i = 8; i < 16; i++) towerBody.attributes.uv.setXY(i, 0.01, 0.01);
    for (let sx = 10; sx < stage.endX + 40; sx += 24) {
      for (const side of [-1, 1]) {
        const bh = 12 + ((sx * 7 + (side > 0 ? 11 : 3)) % 18);
        const bldg = new THREE.Mesh(towerBody, mats.riverfrontFacade);
        bldg.scale.set(10 + (sx % 7), bh, 9);
        bldg.position.set(sx, bh * 0.5 - 2.4, side * 56);
        group.add(bldg);
        if (bh > 17) {
          const penthouse = new THREE.Mesh(towerBody, mats.concrete);
          penthouse.scale.set(5.4, 2.6, 4.2);
          penthouse.position.set(sx + 1.2, bh - 1.1, side * 56);
          group.add(penthouse);
        }
      }
    }

    // Monumental Twin Ceasefire Broadcast Tower
    const towerGroup = new THREE.Group();
    towerGroup.position.set(stage.goalX + 5.5, 0, 0);
    for (const [side, accent] of [
      [-1, "#8ce6f8"],
      [1, "#f4a68e"]
    ] as [number, string][]) {
      const z = side * 5.4;
      const base = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.2, 4.4), mats.concrete);
      base.position.set(0, 1.1, z);
      const lowerShaft = new THREE.Mesh(new THREE.BoxGeometry(3.4, 11.5, 3.4), mats.darkSteel);
      lowerShaft.position.set(0, 7.8, z);
      const upperShaft = new THREE.Mesh(new THREE.BoxGeometry(2.4, 7.2, 2.4), mats.gunmetal);
      upperShaft.position.set(0, 16.5, z);
      const obsRing = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.1, 1.1, 12), mats.steel);
      obsRing.position.set(0, 14.2, z);
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(2.7, 0.45, 2.7),
        new THREE.MeshBasicMaterial({ color: accent })
      );
      trim.position.set(0, 20.1, z);
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.22, 4.2, 8), mats.steel);
      spire.position.set(0, 22.3, z);

      towerGroup.add(base, lowerShaft, upperShaft, obsRing, trim, spire);
    }

    const lowerBridge = new THREE.Mesh(new THREE.BoxGeometry(3.0, 2.6, 11.2), mats.steel);
    lowerBridge.position.set(0, 9.6, 0);
    const upperBridge = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.5, 11.2), mats.gunmetal);
    upperBridge.position.set(0, 15.6, 0);
    towerGroup.add(lowerBridge, upperBridge);

    const towerSign = mats.makeLabelSprite("湘江 · 停火广播塔", "#aef7e5", "rgba(12,30,36,0.92)", 1.5);
    towerSign.position.set(-2.6, 12.1, 0);
    towerGroup.add(towerSign);

    exitPulseRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.4, 0.2, 10, 36),
      new THREE.MeshBasicMaterial({
        color: "#9efce4",
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending
      })
    );
    exitPulseRing.position.set(stage.goalX + 5.5, 20.2, 0);
    exitPulseRing.rotation.x = Math.PI / 2;
    group.add(exitPulseRing);
    group.add(towerGroup);
  }

  batchScenery(group, repeated);
  group.add(dressStage(stage, spans, mats));
  return { group, exitPulseRing, spotlightCones, fans, waterMesh };
}

function buildControlExitGate(
  parent: THREE.Group,
  x: number,
  title: string,
  mats: MaterialLibrary
): void {
  const gate = new THREE.Group();
  gate.position.set(x, 0, 0);
  const beaconMat = new THREE.MeshBasicMaterial({ color: "#7ef7d4" });
  for (const side of [-1, 1]) {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.2, 7.2), mats.concrete);
    plinth.position.set(0, 0.6, side * 6.9);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(5.4, 8.2, 6.4), mats.darkSteel);
    wing.position.set(0, 5.1, side * 6.9);
    const hazardBand = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.45, 6.6), mats.hazard);
    hazardBand.position.set(0, 1.55, side * 6.9);
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.2, 0.4, 14, 1, true), mats.steel);
    dish.rotation.z = Math.PI / 2;
    dish.position.set(-2.9, 7.4, side * 6.9);
    gate.add(plinth, wing, hazardBand, dish);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.8, 2.8, 20.4), mats.steel);
  lintel.position.set(0, 9.2, 0);
  const lightStrip = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 11.5), beaconMat);
  lightStrip.position.set(-2.95, 7.9, 0);
  const label = mats.makeLabelSprite(title, "#b4f5df", "rgba(12,26,36,0.92)", 1.45);
  label.position.set(-3.5, 9.3, 0);
  gate.add(lintel, lightStrip, label);
  parent.add(gate);
}
