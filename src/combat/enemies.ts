import type {
  AABB,
  CollisionWorld,
  EnemyInstance,
  EnergyOrb,
  HitZone,
  ProjectileSpec,
  StageConfig,
  Vec3
} from "../types.ts";
import { clamp, isSolidGroundAtX, raycastAABB, raycastWorld } from "../physics/collision.ts";
import { isArmoredEnemy, MELEE_DAMAGE, MELEE_RANGE } from "./arsenal.ts";

let nextEnemyShotId = 100000;
let nextOrbId = 1;

export function spawnStageEnemies(
  stage: StageConfig,
  fromSectionX = 0,
  defeatedIds: Set<number> = new Set()
): EnemyInstance[] {
  const list: EnemyInstance[] = [];
  stage.encounters.forEach((enc, id) => {
    if (enc.x < fromSectionX) return;
    list.push({
      id,
      type: enc.type,
      pos: { x: enc.x, y: enc.y, z: enc.z },
      origin: { x: enc.x, y: enc.y, z: enc.z },
      hp: defeatedIds.has(id) ? 0 : enc.hp,
      maxHp: enc.hp,
      yaw: Math.PI,
      aimPitch: 0,
      direction: -1,
      lateralDir: id % 2 === 0 ? 1 : -1,
      phase: "idle",
      clock: 0,
      cooldown: 0.85 + (id % 4) * 0.23,
      volley: 0,
      hitFlash: 0,
      recoil: 0,
      gait: id * 0.91,
      bank: 0,
      alert: 0,
      engaged: false,
      overload: false,
      warnedLanes: 0,
      lowAim: null
    });
  });
  return list;
}

export function getEnemyBoxes(
  enemy: EnemyInstance,
  stageIndex = 0
): { primary: AABB; primaryZone: HitZone; secondary?: AABB; secondaryZone?: HitZone } {
  const { x, y, z } = enemy.pos;
  if (enemy.type === "target") {
    return {
      primary: {
        minX: x - 0.2,
        maxX: x + 0.2,
        minY: y - 0.2,
        maxY: y + 0.2,
        minZ: z - 0.2,
        maxZ: z + 0.2
      },
      primaryZone: "weakspot",
      secondary: {
        minX: x - 0.5,
        maxX: x + 0.5,
        minY: y - 0.65,
        maxY: y + 0.55,
        minZ: z - 0.5,
        maxZ: z + 0.5
      },
      secondaryZone: "hull"
    };
  }

  if (enemy.type === "walker") {
    return {
      primary: {
        minX: x - 0.62,
        maxX: x + 0.62,
        minY: y + 1.44,
        maxY: y + 1.94,
        minZ: z - 0.36,
        maxZ: z + 0.36
      },
      primaryZone: "weakspot",
      secondary: {
        minX: x - 0.58,
        maxX: x + 0.58,
        minY: y + 0.04,
        maxY: y + 1.46,
        minZ: z - 0.58,
        maxZ: z + 0.58
      },
      secondaryZone: "hull"
    };
  }

  if (enemy.type === "drone") {
    return {
      primary: {
        minX: x - 0.96,
        maxX: x + 0.96,
        minY: y - 0.26,
        maxY: y + 0.26,
        minZ: z - 0.34,
        maxZ: z + 0.34
      },
      primaryZone: "weakspot",
      secondary: {
        minX: x - 0.92,
        maxX: x + 0.92,
        minY: y - 0.45,
        maxY: y + 0.45,
        minZ: z - 0.92,
        maxZ: z + 0.92
      },
      secondaryZone: "hull"
    };
  }

  if (enemy.type === "warden") {
    const coreBox: AABB = {
      minX: x - 1.72,
      maxX: x + 1.72,
      minY: y - 0.68,
      maxY: y + 0.68,
      minZ: z - 0.78,
      maxZ: z + 0.78
    };
    const armorBox: AABB = {
      minX: x - 1.65,
      maxX: x + 1.65,
      minY: y - 0.95,
      maxY: y + 0.95,
      minZ: z - 2.1,
      maxZ: z + 2.1
    };
    if (enemy.phase === "exposed") {
      return { primary: coreBox, primaryZone: "core", secondary: armorBox, secondaryZone: "armor" };
    }
    return { primary: armorBox, primaryZone: "armor" };
  }

  // Stage Bosses
  const airborneBoss = stageIndex === 2 || enemy.origin.y > 1.5;
  const twinTower = stageIndex === 3 && enemy.maxHp >= 55;
  const coreBox: AABB = airborneBoss
    ? {
        minX: x - 2.02,
        maxX: x + 2.02,
        minY: y - 0.8,
        maxY: y + 0.8,
        minZ: z - 0.98,
        maxZ: z + 0.98
      }
    : {
        minX: x - 2.12,
        maxX: x + 2.12,
        minY: y + 0.72,
        maxY: y + 2.25,
        minZ: z - 1.05,
        maxZ: z + 1.05
      };

  const armorBox: AABB = airborneBoss
    ? {
        minX: x - 1.95,
        maxX: x + 1.95,
        minY: y - 1.2,
        maxY: y + 1.2,
        minZ: z - 2.75,
        maxZ: z + 2.75
      }
    : {
        minX: x - 2.05,
        maxX: x + 2.05,
        minY: y + 0.05,
        maxY: y + 3.25,
        minZ: z - (twinTower ? 5.2 : 2.45),
        maxZ: z + (twinTower ? 5.2 : 2.45)
      };

  if (enemy.phase === "exposed") {
    return { primary: coreBox, primaryZone: "core", secondary: armorBox, secondaryZone: "armor" };
  }
  return { primary: armorBox, primaryZone: "armor" };
}

