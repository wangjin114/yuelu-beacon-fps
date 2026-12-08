import { Vector2D } from '../../../lib/game2d/math.js'
import type { Bullet } from '../entities/Bullet.js'
import type { Pickup } from '../entities/Pickup.js'
import type { CollisionTag, PickupSlot } from '../Types.js'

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
    /**
     * Collision tags read by `CollisionManager`. Objects may carry several
     * tags; tag pairs enabled at boot decide which overlaps are resolved.
     */
    public readonly tags: Set<CollisionTag>

    public constructor(x: number = 0, y: number = 0, width: number = 0, height: number = 0) {
        this.position = new Vector2D(x, y)
        this.size = new Vector2D(width, height)
        this.alive = true
        this.tags = new Set<CollisionTag>()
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

    /** True when this object carries the tag. */
    public hasTag(tag: CollisionTag): boolean {
        return this.tags.has(tag)
    }

    /** Attach a collision tag. */
    public addTag(tag: CollisionTag): this {
        this.tags.add(tag)
        return this
    }

    /** Detach a collision tag. */
    public removeTag(tag: CollisionTag): this {
        this.tags.delete(tag)
        return this
    }

    /** Attach or detach a tag in one call. */
    public setTag(tag: CollisionTag, active: boolean): this {
        if (active) this.tags.add(tag)
        else this.tags.delete(tag)
        return this
    }

    /**
     * Projectile collision callback. `CollisionManager` calls this after it has
     * detected the overlap; return true when the projectile was consumed.
     */
    public onShotHit(_shot: Bullet, _hullOnly: boolean = false): boolean {
        return false
    }

    /** Body collision callback, used for contact damage and orb impacts. */
    public onBodyContact(_other: GameObject): void {
        // Static objects ignore bodies by default.
    }

    /** Explosion callback, called once when a blast covers this object. */
    public onBlast(_x: number, _y: number, _radius: number): void {
        // Only damageable objects react to blasts.
    }

    /**
     * Pickup collision callback, called on the collector. Return true when the
     * item was consumed and should leave the world.
     */
    public onCollect(_pickup: Pickup, _slot: PickupSlot): boolean {
        return false
    }

    /** Advance the object by one frame. */
    public abstract update(delta: number): void
}
