import { GameObject } from '../core/GameObject.js';
/** A solid ledge, optionally oscillating along one axis. */
export class Platform extends GameObject {
    constructor(x, y, width, motion = null) {
        super(x, y, width, 13);
        this.homeX = x;
        this.homeY = y;
        this.previousY = y;
        this.motion = motion;
    }
    /** True when this platform is driven by a motion spec. */
    get moving() {
        return this.motion !== null;
    }
    /**
     * Advance the oscillator and carry the rider along with it.
     * The player is nudged by the same delta so standing still works.
     */
    advance(levelTime, rider) {
        this.previousY = this.y;
        const motion = this.motion;
        if (!motion)
            return;
        const phase = motion.phase ?? 0;
        const offset = Math.sin(levelTime * motion.speed + phase) * motion.range;
        const previousX = this.x;
        this.x = this.homeX + (motion.axis === 'x' ? offset : 0);
        this.y = this.homeY + (motion.axis === 'y' ? offset : 0);
        if (rider && rider.ride === this) {
            rider.x += this.x - previousX;
            rider.y += this.y - this.previousY;
        }
    }
    update(_delta) {
        // Platforms are advanced by the level so the clock stays in one place.
    }
}