export function raycastEnemies(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  enemies: EnemyInstance[],
  stageIndex = 0,
  skipIds?: Set<number>,
  bulletRadius = 0
): {
  enemy: EnemyInstance;
  distance: number;
  point: Vec3;
  zone: HitZone;
  multiplier: number;
} | null {
  let bestEnemy: EnemyInstance | null = null;
  let bestDist = maxDist;
  let bestZone: HitZone = "hull";
  let bestMult = 1;

  const inflate = (b: AABB, r: number): AABB =>
    r <= 0
      ? b
      : {
          minX: b.minX - r,
          maxX: b.maxX + r,
          minY: b.minY - r,
          maxY: b.maxY + r,
          minZ: b.minZ - r,
          maxZ: b.maxZ + r
        };

  for (const enemy of enemies) {
    if (enemy.hp <= 0 || skipIds?.has(enemy.id)) continue;
    const { primary, primaryZone, secondary, secondaryZone } = getEnemyBoxes(enemy, stageIndex);
    const infPrimary = inflate(primary, bulletRadius);

    // Priority check on primary (weakspot or exposed core) so outer armor/hull never occludes it!
    const primaryHit = raycastAABB(origin, dir, bestDist, infPrimary);
    if (primaryHit !== null) {
      bestEnemy = enemy;
      bestDist = primaryHit;
      bestZone = primaryZone;
      bestMult = primaryZone === "weakspot" ? 2 : primaryZone === "armor" ? 0 : 1;
      continue;
    }

    if (secondary && secondaryZone) {
      const infSecondary = inflate(secondary, bulletRadius * 0.7);
      const secHit = raycastAABB(origin, dir, bestDist, infSecondary);
      if (secHit !== null) {
        // If oblique ray trajectory enters primary immediately behind outer lip, let next step hit primary
        const lookaheadPrimary = raycastAABB(origin, dir, bestDist + 1.8, infPrimary);
        if (lookaheadPrimary !== null) continue;
        bestEnemy = enemy;
        bestDist = secHit;
        bestZone = secondaryZone;
        bestMult = secondaryZone === "armor" ? 0 : 1;
      }
    }
  }

  if (!bestEnemy) return null;
  return {
    enemy: bestEnemy,
    distance: bestDist,
    point: {
      x: origin.x + dir.x * bestDist,
      y: origin.y + dir.y * bestDist,
      z: origin.z + dir.z * bestDist
    },
    zone: bestZone,
    multiplier: bestMult
  };
}

export function tryMeleeStrike(
  eyePos: Vec3,
  lookDir: Vec3,
  enemies: EnemyInstance[],
  orbs: EnergyOrb[],
  worldOrBoxes?: AABB[] | CollisionWorld
):
  | { kind: "none" }
  | { kind: "orb"; orb: EnergyOrb; pos: Vec3 }
  | { kind: "armor"; enemy: EnemyInstance; pos: Vec3 }
  | { kind: "enemy"; enemy: EnemyInstance; damage: number; pos: Vec3 } {
  const len = Math.hypot(lookDir.x, lookDir.y, lookDir.z) || 1;
  const fx = lookDir.x / len;
  const fy = lookDir.y / len;
  const fz = lookDir.z / len;

  let bestOrb: EnergyOrb | null = null;
  let bestOrbDist = MELEE_RANGE + 0.65;
  for (const orb of orbs) {
    if (orb.life <= 0) continue;
    const dx = orb.pos.x - eyePos.x;
    const dy = orb.pos.y - eyePos.y;
    const dz = orb.pos.z - eyePos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > bestOrbDist) continue;
    const dot = dist < 0.5 ? 1 : (dx * fx + dy * fy + dz * fz) / dist;
    if (dot > 0.32) {
      bestOrb = orb;
      bestOrbDist = dist;
    }
  }

  if (bestOrb) {
    bestOrb.life = 0;
    return { kind: "orb", orb: bestOrb, pos: { ...bestOrb.pos } };
  }

  let bestEnemy: EnemyInstance | null = null;
  let bestEnemyDist = Infinity;
  for (const enemy of enemies) {
    if (enemy.hp <= 0) continue;
    const centerY =
      enemy.type === "drone" || enemy.type === "warden"
        ? enemy.pos.y
        : enemy.type === "boss"
          ? enemy.pos.y + 1.4
          : enemy.pos.y + 1.1;
    const dx = enemy.pos.x - eyePos.x;
    const dy = centerY - eyePos.y;
    const dz = enemy.pos.z - eyePos.z;
    const dist = Math.hypot(dx, dy, dz);
    const reach = isArmoredEnemy(enemy) ? MELEE_RANGE + 1.6 : MELEE_RANGE;
    if (dist > reach || dist >= bestEnemyDist) continue;
    const dot = dist < 0.7 ? 1 : (dx * fx + dy * fy + dz * fz) / dist;
    if (dot > 0.28) {
      if (worldOrBoxes) {
        const toDir = { x: dx / (dist || 1), y: dy / (dist || 1), z: dz / (dist || 1) };
        const blocked = raycastWorld(eyePos, toDir, Math.max(0.1, dist - 0.55), worldOrBoxes);
        if (blocked !== null) continue;
      }
      bestEnemy = enemy;
      bestEnemyDist = dist;
    }
  }

  if (!bestEnemy) return { kind: "none" };
  const hitPos = {
    x: bestEnemy.pos.x,
    y: bestEnemy.pos.y + (bestEnemy.type === "walker" ? 1.2 : 0.8),
    z: bestEnemy.pos.z
  };
  if (isArmoredEnemy(bestEnemy) && bestEnemy.phase !== "exposed") {
    return { kind: "armor", enemy: bestEnemy, pos: hitPos };
  }
  bestEnemy.flinch = 0.7;
  return { kind: "enemy", enemy: bestEnemy, damage: MELEE_DAMAGE, pos: hitPos };
}

