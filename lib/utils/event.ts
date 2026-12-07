// @ts-nocheck
import { Orderclock } from './Orderclock.js'

export const version = '3.7'

export type EventHandler = (...args: any[]) => any

export type EventRegexHandler = (event: string, ...args: any[]) => any

export type EventForwardRouter = (...args: any[]) => object | object[]

export interface EventEmitter {
    emit(event: string, ...args: any[]): any
}

export enum EventMode {
    immediate, deferred
}

const _defer = ('setImmediate' in globalThis ? globalThis.setImmediate : setTimeout) as Function

export function defer(func: () => any): Promise<any> {
    return new Promise(resolve => _defer(() => resolve(func())))
}

export class EventLock {
    private promise: Promise<void>
    private rejected: boolean
    private resolve: () => void
    private reject: (reason?: any) => void

    public constructor() {
        this.rejected = false
        this.promise = new Promise((resolve, reject) => {
            this.resolve = resolve
            this.reject = reject
        })
    }

    public release(): boolean {
        if (!this.resolve) return !this.rejected
        this.resolve && this.resolve()
        this.resolve = null
        this.reject = null
        return true
    }

    public wait(): Promise<void> {
        return this.promise
    }

    public throw(reason?: any): boolean {
        if (!this.reject) return false
        this.reject(reason)
        this.rejected = true
        return true
    }

    public catch(onrejected: (reason?: any) => any): void {
        this.promise.catch(onrejected)
    }

    public get released(): boolean {
        return !this.resolve
    }
}

export class EventPass {
    private waiters: (() => void)[]
    private locked: boolean

    public constructor() {
        this.waiters = []
        this.locked = false
    }

    public lock(): void {
        this.locked = true
    }

    public unlock(): void {
        this.locked = false
        for (const resolve of this.waiters) resolve()
        this.waiters = []
    }

    public async request(): Promise<void> {
        if (!this.locked) return
        await new Promise<void>(resolve => this.waiters.push(resolve))
    }

    public permit(): void {
        if (this.waiters.length) this.waiters.pop().call(null)
    }

    public release(): void {
        for (const resolve of this.waiters) resolve()
        this.waiters = []
    }
}

export class BindCallEventListenerError extends Error {
    public constructor(key: string | number | symbol) {
        super(`The key '${key.toString()}' refers to a non-method member`)
    }
}

export interface StackTraceEntry {
    name: string
    ref: string
}

export class CallEventListener<T extends object> {
    private target: T
    private key: keyof T
    private proto: Function
    public oncall: (thisArg: any, args: any[]) => any
    public oncalled: (thisArg: any, args: any[], result: any) => any

    public constructor(target: T, key: keyof T) {
        this.target = target
        this.key = key
        if (!(target[key] instanceof Function)) throw new BindCallEventListenerError(key)
        this.proto = target[key]
        const self = this
        Reflect.set(target, key, function (...args: any[]) {
            if (self.oncall) self.oncall(this, args)
            const result = self.proto.apply(this, args)
            if (self.oncalled) self.oncalled(this, args, result)
            return result
        })
    }

    public close(): void {
        if (!this.proto) return
        Reflect.deleteProperty(this.target, this.key)
    }

    public static trace(): StackTraceEntry[] {
        const stack = new Error().stack.split('\n')
        stack.shift()
        stack.shift()
        return stack.map(s => {
            s = s.replace('at', '').trim()
            if (s.includes('(')) {
                const [name, ref] = s.split('(')
                return { name: name.trim(), ref: ref.replace(')', '') }
            }
            else return { name: '<script>', ref: s }
        })
    }
}

export class EventPreventor<Event extends string = never> {
    private _locks: Map<string | RegExp, Set<EventLock>>
    private _lockref: Map<EventLock, number>
    private _regs: Map<string, RegExp>

    public constructor(preventor?: EventPreventor<Event>) {
        this._locks = preventor?._locks || new Map()
        this._lockref = preventor?._lockref || new Map()
        this._regs = preventor?._regs || new Map()
    }

