import test from "node:test";
import assert from "node:assert/strict";
import {
  createArsenalState,
  getTotalRifleAmmo,
  tryReloadRifle,
  stepArsenalTimers,
  applyCheckpointSupply,
  fireActiveWeapon,
  tryRaiseShield,
  doesShieldBlockProjectile,
  resolveRocketExplosion
} from "../src/combat/arsenal.ts";
import {
  ENEMY_SCORES,
  POINTS_PER_UNUSED_REVIVE,
  calculateStageClearScore
} from "../src/combat/scoring.ts";
import type { EnemyInstance } from "../src/types.ts";

function dummyEnemy(overrides: Partial<EnemyInstance>): EnemyInstance {
  return {
    id: 1,
    type: "walker",
    pos: { x: 20, y: 0, z: 0 },
    origin: { x: 20, y: 0, z: 0 },
    hp: 5,
    maxHp: 5,
    yaw: Math.PI,
    aimPitch: 0,
    direction: -1,
    lateralDir: 1,
    phase: "idle",
    clock: 0,
    cooldown: 1,
    volley: 0,
    hitFlash: 0,
    recoil: 0,
    gait: 0,
    bank: 0,
    alert: 0,
    engaged: false,
    lowAim: null,
    ...overrides
  };
}

test("30-round magazine reloads from finite reserve pool without creating free ammo", () => {
  const arsenal = createArsenalState(62, undefined, false);
  assert.equal(arsenal.magAmmo, 30);
  assert.equal(arsenal.reserveAmmo, 32);
  assert.equal(getTotalRifleAmmo(arsenal), 62);

  // Fire 10 ADS shots
  for (let i = 0; i < 10; i++) {
    arsenal.fireCooldown = 0;
    const shots = fireActiveWeapon(arsenal, { x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, true, () => 0.5);
    assert.equal(shots.length, 1);
  }
  assert.equal(arsenal.magAmmo, 20);
  assert.equal(arsenal.reserveAmmo, 32);

  assert.equal(tryReloadRifle(arsenal), true);
  assert.ok(arsenal.reloadTimer > 1.2);
  stepArsenalTimers(arsenal, 1.35);
  assert.equal(arsenal.magAmmo, 30);
  assert.equal(arsenal.reserveAmmo, 22);
  assert.equal(getTotalRifleAmmo(arsenal), 52);
});

test("checkpoint ammo floor tops up mag + reserve accurately without swallowing or duplicating rounds", () => {
  const arsenal = createArsenalState(62, undefined, false);
  arsenal.magAmmo = 20;
  arsenal.reserveAmmo = 15; // total 35
  applyCheckpointSupply(arsenal, 52);
  assert.equal(arsenal.magAmmo, 20);
  assert.equal(arsenal.reserveAmmo, 32);
  assert.equal(getTotalRifleAmmo(arsenal), 52);

  // Already above floor -> unchanged
  arsenal.reserveAmmo = 45; // total 65
  applyCheckpointSupply(arsenal, 52);
  assert.equal(arsenal.magAmmo, 20);
  assert.equal(arsenal.reserveAmmo, 45);
});

test("ADS eliminates rifle hipfire spread; scatter fires 7 pellets and auto-reverts to rifle on empty", () => {
  const arsenal = createArsenalState(
    64,
    { kind: "scatter", label: "电弧散射霰弹枪", short: "散射", color: "#ffc880" },
    true
  );
  // ADS shot must align strictly with +X
  const adsShots = fireActiveWeapon(arsenal, { x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, true, () => 0.99);
  assert.equal(adsShots.length, 1);
  assert.ok(Math.abs(adsShots[0].vel.y) < 1e-6 && Math.abs(adsShots[0].vel.z) < 1e-6);

  // Equip scatter with 1 shell
  arsenal.specialAmmo = 1;
  arsenal.activeWeapon = "special";
  arsenal.fireCooldown = 0;
  const pellets = fireActiveWeapon(arsenal, { x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, false, () => 0.5);
  assert.equal(pellets.length, 7);
  assert.equal(arsenal.specialAmmo, 0);
  assert.equal(arsenal.activeWeapon, "rifle", "Should revert to rifle when special ammo hits 0");
});

test("RPG explosion deals 8 to walker, 2 chip to armored boss, 10 to exposed boss, and self-damages nearby player", () => {
  const walker = dummyEnemy({ id: 1, type: "walker", pos: { x: 10, y: 0, z: 0 }, hp: 5 });
  const armoredBoss = dummyEnemy({ id: 2, type: "boss", pos: { x: 12, y: 0, z: 2 }, hp: 31, phase: "idle" });
  const exposedBoss = dummyEnemy({ id: 3, type: "boss", pos: { x: 13, y: 0, z: -2 }, hp: 31, phase: "exposed" });

  const outcome = resolveRocketExplosion(
    { x: 10, y: 1.0, z: 0 },
    [walker, armoredBoss, exposedBoss],
    { x: 6.5, y: 1.5, z: 0 } // distance ~3.53m <= 7.5m -> self damage!
  );
  assert.equal(outcome.selfDamaged, true);
  assert.deepEqual(
    outcome.hits.map(h => [h.enemy.id, h.damage]),
    [
      [1, 8],
      [2, 2],
      [3, 10]
    ]
  );
});

test("CSU emblem tactical shield blocks bullets and mid/upper sweeps for 1s, but never blocks floor shockwaves", () => {
  const arsenal = createArsenalState(64, undefined, false);
  arsenal.hasShieldCharge = true;
  assert.equal(tryRaiseShield(arsenal), true);
  assert.equal(arsenal.hasShieldCharge, false);
  assert.equal(arsenal.shieldTimer, 1.0);

  assert.equal(doesShieldBlockProjectile(arsenal, { wave: false }), true);
  assert.equal(doesShieldBlockProjectile(arsenal, { wave: false, towerLane: "middle" }), true);
  assert.equal(doesShieldBlockProjectile(arsenal, { wave: true, towerLane: "lower" }), false);

  stepArsenalTimers(arsenal, 1.05);
  assert.equal(doesShieldBlockProjectile(arsenal, { wave: false }), false);
});

test("stage clear awards and enemy scores match original 岳麓信标 scoring table", () => {
  assert.equal(ENEMY_SCORES.target, 25);
  assert.equal(ENEMY_SCORES.walker, 100);
  assert.equal(ENEMY_SCORES.drone, 150);
  assert.equal(POINTS_PER_UNUSED_REVIVE, 1000);

  // Stage 1: fast=40s, slow=100s, timeCap=20, ammoCap=15
  const fastClear = calculateStageClearScore(0, 40, 28);
  assert.equal(fastClear.timeBonus, 20);
  assert.equal(fastClear.ammoBonus, 15);

  const midClear = calculateStageClearScore(0, 70, 9);
  assert.equal(midClear.timeBonus, 10);
  assert.equal(midClear.ammoBonus, 9);
});

test("secondary tactical dagger equips in slot 2, chains light slashes, and performs heavy right-click lunge", async () => {
  const arsenalMod = await import("../src/combat/arsenal.ts");
  const enemiesMod = await import("../src/combat/enemies.ts");
  const arsenal = arsenalMod.createArsenalState(62, undefined, false);

  assert.equal(arsenalMod.selectWeapon(arsenal, "dagger"), true);
  assert.equal(arsenal.activeWeapon, "dagger");

  // Trigger light slash #1 then queue/chain slash #2 after 55% swing return
  const swing1 = arsenalMod.tryTriggerDaggerAttack(arsenal, false);
  assert.equal(swing1?.heavy, false);
  assert.equal(swing1?.comboSide, 1);

  stepArsenalTimers(arsenal, 0.2);
  const swing2 = arsenalMod.tryTriggerDaggerAttack(arsenal, false);
  assert.equal(swing2?.comboSide, -1, "Second dagger slash must alternate swing direction");

  // Heavy lunge thrust deals boosted damage and extended reach
  stepArsenalTimers(arsenal, 0.45);
  const heavy = arsenalMod.tryTriggerDaggerAttack(arsenal, true);
  assert.equal(heavy?.heavy, true);

  const targetWalker = dummyEnemy({ id: 9, type: "walker", pos: { x: 3.7, y: 0, z: 0 }, hp: 6 });
  const strike = enemiesMod.resolveDaggerStrike(
    { x: 0, y: 1.6, z: 0 },
    { x: 1, y: 0, z: 0 },
    [targetWalker],
    [],
    [],
    true
  );
  assert.equal(strike.kind, "enemy");
  if (strike.kind === "enemy") {
    assert.ok(strike.damage >= 4, `Expected heavy dagger lunge damage >= 4, got ${strike.damage}`);
  }
});
