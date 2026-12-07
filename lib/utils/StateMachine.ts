// @ts-nocheck
import { EventForwarder, EventForwarderEventMap, EventHandler, EventMode, IEventParameters } from './event.js'

interface StateMachineEventMap<State> extends EventForwarderEventMap {
    stateout: [state: State]
    statechanging: [from: State, to: State]
    statein: [state: State]
    stateerror: [error: any]
}

export type StateMachineHookName = Exclude<keyof StateMachineEventMap<never>, keyof EventForwarderEventMap>

export type StateTransitionChecker<T> = (this: T) => boolean

export type StateSwitcher<T> = (this: T) => any

export interface StateMachineInvoker<T> {
    check?: StateTransitionChecker<T>
    switch?: StateSwitcher<T>
}

export class StateMachine<
    State extends string,
    T = void,
    InvokeParameters extends any[] = [],
    EventMap extends StateMachineEventMap<State> = StateMachineEventMap<State>
> extends EventForwarder<EventMap> {
    private state: State
    private parent: StateMachineFactory<State, T, InvokeParameters, EventMap>
    private owner: T
    private _waiter: Promise<void>

    public constructor(initial: State, parent: StateMachineFactory<State, T, InvokeParameters, EventMap>, owner: T = null) {
        super()
        this.state = initial
        this.parent = parent
        this.owner = owner
        this._waiter = null
    }

    public get current(): State {
        return this.state
    }

    public async wait(): Promise<void> {
        await this._waiter
    }

    public update(): boolean {
        if (this._waiter) return false
        for (const it of (this.parent.conditions?.get(this.state)?.entries() || [])) {
            const state = it[0], invoker = it[1]
            if (invoker.check?.call(this.owner)) {
                this.switch(state)
                return true
            }
        }
        return false
    }

    public switch(state: State): void {
        if (this.state === state) return
        const invoker = this.parent.conditions?.get(this.state)?.get(state)
        this.emit('stateout', this.state)
        this.emit('statechanging', this.state, state)
        this.state = state
        if (invoker && invoker.switch) {
            this._waiter = new Promise<void>(async resolve => {
                await invoker.switch.call(this.owner)
                resolve()
                this._waiter = null
                this.emit('statein', state)
            })
            this._waiter.catch(e => this.emit('stateerror', e))
        }
        else this.emit('statein', state)
    }

    public invoke(...args: InvokeParameters): void {
        this.parent.invokers.get(this.state)?.apply(this.owner, args)
    }
}

export type StateTransitionUnit<T> = {
    check: StateTransitionChecker<T>
    switch?: StateSwitcher<T>
}

export type StateTransitionDefinition<State extends string, T> = {
    [From in State]?: {
        [To in Exclude<State, From>]?: StateTransitionUnit<T>
    }
}

export type StateMachineNodeInvoker<T, InvokeParameters extends any[]> = (this: T, ...args: InvokeParameters) => any

export type StateNodeInvokerDefinition<State extends string, T, InvokeParameters extends any[]> = {
    [key in State]?: StateMachineNodeInvoker<T, InvokeParameters>
}

export class StateMachineFactory<
    State extends string,
    T = void,
    InvokeParameters extends any[] = [],
    EventMap extends StateMachineEventMap<State> = StateMachineEventMap<State>