    /** prevent an event */
    public prevent(event: Event): EventLock
    /** prevent an event */
    public prevent(event: string | RegExp): EventLock
    /** prevent events */
    public prevent(events: Event[]): EventLock
    /** prevent events */
    public prevent(events: (string | RegExp)[]): EventLock

    public prevent(events: string | RegExp | (string | RegExp)[]): EventLock {
        if (!(events instanceof Array)) events = [events]
        const lock = new EventLock()
        this._lockref.set(lock, events.length)
        events = events.map(event => {
            if (event instanceof RegExp) {
                const source = event.source
                if (this._regs.has(source)) event = this._regs.get(source)
                else this._regs.set(source, event)
            }
            return event
        })
        for (let event of events) {
            if (!this._locks.has(event)) this._locks.set(event, new Set())
            this._locks.get(event).add(lock)
        }
        lock.wait().then(() => {
            for (const event of events) {
                const set = this._locks.get(event)
                if (set) {
                    set.delete(lock)
                    if (!set.size) this._locks.delete(event)
                }
                this._lockref.delete(lock)
                if (event instanceof RegExp && !this._locks.has(event)) this._regs.delete(event.source)
            }
        })
        return lock
    }

    /** remove the preventor */
    public remove(event: Event): void
    /** remove the preventor */
    public remove(event: string | RegExp): void
    /** remove the preventors */
    public remove(events: Event[]): void
    /** remove the preventors */
    public remove(events: (string | RegExp)[]): void

    public remove(events: string | RegExp | (string | RegExp)[]): void {
        if (!(events instanceof Array)) events = [events]
        for (const event of events) {
            const set = this._locks.get(event)
            if (set) for (const lock of set) {
                const ref = this._lockref.get(lock)
                if (ref > 1) this._lockref.set(lock, ref - 1)
                else {
                    lock.release()
                    this._lockref.delete(lock)
                }
            }
            this._locks.delete(event)
            if (event instanceof RegExp) this._regs.delete(event.source)
        }
    }

    public check(event: Event): boolean
    public check(event: string): boolean

    /** check if the event is prevented */
    public check(event: string): boolean {
        if (this._locks.get(event)?.size) return false
        for (const [, reg] of this._regs) {
            if (reg.test(event)) return false
        }
        return true
    }
}

export class EventPushError extends Error {
    public constructor(event: string) {
        super(`The event '${event}' has been pushed`)
    }
}

export class EventPullError extends Error {
    public constructor(event: string) {
        super(`The event '${event}' has been prevented`)
    }
}

export class EventTimeoutError extends Error {
    public constructor(event: string, timeout: number) {
        super(`The event '${event}' has timed out for the limit ${timeout}u`)
    }
}

export type IEventParameters<T> = {
    [K in Extract<keyof T, string>]: T[K] extends any[] ? T[K] : never
}

export interface EventForwarderEventMap {
    unhandled: [event: string, args: any[]]
}

export type EventNamespace<T, Namespace extends string> = {
    [Event in keyof T as Event extends string ? `${Namespace}${Event}` : never]: T[Event]
}

export interface IEventAccessNode<EventMap extends object = {}> {
    /** bind a handler */
    on<Event extends keyof IEventParameters<EventMap>>(
        event: Event,
        handler: (...args: IEventParameters<EventMap>[Event]) => any
    ): this
    /** bind a handler */
    on(event: string, handler: EventHandler): this
    /** bind a handler that is called only once */
    once<Event extends keyof IEventParameters<EventMap>>(
        event: Event,
        handler: (...args: IEventParameters<EventMap>[Event]) => any
    ): this
    /** bind a handler that is called only once */
    once(event: string, handler: EventHandler): this
    /** remove a handler */
    off(event: string, handler: EventHandler): this
    /** remove handlers */
    off(event: string, handlers: EventHandler[]): this
    /** bind all handlers of an event */
    off(event: string): this
    /** emit an event */
    emit<Event extends keyof IEventParameters<EventMap>>(
        event: Event,
        ...args: IEventParameters<EventMap>[Event]
    ): boolean
    /** emit an event */
    emit(event: string, ...args: any[]): boolean
}

