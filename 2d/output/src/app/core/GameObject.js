import { Vector2D } from '../../../lib/game2d/math.js';
/**
 * Root of the game object hierarchy.
 *
 * Positions and sizes are library `Vector2D` instances so distance, direction
 * and interpolation math can reuse `lib/game2d/math.ts` instead of hand rolled
 * arithmetic.  `x` / `y` are accessors over `position` for drawing code.
 */
export class GameObject {
    constructor(x = 0, y = 0, width = 0, height = 0) {
        this.position = new Vector2D(x, y);
        this.size = new Vector2D(width, height);
        this.alive = true;
    }
    get x() {
        return this.position.x;
    }
    set x(value) {
        this.position.x = value;
    }
    get y() {
        return this.position.y;
    }
    set y(value) {
        this.position.y = value;
    }
    get w() {
        return this.size.x;
    }
    get h() {
        return this.size.y;
    }
    /** Straight line distance to another object, in world pixels. */
    distanceTo(other) {
        return this.position.dist(other.position);
    }
    /** Axis aligned overlap test against another object's box. */
    overlaps(other) {
        return Math.abs(this.x - other.x) < (this.w + other.w) / 2
            && Math.abs(this.y - other.y) < (this.h + other.h) / 2;
    }
}
