import { GameObject } from './GameObject.js'
import { Vector2D } from '../../../lib/game2d/math.js'

/** Anything that can take damage and move around the level. */
export abstract class Entity extends GameObject {
    /** Velocity in world pixels per second. */
    public readonly velocity: Vector2D
    public hp: number
    public maxHp: number
    /** Seconds of hit flash left, used by the renderer. */
    public hit: number

    public constructor(x: number, y: number, width: number, height: number, hp: number) {
        super(x, y, width, height)
        this.velocity = new Vector2D()
        this.hp = hp
        this.maxHp = hp
        this.hit = 0
    }

    public get destroyed(): boolean {
        return this.hp <= 0
    }

    /** Unit vector pointing from this entity to another object. */
    public directionTo(other: GameObject): Vector2D {
        const offset = other.position.sub(this.position)
        return offset.mag > 0 ? offset.unit() : new Vector2D(1, 0)
    }

    /** Distance measured from the entity centre to a point. */
    public distanceToPoint(x: number, y: number): number {
        return this.position.dist(new Vector2D(x, y))
    }

    /** Apply damage and refresh the hit flash. Returns true when it killed. */
    public hurt(amount: number): boolean {
        if (this.hp <= 0) return false
        this.hp = Math.max(0, this.hp - amount)
        this.hit = .11
        return this.hp === 0
    }

    public update(_delta: number): void {
        this.hit = Math.max(0, this.hit - _delta)
    }
}
