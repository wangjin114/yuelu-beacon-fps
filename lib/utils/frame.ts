// @ts-nocheck
import { EventLock, millisWaitF, WaitF } from '../utils/event.js'
import { Orderclock, OrderclockTimer } from '../utils/Orderclock.js'

export class FrameCounter extends Orderclock {
    private _waitF: WaitF

    public constructor() {
        super()
        this._waitF = delay => {
            const lock = new EventLock()
            this.create(delay).wait().then(() => lock.release())
            return lock
        }
    }

    public get waitF(): WaitF {
        return this._waitF
    }

    public count(): void {
        this.update(1)
    }

    public createTimer(time: number): OrderclockTimer {
        return new OrderclockTimer(time, this)
    }

    public bindTimer(time: number) {
        return OrderclockTimer.bind(time, this)
    }
}

export interface Keyframe<T> {
    value: T
    last: boolean
    delay?: number
}

export interface DelayDescriptor {
    default: number
    specific?: (index: number) => number
}

export type KeyframeController<T> = (index: number) => Keyframe<T> | Promise<Keyframe<T>>

export class Frames<T> {
    public loop: boolean
    public index: number
    public defaultDelay: number
    public onupdate: (index: number, value: T) => any
    protected controller: KeyframeController<T>
    protected _paused: boolean
    protected _end: boolean
    protected waitF: WaitF
    protected keyframe: Keyframe<T>
    private _lock: EventLock
    private waiter: EventLock

    protected constructor(defaultDelay: number, waitF: WaitF = millisWaitF) {
        this.loop = false
        this.controller = null
        this.index = 0
        this.defaultDelay = defaultDelay
        this.onupdate = null
        this._paused = true
        this._lock = null
        this._end = false
        this.waitF = waitF
        this.keyframe = { value: null, last: false }
        this.waiter = null
    }

    public reset(): void {
        this.index = 0
        this.keyframe.last = false
    }

    protected _onupdate(index: number, value: T): void {
        if (this.onupdate) this.onupdate(index, value)
    }

    public async play(): Promise<void> {
        if (this.paused) {
            this._paused = false
            this._lock = new EventLock()
            this._end = false
            this._lock.wait().then(() => {
                this.waiter?.release()
                this.waiter = null
            })
            while (true) {
                if (this.keyframe.last) {
                    if (!this.loop || this._paused) break
                    this.reset()
                }
                await this.waiter?.wait()
                if (!this.controller) break
                this.keyframe = await this.controller(this.index)
                this._onupdate(this.index, this.keyframe.value)
                if (this._paused && !this._end) break
                this.waiter = this.waitF(this.keyframe?.delay || this.defaultDelay)
                if (this._paused && !this._end) break
                this.index++
            }
            if (this._paused ? this._end : true) this.reset()
            this._lock.release()
            this._lock = null
            this._paused = true
        }
        await this.wait()
    }

    public async pause(end: boolean = false): Promise<void> {
        this._lock?.release()
        this._end = end
        this._paused = true
        await this.wait()
    }

    public async replay(): Promise<void> {
        await this.pause()
        this.reset()
        await this.play()
    }

    public async wait(): Promise<void> {
        await this._lock?.wait()
    }

    public get value(): T {
        return this.keyframe.value
    }

    public get paused(): boolean {
        return this._paused && !this._lock
    }

    public static of<T>(frames: T[], delay: number | DelayDescriptor, waitF?: WaitF): Frames<T>
    public static of<T>(frames: KeyframeController<T>, defaultDelay: number, waitF?: WaitF): Frames<T>

    public static of<T>(frames: T[] | KeyframeController<T>, delay: number | DelayDescriptor, waitF: WaitF = millisWaitF): Frames<T> {
        if (typeof delay === 'number') delay = { default: delay }
        const object = new Frames<T>(delay.default, waitF)
        if (frames instanceof Array) object.controller = index => ({
            value: frames[index],
            last: index >= frames.length - 1,
            delay: delay.specific?.(index)
        })
        else object.controller = frames
        return object
    }

    public static range(start: number, end: number, delay: number | DelayDescriptor, step: number = 1, waitF: WaitF = millisWaitF): Frames<number> {
        if (typeof delay === 'number') delay = { default: delay }
        return this.of(index => {
            const value = start + index * step
            return { value, last: Math.sign(value - end) * Math.sign(step) >= 0, delay: delay.specific?.(index) }
        }, delay.default, waitF)
    }
}