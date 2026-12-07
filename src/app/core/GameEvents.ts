import { EventForwarder } from '../../../lib/utils/event.js'
import type { EventForwarderEventMap } from '../../../lib/utils/event.js'
import type { EnemyKind, GameMode, PickupKind } from '../Types.js'

/**
 * Every signal the simulation publishes.
 *
 * The bus is the single extension seam of the game: the HUD, the MOD host and
 * future systems all subscribe here instead of being called directly, so new
 * listeners never require touching gameplay code.
 */
export interface GameEventMap extends EventForwarderEventMap {
    /** A screen transition happened. */
    'mode:change': [next: GameMode, previous: GameMode]
    /** A level finished loading and its world was rebuilt. */
    'level:load': [index: number, name: string]
    /** The player reached the exit of a level. */
    'level:clear': [index: number, score: number]
    /** A checkpoint section was saved. */
    'checkpoint': [index: number, name: string]
    /** The player lost a shield segment. */
    'player:damaged': [source: string, hp: number]
    /** The player pulled the trigger. */
    'player:fire': [weapon: 'rifle' | 'special' | 'rocket']
    /** The player actually left the ground. */
    'player:jump': [x: number, y: number]
    /** A shield segment was restored. */
    'player:heal': [hp: number]
    /** The body ran out of shields and left the world. */
    'player:died': [source: string, x: number]
    /** The body was put back on its feet at a checkpoint. */
    'player:respawn': [x: number]
    /** A supply, gear chip or the rocket launcher was picked up. */
    'pickup:collect': [kind: PickupKind, amount: number]
    /** A pickup left the shared world, so the host can drop it everywhere. */
    'pickup:taken': [kind: 'supply' | 'gear' | 'rocket', id: number]
    /** A rocket went off at this spot. */
    'combat:blast': [x: number, y: number]
    /** A robot was destroyed; coordinates are its last position. */
    'enemy:killed': [kind: EnemyKind, x: number, y: number]
    /** A boss moved to another phase. */
    'boss:phase': [kind: EnemyKind, phase: string]
    /** The score changed through an explicit award. */
    'score:change': [score: number, delta: number]
    /** One gameplay frame, before the world moves. */
    'frame:update': [delta: number]
    /** One frame, after the stage has been drawn. */
    'frame:render': [time: number]
    /** The peer connection opened; role tells which side this client is. */
    'net:open': [role: 'host' | 'guest']
    /** The peer introduced itself. */
    'net:join': [name: string]
    /** A mod published a message on the data channel. */
    'net:message': [channel: string, data: unknown]
}

/** Typed event bus instance owned by `Game`. */
export class GameEvents extends EventForwarder<GameEventMap> { }
