import type { EnemyKind, LaneName, PlayerPose, WeaponKind } from '../Types.js'

/** Hard cap on players in one room, host included. */
export const MAX_PLAYERS = 4

/**
 * Fixed room id. Everyone joins the same name, so the host never has to copy a
 * fresh code between sessions; only a second host on the same network needs a
 * suffixed id, and that one is shown in the lobby.
 */
export const DEFAULT_ROOM = 'yuelu-hnu'

/** Which side of the link this client is on. */
export type NetRole = '' | 'host' | 'guest'

/** Lifecycle of the peer connection, surfaced in the net panel. */
export type NetStatus = 'idle' | 'offering' | 'answering' | 'waiting' | 'connecting' | 'open' | 'closed' | 'failed'

/** Pose and vitals of one player, reported by its owner. */
export interface NetPlayerState {
    /** Stable id of the sender, host included. */
    readonly id: string
    /** Display name, so every client can label every avatar. */
    readonly name: string
    readonly x: number
    readonly y: number
    readonly hp: number
    readonly facing: number
    readonly angle: number
    readonly prone: boolean
    readonly guard: boolean
    /** True while the body lies down; avatars of dead players are not drawn. */
    readonly dead: boolean
    readonly pose: PlayerPose
}

/** One robot, simulated by the host and mirrored by every client. */
export interface NetEnemyState {
    readonly id: number
    readonly type: EnemyKind
    readonly x: number
    readonly y: number
    readonly hp: number
    readonly maxHp: number
    readonly phase: string
    readonly direction: number
    readonly engaged: boolean
    readonly overload: boolean
    readonly recoil: number
    readonly hit: number
    readonly shotLane: LaneName | ''
    readonly attackKind: 'orbs' | 'salvo'
    readonly attackTarget: { x: number, y: number } | null
}

/** One projectile in the host's simulation. */
export interface NetShotState {
    readonly id: number
    readonly x: number
    readonly y: number
    readonly vx: number
    readonly vy: number
    readonly life: number
    readonly rocket: boolean
    readonly wave: boolean
    readonly weapon: WeaponKind | ''
    readonly power: number
    readonly hostile: boolean
    readonly towerLane: LaneName | ''
    /** True when the shot pierces and tracks the robots it already hit. */
    readonly piercing: boolean
}

/** One energy orb in the host's simulation. */
export interface NetOrbState {
    readonly id: number
    readonly x: number
    readonly y: number
    readonly age: number
    readonly delay: number
    readonly life: number
    readonly launched: boolean
    readonly vx: number
    readonly vy: number
    readonly target: { x: number, y: number } | null
}

/** Which screen the shared run is on; clients follow the host. */
export type NetPhase = 'playing' | 'ending' | 'cleared'

/**
 * Everything a client needs to draw the shared world.
 *
 * The host is the server: it simulates robots, projectiles, orbs and pickups,
 * and publishes this snapshot at a fixed rate. Clients never invent world
 * state of their own, which is what keeps every screen showing the same fight.
 */
export interface NetWorldSnapshot {
    readonly level: number
    /** Checkpoint the host has reached; late joiners respawn here. */
    readonly section: number
    readonly score: number
    readonly kills: number
    readonly elapsed: number
    readonly bossDone: boolean
    readonly wardenDone: boolean
    readonly phase: NetPhase
    /** Ids of the supplies still lying in the world. */
    readonly supplies: readonly number[]
    /** Ids of the gear chips still lying in the world. */
    readonly gear: readonly number[]
    /** True while the rocket launcher is still waiting to be picked up. */
    readonly rocket: boolean
    readonly players: readonly NetPlayerState[]
    readonly enemies: readonly NetEnemyState[]
    readonly shots: readonly NetShotState[]
    readonly orbs: readonly NetOrbState[]
}

/** A projectile a client wants the host to spawn on its behalf. */
export interface NetShotSpec {
    readonly x: number
    readonly y: number
    readonly vx: number
    readonly vy: number
    readonly life: number
    readonly rocket: boolean
    readonly weapon: WeaponKind | ''
    readonly power: number
    readonly piercing: boolean
}

/** One attack from a client: its bullets plus whatever its blade touched. */
export interface NetFireCommand {
    readonly shots: readonly NetShotSpec[]
    /** Robot the blade struck, or -1. */
    readonly bladeEnemy: number
    /** Orb the blade cut, or -1. */
    readonly bladeOrb: number
}

/** Which kind of pickup a client took from the shared world. */
export interface NetPickupCommand {
    readonly kind: 'supply' | 'gear' | 'rocket'
    readonly id: number
}

/** Every message that crosses the data channel. */
export type NetMessage =
    | { readonly t: 'hello', readonly id: string, readonly name: string, readonly mods: readonly string[] }
    | { readonly t: 'bye' }
    /** Client to host: where this player is and what it looks like. */
    | { readonly t: 'player', readonly p: NetPlayerState }
    /** Client to host: fire these projectiles and apply these blade hits. */
    | { readonly t: 'fire', readonly f: NetFireCommand }
    /** Client to host: this pickup left the world. */
    | { readonly t: 'pickup', readonly p: NetPickupCommand }
    /** Host to clients: the authoritative state of the shared world. */
    | { readonly t: 'world', readonly w: NetWorldSnapshot }
    /** Host to clients: a rocket went off here. */
    | { readonly t: 'blast', readonly x: number, readonly y: number }
    /** Host to one client: its avatar was caught in a blast. */
    | { readonly t: 'hurt', readonly id: string, readonly source: string }
    /** The room is full; the host closes the channel right after this. */
    | { readonly t: 'full', readonly max: number }
    /** Rejected handshake; the host closes the channel right after this. */
    | { readonly t: 'reject', readonly reason: 'mods' }
    | { readonly t: 'mod', readonly channel: string, readonly data: unknown }
