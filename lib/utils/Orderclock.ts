// @ts-nocheck
import { capSets } from './basic.js'

class OrderclockWaiter {
    private clock: Orderclock
    private active: number
    private finishF: () => any
    private waiter: Promise<boolean>
    private stopped: boolean
    private _start: number

    public constructor(active: number, clock: Orderclock) {
        this.clock = clock
        this._start = clock.current
        this.active = this._start + active
        this.waiter = new Promise(resolve => this.finishF = () => {
            resolve(this.stopped)
            this.finishF = null
        })
        this.stopped = false
    }

    public get rest(): number {
        return this.active - this.clock.current
    }

    public get start(): number {
        return this._start
    }

    public async wait(): Promise<boolean> {
        return await this.waiter
    }

    public finish(): void {
        if (this.finishF) this.finishF()
    }

    public stop(): void {
        this.stopped = true
    }
}

class OrderclockUpdateError extends Error { }

export class Orderclock {
    private _current: number
    private tagmap: Map<string, Set<OrderclockWaiter>>
    private waiters: Map<number, OrderclockWaiter[]>
    public onupdate: (delta: number) => any

    public constructor() {
        this._current = 0
        this.tagmap = new Map()
        this.waiters = new Map()
    }

    public update(delta: number): void {
        if (delta < 0) throw new OrderclockUpdateError(delta.toString())
        this._current += delta
        if (this.onupdate) this.onupdate(delta)
        const removed: number[] = []
        for (const [time, list] of this.waiters) {
            if (this._current >= time) for (const waiter of list) {
                waiter.finish()
                for (const [_, set] of this.tagmap) set.delete(waiter)
                removed.push(time)
            }
        }
        for (const time of removed) this.waiters.delete(time)
    }

    public get current(): number {
        return this._current
    }

    private find(tags: string[]): OrderclockWaiter[] {
        return Array.from(
            capSets<OrderclockWaiter>(...(tags || []).map(tag => this.tagmap.get(tag) || new Set<OrderclockWaiter>()))
        )
    }

    public create(time: number, tags?: string[]): OrderclockWaiter {
        const waiter = new OrderclockWaiter(time, this)
        time += this._current
        this.waiters.get(time)?.push(waiter) || this.waiters.set(time, [waiter])
        if (tags) for (const tag of tags) {
            this.tagmap.get(tag)?.add(waiter) || this.tagmap.set(tag, new Set([waiter]))
        }
        return waiter
    }

    public finish(tags?: string[]): void {
        if (!tags) for (const [_, list] of this.waiters) for (const waiter of list) waiter.finish()
        else for (const waiter of this.find(tags)) waiter.finish()
    }

    public clear(tags?: string[]): void {
        if (!tags) for (const [_, list] of this.waiters) for (const waiter of list) waiter.stop()
        else for (const waiter of this.find(tags)) waiter.stop()
    }

    public createTimer(defaultTime: number): OrderclockTimer {
        return new OrderclockTimer(defaultTime, this)
    }

    public bindTimer(time: number): MethodDecorator {
        return OrderclockTimer.bind(time, this)
    }

    public static readonly system = (() => {
        const clock = new Orderclock()
        let last = 0
        const tick = () => {
            clock.update(performance.now() - last)
            last = performance.now()
            requestAnimationFrame(tick)
        }
        tick()
        return clock
    })()
}

export class OrderclockTimer {
    private waiter: OrderclockWaiter
    public default: number
    private clock: Orderclock

    public constructor(defaultTime: number, clock: Orderclock) {
        this.default = defaultTime
        this.clock = clock
    }

    public async set(tags?: string[]): Promise<boolean>
    public async set(time: number, tags?: string[]): Promise<boolean>

    public async set(p1?: number | string[], tags?: string[]): Promise<boolean> {
        if (!this.ready) return await this.waiter.wait()
        if (typeof p1 === 'number') this.waiter = this.clock.create(p1, ['@timer', ...(tags || [])])
        else if (p1 instanceof Array) this.waiter = this.clock.create(this.default, ['@timer', ...p1])
        else this.waiter = this.clock.create(this.default, ['@timer'])
        const stopped = await this.waiter.wait()
        this.waiter = null
        return stopped
    }

    public get ready(): boolean {
        return (this.waiter?.rest ?? -1) <= 0
    }

    public get start(): number {
        return this.waiter?.start || -1
    }

    public static bind(time: number, clock: Orderclock): MethodDecorator {
        const timer = new OrderclockTimer(time, clock)
        return function (_target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor): PropertyDescriptor {
            const fn = descriptor.value as Function
            descriptor.value = function (...args: any[]) {
                if (timer.ready) {
                    fn.apply(this, args)
                    timer.set()
                }
            }
            return descriptor
        }
    }

    public async wait(): Promise<boolean> {
        return await this.waiter?.wait()
    }
}