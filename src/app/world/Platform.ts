import { GameObject } from '../core/GameObject.js'
import type { MotionSpec } from '../Types.js'
import type { Player } from '../entities/Player.js'

/** A solid ledge, optionally oscillating along one axis. */
export class Platform extends GameObject {
    public readonly homeX: number
    public readonly homeY: number
    public readonly motion: MotionSpec | null
    /** Vertical position on the previous frame, used for landing tests. */
    public previousY: number

    public constructor(x: number, y: number, width: number, motion: MotionSpec | null = null) {
        super(x, y, width, 13)
        this.addTag('platform')
        this.homeX = x
        this.homeY = y
        this.previousY = y
        this.motion = motion
    }

    /** True when this platform is driven by a motion spec. */
    public get moving(): boolean {
        return this.motion !== null
    }

    /**
     * Advance the oscillator and carry the rider along with it.
     * The player is nudged by the same delta so standing still works.
     */
    public advance(levelTime: number, rider: Player | null): void {
        this.previousY = this.y
        const motion = this.motion
        if (!motion) return
        const phase = motion.phase ?? 0
        const offset = Math.sin(levelTime * motion.speed + phase) * motion.range
        const previousX = this.x
        this.x = this.homeX + (motion.axis === 'x' ? offset : 0)
        this.y = this.homeY + (motion.axis === 'y' ? offset : 0)
        if (rider && rider.ride === this) {
            rider.x += this.x - previousX
            rider.y += this.y - this.previousY
        }
    }

    public update(_delta: number): void {
        // Platforms are advanced by the level so the clock stays in one place.
    }
}
