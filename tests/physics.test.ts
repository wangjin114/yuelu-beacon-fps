import test from "node:test";
import assert from "node:assert/strict";
import {
  createPlayerPhysicsState,
  updateMovingDecks,
  stepPlayerPhysics,
  raycastWorld
} from "../src/physics/collision.ts";
import { STAGES, buildStageCollisionWorld } from "../src/world/stages.ts";
import type { AABB, MovingDeck, MoveInput } from "../src/types.ts";

const idleInput: MoveInput = {
  forward: 0,
  right: 0,
  yaw: 0,
  sprint: false,
  crouch: false,
  jumpPressed: false
};

test("coyote time allows jumping briefly after stepping off a platform edge", () => {
  const world = {
    endX: 100,
    barrierX: 95,
    gaps: [[10, 20]] as [number, number][],
    boxes: [] as AABB[],
    ramps: [],
    decks: [] as MovingDeck[]
  };
  const player = createPlayerPhysicsState({ x: 9.9, y: 0, z: 0 });
  // Walk over gap edge at x=10.2; within 85ms coyote grace
  stepPlayerPhysics(player, { ...idleInput, forward: 1, yaw: 0 }, world, 0.05);
  assert.equal(player.grounded, false);
  assert.ok(player.jumpGrace > 0);

  stepPlayerPhysics(player, { ...idleInput, jumpPressed: true }, world, 0.016);
  assert.ok(player.vel.y > 6.5, "Should launch upward during coyote grace window");
});

test("sprint + crouch triggers tactical slide and lowers eye & collider height", () => {
  const world = { endX: 100, barrierX: 95, gaps: [], boxes: [], ramps: [], decks: [] };
  const player = createPlayerPhysicsState({ x: 5, y: 0, z: 0 });
  const standingEye = player.eyeHeight;

  stepPlayerPhysics(
    player,
    { forward: 1, right: 0, yaw: 0, sprint: true, crouch: true, jumpPressed: false },
    world,
    0.05
  );
  assert.equal(player.crouched, true);
  assert.ok(player.slideTimer > 0, "Should enter tactical slide");
  assert.ok(player.eyeHeight < standingEye, "Eye height should lower during crouch/slide");
});

test("slope ramp smoothly elevates grounded player onto catwalk and back down without jumping", () => {
  const world = {
    endX: 100,
    barrierX: 95,
    gaps: [],
    boxes: [{ minX: 18, maxX: 24, minY: 2.85, maxY: 3.2, minZ: -3, maxZ: 3, tag: "catwalk" as const }],
    ramps: [
      { minX: 10, maxX: 18, minZ: -3, maxZ: 3, startY: 0, endY: 3.2 },
      { minX: 24, maxX: 32, minZ: -3, maxZ: 3, startY: 3.2, endY: 0 }
    ],
    decks: []
  };
  const player = createPlayerPhysicsState({ x: 9.5, y: 0, z: 0 });
  // Mid-ramp climb check (x ~ 15.7)
  for (let i = 0; i < 25; i++) {
    stepPlayerPhysics(player, { ...idleInput, forward: 1, yaw: 0 }, world, 0.04);
  }
  assert.ok(player.pos.x > 14 && player.pos.x < 17.5);
  assert.ok(player.pos.y > 1.8, `Expected elevated Y on ramp, got ${player.pos.y}`);
  assert.equal(player.grounded, true);

  // Reach top catwalk (x ~ 20.6, y = 3.2)
  for (let i = 0; i < 20; i++) {
    stepPlayerPhysics(player, { ...idleInput, forward: 1, yaw: 0 }, world, 0.04);
  }
  assert.equal(player.pos.y, 3.2);
  assert.equal(player.grounded, true);

  // Walk down descending ramp and onto flat ground without losing ground contact
  for (let i = 0; i < 52; i++) {
    stepPlayerPhysics(player, { ...idleInput, forward: 1, yaw: 0 }, world, 0.04);
    assert.equal(player.grounded, true, "Should remain grounded while descending ramp");
  }
  assert.equal(player.pos.y, 0);
});

