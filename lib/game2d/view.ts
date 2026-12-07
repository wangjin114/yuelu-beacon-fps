// @ts-nocheck
import { millisWaitF, WaitF } from '../utils/event.js'
import { Frames } from '../utils/frame.js'
import { bound, Vector2D, zero } from './math.js'
import { PositionWatcher } from './motion.js'

class ShakingViewAnimation2D extends Frames<number> {
    private _offset: Vector2D
    private magnitude: number
    private duration: number

    public constructor(magnitude: number, duration: number, interval: number, start: boolean, waitF: WaitF) {
        super(interval, waitF)
        this._offset = new Vector2D()
        this.magnitude = magnitude
        this.duration = duration

        this.controller = index => ({
            value: index,
            last: index * this.defaultDelay >= this.duration
        })

        if (start) this.play()
    }

    protected _onupdate(index: number, value: number): void {
        this.update()
        super._onupdate(index, value)
    }

    private update(): void {
        const a = Math.random() * 2 * Math.PI
        this._offset.x = Math.cos(a) * this.magnitude
        this._offset.y = Math.sin(a) * this.magnitude
    }

    public get offset(): Vector2D {
        return this._offset.clone()
    }
}

export class SlidingViewer2D {
    protected _focus: PositionWatcher
    protected _position: Vector2D
    protected _shaking: ShakingViewAnimation2D
    protected _offset: Vector2D
    protected size: Vector2D
    protected maxL: number
    public waitF: WaitF
    public lerp: (process: number) => number
    public fixed: Vector2D
    public boundary?: { position: Vector2D, size: Vector2D }

    public constructor(focus: PositionWatcher, size: Vector2D, options?: { offset?: Vector2D, waitF?: WaitF, lerp?: (process: number) => number }) {
        this._focus = focus
        this._position = focus.position.clone()
        this._shaking = null
        this._offset = options?.offset?.clone() || new Vector2D()
        this.size = size.clone()
        this.maxL = this.size.mag / 4
        this.waitF = options?.waitF || millisWaitF
        this.lerp = options?.lerp || SlidingViewer2D.defaultLerp
        this.fixed = null
        this.boundary = null
    }

    public get position(): Vector2D {
        if (this._shaking) return this._position.add(this._offset).add(this._shaking.offset)
        return this._position.add(this._offset)
    }

    public set offset(value: Vector2D) {
        this._offset.set(value)
    }

    private move(movement: Vector2D): void {
        const l = movement.mag

        if (!zero(l)) movement = movement.unit()

        if (l >= this.maxL) this._position = this._position.add(movement.mul(this.maxL))
        else this._position = this._position.add(movement.mul(this.lerp(l / this.maxL) * this.maxL))
    }

    private moveTo(position: Vector2D): void {
        this.move(position.sub(this._position))
    }

    public update(): void {
        if (this.fixed) this.moveTo(this.fixed)
        else if (this.boundary?.position && this.boundary?.size) {
            const X = this.boundary.position.x + this.boundary.size.x - this.size.x / 2, Y = this.boundary.position.y + this.boundary.size.y - this.size.y / 2
            this.moveTo(new Vector2D(
                bound(this._focus.position.x, this.boundary.position.x, Math.max(this.boundary.position.x, X)),
                bound(this._focus.position.y, this.boundary.position.y, Math.max(this.boundary.position.y, Y))
            ))
        }
        else this.moveTo(this._focus.position)
    }

    public shake(magnitude: number, duration: number, interval: number, start: boolean = true): ShakingViewAnimation2D {
        if (this._shaking) return
        this._shaking = new ShakingViewAnimation2D(magnitude, duration, interval, start, this.waitF)
        this._shaking.wait().then(() => this._shaking = null)
        return this._shaking
    }

    public focus(object: PositionWatcher, offset?: Vector2D): PositionWatcher {
        const old = this._focus
        if (offset) this.offset = offset
        this._focus = object
        return old
    }

    public static defaultLerp(process: number): number {
        return Math.exp(Math.sqrt(Math.E * Math.PI / 7) * process - 1) - Math.exp(-1)
    }
}