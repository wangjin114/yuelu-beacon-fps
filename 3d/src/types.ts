export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  tag?: "cover" | "wall" | "catwalk" | "pillar" | "crate" | "barrier" | "railing" | "deck";
  material?: "concrete" | "brick" | "steel" | "sandbag" | "crate" | "energy";
}

export interface SlopeRamp {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  startY: number;
  endY: number;
  material?: "concrete" | "steel" | "stone";
}

export interface MovingDeck {
  id: string;
  baseX: number;
  baseY: number;
  baseZ: number;
  widthX: number;
  widthZ: number;
  thickness: number;
  axis: "x" | "y" | "z";
  range: number;
  speed: number;
  phase: number;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
}

export interface CollisionWorld {
  endX: number;
  barrierX: number;
  halfWidthZ?: number;
  gaps: [number, number][];
  boxes: AABB[];
  ramps: SlopeRamp[];
  decks: MovingDeck[];
}

export interface MoveInput {
  forward: number;
  right: number;
  yaw: number;
  sprint: boolean;
  crouch: boolean;
  jumpPressed: boolean;
  ads?: boolean;
  daggerEquipped?: boolean;
  lungeBoost?: number;
}

export interface PlayerPhysicsState {
  pos: Vec3;
  vel: Vec3;
  safePos: Vec3;
  grounded: boolean;
  crouched: boolean;
  sprinting: boolean;
  slideTimer: number;
  slideDirX: number;
  slideDirZ: number;
  eyeHeight: number;
  colliderHeight: number;
  jumpGrace: number;
  jumpBuffer: number;
  rideId: string | null;
  bobPhase: number;
  bobAmount: number;
}

export type WeaponId = "rifle" | "dagger" | "special" | "rocket";
export type SpecialKind = "scatter" | "pulse";
export type HitZone = "hull" | "weakspot" | "core" | "armor";
export type EnemyType = "target" | "walker" | "drone" | "warden" | "boss";
export type BossPhase = "idle" | "warning" | "charge" | "sweep" | "volley" | "exposed";
export type GameMode =
  | "title"
  | "intro"
  | "playing"
  | "photo"
  | "paused"
  | "lost"
  | "failed"
  | "ending"
  | "cleared"
  | "won";

export interface ArsenalState {
  activeWeapon: WeaponId;
  magAmmo: number;
  reserveAmmo: number;
  reloadTimer: number;
  reloadDuration: number;
  reloadRefilled?: boolean;
  specialKind: SpecialKind | null;
  specialLabel: string;
  specialShort: string;
  specialColor: string;
  specialAmmo: number;
  rocketState: "none" | "ready" | "held" | "spent";
  fireCooldown: number;
  queuedFireTimer: number;
  meleeCooldown: number;
  meleeAnim: number;
  daggerCombo: number;
  daggerTimer: number;
  daggerDuration: number;
  daggerHeavy: boolean;
  daggerQueued: boolean;
  inspectTimer: number;
  recoilKick: number;
  hasShieldCharge: boolean;
  shieldTimer: number;
  slowTimer: number;
}

export interface ProjectileSpec {
  id: number;
  pos: Vec3;
  vel: Vec3;
  life: number;
  maxLife: number;
  enemy: boolean;
  damage: number;
  weapon?: SpecialKind | "rifle";
  rocket?: boolean;
  piercing?: boolean;
  hitIds?: Set<number>;
  wave?: boolean;
  ringOrigin?: Vec3;
  ringRadius?: number;
  ringSpeed?: number;
  ringHitPlayer?: boolean;
  towerLane?: "lower" | "middle" | "upper";
  color: string;
}

export interface EnemyInstance {
  id: number;
  type: EnemyType;
  pos: Vec3;
  origin: Vec3;
  hp: number;
  maxHp: number;
  yaw: number;
  aimPitch: number;
  direction: number;
  lateralDir: number;
  phase: BossPhase;
  clock: number;
  cooldown: number;
  volley: number;
  hitFlash: number;
  recoil: number;
  flinch?: number;
  gait: number;
  bank: number;
  alert: number;
  engaged: boolean;
  overload?: boolean;
  warnedLanes?: number;
  shotLane?: "lower" | "middle" | "upper";
  attackKind?: "orbs" | "salvo";
  attackTarget?: Vec3;
  orbsIntroduced?: boolean;
  lowAim: { target: Vec3; timer: number; totalTime: number } | null;
}

export interface EnergyOrb {
  id: number;
  pos: Vec3;
  vel: Vec3;
  age: number;
  delay: number;
  life: number;
  target: Vec3 | null;
  launched: boolean;
}

export interface SupplySpawn {
  id: number;
  x: number;
  y: number;
  z: number;
  type: "ammo" | "shield";
  amount?: number;
}

export interface GearSpawn {
  id: number;
  x: number;
  y: number;
  z: number;
  type: "weapon" | "guard" | "slow" | "rocket";
  amount?: number;
}

export interface EncounterSpawn {
  type: EnemyType;
  x: number;
  y: number;
  z: number;
  hp: number;
}

export interface StageSection {
  x: number;
  spawnX: number;
  ammoFloor: number;
  name: string;
  hint: string;
}

export interface ThreatProfile {
  speed: number;
  rate: number;
  proneDelay: number;
  walkerRange: number;
  droneRange: number;
  walkerSpread: number[];
  droneSpread: number[];
  eliteDroneSpread?: number[];
}

export interface StageConfig {
  index: number;
  name: string;
  theme: "mountain" | "factory" | "ridge" | "river";
  clearBonus: number;
  goalX: number;
  endX: number;
  barrierX: number;
  halfWidthZ: number;
  gaps: [number, number][];
  sections: StageSection[];
  boxes: AABB[];
  ramps: SlopeRamp[];
  decks: Omit<MovingDeck, "x" | "y" | "z" | "dx" | "dy" | "dz">[];
  encounters: EncounterSpawn[];
  supplies: Omit<SupplySpawn, "id">[];
  gear: Omit<GearSpawn, "id">[];
  special?: {
    kind: SpecialKind;
    label: string;
    short: string;
    color: string;
  };
  warden?: {
    score: number;
    barrierX: number;
  };
  boss: {
    name: string;
    score: number;
    minX: number;
    maxX: number;
  };
  threat: ThreatProfile;
}

export interface ClearAward {
  seconds: number;
  rounds: number;
  timeBonus: number;
  ammoBonus: number;
}

export interface DownRecord {
  section: string;
  progress: number;
  source: string;
}

export interface StageRunReview {
  downs: DownRecord[];
  bossRetries: number;
  rounds: number | null;
}