test("standing on a moving deck inherits horizontal and vertical displacement without slipping", () => {
  const deck: MovingDeck = {
    id: "ferry-1",
    baseX: 20,
    baseY: 0.4,
    baseZ: 0,
    widthX: 6,
    widthZ: 5,
    thickness: 0.6,
    axis: "x",
    range: 8,
    speed: 1.5,
    phase: 0,
    x: 20,
    y: 0.4,
    z: 0,
    dx: 0,
    dy: 0,
    dz: 0
  };
  const world = {
    endX: 100,
    barrierX: 95,
    gaps: [[14, 34]] as [number, number][],
    boxes: [],
    ramps: [],
    decks: [deck]
  };
  updateMovingDecks(world.decks, 0);
  const player = createPlayerPhysicsState({ x: 20, y: 0.4, z: 0 });
  player.rideId = "ferry-1";

  let t = 0;
  for (let i = 0; i < 30; i++) {
    t += 0.03;
    updateMovingDecks(world.decks, t);
    const res = stepPlayerPhysics(player, idleInput, world, 0.03);
    assert.equal(res.fellInGap, false);
    assert.equal(player.grounded, true);
  }
  assert.ok(Math.abs(player.pos.x - deck.x) < 0.05, "Player X must track moving ferry deck");

  // Also test vertical freight lift (axis = "y") both ascending and descending
  const lift: MovingDeck = {
    id: "lift-y",
    baseX: 40,
    baseY: 1.8,
    baseZ: 0,
    widthX: 4.5,
    widthZ: 4.5,
    thickness: 0.4,
    axis: "y",
    range: 1.4,
    speed: 1.8,
    phase: 0,
    x: 40,
    y: 1.8,
    z: 0,
    dx: 0,
    dy: 0,
    dz: 0
  };
  const liftWorld = {
    endX: 100,
    barrierX: 95,
    gaps: [],
    boxes: [],
    ramps: [],
    decks: [lift]
  };
  updateMovingDecks(liftWorld.decks, 0);
  const liftPlayer = createPlayerPhysicsState({ x: 40, y: 1.8, z: 0 });
  liftPlayer.rideId = "lift-y";
  let lt = 0;
  for (let i = 0; i < 80; i++) {
    lt += 0.03;
    updateMovingDecks(liftWorld.decks, lt);
    stepPlayerPhysics(liftPlayer, idleInput, liftWorld, 0.03);
    assert.equal(liftPlayer.grounded, true, "Player must stay grounded on ascending/descending Y lift");
    assert.ok(Math.abs(liftPlayer.pos.y - lift.y) < 0.02, "Player Y must track vertical lift deck");
  }
});

test("falling into a chasm resets player to last safe position and reports fellInGap", () => {
  const world = {
    endX: 100,
    barrierX: 95,
    gaps: [[12, 24]] as [number, number][],
    boxes: [],
    ramps: [],
    decks: []
  };
  const player = createPlayerPhysicsState({ x: 8, y: 0, z: 0 });
  stepPlayerPhysics(player, idleInput, world, 0.02); // record safePos at x=8

  player.pos.x = 16;
  player.grounded = false;
  let fell = false;
  for (let i = 0; i < 60; i++) {
    const res = stepPlayerPhysics(player, idleInput, world, 0.03);
    if (res.fellInGap) {
      fell = true;
      assert.equal(Math.round(res.fallX), 16);
      break;
    }
  }
  assert.equal(fell, true);
  assert.equal(player.pos.x, 8);
  assert.equal(player.pos.y, 0);
  assert.equal(player.grounded, true);
});