export function resolveDaggerStrike(
  eyePos: Vec3,
  lookDir: Vec3,
  enemies: EnemyInstance[],
  orbs: EnergyOrb[],
  worldOrBoxes: AABB[] | CollisionWorld,
  heavy = false,
  stageIndex = 0
):
  | { kind: "none" }
  | { kind: "wall"; pos: Vec3 }
  | { kind: "orb"; orb: EnergyOrb; pos: Vec3 }
  | { kind: "armor"; enemy: EnemyInstance; chipDamage: number; pos: Vec3 }
  | { kind: "enemy"; enemy: EnemyInstance; damage: number; isCrit: boolean; pos: Vec3 } {
  const len = Math.hypot(lookDir.x, lookDir.y, lookDir.z) || 1;
  const dir = { x: lookDir.x / len, y: lookDir.y / len, z: lookDir.z / len };
  const maxReach = heavy ? 4.15 : 3.45;

  // 1. Cleave locking energy orbs in wide melee cone
  for (const orb of orbs) {
    if (orb.life <= 0) continue;
    const dx = orb.pos.x - eyePos.x;
    const dy = orb.pos.y - eyePos.y;
    const dz = orb.pos.z - eyePos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > maxReach + 0.5) continue;
    const dot = dist < 0.6 ? 1 : (dx * dir.x + dy * dir.y + dz * dir.z) / dist;
    if (dot > 0.25) {
      orb.life = 0;
      return { kind: "orb", orb, pos: { ...orb.pos } };
    }
  }

  // 2. Precision raycast first (rewards aiming dagger lunge directly at weakspot / exposed core!)
  const rayHit = raycastEnemies(eyePos, dir, maxReach, enemies, stageIndex, undefined, 0.22);
  if (rayHit) {
    const wallDist = raycastWorld(eyePos, dir, rayHit.distance, worldOrBoxes);
    if (wallDist === null || wallDist >= rayHit.distance - 0.05) {
      if (rayHit.zone === "armor") {
        rayHit.enemy.flinch = heavy ? 0.45 : 0.2;
        return { kind: "armor", enemy: rayHit.enemy, chipDamage: heavy ? 1 : 0, pos: rayHit.point };
      }
      const isCrit = rayHit.zone === "weakspot" || rayHit.zone === "core";
      const baseDmg = heavy ? 4.5 : 2.5;
      const finalDmg = isCrit ? (heavy ? 8.0 : 5.0) : baseDmg;
      rayHit.enemy.flinch = heavy ? 1.0 : 0.72;
      return { kind: "enemy", enemy: rayHit.enemy, damage: finalDmg, isCrit, pos: rayHit.point };
    }
  }

  // 3. Forgiving wide melee arc fallback (How to Fish SphereCastAll + IsBehindWall)
  let bestEnemy: EnemyInstance | null = null;
  let bestDist = maxReach;
  for (const enemy of enemies) {
    if (enemy.hp <= 0) continue;
    const centerY =
      enemy.type === "drone" || enemy.type === "warden"
        ? enemy.pos.y
        : enemy.type === "boss"
          ? enemy.pos.y + 1.4
          : enemy.pos.y + 1.15;
    const dx = enemy.pos.x - eyePos.x;
    const dy = centerY - eyePos.y;
    const dz = enemy.pos.z - eyePos.z;
    const dist = Math.hypot(dx, dy, dz);
    const reach = isArmoredEnemy(enemy) ? maxReach + 1.35 : maxReach;
    if (dist > reach || dist >= bestDist) continue;
    const dot = dist < 0.75 ? 1 : (dx * dir.x + dy * dir.y + dz * dir.z) / dist;
    if (dot < 0.26) continue;

    // Ensure target is not behind a solid wall / bridge deck
    const toTargetDir = { x: dx / (dist || 1), y: dy / (dist || 1), z: dz / (dist || 1) };
    const wallBlock = raycastWorld(eyePos, toTargetDir, Math.max(0.1, dist - 0.55), worldOrBoxes);
    if (wallBlock !== null) continue;

    bestEnemy = enemy;
    bestDist = dist;
  }

  if (bestEnemy) {
    const hitPos = {
      x: bestEnemy.pos.x,
      y: bestEnemy.pos.y + (bestEnemy.type === "walker" ? 1.35 : 0.8),
      z: bestEnemy.pos.z
    };
    if (isArmoredEnemy(bestEnemy) && bestEnemy.phase !== "exposed") {
      bestEnemy.flinch = heavy ? 0.4 : 0.2;
      return { kind: "armor", enemy: bestEnemy, chipDamage: heavy ? 1 : 0, pos: hitPos };
    }
    bestEnemy.flinch = heavy ? 1.0 : 0.7;
    return {
      kind: "enemy",
      enemy: bestEnemy,
      damage: heavy ? 4.5 : 2.5,
      isCrit: bestEnemy.phase === "exposed",
      pos: hitPos
    };
  }

  // 4. Wall / Bridge Railing metallic clang feedback (How to Fish _levelHitSound)
  const wallClangDist = raycastWorld(eyePos, dir, heavy ? 2.5 : 2.1, worldOrBoxes);
  if (wallClangDist !== null) {
    return {
      kind: "wall",
      pos: {
        x: eyePos.x + dir.x * wallClangDist,
        y: eyePos.y + dir.y * wallClangDist,
        z: eyePos.z + dir.z * wallClangDist
      }
    };
  }

  return { kind: "none" };
}