export class EventAccessNodeDecorator<
    EventMap extends object = {}
> extends EventPreventor<keyof IEventParameters<EventMap>> {
    protected _target: IEventAccessNode<EventMap>

    public constructor(target: IEventAccessNode<EventMap>, preventor?: EventPreventor<keyof IEventParameters<EventMap>>) {
        super(preventor)
        this._target = target
    }

    public static readonly dispatcher = Symbol()

    /** dispatch an event when called */
    public dispatch<Event extends keyof IEventParameters<EventMap>>(
        event: Event,
        options?: {
            mode?: EventMode
            return?: boolean
            async?: boolean
        }
    ): MethodDecorator
    /** dispatch an event when called */
    public dispatch(event: string, options?: { mode?: EventMode, return?: boolean, async?: boolean }): MethodDecorator

    public dispatch(event: string, options?: { mode?: EventMode, return?: boolean, async?: boolean }): MethodDecorator {
        const proxy = this._target
        return function (target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor): PropertyDescriptor {
            const getid = target[EventAccessNodeDecorator.dispatcher] instanceof Function ? target[EventAccessNodeDecorator.dispatcher] as Function : null
            const fn = descriptor.value as Function
            if (!options) options = {}
            if (typeof options.mode !== 'number') options.mode = EventMode.deferred
            if (typeof options.return !== 'boolean') options.return = false
            if (typeof options.async !== 'boolean') options.async = false

            descriptor.value = options.mode === EventMode.deferred ? function (...args: any[]) {
                // deferred, return, async?
                const r = fn.apply(this, args)
                defer(() => {
                    if (options.async && r instanceof Promise) r.then(r => proxy.emit(event, getid?.apply(this), args, r))
                    else proxy.emit(event, getid?.apply(this), args, r)
                })
                return r
            } : (options.return ? function (...args: any[]) {
                // immediate, return, async?
                const r = fn.apply(this, args)
                if (options.async && r instanceof Promise) r.then(r => proxy.emit(event, getid?.apply(this), args, r))
                else proxy.emit(event, getid?.apply(this), args, r)
                return r
            } : function (...args: any[]) {
                // immediate, no return, no async
                proxy.emit(event, getid?.apply(this), args)
                return fn.apply(this, args)
            })
            return descriptor
        }
    }

    /** indicate a listener on an event */
    public listen<Event extends keyof IEventParameters<EventMap>>(
        event: Event,
        options?: {
            mode?: EventMode,
            router?: EventForwardRouter,
            once?: boolean
        }
    ): MethodDecorator
    /** indicate a listener on an event */
    public listen(event: string, options?: { mode?: EventMode, router?: EventForwardRouter, once?: boolean }): MethodDecorator

    public listen(
        event: string,
        options?: {
            mode?: EventMode,
            router?: EventForwardRouter,
            once?: boolean
        }
    ): MethodDecorator {
        if (!options) options = {}
        if (typeof options.mode !== 'number') options.mode = EventMode.immediate
        const proxy = this._target
        return function (target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor): void {
            const fn = descriptor.value as Function
            const handler = options?.router ? (...args: any[]) => {
                const r = options.router(...args)
                if (r) {
                    if (r instanceof Array) for (const o of r) fn.apply(o, args)
                    else fn.apply(r, args)
                }
            } : fn.bind(target)
            const func = options.mode === EventMode.deferred ? ((...args: any[]) => defer(() => handler(...args))) : handler
            if (options?.once) proxy.once(event, func)
            else proxy.on(event, func)
        }
    }
}

export class EventForwarder<
    EventMap extends EventForwarderEventMap = EventForwarderEventMap