test("waist-high tactical cover blocks enemy shots when crouched but exposes standing head", () => {
  const cover: AABB = { minX: 14.6, maxX: 15.4, minY: 0, maxY: 1.18, minZ: -2, maxZ: 2, tag: "cover" };
  const enemyMuzzle = { x: 25, y: 1.45, z: 0 };

  // Standing target head/upper chest at x=13.5, y=1.52
  const toStanding = {
    x: 13.5 - enemyMuzzle.x,
    y: 1.52 - enemyMuzzle.y,
    z: 0
  };
  const lenS = Math.hypot(toStanding.x, toStanding.y, toStanding.z);
  const hitStanding = raycastWorld(
    enemyMuzzle,
    { x: toStanding.x / lenS, y: toStanding.y / lenS, z: 0 },
    lenS,
    [cover]
  );
  assert.equal(hitStanding, null, "Standing upper torso should NOT be blocked by 1.18m cover");

  // Crouched target at x=13.5, y=0.78
  const toCrouched = {
    x: 13.5 - enemyMuzzle.x,
    y: 0.78 - enemyMuzzle.y,
    z: 0
  };
  const lenC = Math.hypot(toCrouched.x, toCrouched.y, toCrouched.z);
  const hitCrouched = raycastWorld(
    enemyMuzzle,
    { x: toCrouched.x / lenC, y: toCrouched.y / lenC, z: 0 },
    lenC,
    [cover]
  );
  assert.ok(hitCrouched !== null && hitCrouched < lenC, "Crouched player behind 1.18m cover must be occluded");
});

test("all 4 campaign stages have valid sections, bosses, and collision worlds", () => {
  assert.equal(STAGES.length, 4);
  assert.deepEqual(
    STAGES.map(s => s.name),
    ["岳麓山道", "夜班检修厂", "山脊控制站", "湘江终局"]
  );
  for (let i = 0; i < STAGES.length; i++) {
    const stage = STAGES[i];
    assert.ok(stage.sections.length >= 3);
    assert.ok(stage.encounters.some(e => e.type === "boss"), `Stage ${i} must have a boss`);
    const cw = buildStageCollisionWorld(stage, false, false);
    assert.ok(cw.boxes.length >= 6, `Stage ${i} must have tactical cover boxes`);
  }
  assert.ok(STAGES[2].decks.length >= 2, "Stage 3 Ridge must have moving gondola/lift decks");
  assert.ok(STAGES[3].warden !== undefined, "Stage 4 Xiang River must have Bridge Warden");
});