function makeEnemyBurst(
  muzzle: Vec3,
  target: Vec3,
  speed: number,
  spreadOffsets: number[],
  color = "#ff9276"
): ProjectileSpec[] {
  const dx = target.x - muzzle.x;
  const dy = target.y - muzzle.y;
  const dz = target.z - muzzle.z;
  const horiz = Math.hypot(dx, dz) || 1;
  const baseYaw = Math.atan2(dz, dx);
  const basePitch = Math.atan2(dy, horiz);

  return spreadOffsets.map(yawOff => {
    const yaw = baseYaw + yawOff;
    const cosP = Math.cos(basePitch);
    const vx = Math.cos(yaw) * cosP * speed;
    const vy = Math.sin(basePitch) * speed;
    const vz = Math.sin(yaw) * cosP * speed;
    return {
      id: nextEnemyShotId++,
      pos: { ...muzzle },
      vel: { x: vx, y: vy, z: vz },
      life: 2.3,
      maxLife: 2.3,
      enemy: true,
      damage: 1,
      color
    };
  });
}

const RIVER_LANE_SPECS = {
  lower: { sideZ: -3.6, y: 0.28, speed: 20.5, color: "#ffc36f", cue: "waveWarning" },
  middle: { sideZ: 3.6, y: 1.38, speed: 22.5, color: "#ff9da9", cue: "middleWarning" },
  upper: { sideZ: -3.6, y: 2.45, speed: 23.0, color: "#e0a4ff", cue: "upperWarning" }
} as const;

const RIVER_NORMAL_PATTERN = {
  range: 34,
  warning: 1.02,
  attacks: [
    [0.13, "lower"],
    [0.88, "upper"],
    [1.5, "middle"]
  ] as [number, keyof typeof RIVER_LANE_SPECS][],
  active: 1.96,
  exposure: 2.14
};

const RIVER_OVERLOAD_PATTERN = {
  range: 36,
  warning: 0.9,
  attacks: [
    [0.12, "lower"],
    [0.36, "upper"],
    [1.04, "middle"],
    [1.85, "lower"]
  ] as [number, keyof typeof RIVER_LANE_SPECS][],
  active: 2.22,
  exposure: 1.88
};

export interface EnemyStepResult {
  spawnedShots: ProjectileSpec[];
  cues: string[];
  notices: string[];
  contactDamageSource: string | null;
  contactDamagePos: Vec3 | null;
}

