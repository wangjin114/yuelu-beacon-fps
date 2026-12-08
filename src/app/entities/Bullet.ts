import { Entity } from '../core/Entity.js'
import { Vector2D } from '../../../lib/game2d/math.js'
import type { LaneName, WeaponKind } from '../Types.js'

/** Options accepted by the bullet constructor. */
export interface BulletOptions {
    rocket?: boolean
    wave?: boolean
    weapon?: WeaponKind | ''
    power?: number
    contacts?: Set<number> | null
    /** Set for tower sweeps so the renderer can colour the lane. */
    towerLane?: LaneName | ''
}

/** A projectile fired by the player or by a robot. */
export class Bullet extends Entity {
    public life: number
    /** True for robot fire, false for player fire. */
    public readonly hostile: boolean
    public readonly rocket: boolean
    /** Ground hugging shock wave emitted by the heavy bosses. */
    public readonly wave: boolean
    /** Secondary weapon that produced the shot, empty for the rifle. */
    public readonly weapon: WeaponKind | ''
    public readonly power: number
    /** Enemies already pierced by this shot, so it cannot hit twice. */
    public readonly contacts: Set<number> | null
    /** Lane of the twin tower boss that fired this sweep. */
    public readonly towerLane: LaneName | ''
    /** Identity assigned by the host so every client can track the same shot. */
    public id: number
    /** True when this copy mirrors a shot simulated by the host. */
    public mirror: boolean

    public constructor(
        x: number,
        y: number,
        velocity: Vector2D,
        life: number,
        hostile: boolean,
        options: BulletOptions = {}
    ) {
        super(x, y, 2, 2, 1)
        this.velocity.set(velocity)
        this.life = life
        this.hostile = hostile
        this.addTag(options.rocket ? 'rocket' : hostile ? 'enemy-shot' : 'player-shot')
        this.rocket = options.rocket ?? false
        this.wave = options.wave ?? false
        this.weapon = options.weapon ?? ''
        this.power = options.power ?? 1
        this.contacts = options.contacts ?? null
        this.towerLane = options.towerLane ?? ''
        this.id = 0
        this.mirror = false
    }

    public update(delta: number): void {
        this.position.x += this.velocity.x * delta
        this.position.y += this.velocity.y * delta
        this.life -= delta
    }
}
