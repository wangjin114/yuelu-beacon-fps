import { GameObject } from '../core/GameObject.js';
/** A floating ammo, shield or equipment drop. */
export class Pickup extends GameObject {
    constructor(x, y, kind, amount = 0, id = -1) {
        super(x, y, 22, 20);
        this.kind = kind;
        this.amount = amount;
        this.id = id;
    }
    /** True for the rare chips that grant a temporary ability. */
    get isGear() {
        return this.kind === 'weapon' || this.kind === 'guard' || this.kind === 'slow';
    }
    update(_delta) {
        // Drops are static; the renderer adds the bobbing offset.
    }
}
