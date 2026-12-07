import type {
  ArsenalState,
  EnemyInstance,
  ProjectileSpec,
  SpecialKind,
  Vec3,
  WeaponId
} from "../types.ts";

export const RIFLE_MAG_SIZE = 30;
export const TACTICAL_RELOAD_TIME = 1.3;
export const EMPTY_RELOAD_TIME = 1.55;
export const RIFLE_COOLDOWN = 0.11;
export const SCATTER_COOLDOWN = 0.42;
export const PULSE_COOLDOWN = 0.48;
export const ROCKET_COOLDOWN = 0.45;
export const MELEE_COOLDOWN = 0.38;
export const MELEE_ANIM_TIME = 0.28;
export const MELEE_RANGE = 3.2;
export const MELEE_DAMAGE = 2;
export const DAGGER_LIGHT_DURATION = 0.35;
export const DAGGER_HEAVY_DURATION = 0.50;
export const DAGGER_CHAIN_RATIO = 0.46; // Can chain next swing once 54% complete (~0.189s)
export const ROCKET_BLAST_RADIUS = 7.5;
export const SHIELD_DURATION = 1.0;
export const SLOW_MODULE_DURATION = 12.0;

let nextProjectileId = 1;

export function createArsenalState(
  initialTotalAmmo: number,
  special?: { kind: SpecialKind; label: string; short: string; color: string },
  stageHasRocket = false
): ArsenalState {
  const mag = Math.min(RIFLE_MAG_SIZE, Math.max(0, initialTotalAmmo));
  const reserve = Math.max(0, initialTotalAmmo - mag);
  return {
    activeWeapon: "rifle",
    magAmmo: mag,
    reserveAmmo: reserve,
    reloadTimer: 0,
    reloadDuration: TACTICAL_RELOAD_TIME,
    reloadRefilled: false,
    specialKind: special?.kind ?? null,
    specialLabel: special?.label ?? "",
    specialShort: special?.short ?? "",
    specialColor: special?.color ?? "#b0d9ff",
    specialAmmo: 0,
    rocketState: stageHasRocket ? "ready" : "none",
    fireCooldown: 0,
    queuedFireTimer: 0,
    meleeCooldown: 0,
    meleeAnim: 0,
    daggerCombo: -1,
    daggerTimer: 0,
    daggerDuration: DAGGER_LIGHT_DURATION,
    daggerHeavy: false,
    daggerQueued: false,
    inspectTimer: 0,
    recoilKick: 0,
    hasShieldCharge: false,
    shieldTimer: 0,
    slowTimer: 0
  };
}

export function getTotalRifleAmmo(arsenal: ArsenalState): number {
  return arsenal.magAmmo + arsenal.reserveAmmo;
}

export function applyCheckpointSupply(arsenal: ArsenalState, minTotalAmmo: number): void {
  const currentTotal = getTotalRifleAmmo(arsenal);
  if (currentTotal < minTotalAmmo) {
    arsenal.reserveAmmo += minTotalAmmo - currentTotal;
  }
}

export function tryReloadRifle(arsenal: ArsenalState): boolean {
  if (
    arsenal.activeWeapon !== "rifle" ||
    arsenal.reloadTimer > 0 ||
    arsenal.magAmmo >= RIFLE_MAG_SIZE ||
    arsenal.reserveAmmo <= 0
  ) {
    return false;
  }
  arsenal.reloadDuration = arsenal.magAmmo === 0 ? EMPTY_RELOAD_TIME : TACTICAL_RELOAD_TIME;
  arsenal.reloadTimer = arsenal.reloadDuration;
  arsenal.reloadRefilled = false;
  arsenal.inspectTimer = 0;
  return true;
}

