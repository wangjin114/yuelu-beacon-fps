// @ts-nocheck
import { EventForwarder } from './event.js';
export class StateMachine extends EventForwarder {
    constructor(initial, parent, owner = null) {
        super();
        this.state = initial;
        this.parent = parent;
        this.owner = owner;
        this._waiter = null;
    }
    get current() {
        return this.state;
    }
    async wait() {
        await this._waiter;
    }
    update() {
        if (this._waiter)
            return false;
        for (const it of (this.parent.conditions?.get(this.state)?.entries() || [])) {
            const state = it[0], invoker = it[1];
            if (invoker.check?.call(this.owner)) {
                this.switch(state);
                return true;
            }
        }
        return false;
    }
    switch(state) {
        if (this.state === state)
            return;
        const invoker = this.parent.conditions?.get(this.state)?.get(state);
        this.emit('stateout', this.state);
        this.emit('statechanging', this.state, state);
        this.state = state;
        if (invoker && invoker.switch) {
            this._waiter = new Promise(async (resolve) => {
                await invoker.switch.call(this.owner);
                resolve();
                this._waiter = null;
                this.emit('statein', state);
            });
            this._waiter.catch(e => this.emit('stateerror', e));
        }
        else
            this.emit('statein', state);
    }
    invoke(...args) {
        this.parent.invokers.get(this.state)?.apply(this.owner, args);
    }
}
export class StateMachineFactory {
    constructor() {
        this.conditions = new Map();
        this.invokers = new Map();
        this.hooks = [];
    }
    define(object, to, checker, switcher) {
        if (typeof object === 'string') {
            if (typeof to === 'string') {
                let map = this.conditions.get(object);
                if (!map) {
                    map = new Map();
                    this.conditions.set(object, map);
                }
                map.set(to, { check: checker, switch: switcher });
            }
            else {
                if (!to)
                    this.invokers.delete(object);
                else
                    this.invokers.set(object, to);
            }
        }
        else {
            const values = Object.values(object);
            if (!values.length)
                return;
            if (values[0] instanceof Function) {
                const invokers = object;
                for (const from in invokers)
                    this.invokers.set(from, invokers[from]);
            }
            else {
                const transitions = object;
                for (const from in transitions)
                    for (const to in transitions[from]) {
                        this.define(from, to, transitions[from][to].check, transitions[from][to].switch);
                    }
            }
        }
    }
    create(initial, owner = null) {
        const machine = new StateMachine(initial, this, owner);
        for (const hook of this.hooks)
            machine.on(hook.event, hook.handler.bind(owner), hook.mode);
        return machine;
    }
    // decorators
    handle(state) {
        const factory = this;
        return function (target, _propertyKey, descriptor) {
            let fn = descriptor.value;
            if (target instanceof Function)
                fn = fn.bind(target);
            factory.define(state, fn);
        };
    }
    onin(state, mode) {
        const factory = this;
        return function (_target, _propertyKey, descriptor) {
            const fn = descriptor.value;
            factory.hooks.push({
                event: 'statein',
                handler: function (_state) { if (_state === state)
                    fn.call(this); },
                mode
            });
        };
    }
    onout(state, mode) {
        const factory = this;
        return function (_target, _propertyKey, descriptor) {
            const fn = descriptor.value;
            factory.hooks.push({
                event: 'stateout',
                handler: function (_state) { if (_state === state)
                    fn.call(this); },
                mode
            });
        };
    }
    onchanging(from, to, mode) {
        const factory = this;
        return function (_target, _propertyKey, descriptor) {
            const fn = descriptor.value;
            factory.hooks.push({
                event: 'statechanging',
                handler: function (_from, _to) { if (_from === from && _to === to)
                    fn.call(this); },
                mode
            });
        };
    }
    check(from, to) {
        const factory = this;
        return function (_target, _propertyKey, descriptor) {
            const fn = descriptor.value;
            if (!factory.conditions.has(from))
                factory.conditions.set(from, new Map());
            const _from = factory.conditions.get(from);
            if (!_from.has(to))
                _from.set(to, {});
            const _to = _from.get(to);
            _to.check = fn;
        };
    }
    switch(from, to) {
        const factory = this;
        return function (_target, _propertyKey, descriptor) {
            const fn = descriptor.value;
            if (!factory.conditions.has(from))
                factory.conditions.set(from, new Map());
            const _from = factory.conditions.get(from);
            if (!_from.has(to))
                _from.set(to, {});
            const _to = _from.get(to);
            _to.switch = fn;
        };
    }
    listen(event, mode) {
        const factory = this;
        return function (_target, _propertyKey, descriptor) {
            const fn = descriptor.value;
            factory.hooks.push({
                event,
                handler: function (...args) { fn.apply(this, args); },
                mode
            });
        };
    }
}
