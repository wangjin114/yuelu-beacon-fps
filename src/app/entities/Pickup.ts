import { GameObject } from '../core/GameObject.js'
import type { PickupKind } from '../Types.js'

/** A floating ammo, shield or equipment drop. */
export class Pickup extends GameObject {
    public readonly kind: PickupKind
    public readonly amount: number
    /** Stable identity so collected gear stays collected across retries. */
    public readonly id: number

    public constructor(x: number, y: number, kind: PickupKind, amount: number = 0, id: number = -1) {
        super(x, y, 22, 20)
        this.kind = kind
        this.amount = amount
        this.id = id
    }

    /** True for the rare chips that grant a temporary ability. */
    public get isGear(): boolean {
        return this.kind === 'weapon' || this.kind === 'guard' || this.kind === 'slow'
    }

    public update(_delta: number): void {
        // Drops are static; the renderer adds the bobbing offset.
    }
}