export function stepArsenalTimers(
  arsenal: ArsenalState,
  dt: number
): { reloadCompleted: boolean; queuedDaggerAttack: { heavy: boolean; comboSide: number } | null } {
  arsenal.fireCooldown = Math.max(0, arsenal.fireCooldown - dt);
  arsenal.queuedFireTimer = Math.max(0, arsenal.queuedFireTimer - dt);
  arsenal.meleeCooldown = Math.max(0, arsenal.meleeCooldown - dt);
  arsenal.meleeAnim = Math.max(0, arsenal.meleeAnim - dt);
  arsenal.daggerTimer = Math.max(0, arsenal.daggerTimer - dt);
  arsenal.inspectTimer = Math.max(0, arsenal.inspectTimer - dt);
  arsenal.recoilKick = Math.max(0, arsenal.recoilKick - dt * 6.8);
  arsenal.shieldTimer = Math.max(0, arsenal.shieldTimer - dt);
  arsenal.slowTimer = Math.max(0, arsenal.slowTimer - dt);

  let reloadCompleted = false;
  if (arsenal.reloadTimer > 0) {
    arsenal.reloadTimer = Math.max(0, arsenal.reloadTimer - dt);
    const progress = 1 - arsenal.reloadTimer / Math.max(0.1, arsenal.reloadDuration);
    // Refill magazine at 78% of animation when fresh mag seats (How to Fish _reloadAmmoRefillPercentage)
    if (!arsenal.reloadRefilled && (progress >= 0.78 || arsenal.reloadTimer === 0)) {
      const needed = Math.min(RIFLE_MAG_SIZE - arsenal.magAmmo, arsenal.reserveAmmo);
      arsenal.magAmmo += needed;
      arsenal.reserveAmmo -= needed;
      arsenal.reloadRefilled = true;
      reloadCompleted = true;
    }
  }

  let queuedDaggerAttack: { heavy: boolean; comboSide: number } | null = null;
  if (
    arsenal.activeWeapon === "dagger" &&
    arsenal.daggerQueued &&
    arsenal.daggerTimer <= arsenal.daggerDuration * DAGGER_CHAIN_RATIO
  ) {
    arsenal.daggerQueued = false;
    queuedDaggerAttack = tryTriggerDaggerAttack(arsenal, false);
  }

  return { reloadCompleted, queuedDaggerAttack };
}

export function tryTriggerDaggerAttack(
  arsenal: ArsenalState,
  heavy = false
): { heavy: boolean; comboSide: number } | null {
  if (arsenal.activeWeapon !== "dagger" || arsenal.shieldTimer > 0) return null;
  const canChainNow = arsenal.daggerTimer <= arsenal.daggerDuration * DAGGER_CHAIN_RATIO;
  if (!canChainNow) {
    if (!heavy) arsenal.daggerQueued = true;
    return null;
  }

  arsenal.inspectTimer = 0;
  arsenal.daggerQueued = false;
  arsenal.daggerHeavy = heavy;
  arsenal.daggerDuration = heavy ? DAGGER_HEAVY_DURATION : DAGGER_LIGHT_DURATION;
  arsenal.daggerTimer = arsenal.daggerDuration;
  arsenal.daggerCombo = arsenal.daggerCombo > 0 ? -1 : 1;
  arsenal.recoilKick = heavy ? 0.65 : 0.35;
  return { heavy, comboSide: arsenal.daggerCombo };
}

export function tryTriggerInspect(arsenal: ArsenalState): boolean {
  if (arsenal.reloadTimer > 0 || arsenal.daggerTimer > 0 || arsenal.meleeAnim > 0 || arsenal.shieldTimer > 0) {
    return false;
  }
  arsenal.inspectTimer = 1.35;
  return true;
}

export function selectWeapon(arsenal: ArsenalState, target: WeaponId): boolean {
  if (target === "special" && (!arsenal.specialKind || arsenal.specialAmmo <= 0)) return false;
  if (target === "rocket" && arsenal.rocketState !== "held") return false;
  if (arsenal.activeWeapon === target) return true;
  arsenal.reloadTimer = 0;
  arsenal.daggerTimer = 0;
  arsenal.daggerQueued = false;
  arsenal.inspectTimer = 0;
  arsenal.activeWeapon = target;
  arsenal.fireCooldown = Math.max(arsenal.fireCooldown, target === "dagger" ? 0.06 : 0.12);
  return true;
}

