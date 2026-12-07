import { GameObject } from '../core/GameObject.js';
import { Vector2D } from '../../../lib/game2d/math.js';
/**
 * A hovering orb dropped by the bridge warden.
 *
 * It charges for `delay` seconds, locks onto the player, then dashes once.
 * The player can shoot it or cut it with the blade before it lands.
 */
export class EnergyOrb extends GameObject {
    constructor(x, y, delay) {
        super(x, y, 11, 11);
        this.id = 0;
        this.age = 0;
        this.delay = delay;
        this.target = null;
        this.launched = false;
        this.velocity = new Vector2D();
        this.life = delay + 2.08;
    }
    get vx() {
        return this.velocity.x;
    }
    get vy() {
        return this.velocity.y;
    }
    get expired() {
        return this.life <= 0;
    }
    /** True once the orb has finished charging. */
    get charging() {
        return this.target !== null && !this.launched;
    }
    update(delta) {
        this.age += delta;
        this.life -= delta;
        if (!this.launched)
            return;
        this.position.x += this.velocity.x * delta;
        this.position.y += this.velocity.y * delta;
    }
}