> extends EventAccessNodeDecorator<EventMap> implements IEventAccessNode<EventMap> {
    private _events: Map<string | RegExp, Set<EventHandler>>
    private _once: Map<string | RegExp, Set<EventHandler>>
    private _evregs: Map<string, RegExp>

    public constructor(preventor?: EventPreventor<keyof IEventParameters<EventMap>>) {
        super(null, preventor)
        this._target = this
        this._events = new Map()
        this._once = new Map()
        this._evregs = new Map()
    }

    /** bind a handler */
    public on<Event extends keyof IEventParameters<EventMap>>(
        event: Event,
        handler: (...args: IEventParameters<EventMap>[Event]) => any,
        mode?: EventMode
    ): this
    /** bind a handler */
    public on(event: string, handler: EventHandler, mode?: EventMode): this
    /** bind a handler */
    public on(event: RegExp, handler: EventRegexHandler, mode?: EventMode): this

    public on(event: string | RegExp, handler: EventHandler, mode: EventMode = EventMode.immediate): this {
        if (!handler) return this
        let func = handler
        if (mode === EventMode.deferred) func = (...args: any[]) => defer(() => handler(...args))
        if (event instanceof RegExp) {
            func = (event: string, ...args: any[]) => handler(event, ...args)
            const source = event.source
            if (this._evregs.has(source)) event = this._evregs.get(source)
            else this._evregs.set(source, event)
        }
        if (!this._events.has(event)) this._events.set(event, new Set())
        this._events.get(event).add(func)
        return this
    }

    /** bind a handler that is called only once */
    public once<Event extends keyof IEventParameters<EventMap>>(
        event: Event,
        handler: (...args: IEventParameters<EventMap>[Event]) => any,
        mode?: EventMode
    ): this
    /** bind a handler that is called only once */
    public once(event: string, handler: EventHandler, mode?: EventMode): this
    /** bind a handler that is called only once */
    public once(event: RegExp, handler: EventRegexHandler, mode?: EventMode): this

    public once(event: string | RegExp, handler: EventHandler, mode: EventMode = EventMode.immediate): this {
        if (!handler) return this
        let func = handler
        if (mode === EventMode.deferred) func = (...args: any[]) => defer(() => handler(...args))
        if (event instanceof RegExp) {
            func = (event: string, ...args: any[]) => handler(event, ...args)
            const source = event.source
            if (this._evregs.has(source)) event = this._evregs.get(source)
            else this._evregs.set(source, event)
        }
        if (!this._once.has(event)) this._once.set(event, new Set())
        this._once.get(event).add(func)
        return this
    }

    /** remove a handler */
    public off(event: string, handler: EventHandler): this
    /** remove a handler */
    public off(event: RegExp, handler: EventHandler, regex?: boolean): this
    /** remove handlers */
    public off(event: string, handlers: EventHandler[]): this
    /** remove handlers */
    public off(event: RegExp, handlers: EventHandler[], regex?: boolean): this
    /** bind all handlers of an event */
    public off(event: string): this
    /** bind all handlers of an event */
    public off(event: RegExp, regex?: boolean): this

    public off(event: string | RegExp, param?: boolean | EventHandler | EventHandler[], regex?: boolean): this {
        if (event instanceof RegExp) {
            if (typeof param === 'boolean') {
                if (param) {
                    this._events.delete(event)
                    this._once.delete(event)
                    this._evregs.delete(event.source)
                }
                else {
                    const events = this.match(event)
                    for (const event of events) {
                        this._events.delete(event)
                        this._once.delete(event)
                    }
                }
            }
            else {
                if (!param) return this
                if (!(param instanceof Array)) param = [param]
                if (regex) {
                    this.off0(event, param)
                    this._evregs.delete(event.source)
                }
                else {
                    const events = this.match(event)
                    for (const event of events) this.off0(event, param)
                }
            }
        }
        else {
            if (param) this.off0(event, param instanceof Array ? param : [param as EventHandler])
            else {
                this._events.delete(event)
                this._once.delete(event)
            }
        }
        return this
    }

    protected off0(event: string | RegExp, handlers: EventHandler[]): void {
        let set = this._events.get(event)
        if (set) {
            for (const handler of handlers) set.delete(handler)
            if (!set.size) this._events.delete(event)
        }
        set = this._once.get(event)
        if (set) {
            for (const handler of handlers) set.delete(handler)
            if (!set.size) this._events.delete(event)
        }
    }

    public match(regex: RegExp): string[] {
        const events: string[] = []
        for (const [event] of this._events) {
            if (!(event instanceof RegExp) && regex.test(event)) events.push(event)
        }
        for (const [event] of this._once) {
            if (!(event instanceof RegExp) && regex.test(event)) events.push(event)
        }
        return events
    }

    /** emit an event */
    public emit<Event extends keyof IEventParameters<EventMap>>(
        event: Event,
        ...args: IEventParameters<EventMap>[Event]
    ): boolean
    /** emit an event */
    public emit(event: string, ...args: any[]): boolean

    public emit(event: string, ...args: any[]): boolean {
        if (!this.check(event)) return false
        this.emit0(event, ...args)
        return true
    }

    protected emit0(event: string, ...args: any[]): void {
        let called = false
        this._events.get(event)?.forEach(handler => (handler(...args), called = true))
        this._once.get(event)?.forEach(handler => (handler(...args), called = true))
        this._once.delete(event)
        for (const [, reg] of this._evregs) if (reg.test(event)) {
            this._events.get(reg)?.forEach(handler => (handler(event, ...args), called = true))
            this._once.get(reg)?.forEach(handler => (handler(event, ...args), called = true))
            this._once.delete(reg)
        }
        if (!called && event !== 'unhandled') this.emit('unhandled', event, args)
    }

    /** emit an event asynchronously */
    public notify<Event extends keyof IEventParameters<EventMap>>(
        event: Event,
        ...args: IEventParameters<EventMap>[Event]
    ): boolean
    /** emit an event asynchronously */
    public notify(event: string, ...args: any[]): boolean

    public notify(event: string, ...args: any[]): boolean {
        if (!this.check(event)) return false
        defer(() => this.emit0(event, ...args))
        return true
    }

    /** wait for an event to be emitted */
    public async until<Event extends keyof IEventParameters<EventMap>>(
        event: Event
    ): Promise<IEventParameters<EventMap>[Event]>
    /** wait for an event to be emitted */
    public async until(event: string): Promise<any[]>
    /** wait for an event to be emitted */
    public async until(event: RegExp): Promise<[string, ...any[]]>

    public async until(event: string | RegExp): Promise<any[]> {
        return await new Promise(resolve => this.once(event as any, (...args) => resolve(args)))
    }

    /** return whether there is a handler on the event including [on] and [once] */
    public has<Event extends keyof IEventParameters<EventMap>>(
        event: Event
    ): boolean
    /** return whether there is a handler on the event including [on] and [once] */
    public has(event: string): boolean

    public has(event: string): boolean {
        if (Boolean(this._events.get(event)?.size) || Boolean(this._once.get(event)?.size)) return true
        for (const [, reg] of this._evregs) {
            if (reg.test(event)) return true
        }
        return false
    }

    /** indicate a listener on an event */
    public listen<Event extends keyof IEventParameters<EventMap>>(
        event: Event,
        options?: {
            mode?: EventMode,
            router?: EventForwardRouter,
            once?: boolean
        }
    ): MethodDecorator
    /** indicate a listener on an event */
    public listen(event: string | RegExp, options?: { mode?: EventMode, router?: EventForwardRouter, once?: boolean }): MethodDecorator

    // add overload for RegExp
    public listen(
        event: string | RegExp,
        options?: {
            mode?: EventMode,
            router?: EventForwardRouter,
            once?: boolean
        }
    ): MethodDecorator {
        return super.listen(event as any, options)
    }

    /** forward all the events */
    public static pipe(source: EventEmitter, target: EventEmitter, namespace: string = ''): void {
        const emit = source.emit
        source.emit = function (event: string, ...args: any[]) {
            const r = emit.call(this, event, ...args)
            target.emit(namespace + event, ...args)
            return r
        }
    }
}