export function quickSwitchWeapon(arsenal: ArsenalState, direction = 1): WeaponId {
  const available: WeaponId[] = ["rifle", "dagger"];
  if (arsenal.specialKind && arsenal.specialAmmo > 0) available.push("special");
  if (arsenal.rocketState === "held") available.push("rocket");
  const curIdx = Math.max(0, available.indexOf(arsenal.activeWeapon));
  const nextIdx = ((curIdx + (direction >= 0 ? 1 : -1)) % available.length + available.length) % available.length;
  selectWeapon(arsenal, available[nextIdx]);
  return arsenal.activeWeapon;
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function perturbDirection(forward: Vec3, yawOffset: number, pitchOffset: number): Vec3 {
  // Build local right & up vectors around forward
  const worldUp = Math.abs(forward.y) > 0.98 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  const rx = forward.y * worldUp.z - forward.z * worldUp.y;
  const ry = forward.z * worldUp.x - forward.x * worldUp.z;
  const rz = forward.x * worldUp.y - forward.y * worldUp.x;
  const rLen = Math.hypot(rx, ry, rz) || 1;
  const right = { x: rx / rLen, y: ry / rLen, z: rz / rLen };
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x
  };
  return normalizeVec3({
    x: forward.x + right.x * yawOffset + up.x * pitchOffset,
    y: forward.y + right.y * yawOffset + up.y * pitchOffset,
    z: forward.z + right.z * yawOffset + up.z * pitchOffset
  });
}

export function fireActiveWeapon(
  arsenal: ArsenalState,
  origin: Vec3,
  aimDir: Vec3,
  isAds: boolean,
  rng: () => number = Math.random
): ProjectileSpec[] {
  if (arsenal.activeWeapon === "dagger") return [];
  arsenal.inspectTimer = 0;
  if (arsenal.reloadTimer > 0 || arsenal.fireCooldown > 0) {
    if (arsenal.reloadTimer <= 0 && arsenal.fireCooldown <= 0.12) {
      arsenal.queuedFireTimer = 0.14;
    }
    return [];
  }
  arsenal.queuedFireTimer = 0;
  const dir = normalizeVec3(aimDir);
  const muzzle = {
    x: origin.x + dir.x * 0.45,
    y: origin.y + dir.y * 0.45 - 0.04,
    z: origin.z + dir.z * 0.45
  };

  if (arsenal.activeWeapon === "rocket") {
    if (arsenal.rocketState !== "held") {
      arsenal.activeWeapon = "rifle";
      return [];
    }
    arsenal.rocketState = "spent";
    arsenal.activeWeapon = "rifle";
    arsenal.fireCooldown = ROCKET_COOLDOWN;
    arsenal.recoilKick = 1.25;
    const speed = 38;
    return [
      {
        id: nextProjectileId++,
        pos: muzzle,
        vel: { x: dir.x * speed, y: dir.y * speed, z: dir.z * speed },
        life: 2.2,
        maxLife: 2.2,
        enemy: false,
        damage: 8,
        rocket: true,
        color: "#ffd382"
      }
    ];
  }

  if (arsenal.activeWeapon === "special" && arsenal.specialKind) {
    if (arsenal.specialAmmo <= 0) {
      arsenal.activeWeapon = "rifle";
      return [];
    }
    arsenal.specialAmmo--;
    const kind = arsenal.specialKind;
    if (arsenal.specialAmmo <= 0) {
      arsenal.activeWeapon = "rifle";
    }

    if (kind === "scatter") {
      arsenal.fireCooldown = SCATTER_COOLDOWN;
      arsenal.recoilKick = 1.05;
      const spreadScale = isAds ? 0.052 : 0.095;
      const pattern: [number, number][] = [
        [0, 0],
        [-1, -0.35],
        [1, -0.35],
        [-0.85, 0.65],
        [0.85, 0.65],
        [-0.45, -0.85],
        [0.45, 0.85]
      ];
      const speed = 96;
      return pattern.map(([ox, oy]) => {
        const jitterX = (rng() - 0.5) * 0.018;
        const jitterY = (rng() - 0.5) * 0.018;
        const pDir = perturbDirection(dir, ox * spreadScale + jitterX, oy * spreadScale + jitterY);
        return {
          id: nextProjectileId++,
          pos: { ...muzzle },
          vel: { x: pDir.x * speed, y: pDir.y * speed, z: pDir.z * speed },
          life: 0.28,
          maxLife: 0.28,
          enemy: false,
          damage: 0.5,
          weapon: "scatter",
          color: "#ffc880"
        };
      });
    }

    // Piercing Rail-Pulse Rifle
    arsenal.fireCooldown = PULSE_COOLDOWN;
    arsenal.recoilKick = 0.92;
    const speed = 185;
    return [
      {
        id: nextProjectileId++,
        pos: muzzle,
        vel: { x: dir.x * speed, y: dir.y * speed, z: dir.z * speed },
        life: 0.78,
        maxLife: 0.78,
        enemy: false,
        damage: 3,
        weapon: "pulse",
        piercing: true,
        hitIds: new Set<number>(),
        color: arsenal.specialColor || "#b0d9ff"
      }
    ];
  }

  // Standard Assault Rifle
  if (arsenal.magAmmo <= 0) {
    if (arsenal.reserveAmmo > 0) {
      tryReloadRifle(arsenal);
    } else {
      arsenal.fireCooldown = 0.28;
    }
    return [];
  }

  arsenal.magAmmo--;
  arsenal.fireCooldown = RIFLE_COOLDOWN;
  arsenal.recoilKick = isAds ? 0.52 : 0.82;

  const shotDir = isAds
    ? dir
    : perturbDirection(dir, (rng() - 0.5) * 0.022, (rng() - 0.5) * 0.022);
  const speed = 145;

  return [
    {
      id: nextProjectileId++,
      pos: muzzle,
      vel: { x: shotDir.x * speed, y: shotDir.y * speed, z: shotDir.z * speed },
      life: 0.88,
      maxLife: 0.88,
      enemy: false,
      damage: 1,
      weapon: "rifle",
      color: "#9af6dc"
    }
  ];
}