export function stepEnemiesAndBosses(params: {
  stage: StageConfig;
  enemies: EnemyInstance[];
  orbs: EnergyOrb[];
  playerPos: Vec3;
  playerCrouched: boolean;
  crouchDuration: number;
  slowActive: boolean;
  worldBoxes?: AABB[];
  dt: number;
}): EnemyStepResult {
  const { stage, enemies, orbs, playerPos, playerCrouched, crouchDuration, slowActive, worldBoxes } = params;
  const dt = slowActive ? params.dt * 0.6 : params.dt;
  const spawnedShots: ProjectileSpec[] = [];
  const cues: string[] = [];
  const notices: string[] = [];
  let contactDamageSource: string | null = null;
  let contactDamagePos: Vec3 | null = null;

  const { speed, rate, proneDelay, walkerRange, droneRange, walkerSpread, droneSpread, eliteDroneSpread } =
    stage.threat;
  const playerTorso: Vec3 = {
    x: playerPos.x,
    y: playerPos.y + (playerCrouched ? 0.78 : 1.42),
    z: playerPos.z
  };

  for (const enemy of enemies) {
    if (enemy.hp <= 0) continue;
    const distX = Math.abs(playerPos.x - enemy.pos.x);
    if (distX > 52) continue;

    enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
    enemy.recoil = Math.max(0, enemy.recoil - dt);
    enemy.flinch = Math.max(0, (enemy.flinch ?? 0) - dt * 5.2);
    if (enemy.type === "target") continue;

    // =========================================================================
    // Bridge Warden (Stage 4 Mid-Boss)
    // =========================================================================
    if (enemy.type === "warden") {
      enemy.clock += dt;
      if (enemy.phase === "idle") {
        const targetHoverY = enemy.origin.y + Math.sin(enemy.clock * 3.2) * 0.35;
        enemy.pos.y += (targetHoverY - enemy.pos.y) * Math.min(1, dt * 6.5);
        enemy.pos.z = clamp(enemy.origin.z + Math.sin(enemy.clock * 1.4) * 3.8, -6.5, 6.5);
        if (distX < 32) {
          enemy.phase = "warning";
          enemy.clock = 0;
          enemy.engaged = true;
          const canDeployOrbs = distX > 9.5 && orbs.every(o => o.life <= 0);
          enemy.attackKind = canDeployOrbs ? "orbs" : "salvo";
          enemy.attackTarget = { ...playerTorso };
          cues.push("bossWarning");
        }
      } else if (enemy.phase === "warning" && enemy.clock >= 0.78) {
        enemy.phase = "volley";
        enemy.clock = 0;
        enemy.volley = 0;
        if (enemy.attackKind === "orbs") {
          const offsets: [number, number, number][] = [
            [-9.5, 1.65, -3.4],
            [-6.5, 2.55, 0],
            [-4.2, 1.65, 3.4]
          ];
          offsets.forEach(([ox, oy, oz], idx) => {
            const delay = 0.72 + idx * 0.27;
            orbs.push({
              id: nextOrbId++,
              pos: { x: enemy.origin.x + ox, y: oy, z: oz },
              vel: { x: 0, y: 0, z: 0 },
              age: 0,
              delay,
              life: delay + 2.4,
              target: null,
              launched: false
            });
          });
          if (!enemy.orbsIntroduced) {
            notices.push("能量球闪烁锁定后高速冲刺 · 用点射或 V 键近战刀清除");
            enemy.orbsIntroduced = true;
          }
          cues.push("orbDeploy");
        } else {
          spawnedShots.push(
            ...makeEnemyBurst(enemy.pos, enemy.attackTarget ?? playerTorso, 25 * speed, [-0.1, 0, 0.1])
          );
          enemy.recoil = 0.14;
          cues.push("enemyFire");
        }
      } else if (enemy.phase === "volley") {
        if (enemy.attackKind === "salvo" && enemy.volley === 0 && enemy.clock >= 0.58) {
          spawnedShots.push(...makeEnemyBurst(enemy.pos, playerTorso, 25 * speed, [-0.18, 0, 0.18]));
          enemy.volley = 1;
          enemy.recoil = 0.14;
          cues.push("enemyFire");
        }
        if (enemy.clock >= 1.02) {
          enemy.phase = "exposed";
          enemy.clock = 0;
          cues.push("coreReady");
        }
      } else if (enemy.phase === "exposed") {
        enemy.pos.y = Math.max(1.45, enemy.pos.y - 4.8 * dt);
        if (enemy.clock >= 2.15) {
          enemy.phase = "idle";
          enemy.clock = 0;
        }
      }
    }

    // =========================================================================
    // 4 Stage Bosses
    // =========================================================================
    else if (enemy.type === "boss") {
      enemy.clock += dt;

      // Stage 1 Boss: 履带破门机 (Tracked Breacher)
      if (stage.index === 0) {
        if (enemy.phase === "idle" && distX < 34) {
          enemy.phase = "warning";
          enemy.clock = 0;
          enemy.engaged = true;
          enemy.direction = Math.sign(playerPos.x - enemy.pos.x) || -1;
          enemy.attackTarget = { ...playerTorso };
          cues.push("bossWarning");
        } else if (enemy.phase === "warning") {
          // Align Z toward player lane before charging
          const dz = clamp(playerPos.z - enemy.pos.z, -5.5 * dt, 5.5 * dt);
          enemy.pos.z = clamp(enemy.pos.z + dz, -6.5, 6.5);
          if (enemy.clock >= 1.12) {
            enemy.phase = "charge";
            enemy.clock = 0;
            spawnedShots.push(
              ...makeEnemyBurst(
                { x: enemy.pos.x, y: 1.6, z: enemy.pos.z },
                playerTorso,
                25 * speed,
                [-0.06, 0, 0.06]
              )
            );
            cues.push("enemyFire");
          }
        } else if (enemy.phase === "charge") {
          enemy.pos.x = clamp(
            enemy.pos.x + enemy.direction * 18.5 * dt,
            stage.boss.minX,
            stage.boss.maxX
          );
          if (enemy.clock >= 1.05 || enemy.pos.x === stage.boss.minX || enemy.pos.x === stage.boss.maxX) {
            enemy.phase = "exposed";
            enemy.clock = 0;
            cues.push("coreReady");
          }
        } else if (enemy.phase === "exposed" && enemy.clock >= 2.93) {
          enemy.phase = "idle";
          enemy.clock = 0;
        }
      }

      // Stage 2 Boss: 回收巨臂 (Refinery Dual-Claw Rig)
      else if (stage.index === 1) {
        if (enemy.phase === "idle" && distX < 34) {
          enemy.phase = "warning";
          enemy.clock = 0;
          enemy.engaged = true;
          cues.push("waveWarning");
        } else if (enemy.phase === "warning" && enemy.clock >= 1.14) {
          enemy.phase = "sweep";
          enemy.clock = 0;
          enemy.volley = 0;
        } else if (enemy.phase === "sweep") {
          if (enemy.volley === 0 && enemy.clock >= 0.19) {
            spawnedShots.push({
              id: nextEnemyShotId++,
              pos: { x: enemy.pos.x, y: 0.25, z: enemy.pos.z },
              vel: { x: 0, y: 0, z: 0 },
              life: 2.3,
              maxLife: 2.3,
              enemy: true,
              damage: 1,
              wave: true,
              ringOrigin: { x: enemy.pos.x, y: 0, z: enemy.pos.z },
              ringRadius: 1.4,
              ringSpeed: 16.5,
              ringHitPlayer: false,
              color: "#ffb373"
            });
            enemy.volley = 1;
            cues.push("shockwave");
          } else if (enemy.volley === 1 && enemy.clock >= 0.9) {
            spawnedShots.push(
              ...makeEnemyBurst(
                { x: enemy.pos.x, y: 1.8, z: enemy.pos.z },
                playerTorso,
                25 * speed,
                [-0.09, 0.09]
              )
            );
            enemy.volley = 2;
            cues.push("enemyFire");
          }
          if (enemy.clock >= 1.42) {
            enemy.phase = "exposed";
            enemy.clock = 0;
            cues.push("coreReady");
          }
        } else if (enemy.phase === "exposed" && enemy.clock >= 2.54) {
          enemy.phase = "idle";
          enemy.clock = 0;
        }
      }

      // Stage 3 Boss: 悬浮指挥机 (VTOL Command Gunship)
      else if (stage.index === 2) {
        if (enemy.phase === "idle") {
          const targetHoverY = 4.2 + Math.sin(enemy.clock * 3) * 0.4;
          enemy.pos.y += (targetHoverY - enemy.pos.y) * Math.min(1, dt * 6.5);
          if (distX < 36) {
            enemy.phase = "warning";
            enemy.clock = 0;
            enemy.engaged = true;
            enemy.direction = Math.sign(playerPos.x - enemy.pos.x) || -1;
            enemy.lateralDir = enemy.pos.z >= 0 ? -1 : 1;
            cues.push("bossWarning");
          }
        } else if (enemy.phase === "warning" && enemy.clock >= 0.97) {
          enemy.phase = "volley";
          enemy.clock = 0;
          enemy.volley = 0;
        } else if (enemy.phase === "volley") {
          enemy.pos.x = clamp(enemy.pos.x + enemy.direction * 7.5 * dt, stage.boss.minX, stage.boss.maxX);
          enemy.pos.z = clamp(enemy.pos.z + enemy.lateralDir * 6.5 * dt, -7.2, 7.2);
          if (Math.abs(enemy.pos.z) >= 7.1) enemy.lateralDir *= -1;
          enemy.pos.y = 4.8 + Math.sin(enemy.clock * 5) * 0.45;

          const volleyTimes = [0.12, 0.61, 1.13];
          if (enemy.volley < volleyTimes.length && enemy.clock >= volleyTimes[enemy.volley]) {
            spawnedShots.push(
              ...makeEnemyBurst(enemy.pos, playerTorso, 26 * speed, [-0.22, -0.11, 0, 0.11, 0.22])
            );
            enemy.recoil = 0.14;
            enemy.volley++;
            cues.push("enemyFire");
          }
          if (enemy.clock >= 1.55) {
            enemy.phase = "exposed";
            enemy.clock = 0;
            cues.push("coreReady");
          }
        } else if (enemy.phase === "exposed") {
          enemy.pos.y = Math.max(1.55, enemy.pos.y - 6.8 * dt);
          if (enemy.clock >= 2.38) {
            enemy.phase = "idle";
            enemy.clock = 0;
          }
        }
      }

      // Stage 4 Final Boss: 双塔守卫 (Twin-Tower Broadcast Guardian)
      else {
        if (enemy.phase === "idle" && !enemy.overload && enemy.hp <= enemy.maxHp / 2) {
          enemy.overload = true;
          notices.push("潮汐过载 · 跳过橙波后立即下蹲躲避粉色激光 · 蒸汽散热时集火核心");
          cues.push("overload");
        }
        const pattern = enemy.overload ? RIVER_OVERLOAD_PATTERN : RIVER_NORMAL_PATTERN;
        if (enemy.phase === "idle" && distX < pattern.range) {
          enemy.phase = "warning";
          enemy.clock = 0;
          enemy.volley = 0;
          enemy.warnedLanes = 0;
          enemy.engaged = true;
          enemy.direction = -1;
        } else if (enemy.phase === "warning" && enemy.clock >= pattern.warning) {
          enemy.phase = "volley";
          enemy.clock -= pattern.warning;
        } else if (enemy.phase === "volley") {
          while (enemy.volley < pattern.attacks.length) {
            const [at, lane] = pattern.attacks[enemy.volley];
            if (enemy.clock < at) break;
            const spec = RIVER_LANE_SPECS[lane];
            enemy.shotLane = lane;
            enemy.recoil = 0.15;
            spawnedShots.push({
              id: nextEnemyShotId++,
              pos: { x: enemy.pos.x - 1.2, y: spec.y, z: 0 },
              vel: { x: -spec.speed, y: 0, z: 0 },
              life: 36 / spec.speed,
              maxLife: 36 / spec.speed,
              enemy: true,
              damage: 1,
              wave: lane === "lower",
              towerLane: lane,
              color: spec.color
            });
            cues.push(lane === "lower" ? "shockwave" : "enemyFire");
            enemy.volley++;
          }
          if (enemy.clock >= pattern.active) {
            enemy.phase = "exposed";
            enemy.clock = 0;
            cues.push("coreReady");
          }
        } else if (enemy.phase === "exposed" && enemy.clock >= pattern.exposure) {
          enemy.phase = "idle";
          enemy.clock = 0;
        }

        if (enemy.phase === "warning" || enemy.phase === "volley") {
          const timeline = enemy.phase === "warning" ? enemy.clock - pattern.warning : enemy.clock;
          while ((enemy.warnedLanes ?? 0) < pattern.attacks.length) {
            const [at, lane] = pattern.attacks[enemy.warnedLanes ?? 0];
            if (at - timeline > 0.52) break;
            cues.push(RIVER_LANE_SPECS[lane].cue);
            enemy.warnedLanes = (enemy.warnedLanes ?? 0) + 1;
          }
        }
      }
    }

    // =========================================================================
    // Standard Patrol Units (Walker & Quad-Drone)
    // =========================================================================
    else {
      const isDrone = enemy.type === "drone";
      const attackRange = isDrone ? droneRange : walkerRange;
      const moveSpeed = (isDrone ? 4.4 : 3.1) * speed;

      // Strafe laterally in Z and patrol slightly in X
      const nextZ = enemy.pos.z + enemy.lateralDir * moveSpeed * dt;
      if (Math.abs(nextZ - enemy.origin.z) > (isDrone ? 4.2 : 3.2) || Math.abs(nextZ) > 10.5) {
        enemy.lateralDir *= -1;
      } else {
        enemy.pos.z = nextZ;
      }

      const nextX = enemy.pos.x + enemy.direction * moveSpeed * 0.35 * dt;
      if (
        Math.abs(nextX - enemy.origin.x) > 2.6 ||
        (!isDrone && !isSolidGroundAtX(nextX, stage.gaps, 0.9))
      ) {
        enemy.direction *= -1;
      } else {
        enemy.pos.x = nextX;
      }

      if (isDrone) {
        enemy.pos.y = enemy.origin.y + Math.sin(enemy.gait * 1.4 + enemy.id) * 0.42;
        enemy.bank += clamp(enemy.lateralDir * 0.18 - enemy.bank, -dt * 2.5, dt * 2.5);
      }

      enemy.gait = (enemy.gait + moveSpeed * dt * 2.1) % (Math.PI * 2);
      enemy.cooldown -= dt;

      const dx = playerPos.x - enemy.pos.x;
      const dz = playerPos.z - enemy.pos.z;
      const horizDist = Math.hypot(dx, dz);
      const desiredYaw = Math.atan2(dz, dx);
      const yawDiff = Math.atan2(Math.sin(desiredYaw - enemy.yaw), Math.cos(desiredYaw - enemy.yaw));
      enemy.yaw += clamp(yawDiff, -dt * 8, dt * 8);

      const recovery = (isDrone ? 1.38 : 1.72) / rate;
      const canLockLow =
        playerCrouched && crouchDuration >= proneDelay && horizDist < attackRange + 4.5;

      if (enemy.lowAim) {
        enemy.lowAim.timer -= dt;
        if (enemy.lowAim.timer <= 0) {
          // Elevated arcing/flanking burst onto locked crouch spot!
          const muzzle = {
            x: enemy.pos.x,
            y: isDrone ? enemy.pos.y : enemy.pos.y + 1.85,
            z: enemy.pos.z
          };
          spawnedShots.push(
            ...makeEnemyBurst(
              muzzle,
              enemy.lowAim.target,
              27 * speed,
              isDrone && droneSpread.length > 1 ? [-0.05, 0, 0.05] : [0],
              "#ffc57a"
            )
          );
          enemy.lowAim = null;
          enemy.recoil = 0.14;
          enemy.cooldown = recovery;
          cues.push("enemyFire");
        }
      } else if (enemy.cooldown <= 0 && canLockLow) {
        const lockDur = isDrone ? 0.55 : 0.48;
        enemy.lowAim = {
          target: { x: playerPos.x, y: playerPos.y + 0.85, z: playerPos.z },
          timer: lockDur,
          totalTime: lockDur
        };
        cues.push("lowLock");
      } else if (enemy.cooldown <= 0 && horizDist < attackRange) {
        const muzzle = {
          x: enemy.pos.x,
          y: isDrone ? enemy.pos.y - 0.15 : enemy.pos.y + 1.42,
          z: enemy.pos.z
        };
        // Aim at standing chest height (1.42m) so waist-high cover (1.18m) protects crouched players!
        const aimPoint: Vec3 = {
          x: playerPos.x,
          y: playerPos.y + 1.42,
          z: playerPos.z
        };
        // Skip firing only if blocked by a tall full-height pillar/wall right in front
        let fullWallBlocked = false;
        if (worldBoxes && worldBoxes.length > 0) {
          const tallBoxes = worldBoxes.filter(
            b => (b.tag === "pillar" || b.tag === "wall") && b.maxY > 1.55
          );
          if (tallBoxes.length > 0) {
            const toP = { x: aimPoint.x - muzzle.x, y: aimPoint.y - muzzle.y, z: aimPoint.z - muzzle.z };
            const len = Math.hypot(toP.x, toP.y, toP.z) || 1;
            const hit = raycastWorld(
              muzzle,
              { x: toP.x / len, y: toP.y / len, z: toP.z / len },
              len - 0.5,
              tallBoxes
            );
            if (hit !== null) fullWallBlocked = true;
          }
        }

        if (!fullWallBlocked) {
          const spread = isDrone
            ? eliteDroneSpread && enemy.id % 3 === 0
              ? eliteDroneSpread
              : droneSpread
            : walkerSpread;
          spawnedShots.push(...makeEnemyBurst(muzzle, aimPoint, 24 * speed, spread));
          enemy.recoil = 0.14;
          enemy.cooldown = recovery;
          cues.push("enemyFire");
        } else {
          enemy.cooldown = 0.25;
        }
      }

      const ready = Number(Boolean(enemy.lowAim) || (horizDist < attackRange && enemy.cooldown < 0.25));
      enemy.alert += clamp(ready - enemy.alert, -dt * 8, dt * 9);
    }

    // Contact collision damage check
    const contactRad = isArmoredEnemy(enemy) ? 2.1 : 0.95;
    const enemyBottom = isArmoredEnemy(enemy) && enemy.origin.y > 1.5 ? enemy.pos.y - 1.1 : enemy.pos.y;
    const enemyTop =
      enemy.type === "drone"
        ? enemy.pos.y + 0.5
        : enemy.type === "warden"
          ? enemy.pos.y + 1.0
          : isArmoredEnemy(enemy)
            ? enemy.pos.y + 3.0
            : enemy.pos.y + 1.9;
    const playerTop = playerPos.y + (playerCrouched ? 1.05 : 1.75);
    if (
      Math.hypot(enemy.pos.x - playerPos.x, enemy.pos.z - playerPos.z) < contactRad &&
      playerTop > enemyBottom &&
      playerPos.y < enemyTop
    ) {
      contactDamageSource = isArmoredEnemy(enemy) ? "首领冲撞" : "机械体碰撞";
      contactDamagePos = { ...enemy.pos };
    }
  }

  return { spawnedShots, cues, notices, contactDamageSource, contactDamagePos };
}

