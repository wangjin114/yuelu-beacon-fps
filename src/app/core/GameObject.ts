import { Vector2D } from '../../../lib/game2d/math.js'

/**
 * Root of the game object hierarchy.
 *
 * Positions and sizes are library `Vector2D` instances so distance, direction
 * and interpolation math can reuse `lib/game2d/math.ts` instead of hand rolled
 * arithmetic.  `x` / `y` are accessors over `position` for drawing code.
 */
export abstract class GameObject {
    public readonly position: Vector2D
    public readonly size: Vector2D
    public alive: boolean

    public constructor(x: number = 0, y: number = 0, width: number = 0, height: number = 0) {
        this.position = new Vector2D(x, y)
        this.size = new Vector2D(width, height)
        this.alive = true
    }

    public get x(): number {
        return this.position.x
    }

    public set x(value: number) {
        this.position.x = value
    }

    public get y(): number {
        return this.position.y
    }

    public set y(value: number) {
        this.position.y = value
    }

    public get w(): number {
        return this.size.x
    }

    public get h(): number {
        return this.size.y
    }

    /** Straight line distance to another object, in world pixels. */
    public distanceTo(other: GameObject): number {
        return this.position.dist(other.position)
    }

    /** Axis aligned overlap test against another object's box. */
    public overlaps(other: GameObject): boolean {
        return Math.abs(this.x - other.x) < (this.w + other.w) / 2
            && Math.abs(this.y - other.y) < (this.h + other.h) / 2
    }

    /** Advance the object by one frame. */
    public abstract update(delta: number): void
}