test("bridges, ramps, moving ferries, and all bridge railings block bullets and physically stop sideways walk-offs", () => {
  // Use Stage 4 (湘江终局 · 双层浮桥) collision world
  const stage4 = STAGES[3];
  const decks = STAGES[3].decks.map(d => ({
    ...d,
    x: d.baseX,
    y: d.baseY,
    z: d.baseZ,
    dx: 0,
    dy: 0,
    dz: 0
  }));
  updateMovingDecks(decks, 0.8);
  const world = buildStageCollisionWorld(stage4, false, false, decks);

  // 1. Main bridge deck blocks downward bullets on solid span (x=20), but NOT over open river gap (x=98 away from ferry)
  const hitMainDeck = raycastWorld({ x: 20, y: 1.5, z: 0 }, { x: 0, y: -1, z: 0 }, 5, world);
  assert.ok(hitMainDeck !== null && Math.abs(hitMainDeck - 1.5) < 0.05, "Main bridge deck must block bullets");

  const missRiverGap = raycastWorld({ x: 90.5, y: 1.5, z: -9 }, { x: 0, y: -1, z: 0 }, 5, world);
  assert.equal(missRiverGap, null, "Open water gap outside ferry must not block bullets at y=0");

  // 2. Main bridge side guardrails block outward bullets
  const hitSideGuardrail = raycastWorld({ x: 20, y: 0.55, z: 10 }, { x: 0, y: 0, z: 1 }, 6, world);
  assert.ok(hitSideGuardrail !== null && hitSideGuardrail < 3.5, "Main bridge side guardrail must block bullets");

  // 3. Upper pontoon catwalk bridge (x=114..134, topY=2.4, z=4.8..9.4):
  //    - Side railings physically stop sideways walk-off at y=2.4
  const catwalkPlayer = createPlayerPhysicsState({ x: 124, y: 2.4, z: 5.5 });
  for (let i = 0; i < 30; i++) {
    stepPlayerPhysics(catwalkPlayer, { ...idleInput, right: -1, yaw: 0 }, world, 0.04);
  }
  assert.equal(catwalkPlayer.pos.y, 2.4, "Catwalk inner railing must stop player from walking off edge");
  assert.ok(catwalkPlayer.pos.z > 4.9, `Expected player stopped inside z > 4.9, got ${catwalkPlayer.pos.z}`);

  //    - Catwalk railing blocks bullets aimed at crouched height (y=3.0), while catwalk deck blocks upward shots from below
  const hitCatwalkRail = raycastWorld({ x: 124, y: 3.0, z: 0 }, { x: 0, y: 0, z: 1 }, 8, world);
  assert.ok(hitCatwalkRail !== null && hitCatwalkRail < 5.2, "Catwalk bridge railing must block bullets");

  const hitCatwalkUnderside = raycastWorld({ x: 124, y: 1.0, z: 7.0 }, { x: 0, y: 1, z: 0 }, 3, world);
  assert.ok(hitCatwalkUnderside !== null && hitCatwalkUnderside < 1.2, "Catwalk underside must block bullets");

  // 4. Sloped bridge access ramp (x=109..114, z=5.2..9.0, y=0->2.4) blocks bullets & keeps walker inside railings
  const hitSlopeDeck = raycastWorld({ x: 111.5, y: 2.5, z: 7.0 }, { x: 0, y: -1, z: 0 }, 3, world);
  assert.ok(hitSlopeDeck !== null && hitSlopeDeck < 1.6, "Sloped bridge ramp deck must block bullets");

  const hitSlopeRail = raycastWorld({ x: 111.5, y: 1.7, z: 3.0 }, { x: 0, y: 0, z: 1 }, 4, world);
  assert.ok(hitSlopeRail !== null && hitSlopeRail < 2.5, "Sloped bridge ramp side railing must block bullets");

  const rampPlayer = createPlayerPhysicsState({ x: 111.5, y: 1.2, z: 6.0 });
  for (let i = 0; i < 25; i++) {
    stepPlayerPhysics(rampPlayer, { ...idleInput, right: -1, yaw: 0 }, world, 0.03);
  }
  assert.ok(rampPlayer.pos.z > 5.3, `Ramp side railing must keep player on ramp, got z=${rampPlayer.pos.z}`);

  // 5. Moving River Ferry (decks[0]) blocks bullets on both its deck and its side railings, and stops sideways walk-off
  const ferry = decks[0];
  const hitFerryDeck = raycastWorld(
    { x: ferry.x, y: ferry.y + 1.5, z: ferry.z },
    { x: 0, y: -1, z: 0 },
    3,
    world
  );
  assert.ok(hitFerryDeck !== null && Math.abs(hitFerryDeck - 1.5) < 0.05, "Moving ferry deck must block bullets");

  const hitFerryRail = raycastWorld(
    { x: ferry.x, y: ferry.y + 0.45, z: ferry.z },
    { x: 0, y: 0, z: 1 },
    5,
    world
  );
  assert.ok(hitFerryRail !== null && hitFerryRail < ferry.widthZ * 0.5 + 0.1, "Moving ferry side railing must block bullets");

  const ferryPlayer = createPlayerPhysicsState({ x: ferry.x, y: ferry.y, z: ferry.z });
  ferryPlayer.rideId = ferry.id;
  for (let i = 0; i < 30; i++) {
    stepPlayerPhysics(ferryPlayer, { ...idleInput, right: 1, yaw: 0 }, world, 0.03);
  }
  assert.ok(
    ferryPlayer.pos.z < ferry.z + ferry.widthZ * 0.5 - 0.35,
    `Ferry side railing must stop player from walking into river, got z=${ferryPlayer.pos.z}`
  );
});