type EventMapParameters<T> = T extends [[...infer Parameters], infer _] ? Parameters : never

type EventMapReturn<T> = T extends [infer _, infer Return] ? Return : never

type IEventMapParameters<T> = {
    [K in keyof T]: EventMapParameters<T[K]>
}

type IEventMapReturn<T> = {
    [K in keyof T]: EventMapReturn<T[K]>
}

export interface EventServerEventMap { }

export interface EventServerForwarderEventMap extends EventForwarderEventMap {
    pulling: [event: string, args: any[]]
    pull: [event: string, args: any[], result: any]
    timeout: [event: string, timeout: number]
}

export class EventServer<
    ServerEventMap extends EventServerEventMap = EventServerEventMap,
    ReminderEventMap extends EventServerEventMap = EventServerEventMap,
    ProviderEventMap extends EventServerEventMap = EventServerEventMap
> extends EventPreventor<Extract<keyof ServerEventMap | keyof ReminderEventMap | keyof ProviderEventMap, string>> {
    private _events: Map<string, { args: any[], notify(response: any): void }[]>
    private _reminders: Map<string, ((result: any) => void)[]>
    private _providers: Map<string, EventHandler>
    private forwarder: EventForwarder<EventServerForwarderEventMap>
    private clock: Orderclock
    public defaultTimeout: number

    public constructor(forwarder: EventForwarder<EventServerForwarderEventMap>, clock: Orderclock = Orderclock.system, defaultTimeout: number = 0) {
        super(forwarder as any)
        this._events = new Map()
        this._reminders = new Map()
        this._providers = new Map()
        this.forwarder = forwarder
        this.clock = clock
        this.defaultTimeout = defaultTimeout
    }

    /** request an event with the default timeout */
    public async request<Event extends keyof ServerEventMap>(
        event: Event,
        ...args: IEventMapParameters<ServerEventMap>[Event]
    ): Promise<IEventMapReturn<ServerEventMap>[Event]>
    /** request an event */
    public async request<Event extends keyof ServerEventMap>(
        timeout: number,
        event: Event,
        ...args: IEventMapParameters<ServerEventMap>[Event]
    ): Promise<IEventMapReturn<ServerEventMap>[Event]>
    /** request an event with the default timeout */
    public async request(event: string, ...args: any[]): Promise<any>
    /** request an event */
    public async request(timeout: number, event: string, ...args: any[]): Promise<any>

    public async request(p: string | number, ...args: any[]): Promise<any> {
        return await (
            typeof p === 'number' ? this.request0.call(this, p, ...args) : this.request0(this.defaultTimeout, p, ...args)
        )
    }

    protected async request0(timeout: number, event: string, ...args: any[]): Promise<any> {
        if (!this.check(event)) return null
        if (!this._events.has(event)) this._events.set(event, [])
        let lock: EventLock = null, error: EventTimeoutError = null
        if (timeout > 0) {
            lock = new EventLock()
            this.clock.create(timeout).wait().then(() => {
                if (!lock.released) {
                    this.forwarder.emit('timeout', event, timeout)
                    error = new EventTimeoutError(event, timeout)
                    lock.throw(error)
                }
            })
        }
        return await new Promise<any>((resolve, reject) => {
            lock?.catch(reject)
            this._events.get(event).push({
                args,
                notify(response: any) {
                    if (lock && !lock.release()) throw error
                    resolve(response)
                }
            })
        })
    }

    /** handle all requests on an event */
    public handle<Event extends keyof ServerEventMap>(
        event: Event,
        handler: (...args: IEventMapParameters<ServerEventMap>[Event]) => IEventMapReturn<ServerEventMap>[Event]
    ): void
    /** handle all requests on an event */
    public handle(event: string, handler: EventHandler): void
    /** handle all requests on certain events */
    public handle(event: RegExp, handler: EventRegexHandler): void

    public handle(event: string | RegExp, handler: EventHandler): void {
        if (event instanceof RegExp) {
            const events: string[] = []
            for (const [field, requests] of this._events) if (event.test(field)) {
                for (const request of requests) request.notify(handler(field, ...request.args))
                events.push(field)
            }
            for (const event of events) this._events.delete(event)
        }
        else {
            for (const request of (this._events.get(event) || [])) {
                request.notify(handler(...request.args))
            }
            this._events.delete(event)
        }
    }

    /** remind an event */
    public async remind<Event extends keyof ReminderEventMap>(
        event: Event,
        timeout?: number
    ): Promise<ReminderEventMap[Event]>
    /** remind an event */
    public async remind(event: string, timeout?: number): Promise<any>

    public async remind(event: string, timeout: number = this.defaultTimeout): Promise<any> {
        if (!this.check(event)) return null
        if (!this._reminders.has(event)) this._reminders.set(event, [])
        let lock: EventLock = null, error: EventTimeoutError = null
        if (timeout > 0) {
            lock = new EventLock()
            this.clock.create(timeout).wait().then(() => {
                if (!lock.released) {
                    this.forwarder.emit('timeout', event, timeout)
                    error = new EventTimeoutError(event, timeout)
                    lock.throw(error)
                }
            })
        }
        return await new Promise<any>((resolve, reject) => {
            lock?.catch(reject)
            this._reminders.get(event).push((result: any) => {
                if (lock && !lock.release()) throw error
                resolve(result)
            })
        })
    }

    /** comfirn receipt of reminders */
    public confirm<Event extends keyof ReminderEventMap>(
        event: Event,
        handler: () => ReminderEventMap[Event]
    ): void
    /** comfirn receipt of reminders */
    public confirm(event: string, handler: () => any): void
    /** comfirn receipt of certain reminders */
    public confirm(event: RegExp, handler: (event: string) => any): void

    public confirm(event: string | RegExp, handler: (event?: string) => any): void {
        if (event instanceof RegExp) {
            const events: string[] = []
            for (const [field, resolves] of this._reminders) if (event.test(field)) {
                const result = handler(field)
                for (const resolve of resolves) resolve(result)
                events.push(field)
            }
            for (const event of events) this._reminders.delete(event)
        }
        else {
            if (!this._reminders.has(event)) return
            const result = handler()
            for (const resolve of (this._reminders.get(event) || [])) resolve(result)
            this._reminders.delete(event)
        }
    }

    /** set a provider */
    public push<Event extends keyof ProviderEventMap>(
        event: Event,
        handler: (...args: IEventMapParameters<ProviderEventMap>[Event]) => IEventMapReturn<ProviderEventMap>[Event],
        update?: boolean
    ): this
    /** set a provider */
    public push(event: string, handler: EventHandler, update?: boolean): this

    public push(event: string, handler: EventHandler, update: boolean = false): this {
        if (!handler) return this
        if (!update && this._providers.get(event)) throw new EventPushError(event)
        this._providers.set(event, handler)
        return this
    }

    /** get data from a provider and emit the event */
    public pull<Event extends keyof ProviderEventMap>(
        event: Event,
        ...args: IEventMapParameters<ProviderEventMap>[Event]
    ): IEventMapReturn<ProviderEventMap>[Event]
    /** get data from a provider and emit the event */
    public pull(event: string, ...args: any[]): any

    public pull(event: string, ...args: any[]): any {
        const handler = this._providers.get(event)
        if (!handler || !this.check(event)) throw new EventPullError(event)
        this.forwarder.emit('pulling', event, args)
        const result = handler(...args)
        this.forwarder.emit('pull', event, args, result)
        return result
    }

    /** remove the provider */
    public shut<Event extends keyof ProviderEventMap>(
        event: Event
    ): this
    /** remove the provider */
    public shut(event: string): this

    public shut(event: string): this {
        this._providers.delete(event)
        return this
    }

    /** return whether there is a handler on the event from [pull] */
    public ping<Event extends keyof ProviderEventMap>(
        event: Event
    ): boolean
    /** return whether there is a handler on the event from [pull] */
    public ping(event: string): boolean

    public ping(event: string): boolean {
        return Boolean(this._providers.get(event))
    }
}