export function stepEnergyOrbs(
  orbs: EnergyOrb[],
  playerPos: Vec3,
  playerCrouched: boolean,
  slowActive: boolean,
  dtRaw: number
): { activeOrbs: EnergyOrb[]; hitPlayer: boolean; hitOrbPos: Vec3 | null; cues: string[] } {
  const dt = slowActive ? dtRaw * 0.6 : dtRaw;
  const cues: string[] = [];
  let hitPlayer = false;
  let hitOrbPos: Vec3 | null = null;
  const lockDuration = 0.58;

  for (const orb of orbs) {
    if (orb.life <= 0) continue;
    orb.age += dt;
    orb.life -= dt;

    if (!orb.target && orb.age >= orb.delay) {
      orb.target = {
        x: playerPos.x,
        y: playerPos.y + (playerCrouched ? 0.72 : 1.32),
        z: playerPos.z
      };
      cues.push("orbLock");
    }

    if (orb.life <= 0 || orb.age < orb.delay + lockDuration) continue;

    if (!orb.launched && orb.target) {
      const dx = orb.target.x - orb.pos.x;
      const dy = orb.target.y - orb.pos.y;
      const dz = orb.target.z - orb.pos.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      const dashSpeed = 21.5;
      orb.launched = true;
      orb.vel = {
        x: (dx / len) * dashSpeed,
        y: (dy / len) * dashSpeed,
        z: (dz / len) * dashSpeed
      };
    }

    orb.pos.x += orb.vel.x * dt;
    orb.pos.y += orb.vel.y * dt;
    orb.pos.z += orb.vel.z * dt;

    if (orb.pos.y < -0.5 || orb.pos.y > 18) {
      orb.life = 0;
      continue;
    }

    const playerCenterY = playerPos.y + (playerCrouched ? 0.55 : 0.95);
    if (
      Math.hypot(orb.pos.x - playerPos.x, orb.pos.z - playerPos.z) < 0.72 &&
      Math.abs(orb.pos.y - playerCenterY) < (playerCrouched ? 0.62 : 0.95)
    ) {
      orb.life = 0;
      hitPlayer = true;
      hitOrbPos = { ...orb.pos };
    }
  }

  return {
    activeOrbs: orbs.filter(o => o.life > 0),
    hitPlayer,
    hitOrbPos,
    cues
  };
}

