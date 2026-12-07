import { GameObject } from './GameObject.js';
import { Vector2D } from '../../../lib/game2d/math.js';
/** Anything that can take damage and move around the level. */
export class Entity extends GameObject {
    constructor(x, y, width, height, hp) {
        super(x, y, width, height);
        this.velocity = new Vector2D();
        this.hp = hp;
        this.maxHp = hp;
        this.hit = 0;
    }
    get destroyed() {
        return this.hp <= 0;
    }
    /** Unit vector pointing from this entity to another object. */
    directionTo(other) {
        const offset = other.position.sub(this.position);
        return offset.mag > 0 ? offset.unit() : new Vector2D(1, 0);
    }
    /** Distance measured from the entity centre to a point. */
    distanceToPoint(x, y) {
        return this.position.dist(new Vector2D(x, y));
    }
    /** Apply damage and refresh the hit flash. Returns true when it killed. */
    hurt(amount) {
        if (this.hp <= 0)
            return false;
        this.hp = Math.max(0, this.hp - amount);
        this.hit = .11;
        return this.hp === 0;
    }
    update(_delta) {
        this.hit = Math.max(0, this.hit - _delta);
    }
}