export type WaitF = (delay: number) => EventLock

export function millisWaitF(delay: number): EventLock {
    const lock = new EventLock()
    setTimeout(() => lock.release(), delay)
    return lock
}

export interface EventEntry {
    event: string
    args: any[]
    time: number
    prevented: boolean
    stack: StackTraceEntry[]
}

export class EventPeekTask {
    private entries: EventEntry[]
    private lock: EventLock
    private rule?: string | RegExp
    public ondata: (entry: EventEntry) => any

    public constructor(lock: EventLock, rule?: string | RegExp) {
        this.entries = []
        this.lock = lock
        this.rule = rule
    }

    private _ondata(entry: EventEntry): void {
        this.entries.push(entry)
        if (this.ondata) this.ondata(entry)
    }

    public handle(entry: EventEntry): void {
        if (typeof this.rule === 'string') {
            if (entry.event === this.rule) this._ondata(entry)
        }
        else if (this.rule instanceof RegExp) {
            if (this.rule.test(entry.event)) this._ondata(entry)
        }
        else this._ondata(entry)
    }

    public async wait(): Promise<void> {
        await this.lock.wait()
    }

    public close(): EventEntry[] {
        this.lock.release()
        return this.entries
    }
}

export class EventPeeker<T extends EventEmitter, Event extends string = never> extends EventPreventor<Event> {
    private tasks: Set<EventPeekTask>
    private listeners: CallEventListener<T>[]
    private clock: Orderclock

