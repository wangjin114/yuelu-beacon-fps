import { GameObject } from '../core/GameObject.js'
import {
    GEAR_PICKUP_HEIGHT, GEAR_PICKUP_WIDTH, ROCKET_PICKUP_HEIGHT, ROCKET_PICKUP_WIDTH,
    SUPPLY_PICKUP_HEIGHT, SUPPLY_PICKUP_WIDTH
} from '../Constants.js'
import type { PickupKind, PickupSlot } from '../Types.js'

/** A floating ammo, shield or equipment drop. */
export class Pickup extends GameObject {
    public readonly kind: PickupKind
    public readonly amount: number
    /** Stable identity so collected gear stays collected across retries. */
    public readonly id: number

    public constructor(x: number, y: number, kind: PickupKind, amount: number = 0, id: number = -1) {
        super(x, y, 22, 20)
        this.addTag('pickup')
        this.kind = kind
        this.amount = amount
        this.id = id
    }

    /** True for the rare chips that grant a temporary ability. */
    public get isGear(): boolean {
        return this.kind === 'weapon' || this.kind === 'guard' || this.kind === 'slow'
    }

    /** World list this drop belongs to, read from its collision tags. */
    public get slot(): PickupSlot {
        if (this.hasTag('launcher')) return 'rocket'
        if (this.hasTag('gear')) return 'gear'
        return 'supply'
    }

    /** True when a collector overlaps this drop's pickup box. */
    public touches(collector: GameObject): boolean {
        const slot = this.slot
        const width = slot === 'gear' ? GEAR_PICKUP_WIDTH
            : slot === 'rocket' ? ROCKET_PICKUP_WIDTH : SUPPLY_PICKUP_WIDTH
        const height = slot === 'gear' ? GEAR_PICKUP_HEIGHT
            : slot === 'rocket' ? ROCKET_PICKUP_HEIGHT : SUPPLY_PICKUP_HEIGHT
        const bodyY = slot === 'supply' ? 22 : 23
        return Math.abs(collector.x - this.x) <= width
            && Math.abs(collector.y - bodyY - this.y) <= height
    }

    public update(_delta: number): void {
        // Drops are static; the renderer adds the bobbing offset.
    }
}
