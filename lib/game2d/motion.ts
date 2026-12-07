import { Vector2D } from './math.js'

export interface MotionPath {
    lerp(process: number): Vector2D
}

export interface PositionWatcher {
    position: Vector2D
}

export class MotionControl {
    private path: MotionPath
    private point: Vector2D
    private _total: number
    private _current: number

    public constructor(path: MotionPath) {
        this.path = path
        this._total = 1
        this._current = 0
    }

    private generate(): void {
        this.point = this.path.lerp(this.process)
    }

    public update(): this {
        this._current += 1
        this.generate()
        return this
    }

    public control(object: PositionWatcher): this {
        if (!this.point) this.generate()
        object.position.set(this.point)
        return this
    }

    public get total(): number {
        return this._total
    }

    public set total(value: number) {
        this.point = null
        this._total = Math.round(value)
    }

    public get current(): number {
        return this._current
    }

    public set current(value: number) {
        this.point = null
        this._current = Math.round(value)
    }

    public get process(): number {
        return this._current / this.total
    }

    public set process(value: number) {
        this.point = null
        this._current = Math.round(value * this.total)
    }
}