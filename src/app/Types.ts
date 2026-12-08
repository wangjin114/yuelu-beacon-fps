/** Data contracts shared by the world, the renderer and the UI. */
export type GameMode =
    | 'title'
    | 'intro'
    | 'playing'
    | 'paused'
    | 'lost'
    | 'failed'
    | 'ending'
    | 'cleared'
    | 'won'

/** Enemy archetypes; each one drives a different AI branch. */
export type EnemyKind = 'target' | 'walker' | 'drone' | 'boss' | 'warden'

/** What a floating pickup restores. */
export type PickupKind = 'ammo' | 'shield' | 'weapon' | 'guard' | 'slow'

/** Which world list a collected pickup lives in. */
export type PickupSlot = 'supply' | 'gear' | 'rocket'

/**
 * Tags classify objects for the pair based collision manager.
 *
 * `terrain` is a pseudo tag: it is never attached to an object, but rules
 * using it control whether the level floor stops a projectile.
 */
export type CollisionTag =
    | 'player'
    | 'enemy'
    | 'player-shot'
    | 'enemy-shot'
    | 'rocket'
    | 'orb'
    | 'pickup'
    | 'supply'
    | 'gear'
    | 'launcher'
    | 'platform'
    | 'blast'
    | 'terrain'

/** Secondary weapon families. */
export type WeaponKind = 'scatter' | 'pulse'

/** Weapon slot selected by the player. */
export type Equipment = 'rifle' | 'rocket' | 'special'

/** Sweep lanes used by the twin tower boss on the last level. */
export type LaneName = 'lower' | 'upper' | 'middle'

/** How a hit was delivered, used for the combat cue and the impact mark. */
export type ImpactKind = 'armor' | 'blade' | 'core'

/** Oscillation applied to a moving platform. */
export interface MotionSpec {
    readonly axis: 'x' | 'y'
    readonly range: number
    readonly speed: number
    readonly phase?: number
}

/** A checkpoint the player crosses on foot. */
export interface SectionData {
    readonly x: number
    readonly spawn: number
    readonly ammo: number
    readonly name: string
    readonly hint: string
}

/** `[x, y, width]` or `[x, y, width, motion]`. */
export type PlatformSpec =
    | readonly [number, number, number]
    | readonly [number, number, number, MotionSpec]

/** `[type, x, y, hp]`. */
export type EncounterSpec = readonly [EnemyKind, number, number, number]

/** `[x, y, kind]` or `[x, y, kind, amount]`. */
export type SupplySpec =
    | readonly [number, number, PickupKind]
    | readonly [number, number, PickupKind, number]

/** Rare equipment drops share the supply tuple shape. */
export type GearSpec = SupplySpec

/** Attack rhythm of the heavy machine that closes a level. */
export interface BossPattern {
    readonly score: number
    readonly min?: number
    readonly max?: number
    readonly charge?: number
    readonly warning?: number
    readonly exposure?: number
    readonly spread?: readonly number[]
}

/** Volley cadence used by the specialist bosses. */
export interface BossCadence {
    readonly name: string
    readonly range?: number
    readonly warning?: number
    readonly rounds?: readonly number[]
    readonly exposure?: number
    readonly downtime?: number
}

/** Global aggression tuning for a level. */
export interface ThreatConfig {
    readonly speed: number
    readonly rate: number
    /** Seconds the player must stay prone before low shots are allowed. */
    readonly proneDelay: number
    readonly walkerRange: number
    readonly droneRange: number
    readonly walkerSpread: readonly number[]
    readonly droneSpread: readonly number[]
    readonly eliteDroneSpread?: readonly number[]
}

/** Secondary weapon description shown in the HUD. */
export interface SpecialWeapon {
    readonly kind: WeaponKind
    readonly label: string
    readonly short: string
    readonly color: string
}