export function doesEnemyProjectileHitPlayer(
  proj: ProjectileSpec,
  playerPos: Vec3,
  playerCrouched: boolean
): boolean {
  // 1. Stage 2 Expanding 3D Shockwave Ring
  if (proj.ringOrigin && proj.ringRadius !== undefined) {
    if (proj.ringHitPlayer) return false;
    if (playerPos.y >= 0.58) return false; // Jumped cleanly over floor shockwave!
    const dist = Math.hypot(playerPos.x - proj.ringOrigin.x, playerPos.z - proj.ringOrigin.z);
    if (Math.abs(dist - proj.ringRadius) <= 0.68) {
      proj.ringHitPlayer = true;
      return true;
    }
    return false;
  }

  // 2. Stage 4 Twin-Tower Arena-Wide Sweeps
  if (proj.towerLane) {
    if (Math.abs(proj.pos.x - playerPos.x) > 0.75 || Math.abs(playerPos.z) > 13.5) return false;
    if (proj.towerLane === "lower") {
      return playerPos.y < 0.58; // Jump over orange ground wave
    }
    if (proj.towerLane === "middle") {
      const headTop = playerPos.y + (playerCrouched ? 1.02 : 1.76);
      return headTop > 1.18 && playerPos.y < 1.65; // Crouch under pink laser sweep
    }
    if (proj.towerLane === "upper") {
      const headTop = playerPos.y + (playerCrouched ? 1.02 : 1.76);
      return headTop > 2.05; // Hits only if jumping into upper barrage
    }
  }

  // 3. Standard 3D Enemy Bullet / Tracer
  const playerHeight = playerCrouched ? 1.05 : 1.75;
  const hitRadius = playerCrouched ? 0.52 : 0.46;
  return (
    Math.hypot(proj.pos.x - playerPos.x, proj.pos.z - playerPos.z) <= hitRadius &&
    proj.pos.y >= playerPos.y + 0.05 &&
    proj.pos.y <= playerPos.y + playerHeight
  );
}
