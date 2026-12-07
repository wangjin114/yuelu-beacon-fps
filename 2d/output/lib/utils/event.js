// @ts-nocheck
import { Orderclock } from './Orderclock.js';
export const version = '3.7';
export var EventMode;
(function (EventMode) {
    EventMode[EventMode["immediate"] = 0] = "immediate";
    EventMode[EventMode["deferred"] = 1] = "deferred";
})(EventMode || (EventMode = {}));
const _defer = ('setImmediate' in globalThis ? globalThis.setImmediate : setTimeout);
export function defer(func) {
    return new Promise(resolve => _defer(() => resolve(func())));
}
export class EventLock {
    constructor() {
        this.rejected = false;
        this.promise = new Promise((resolve, reject) => {
            this.resolve = resolve;
            this.reject = reject;
        });
    }
    release() {
        if (!this.resolve)
            return !this.rejected;
        this.resolve && this.resolve();
        this.resolve = null;
        this.reject = null;
        return true;
    }
    wait() {
        return this.promise;
    }
    throw(reason) {
        if (!this.reject)
            return false;
        this.reject(reason);
        this.rejected = true;
        return true;
    }
    catch(onrejected) {
        this.promise.catch(onrejected);
    }
    get released() {
        return !this.resolve;
    }
}
export class EventPass {
    constructor() {
        this.waiters = [];
        this.locked = false;
    }
    lock() {
        this.locked = true;
    }
    unlock() {
        this.locked = false;
        for (const resolve of this.waiters)
            resolve();
        this.waiters = [];
    }
    async request() {
        if (!this.locked)
            return;
        await new Promise(resolve => this.waiters.push(resolve));
    }
    permit() {
        if (this.waiters.length)
            this.waiters.pop().call(null);
    }
    release() {
        for (const resolve of this.waiters)
            resolve();
        this.waiters = [];
    }
}
export class BindCallEventListenerError extends Error {
    constructor(key) {
        super(`The key '${key.toString()}' refers to a non-method member`);
    }
}
export class CallEventListener {
    constructor(target, key) {
        this.target = target;
        this.key = key;
        if (!(target[key] instanceof Function))
            throw new BindCallEventListenerError(key);
        this.proto = target[key];
        const self = this;
        Reflect.set(target, key, function (...args) {
            if (self.oncall)
                self.oncall(this, args);
            const result = self.proto.apply(this, args);
            if (self.oncalled)
                self.oncalled(this, args, result);
            return result;
        });
    }
    close() {
        if (!this.proto)
            return;
        Reflect.deleteProperty(this.target, this.key);
    }
    static trace() {
        const stack = new Error().stack.split('\n');
        stack.shift();
        stack.shift();
        return stack.map(s => {
            s = s.replace('at', '').trim();
            if (s.includes('(')) {
                const [name, ref] = s.split('(');
                return { name: name.trim(), ref: ref.replace(')', '') };
            }
            else
                return { name: '<script>', ref: s };
        });
    }
}
export class EventPreventor {
    constructor(preventor) {
        this._locks = preventor?._locks || new Map();
        this._lockref = preventor?._lockref || new Map();
        this._regs = preventor?._regs || new Map();
    }
    prevent(events) {
        if (!(events instanceof Array))
            events = [events];
        const lock = new EventLock();
        this._lockref.set(lock, events.length);
        events = events.map(event => {
            if (event instanceof RegExp) {
                const source = event.source;
                if (this._regs.has(source))
                    event = this._regs.get(source);
                else
                    this._regs.set(source, event);
            }
            return event;
        });
        for (let event of events) {
            if (!this._locks.has(event))
                this._locks.set(event, new Set());
            this._locks.get(event).add(lock);
        }
        lock.wait().then(() => {
            for (const event of events) {
                const set = this._locks.get(event);
                if (set) {
                    set.delete(lock);
                    if (!set.size)
                        this._locks.delete(event);
                }
                this._lockref.delete(lock);
                if (event instanceof RegExp && !this._locks.has(event))
                    this._regs.delete(event.source);
            }
        });
        return lock;
    }
    remove(events) {
        if (!(events instanceof Array))
            events = [events];
        for (const event of events) {
            const set = this._locks.get(event);
            if (set)
                for (const lock of set) {
                    const ref = this._lockref.get(lock);
                    if (ref > 1)
                        this._lockref.set(lock, ref - 1);
                    else {
                        lock.release();
                        this._lockref.delete(lock);
                    }
                }
            this._locks.delete(event);
            if (event instanceof RegExp)
                this._regs.delete(event.source);
        }
    }
    /** check if the event is prevented */
    check(event) {
        if (this._locks.get(event)?.size)
            return false;
        for (const [, reg] of this._regs) {
            if (reg.test(event))
                return false;
        }
        return true;
    }
}
export class EventPushError extends Error {
    constructor(event) {
        super(`The event '${event}' has been pushed`);
    }
}
export class EventPullError extends Error {
    constructor(event) {
        super(`The event '${event}' has been prevented`);
    }
}
export class EventTimeoutError extends Error {
    constructor(event, timeout) {
        super(`The event '${event}' has timed out for the limit ${timeout}u`);
    }
}
export class EventAccessNodeDecorator extends EventPreventor {
    constructor(target, preventor) {
        super(preventor);
        this._target = target;
    }
    dispatch(event, options) {
        const proxy = this._target;
        return function (target, _propertyKey, descriptor) {
            const getid = target[EventAccessNodeDecorator.dispatcher] instanceof Function ? target[EventAccessNodeDecorator.dispatcher] : null;
            const fn = descriptor.value;
            if (!options)
                options = {};
            if (typeof options.mode !== 'number')
                options.mode = EventMode.deferred;
            if (typeof options.return !== 'boolean')
                options.return = false;
            if (typeof options.async !== 'boolean')
                options.async = false;
            descriptor.value = options.mode === EventMode.deferred ? function (...args) {
                // deferred, return, async?
                const r = fn.apply(this, args);
                defer(() => {
                    if (options.async && r instanceof Promise)
                        r.then(r => proxy.emit(event, getid?.apply(this), args, r));
                    else
                        proxy.emit(event, getid?.apply(this), args, r);
                });
                return r;
            } : (options.return ? function (...args) {
                // immediate, return, async?
                const r = fn.apply(this, args);
                if (options.async && r instanceof Promise)
                    r.then(r => proxy.emit(event, getid?.apply(this), args, r));
                else
                    proxy.emit(event, getid?.apply(this), args, r);
                return r;
            } : function (...args) {
                // immediate, no return, no async
                proxy.emit(event, getid?.apply(this), args);
                return fn.apply(this, args);
            });
            return descriptor;
        };
    }
    listen(event, options) {
        if (!options)
            options = {};
        if (typeof options.mode !== 'number')
            options.mode = EventMode.immediate;
        const proxy = this._target;
        return function (target, _propertyKey, descriptor) {
            const fn = descriptor.value;
            const handler = options?.router ? (...args) => {
                const r = options.router(...args);
                if (r) {
                    if (r instanceof Array)
                        for (const o of r)
                            fn.apply(o, args);
                    else
                        fn.apply(r, args);
                }
            } : fn.bind(target);
            const func = options.mode === EventMode.deferred ? ((...args) => defer(() => handler(...args))) : handler;
            if (options?.once)
                proxy.once(event, func);
            else
                proxy.on(event, func);
        };
    }
}
EventAccessNodeDecorator.dispatcher = Symbol();
export class EventForwarder extends EventAccessNodeDecorator {
    constructor(preventor) {
        super(null, preventor);
        this._target = this;
        this._events = new Map();
        this._once = new Map();
        this._evregs = new Map();
    }
    on(event, handler, mode = EventMode.immediate) {
        if (!handler)
            return this;
        let func = handler;
        if (mode === EventMode.deferred)
            func = (...args) => defer(() => handler(...args));
        if (event instanceof RegExp) {
            func = (event, ...args) => handler(event, ...args);
            const source = event.source;
            if (this._evregs.has(source))
                event = this._evregs.get(source);
            else
                this._evregs.set(source, event);
        }
        if (!this._events.has(event))
            this._events.set(event, new Set());
        this._events.get(event).add(func);
        return this;
    }
    once(event, handler, mode = EventMode.immediate) {
        if (!handler)
            return this;
        let func = handler;
        if (mode === EventMode.deferred)
            func = (...args) => defer(() => handler(...args));
        if (event instanceof RegExp) {
            func = (event, ...args) => handler(event, ...args);
            const source = event.source;
            if (this._evregs.has(source))
                event = this._evregs.get(source);
            else
                this._evregs.set(source, event);
        }
        if (!this._once.has(event))
            this._once.set(event, new Set());
        this._once.get(event).add(func);
        return this;
    }
    off(event, param, regex) {
        if (event instanceof RegExp) {
            if (typeof param === 'boolean') {
                if (param) {
                    this._events.delete(event);
                    this._once.delete(event);
                    this._evregs.delete(event.source);
                }
                else {
                    const events = this.match(event);
                    for (const event of events) {
                        this._events.delete(event);
                        this._once.delete(event);
                    }
                }
            }
            else {
                if (!param)
                    return this;
                if (!(param instanceof Array))
                    param = [param];
                if (regex) {
                    this.off0(event, param);
                    this._evregs.delete(event.source);
                }
                else {
                    const events = this.match(event);
                    for (const event of events)
                        this.off0(event, param);
                }
            }
        }
        else {
            if (param)
                this.off0(event, param instanceof Array ? param : [param]);
            else {
                this._events.delete(event);
                this._once.delete(event);
            }
        }
        return this;
    }
    off0(event, handlers) {
        let set = this._events.get(event);
        if (set) {
            for (const handler of handlers)
                set.delete(handler);
            if (!set.size)
                this._events.delete(event);
        }
        set = this._once.get(event);
        if (set) {
            for (const handler of handlers)
                set.delete(handler);
            if (!set.size)
                this._events.delete(event);
        }
    }
    match(regex) {
        const events = [];
        for (const [event] of this._events) {
            if (!(event instanceof RegExp) && regex.test(event))
                events.push(event);
        }
        for (const [event] of this._once) {
            if (!(event instanceof RegExp) && regex.test(event))
                events.push(event);
        }
        return events;
    }
    emit(event, ...args) {
        if (!this.check(event))
            return false;
        this.emit0(event, ...args);
        return true;
    }
    emit0(event, ...args) {
        let called = false;
        this._events.get(event)?.forEach(handler => (handler(...args), called = true));
        this._once.get(event)?.forEach(handler => (handler(...args), called = true));
        this._once.delete(event);
        for (const [, reg] of this._evregs)
            if (reg.test(event)) {
                this._events.get(reg)?.forEach(handler => (handler(event, ...args), called = true));
                this._once.get(reg)?.forEach(handler => (handler(event, ...args), called = true));
                this._once.delete(reg);
            }
        if (!called && event !== 'unhandled')
            this.emit('unhandled', event, args);
    }
    notify(event, ...args) {
        if (!this.check(event))
            return false;
        defer(() => this.emit0(event, ...args));
        return true;
    }
    async until(event) {
        return await new Promise(resolve => this.once(event, (...args) => resolve(args)));
    }
    has(event) {
        if (Boolean(this._events.get(event)?.size) || Boolean(this._once.get(event)?.size))
            return true;
        for (const [, reg] of this._evregs) {
            if (reg.test(event))
                return true;
        }
        return false;
    }
    // add overload for RegExp
    listen(event, options) {
        return super.listen(event, options);
    }
    /** forward all the events */
    static pipe(source, target, namespace = '') {
        const emit = source.emit;
        source.emit = function (event, ...args) {
            const r = emit.call(this, event, ...args);
            target.emit(namespace + event, ...args);
            return r;
        };
    }
}
export class EventServer extends EventPreventor {
    constructor(forwarder, clock = Orderclock.system, defaultTimeout = 0) {
        super(forwarder);
        this._events = new Map();
        this._reminders = new Map();
        this._providers = new Map();
        this.forwarder = forwarder;
        this.clock = clock;
        this.defaultTimeout = defaultTimeout;
    }
    async request(p, ...args) {
        return await (typeof p === 'number' ? this.request0.call(this, p, ...args) : this.request0(this.defaultTimeout, p, ...args));
    }
    async request0(timeout, event, ...args) {
        if (!this.check(event))
            return null;
        if (!this._events.has(event))
            this._events.set(event, []);
        let lock = null, error = null;
        if (timeout > 0) {
            lock = new EventLock();
            this.clock.create(timeout).wait().then(() => {
                if (!lock.released) {
                    this.forwarder.emit('timeout', event, timeout);
                    error = new EventTimeoutError(event, timeout);
                    lock.throw(error);
                }
            });
        }
        return await new Promise((resolve, reject) => {
            lock?.catch(reject);
            this._events.get(event).push({
                args,
                notify(response) {
                    if (lock && !lock.release())
                        throw error;
                    resolve(response);
                }
            });
        });
    }
    handle(event, handler) {
        if (event instanceof RegExp) {
            const events = [];
            for (const [field, requests] of this._events)
                if (event.test(field)) {
                    for (const request of requests)
                        request.notify(handler(field, ...request.args));
                    events.push(field);
                }
            for (const event of events)
                this._events.delete(event);
        }
        else {
            for (const request of (this._events.get(event) || [])) {
                request.notify(handler(...request.args));
            }
            this._events.delete(event);
        }
    }
    async remind(event, timeout = this.defaultTimeout) {
        if (!this.check(event))
            return null;
        if (!this._reminders.has(event))
            this._reminders.set(event, []);
        let lock = null, error = null;
        if (timeout > 0) {
            lock = new EventLock();
            this.clock.create(timeout).wait().then(() => {
                if (!lock.released) {
                    this.forwarder.emit('timeout', event, timeout);
                    error = new EventTimeoutError(event, timeout);
                    lock.throw(error);
                }
            });
        }
        return await new Promise((resolve, reject) => {
            lock?.catch(reject);
            this._reminders.get(event).push((result) => {
                if (lock && !lock.release())
                    throw error;
                resolve(result);
            });
        });
    }
    confirm(event, handler) {
        if (event instanceof RegExp) {
            const events = [];
            for (const [field, resolves] of this._reminders)
                if (event.test(field)) {
                    const result = handler(field);
                    for (const resolve of resolves)
                        resolve(result);
                    events.push(field);
                }
            for (const event of events)
                this._reminders.delete(event);
        }
        else {
            if (!this._reminders.has(event))
                return;
            const result = handler();
            for (const resolve of (this._reminders.get(event) || []))
                resolve(result);
            this._reminders.delete(event);
        }
    }
    push(event, handler, update = false) {
        if (!handler)
            return this;
        if (!update && this._providers.get(event))
            throw new EventPushError(event);
        this._providers.set(event, handler);
        return this;
    }
    pull(event, ...args) {
        const handler = this._providers.get(event);
        if (!handler || !this.check(event))
            throw new EventPullError(event);
        this.forwarder.emit('pulling', event, args);
        const result = handler(...args);
        this.forwarder.emit('pull', event, args, result);
        return result;
    }
    shut(event) {
        this._providers.delete(event);
        return this;
    }
    ping(event) {
        return Boolean(this._providers.get(event));
    }
}
export function millisWaitF(delay) {
    const lock = new EventLock();
    setTimeout(() => lock.release(), delay);
    return lock;
}
export class EventPeekTask {
    constructor(lock, rule) {
        this.entries = [];
        this.lock = lock;
        this.rule = rule;
    }
    _ondata(entry) {
        this.entries.push(entry);
        if (this.ondata)
            this.ondata(entry);
    }
    handle(entry) {
        if (typeof this.rule === 'string') {
            if (entry.event === this.rule)
                this._ondata(entry);
        }
        else if (this.rule instanceof RegExp) {
            if (this.rule.test(entry.event))
                this._ondata(entry);
        }
        else
            this._ondata(entry);
    }
    async wait() {
        await this.lock.wait();
    }
    close() {
        this.lock.release();
        return this.entries;
    }
}
export class EventPeeker extends EventPreventor {
    constructor(target, clock = Orderclock.system, emitters = ['emit']) {
        super();
        this.tasks = new Set();
        this.listeners = emitters.map(emitter => new CallEventListener(target, emitter));
        this.clock = clock;
        for (const listener of this.listeners)
            listener.oncalled = this.oncalled.bind(this);
    }
    oncalled(_thisArg, args, result) {
        const entry = {
            event: args[0],
            args: args.slice(1),
            time: this.clock.current,
            prevented: !result,
            stack: CallEventListener.trace().slice(2)
        };
        for (const task of this.tasks) {
            if (this.check(entry.event))
                task.handle(entry);
        }
    }
    peek(event) {
        const lock = new EventLock();
        const task = new EventPeekTask(lock, event);
        this.tasks.add(task);
        lock.wait().then(() => this.tasks.delete(task));
        return task;
    }
    close() {
        for (const listener of this.listeners)
            listener.close();
    }
    static create(target, clock) {
        if (target instanceof EventForwarder)
            return new EventPeeker(target, clock, ['emit', 'notify']);
    }
}
