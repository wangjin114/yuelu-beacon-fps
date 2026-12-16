import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { beaconClaw, clawCuff, clawHeel, clawPivot, clawTip, clawWrist } from "../src/render/beacon-claw.ts";
import { operatorArm } from "../src/render/operator-arm.ts";
import { operatorGlove } from "../src/render/operator-glove.ts";
import { supplyCase, ventilationBay } from "../src/render/machinery.ts";
import { createEnemyMesh, syncEnemyMesh } from "../src/render/enemy-meshes.ts";
import type { MaterialLibrary } from "../src/render/materials.ts";
import { STAGES } from "../src/world/stages.ts";
import { spawnStageEnemies, getEnemyBoxes } from "../src/combat/enemies.ts";

// Substitute only the surfaces, so these geometry checks run without a DOM or WebGL.
const mats = new Proxy({} as MaterialLibrary, {
  get: (target, key) => {
    if (key === "hnuBadgeTex") return null;
    if (!Reflect.has(target, key)) Reflect.set(target, key, new THREE.MeshStandardMaterial());
    return Reflect.get(target, key);
  }
});

test("near and distant cases fit the original supply cover", () => {
  const cargo = supplyCase(mats);
  assert.equal(cargo.levels.length, 2);
  const cover = new THREE.Box3(new THREE.Vector3(-0.701, -0.001, -0.701), new THREE.Vector3(0.701, 1.251, 0.701));
  for (const { object } of cargo.levels) {
    const bounds = new THREE.Box3().setFromObject(object, true);
    assert.ok(cover.containsBox(bounds));
    assert.ok(bounds.max.y > 1.2);
  }
});

test("factory fan turns about its hub behind the grille and outside the road", () => {
  const { fan, housing } = ventilationBay(mats, mats.brass);
  for (const angle of [0, 0.2, 1, 2]) {
    fan.rotation.z = angle;
    const box = new THREE.Box3().setFromObject(fan, true);
    assert.ok(box.min.z > 0.585 && box.max.z < 0.824);
    assert.ok(box.min.y > 0.7 && box.max.y < 4.6);
  }
  assert.ok(new THREE.Box3().setFromObject(housing, true).max.z < 1.89);
});

test("all five armored models show the core only while its hit zone is live", () => {
  let count = 0;
  for (const stage of STAGES) {
    for (const enemy of spawnStageEnemies(stage)) {
      if (enemy.type !== "boss" && enemy.type !== "warden") continue;
      const h = createEnemyMesh(enemy, stage.index, mats);
      count++;
      assert.equal(h.coreMesh!.visible, false);
      for (const phase of ["idle", "exposed", "idle"] as const) {
        enemy.phase = phase;
        syncEnemyMesh(h, enemy, stage.index, 1);
        const live = getEnemyBoxes(enemy, stage.index).primaryZone === "core";
        assert.equal(h.coreMesh!.visible, live);
        const left = new THREE.Box3().setFromObject(h.shutterLeft!, true);
        const right = new THREE.Box3().setFromObject(h.shutterRight!, true);
        const gap = right.min.z - left.max.z;
        assert.ok(live ? gap > 1.1 : Math.abs(gap) < 0.01);
      }
    }
  }
  assert.equal(count, 5);
});

