import { SlidingViewer2D } from '../../../lib/game2d/view.js'
import { Vector2D, bound } from '../../../lib/game2d/math.js'
import type { PositionWatcher } from '../../../lib/game2d/motion.js'
import { CAMERA_DAMPING, CAMERA_GLIDE_DAMPING, H } from '../Constants.js'

/**
 * Side scrolling camera built on the library `SlidingViewer2D`.
 *
 * The simulation never thinks in screen pixels: entities live in world
 * coordinates and this view decides which slice of the world is visible. The
 * viewer clamps itself to the level bounds, so the renderer can simply read
 * `x` (the left edge) and translate the canvas once per frame.
 */
export class Camera implements PositionWatcher {
    /** Focus point of the viewer, in world coordinates. */
    public readonly position: Vector2D

    private viewer: SlidingViewer2D
    private viewportWidth: number
    private levelEnd: number
    private targetX: number

    public constructor() {
        this.position = new Vector2D(0, H / 2)
        this.viewportWidth = 0
        this.levelEnd = 0
        this.targetX = 0
        this.viewer = this.build()
    }

    /** Highest legal left edge, driven by the level width. */
    public get max(): number {
        return Math.max(0, this.levelEnd - this.viewportWidth)
    }

    /** Left edge of the visible slice of the world. */
    public get x(): number {
        return this.viewer.position.x - this.viewportWidth / 2
    }

    /** Right edge of the visible slice of the world. */
    public get right(): number {
        return this.x + this.viewportWidth
    }

    /** True when a world point is inside the viewport, expanded by `margin`. */
    public isVisible(worldX: number, margin: number = 0): boolean {
        return worldX >= this.x - margin && worldX <= this.right + margin
    }

    /** Rebuild the viewer for the current viewport and level bounds. */
    private build(): SlidingViewer2D {
        const width = this.viewportWidth || 1
        const half = width / 2
        const viewer = new SlidingViewer2D(this, new Vector2D(width, H))
        // `SlidingViewer2D` clamps the focus centre, not the left edge. Shifting
        // the boundary by half a viewport turns its clamp into `left in [0, max]`.
        viewer.boundary = {
            position: new Vector2D(half, H / 2),
            size: new Vector2D(Math.max(0, this.levelEnd - half), H)
        }
        viewer.fixed = this.position
        return viewer
    }

    /** Clamp a desired left edge into the level. */
    private clampLeft(left: number, width: number = this.viewportWidth): number {
        return bound(left, 0, Math.max(0, this.levelEnd - width))
    }

    /** Recompute the bounds after a level or viewport change. */
    public resize(levelEnd: number, width: number): void {
        const left = this.viewportWidth ? this.clampLeft(this.x) : 0
        this.levelEnd = levelEnd
        this.viewportWidth = width
        this.targetX = this.clampLeft(left)
        this.position.x = this.targetX + width / 2
        this.position.y = H / 2
        this.viewer = this.build()
    }

    /** Place the camera instantly, used when a checkpoint is restored. */
    public snap(targetX: number, lead: number): void {
        this.targetX = this.clampLeft(targetX - lead)
        this.position.x = this.targetX + this.viewportWidth / 2
        this.viewer = this.build()
    }

    /** Ease towards a world point, keeping the subject left of centre. */
    public follow(targetX: number, width: number, delta: number): void {
        this.targetX = this.clampLeft(targetX - Math.round(width * .344), width)
        const desired = this.targetX + this.viewportWidth / 2
        this.position.x += (desired - this.position.x) * Math.min(1, delta * CAMERA_DAMPING)
        this.viewer.fixed = this.position
    }

    /** Ease towards a fixed world point, used by the ending fly-by. */
    public glide(targetX: number, delta: number): void {
        this.targetX = this.clampLeft(targetX)
        const desired = this.targetX + this.viewportWidth / 2
        this.position.x += (desired - this.position.x) * Math.min(1, delta * CAMERA_GLIDE_DAMPING)
        this.viewer.fixed = this.position
    }

    /** Advance the library viewer; call once per frame after moving the focus. */
    public update(): void {
        this.viewer.update()
    }

    /** Screen shake driven by the library animation. */
    public shake(magnitude: number, duration: number, interval: number): void {
        this.viewer.shake(magnitude, duration, interval)
    }
}
