import { GameObject } from '../core/GameObject.js';
/** Short lived visual effects: hit sparks and rocket explosions. */
export class Spark extends GameObject {
    constructor(x, y, velocity, life, color) {
        super(x, y, 3, 3);
        this.velocity = velocity;
        this.life = life;
        this.color = color;
    }
    get expired() {
        return this.life <= 0;
    }
    update(delta) {
        this.position.x += this.velocity.x * delta;
        this.position.y += this.velocity.y * delta;
        this.velocity.y += 380 * delta;
        this.life -= delta;
    }
}
/** Expanding rocket blast, also used as a damage radius query. */
export class Blast extends GameObject {
    constructor(x, y, radius, life) {
        super(x, y, radius, radius);
        this.radius = radius;
        this.life = life;
    }
    get expired() {
        return this.life <= 0;
    }
    update(delta) {
        this.life -= delta;
    }
}