for (const pose of ["guard", "grip", "support", "claw"] as const) {
  test(`operator ${pose} glove has finite closed surfaces and stays connected at the cuff`, () => {
    const { root, fingers } = operatorGlove(pose, mats);
    root.traverse(mesh => {
      if (!(mesh instanceof THREE.Mesh)) return;
      const geometry = mesh.geometry as THREE.BufferGeometry;
      for (const key of ["position", "normal", "uv"]) {
        assert.ok(geometry.attributes[key].array.every(Number.isFinite));
      }
      const edges = new Map<string, number>();
      const ids = geometry.index!.array;
      for (let i = 0; i < ids.length; i++) {
        const a = ids[i], b = ids[i % 3 === 2 ? i - 2 : i + 1];
        const key = Math.min(a, b) + "/" + Math.max(a, b);
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
      assert.ok([...edges.values()].every(n => n === 2));
    });
    const palm = root.children.find(child => child instanceof THREE.Mesh && child.material === mats.gloveLeather)!;
    const hand = new THREE.Box3().setFromObject(palm, true);
    assert.ok(hand.containsPoint(pose === "claw" ? clawCuff : new THREE.Vector3(0, -0.015, 0)));
    for (const angle of pose === "support" ? [0, -0.4, -0.86] : [0]) {
      fingers.rotation.z = angle;
      assert.ok(hand.intersectsBox(new THREE.Box3().setFromObject(fingers, true)));
    }
  });
}

test("guard flex bends each fingertip while leaving the base anchored in the palm", () => {
  const { digitMesh } = operatorGlove("guard", mats);
  const geometry = digitMesh.geometry;
  const base = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
  const flex = geometry.morphAttributes.position[0];
  assert.equal(digitMesh.morphTargetInfluences?.length, 1);
  assert.equal(base.count, flex.count);
  assert.ok(flex.array.every(Number.isFinite));
  assert.ok(geometry.morphAttributes.normal[0].array.every(Number.isFinite));
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const tips = [0, 0, 0, 0];
  for (let i = 0; i < base.count; i++) {
    a.fromBufferAttribute(base, i);
    b.fromBufferAttribute(flex, i);
    if (uv.getY(i) <= 0.2) assert.ok(a.equals(b));
    if (uv.getY(i) > 0.99) {
      const digit = Math.floor(4*i/base.count);
      tips[digit] = Math.max(tips[digit],a.distanceTo(b));
    }
  }
  assert.ok(tips.every(v => v > 0.008 && v < 0.05));
});

test("right index finger passes inside the ring without crossing its inner rim", () => {
  const { digitMesh } = operatorGlove("claw", mats);
  const ring = beaconClaw(mats).children.find(part =>
    part instanceof THREE.Mesh && part.geometry instanceof THREE.TorusGeometry) as THREE.Mesh;
  const rim = ring.children[0] as THREE.Mesh<THREE.TorusGeometry>;
  const { radius, tube } = rim.geometry.parameters;
  const geometry = digitMesh.geometry;
  const p = geometry.getAttribute("position"), ids = geometry.index!.array;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const section = new THREE.Box3();
  // Intersect the first of four equal-topology digits with the ring plane.
  // A row of vertices does not necessarily coincide with that plane.
  for (let i = 0; i < ids.length; i++) {
    const j = ids[i], k = ids[i % 3 === 2 ? i - 2 : i + 1];
    if (j >= p.count / 4) continue;
    a.fromBufferAttribute(p, j).sub(ring.position);
    b.fromBufferAttribute(p, k).sub(ring.position);
    if (a.y > 0 || b.y <= 0) continue;
    a.lerp(b, -a.y / (b.y - a.y));
    assert.ok(a.length() < radius - tube);
    section.expandByPoint(a);
  }
  const size = section.getSize(new THREE.Vector3());
  assert.ok(size.x > 0.016 && size.z > 0.016);
});

test("claw glove reaches the sleeve in the resting wrist frame", () => {
  const seam = clawCuff.clone().applyEuler(clawWrist).add(clawPivot);
  assert.ok(seam.distanceTo(new THREE.Vector3(0, -0.015, 0)) < 1e-8);
});

test("crescent is closed on both faces and the trail anchors coincide with its vertices", () => {
  const model = beaconClaw(mats);
  const face = model.children.find(part => part instanceof THREE.Mesh && part.geometry.hasAttribute("color")) as THREE.Mesh;
  const g = face.geometry, pos = g.getAttribute("position");
  const ids = g.index!.array;
  const edges = new Set<string>();
  for (let i = 0; i < ids.length; i++) {
    const a = ids[i], b = ids[i % 3 === 2 ? i - 2 : i + 1];
    assert.ok(!edges.has(a + "/" + b));
    edges.add(a + "/" + b);
  }
  for (const key of edges) assert.ok(edges.has(key.split("/").reverse().join("/")));
  const point = new THREE.Vector3();
  for (const anchor of [clawHeel, clawTip]) {
    let nearest = Infinity;
    for (let i = 0; i < pos.count; i++)
      nearest = Math.min(nearest, point.fromBufferAttribute(pos, i).distanceTo(anchor));
    assert.ok(nearest < 1e-7);
  }
  for (const key of ["position", "color", "normal", "uv"]) assert.ok(g.getAttribute(key).array.every(Number.isFinite));
});

test("both operator sleeves meet the wrist and the watch is confined to the left", () => {
  for (const right of [true, false]) {
    const arm = operatorArm(right, mats);
    assert.equal(arm.children.some(c => c instanceof THREE.Mesh && c.material === mats.fieldDial), !right);
    const cuff = arm.children.find(c => c instanceof THREE.Mesh && c.material === mats.gloveLeather)!;
    assert.ok(new THREE.Box3().setFromObject(cuff, true).containsPoint(new THREE.Vector3(0,-0.015,0)));
    arm.traverse(part => {
      if (!(part instanceof THREE.Mesh)) return;
      const g = part.geometry;
      for (const name of ["position", "normal", "uv"]) assert.ok(g.getAttribute(name).array.every(Number.isFinite));
      if (part.material === mats.sleeveFabric) {
        assert.equal(g.getAttribute("color").count,g.getAttribute("position").count);
        assert.ok(g.getAttribute("color").array.every(Number.isFinite));
      }
    });
  }
});
