import { GameObject } from '../core/GameObject.js'
import { Vector2D } from '../../../lib/game2d/math.js'
import type { BlastShape } from '../Types.js'

/** Short lived visual effects: hit sparks and rocket explosions. */
export class Spark extends GameObject {
    public readonly velocity: Vector2D
    public readonly color: string
    public life: number

    public constructor(x: number, y: number, velocity: Vector2D, life: number, color: string) {
        super(x, y, 3, 3)
        this.velocity = velocity
        this.life = life
        this.color = color
    }

    public get expired(): boolean {
        return this.life <= 0
    }

    public update(delta: number): void {
        this.position.x += this.velocity.x * delta
        this.position.y += this.velocity.y * delta
        this.velocity.y += 380 * delta
        this.life -= delta
    }
}

/** Expanding rocket blast, also used as a damage radius query. */
export class Blast extends GameObject implements BlastShape {
    public readonly radius: number
    public life: number

    public constructor(x: number, y: number, radius: number, life: number) {
        super(x, y, radius, radius)
        this.addTag('blast')
        this.radius = radius
        this.life = life
    }

    public get expired(): boolean {
        return this.life <= 0
    }

    public update(delta: number): void {
        this.life -= delta
    }
}