> {
    public conditions: Map<State, Map<State, StateMachineInvoker<T>>>
    public invokers: Map<State, StateMachineNodeInvoker<T, InvokeParameters>>
    private hooks: { event: string, handler: EventHandler, mode?: EventMode }[]

    public constructor() {
        this.conditions = new Map()
        this.invokers = new Map()
        this.hooks = []
    }

    public define<S extends State>(from: S, to: Exclude<State, S>, checker: StateTransitionChecker<T>, switcher: StateSwitcher<T>): void
    public define(transitions: StateTransitionDefinition<State, T>): void
    public define(invokers: StateNodeInvokerDefinition<State, T, InvokeParameters>): void
    public define(node: State, invoker: StateMachineNodeInvoker<T, InvokeParameters>): void

    public define(
        object: State | StateTransitionDefinition<State, T> | StateNodeInvokerDefinition<State, T, InvokeParameters>,
        to?: State | StateMachineNodeInvoker<T, InvokeParameters>,
        checker?: StateTransitionChecker<T>,
        switcher?: StateSwitcher<T>
    ): void {
        if (typeof object === 'string') {
            if (typeof to === 'string') {
                let map = this.conditions.get(object)
                if (!map) {
                    map = new Map()
                    this.conditions.set(object, map)
                }
                map.set(to, { check: checker, switch: switcher })
            }
            else {
                if (!to) this.invokers.delete(object)
                else this.invokers.set(object, to)
            }
        }
        else {
            const values = Object.values(object)
            if (!values.length) return
            if (values[0] instanceof Function) {
                const invokers = object as StateNodeInvokerDefinition<State, T, InvokeParameters>
                for (const from in invokers) this.invokers.set(from, invokers[from])
            }
            else {
                const transitions = object as StateTransitionDefinition<State, T>
                for (const from in transitions) for (const to in transitions[from]) {
                    this.define(from, to as any, transitions[from][to].check, transitions[from][to].switch)
                }
            }
        }
    }

    public create(initial: State, owner: T = null): StateMachine<State, T, InvokeParameters, EventMap> {
        const machine = new StateMachine<State, T, InvokeParameters, EventMap>(initial, this, owner)
        for (const hook of this.hooks) machine.on(hook.event, hook.handler.bind(owner), hook.mode)
        return machine
    }

    // decorators

    public handle(state: State): MethodDecorator {
        const factory = this
        return function (target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor): void {
            let fn = descriptor.value as Function
            if (target instanceof Function) fn = fn.bind(target)
            factory.define(state, fn as StateMachineNodeInvoker<T, InvokeParameters>)
        }
    }

    public onin(state: State, mode?: EventMode): MethodDecorator {
        const factory = this
        return function (_target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor): void {
            const fn = descriptor.value as Function
            factory.hooks.push({
                event: 'statein',
                handler: function (_state: State) { if (_state === state) fn.call(this) },
                mode
            })
        }
    }

    public onout(state: State, mode?: EventMode): MethodDecorator {
        const factory = this
        return function (_target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor): void {
            const fn = descriptor.value as Function
            factory.hooks.push({
                event: 'stateout',
                handler: function (_state: State) { if (_state === state) fn.call(this) },
                mode
            })
        }
    }

    public onchanging(from: State, to: State, mode?: EventMode): MethodDecorator {
        const factory = this
        return function (_target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor): void {
            const fn = descriptor.value as Function
            factory.hooks.push({
                event: 'statechanging',
                handler: function (_from: State, _to: State) { if (_from === from && _to === to) fn.call(this) },
                mode
            })
        }
    }

    public check<S extends State>(from: S, to: Exclude<State, S>): MethodDecorator {
        const factory = this
        return function (_target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor): void {
            const fn = descriptor.value as StateTransitionChecker<T>
            if (!factory.conditions.has(from)) factory.conditions.set(from, new Map())
            const _from = factory.conditions.get(from)
            if (!_from.has(to)) _from.set(to, {})
            const _to = _from.get(to)
            _to.check = fn
        }
    }

    public switch<S extends State>(from: S, to: Exclude<State, S>): MethodDecorator {
        const factory = this
        return function (_target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor): void {
            const fn = descriptor.value as StateTransitionChecker<T>
            if (!factory.conditions.has(from)) factory.conditions.set(from, new Map())
            const _from = factory.conditions.get(from)
            if (!_from.has(to)) _from.set(to, {})
            const _to = _from.get(to)
            _to.switch = fn
        }
    }

    public listen<Event extends keyof IEventParameters<EventMap>>(
        event: Event,
        mode?: EventMode
    ): MethodDecorator
    public listen(event: string, mode?: EventMode): MethodDecorator

    public listen(event: string, mode?: EventMode): MethodDecorator {
        const factory = this
        return function (_target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor): void {
            const fn = descriptor.value as Function
            factory.hooks.push({
                event,
                handler: function (...args: any[]) { fn.apply(this, args) },
                mode
            })
        }
    }
}