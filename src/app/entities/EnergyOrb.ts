import { GameObject } from '../core/GameObject.js'
import { Vector2D } from '../../../lib/game2d/math.js'
import type { OrbView } from '../Types.js'

/**
 * A hovering orb dropped by the bridge warden.
 *
 * It charges for `delay` seconds, locks onto the player, then dashes once.
 * The player can shoot it or cut it with the blade before it lands.
 */
export class EnergyOrb extends GameObject implements OrbView {
    /** Identity assigned by the host so every client can track the same orb. */
    public id: number
    public age: number
    public readonly delay: number
    public target: { x: number; y: number } | null
    public launched: boolean
    public readonly velocity: Vector2D
    public life: number

    public constructor(x: number, y: number, delay: number) {
        super(x, y, 11, 11)
        this.addTag('orb')
        this.id = 0
        this.age = 0
        this.delay = delay
        this.target = null
        this.launched = false
        this.velocity = new Vector2D()
        this.life = delay + 2.08
    }

    public get vx(): number {
        return this.velocity.x
    }

    public get vy(): number {
        return this.velocity.y
    }

    public get expired(): boolean {
        return this.life <= 0
    }

    /** True once the orb has finished charging. */
    public get charging(): boolean {
        return this.target !== null && !this.launched
    }

    public update(delta: number): void {
        this.age += delta
        this.life -= delta
        if (!this.launched) return
        this.position.x += this.velocity.x * delta
        this.position.y += this.velocity.y * delta
    }
}
