import { Entity } from '../core/Entity.js';
/** A projectile fired by the player or by a robot. */
export class Bullet extends Entity {
    constructor(x, y, velocity, life, hostile, options = {}) {
        super(x, y, 2, 2, 1);
        this.velocity.set(velocity);
        this.life = life;
        this.hostile = hostile;
        this.rocket = options.rocket ?? false;
        this.wave = options.wave ?? false;
        this.weapon = options.weapon ?? '';
        this.power = options.power ?? 1;
        this.contacts = options.contacts ?? null;
        this.towerLane = options.towerLane ?? '';
        this.id = 0;
        this.mirror = false;
    }
    update(delta) {
        this.position.x += this.velocity.x * delta;
        this.position.y += this.velocity.y * delta;
        this.life -= delta;
    }
}
