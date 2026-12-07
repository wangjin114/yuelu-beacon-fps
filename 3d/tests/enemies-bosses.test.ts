import test from "node:test";
import assert from "node:assert/strict";
import {
  spawnStageEnemies,
  raycastEnemies,
  tryMeleeStrike,
  stepEnemiesAndBosses,
  stepEnergyOrbs,
  doesEnemyProjectileHitPlayer
} from "../src/combat/enemies.ts";
import { STAGES } from "../src/world/stages.ts";
import type { ProjectileSpec } from "../src/types.ts";

test("raycastEnemies awards 2x weakspot crit on walker optical visor vs 1x on torso hull", () => {
  const enemies = spawnStageEnemies(STAGES[0], 0);
  const walker = enemies.find(e => e.type === "walker")!;
  walker.pos = { x: 20, y: 0, z: 0 };

  // Optical visor sits around y = 1.52..1.85
  const headHit = raycastEnemies({ x: 10, y: 1.65, z: 0 }, { x: 1, y: 0, z: 0 }, 30, [walker]);
  assert.ok(headHit !== null);
  assert.equal(headHit.zone, "weakspot");
  assert.equal(headHit.multiplier, 2);

  // Lower chassis around y = 0.75
  const bodyHit = raycastEnemies({ x: 10, y: 0.75, z: 0 }, { x: 1, y: 0, z: 0 }, 30, [walker]);
  assert.ok(bodyHit !== null);
  assert.equal(bodyHit.zone, "hull");
  assert.equal(bodyHit.multiplier, 1);
});

test("boss outer armor deflects shots when idle, and does NOT occlude central core when exposed", () => {
  const enemies = spawnStageEnemies(STAGES[0], 0);
  const boss = enemies.find(e => e.type === "boss")!;
  boss.pos = { x: 30, y: 0, z: 0 };
  boss.phase = "idle";

  const armorHit = raycastEnemies({ x: 15, y: 1.35, z: 0 }, { x: 1, y: 0, z: 0 }, 40, [boss]);
  assert.ok(armorHit !== null);
  assert.equal(armorHit.zone, "armor");
  assert.equal(armorHit.multiplier, 0);

  // Now open core shutter! Frontal shot along +X must hit core, NOT outer armor!
  boss.phase = "exposed";
  const coreHit = raycastEnemies({ x: 15, y: 1.35, z: 0 }, { x: 1, y: 0, z: 0 }, 40, [boss]);
  assert.ok(coreHit !== null);
  assert.equal(coreHit.zone, "core");
  assert.equal(coreHit.multiplier, 1);
});

test("staying crouched in combat past proneDelay triggers infrared lowAim lock-on and fires", () => {
  const stage = STAGES[0]; // proneDelay = 1.60s
  const walker = spawnStageEnemies(stage, 0).find(e => e.type === "walker")!;
  walker.pos = { x: 25, y: 0, z: 0 };
  walker.origin = { x: 25, y: 0, z: 0 };
  walker.cooldown = 0;

  // Player crouched behind cover for 1.7s -> triggers lowAim lock
  const res1 = stepEnemiesAndBosses({
    stage,
    enemies: [walker],
    orbs: [],
    playerPos: { x: 12, y: 0, z: 0 },
    playerCrouched: true,
    crouchDuration: 1.7,
    slowActive: false,
    dt: 0.05
  });
  assert.ok(walker.lowAim !== null, "Walker must lock onto prolonged crouched player");
  assert.equal(res1.spawnedShots.length, 0);

  // Advance past lock countdown (~0.5s) -> fires lowAim shot
  let fired = 0;
  for (let i = 0; i < 15; i++) {
    const stepRes = stepEnemiesAndBosses({
      stage,
      enemies: [walker],
      orbs: [],
      playerPos: { x: 12, y: 0, z: 0 },
      playerCrouched: true,
      crouchDuration: 2.0,
      slowActive: false,
      dt: 0.05
    });
    fired += stepRes.spawnedShots.length;
  }
  assert.ok(fired >= 1, "Walker must fire suppressive shot when lowAim lock completes");
});

test("Bridge Warden deploys 3 locking energy orbs which can be cleaved by tactical knife", () => {
  const stage = STAGES[3];
  const warden = spawnStageEnemies(stage, 0).find(e => e.type === "warden")!;
  warden.pos = { x: 143, y: 3.3, z: 0 };
  warden.origin = { x: 143, y: 3.3, z: 0 };
  const orbs: ReturnType<typeof stepEnergyOrbs>["activeOrbs"] = [];

  // Player at x=122 (distance 21m > 10m -> deploys orbs after 0.78s warning)
  stepEnemiesAndBosses({
    stage,
    enemies: [warden],
    orbs,
    playerPos: { x: 122, y: 0, z: 0 },
    playerCrouched: false,
    crouchDuration: 0,
    slowActive: false,
    dt: 0.05
  });
  assert.equal(warden.phase, "warning");

  stepEnemiesAndBosses({
    stage,
    enemies: [warden],
    orbs,
    playerPos: { x: 122, y: 0, z: 0 },
    playerCrouched: false,
    crouchDuration: 0,
    slowActive: false,
    dt: 0.85
  });
  assert.equal(orbs.length, 3, "Bridge Warden must deploy 3 locking energy orbs");

  // Place player right next to orb[0] and cleave with tactical knife
  const orbPos = { ...orbs[0].pos };
  const meleeRes = tryMeleeStrike(
    { x: orbPos.x - 1.5, y: orbPos.y, z: orbPos.z },
    { x: 1, y: 0, z: 0 },
    [warden],
    orbs
  );
  assert.equal(meleeRes.kind, "orb");
  assert.equal(orbs[0].life, 0);
});