/** Everything needed to build one level. */
export interface LevelData {
    readonly name: string
    readonly clearBonus: number
    readonly goal: number
    readonly end: number
    readonly barrier: number
    readonly gaps: readonly (readonly [number, number])[]
    readonly sections: readonly SectionData[]
    readonly platforms: readonly PlatformSpec[]
    readonly encounter: readonly EncounterSpec[]
    readonly supplies: readonly SupplySpec[]
    readonly rocket?: { readonly x: number; readonly y: number }
    readonly special?: SpecialWeapon
    readonly gear?: readonly GearSpec[]
    readonly boss: BossPattern
    readonly warden?: { readonly score: number; readonly barrier: number }
    readonly threat: ThreatConfig
    /** Scripted demolition of the exit; the shipped data table is the fallback. */
    readonly exit?: ExitEnding
    /** Volley cadence of a specialist boss, when the level overrides it. */
    readonly cadence?: BossCadence
    /** One-line after action report shown on the clear banner. */
    readonly receipt?: string
}

/** A delayed shot aimed at a crouching player. */
export interface LowAim {
    x: number
    y: number
    time: number
}

/** Joint positions of the animated player rig, in local sprite space. */
export type JointMap = Record<string, number[]>

/** Smoothed animation state of the player rig. */
export interface PlayerPose {
    yaw: number
    targetFace: number
    prone: number
    gait: number
    cycle: number
    air: number
    falling: number
    landing: number
    shield: number
}

/** The subset of an enemy the renderer reads. */
export interface ActorView {
    readonly type: EnemyKind
    readonly x: number
    readonly y: number
    readonly hp: number
    readonly maxHp: number
    readonly phase: string
    readonly hit: number
    readonly origin: number
    readonly originY: number
    readonly overload: boolean
    readonly volley: number
    readonly clock: number
    readonly lowAim: LowAim | null
    readonly recoil: number
    readonly gait: number
    readonly bank: number
    readonly aimAngle: number
    readonly alert: number
    readonly direction: number
    readonly shotLane?: LaneName | ''
    readonly warnedLanes?: number
    readonly attackKind?: 'orbs' | 'salvo'
    readonly attackTarget: { x: number; y: number } | null
    readonly shotAngle: number
}

/** The subset of an energy orb the renderer reads. */
export interface OrbView {
    readonly x: number
    readonly y: number
    readonly age: number
    readonly delay: number
    readonly launched: boolean
    readonly target: { x: number; y: number } | null
    readonly life: number
    readonly vx: number
    readonly vy: number
}

/** The subset of an explosion the renderer reads. */
export interface BlastShape {
    readonly x: number
    readonly y: number
    readonly radius: number
    readonly life: number
}

/** A bullet impact decal that fades out. */
export interface ImpactMark {
    kind: ImpactKind
    x: number
    y: number
    left: number
}

/** End-of-level time and ammo bonus. */
export interface ClearAwards {
    seconds: number
    rounds: number
    time: number
    ammo: number
}

/** One spoken line of a story chapter. */
export type StoryLine = readonly [number, string, string]

/** Which drawn insert accompanies a chapter. */
export type StoryInsert = 'radio' | 'trace' | 'terminal' | 'bridge' | 'campus'

/** One story chapter played before a level. */
export interface StoryBeat {
    readonly title: string
    /** Seconds of cinematic footage available for this chapter. */
    readonly footage: number
    /** Total length of the chapter, including the drawn insert. */
    readonly duration: number
    readonly insert: StoryInsert
    readonly accent: string
    readonly locations: readonly (readonly [number, string])[]
    readonly beats: readonly StoryLine[]
}

/** `[tag, heading, description, primary button]`. */
export type StoryPanel = readonly [string, string, string, string]

/** Scripted explosion sequence played when a level is completed. */
export interface ExitEnding {
    readonly duration: number
    readonly collapse?: number
    readonly bursts: readonly (readonly [number, number, number, number, string])[]
}

/** Where and how the player lost a life. */
export interface DownEntry {
    section: string
    progress: number
    source: string
}

/** Per-level retry summary shown on the result screens. */
export interface RunReviewEntry {
    downs: DownEntry[]
    bossRetries: number
    rounds: number | null
}

/** Lane description used by the twin tower boss. */
export interface LaneSpec {
    readonly side: number
    readonly height: number
    readonly color: string
    readonly speed: number
    readonly cue: 'waveWarning' | 'upperWarning' | 'middleWarning'
}