export function tryRaiseShield(arsenal: ArsenalState): boolean {
  if (!arsenal.hasShieldCharge || arsenal.shieldTimer > 0) return false;
  arsenal.hasShieldCharge = false;
  arsenal.shieldTimer = SHIELD_DURATION;
  return true;
}

export function doesShieldBlockProjectile(
  arsenal: ArsenalState,
  proj: { wave?: boolean; towerLane?: string }
): boolean {
  return arsenal.shieldTimer > 0 && !proj.wave;
}

export function isArmoredEnemy(enemy: EnemyInstance): boolean {
  return enemy.type === "boss" || enemy.type === "warden";
}

export function resolveRocketExplosion(
  blastPos: Vec3,
  enemies: EnemyInstance[],
  playerEyePos: Vec3
): {
  hits: { enemy: EnemyInstance; damage: number }[];
  selfDamaged: boolean;
} {
  const hits: { enemy: EnemyInstance; damage: number }[] = [];
  for (const enemy of enemies) {
    if (enemy.hp <= 0) continue;
    const centerY =
      enemy.type === "drone" || enemy.type === "warden"
        ? enemy.pos.y
        : enemy.type === "boss"
          ? enemy.pos.y + 1.5
          : enemy.pos.y + 1.0;
    const dist = Math.hypot(
      enemy.pos.x - blastPos.x,
      centerY - blastPos.y,
      enemy.pos.z - blastPos.z
    );
    if (dist <= ROCKET_BLAST_RADIUS) {
      const dmg = !isArmoredEnemy(enemy) ? 8 : enemy.phase === "exposed" ? 10 : 2;
      hits.push({ enemy, damage: dmg });
    }
  }

  const playerDist = Math.hypot(
    playerEyePos.x - blastPos.x,
    playerEyePos.y - blastPos.y,
    playerEyePos.z - blastPos.z
  );
  return {
    hits,
    selfDamaged: playerDist <= ROCKET_BLAST_RADIUS
  };
}