test("Stage 2 boss shockwave ring hits grounded player and misses jumping player; Stage 4 boss 3-lane height checks", () => {
  const ringWave: ProjectileSpec = {
    id: 99,
    pos: { x: 218, y: 0.25, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    life: 1.5,
    maxLife: 1.8,
    enemy: true,
    damage: 1,
    wave: true,
    ringOrigin: { x: 218, y: 0, z: 0 },
    ringRadius: 12.0,
    ringSpeed: 16,
    color: "#ffb373"
  };

  // Player standing at distance 12.0m on ground (y=0) -> hit!
  assert.equal(
    doesEnemyProjectileHitPlayer(ringWave, { x: 206, y: 0, z: 0 }, false),
    true
  );

  // Reset ringHitPlayer flag and test jumping player (y=0.9m) -> dodges over ring!
  ringWave.ringHitPlayer = false;
  assert.equal(
    doesEnemyProjectileHitPlayer(ringWave, { x: 206, y: 0.9, z: 0 }, false),
    false
  );

  // Stage 4 Twin-Tower middle pink laser sweep (y = 1.38m): hits standing player, misses crouched player!
  const midSweep = {
    id: 100,
    pos: { x: 242, y: 1.38, z: 0 },
    vel: { x: -20, y: 0, z: 0 },
    life: 1.0,
    maxLife: 1.5,
    enemy: true,
    damage: 1,
    wave: false,
    towerLane: "middle" as const,
    color: "#ff9da9"
  };
  assert.equal(
    doesEnemyProjectileHitPlayer(midSweep, { x: 242, y: 0, z: 2.5 }, false),
    true,
    "Standing player should be hit by arena-wide middle laser sweep"
  );
  assert.equal(
    doesEnemyProjectileHitPlayer(midSweep, { x: 242, y: 0, z: 2.5 }, true),
    false,
    "Crouched player must duck safely under middle laser sweep"
  );
  assert.equal(
    doesEnemyProjectileHitPlayer(midSweep, { x: 242, y: 0, z: 12.35 }, false),
    true,
    "Standing player at bridge railing edge z=12.35 must still be hit by Twin-Tower sweep"
  );
});

test("stepped projectile raycasts at 60Hz and 144Hz hit exposed cores and drone weakspot without front-armor deflection", () => {
  const simulateSteppedShot = (
    startX: number,
    y: number,
    speed: number,
    dt: number,
    target: ReturnType<typeof spawnStageEnemies>[number],
    stageIdx: number
  ) => {
    let x = startX;
    const step = speed * dt;
    for (let i = 0; i < 60; i++) {
      const hit = raycastEnemies({ x, y, z: 0 }, { x: 1, y: 0, z: 0 }, step, [target], stageIdx);
      if (hit) return hit;
      x += step;
    }
    return null;
  };

  const boss = spawnStageEnemies(STAGES[1], 0).find(e => e.type === "boss")!;
  boss.pos = { x: 30, y: 0, z: 0 };
  boss.phase = "exposed";

  for (const dt of [1 / 60, 1 / 144]) {
    for (const speed of [145, 96]) {
      const bossHit = simulateSteppedShot(18.17, 1.35, speed, dt, boss, 1);
      assert.ok(bossHit !== null);
      assert.equal(
        bossHit.zone,
        "core",
        `Expected exposed boss core hit at speed=${speed}, dt=${dt.toFixed(4)}, got ${bossHit.zone}`
      );
    }
  }

  const warden = spawnStageEnemies(STAGES[3], 0).find(e => e.type === "warden")!;
  warden.pos = { x: 30, y: 1.6, z: 0 };
  warden.phase = "exposed";
  const wardenHit = simulateSteppedShot(18.23, 1.6, 96, 1 / 144, warden, 3);
  assert.ok(wardenHit !== null);
  assert.equal(wardenHit.zone, "core");

  const drone = spawnStageEnemies(STAGES[0], 0).find(e => e.type === "drone")!;
  drone.pos = { x: 30, y: 2.6, z: 0 };
  const droneHit = simulateSteppedShot(18.19, 2.6, 145, 1 / 144, drone, 0);
  assert.ok(droneHit !== null);
  assert.equal(droneHit.zone, "weakspot");
  assert.equal(droneHit.multiplier, 2);
});