    public constructor(target: T, clock: Orderclock = Orderclock.system, emitters: (keyof T)[] = ['emit']) {
        super()
        this.tasks = new Set()
        this.listeners = emitters.map(emitter => new CallEventListener(target, emitter))
        this.clock = clock

        for (const listener of this.listeners) listener.oncalled = this.oncalled.bind(this) as any
    }

    private oncalled(_thisArg: any, args: [string, ...any[]], result: boolean): void {
        const entry: EventEntry = {
            event: args[0],
            args: args.slice(1),
            time: this.clock.current,
            prevented: !result,
            stack: CallEventListener.trace().slice(2)
        }
        for (const task of this.tasks) {
            if (this.check(entry.event)) task.handle(entry)
        }
    }

    /** peek a certain event */
    public peek(): EventPeekTask
    /** handle all requests on an event */
    public peek(event: Event): EventPeekTask
    /** peek a certain event */
    public peek(event: string): EventPeekTask
    /** peek certain events */
    public peek(event: RegExp): EventPeekTask

    public peek(event?: string | RegExp): EventPeekTask {
        const lock = new EventLock()
        const task = new EventPeekTask(lock, event)
        this.tasks.add(task)
        lock.wait().then(() => this.tasks.delete(task))
        return task
    }

    public close(): void {
        for (const listener of this.listeners) listener.close()
    }

    public static create<EventMap extends EventForwarderEventMap>(
        target: EventForwarder<EventMap>,
        clock?: Orderclock
    ): EventPeeker<EventForwarder<EventMap>, keyof IEventParameters<EventMap>>

    public static create(target: object, clock?: Orderclock): EventPeeker<any> {
        if (target instanceof EventForwarder) return new EventPeeker(target, clock, ['emit', 'notify'])
    }
}