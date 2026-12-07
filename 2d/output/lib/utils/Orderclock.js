// @ts-nocheck
import { capSets } from './basic.js';
class OrderclockWaiter {
    constructor(active, clock) {
        this.clock = clock;
        this._start = clock.current;
        this.active = this._start + active;
        this.waiter = new Promise(resolve => this.finishF = () => {
            resolve(this.stopped);
            this.finishF = null;
        });
        this.stopped = false;
    }
    get rest() {
        return this.active - this.clock.current;
    }
    get start() {
        return this._start;
    }
    async wait() {
        return await this.waiter;
    }
    finish() {
        if (this.finishF)
            this.finishF();
    }
    stop() {
        this.stopped = true;
    }
}
class OrderclockUpdateError extends Error {
}
export class Orderclock {
    constructor() {
        this._current = 0;
        this.tagmap = new Map();
        this.waiters = new Map();
    }
    update(delta) {
        if (delta < 0)
            throw new OrderclockUpdateError(delta.toString());
        this._current += delta;
        if (this.onupdate)
            this.onupdate(delta);
        const removed = [];
        for (const [time, list] of this.waiters) {
            if (this._current >= time)
                for (const waiter of list) {
                    waiter.finish();
                    for (const [_, set] of this.tagmap)
                        set.delete(waiter);
                    removed.push(time);
                }
        }
        for (const time of removed)
            this.waiters.delete(time);
    }
    get current() {
        return this._current;
    }
    find(tags) {
        return Array.from(capSets(...(tags || []).map(tag => this.tagmap.get(tag) || new Set())));
    }
    create(time, tags) {
        const waiter = new OrderclockWaiter(time, this);
        time += this._current;
        this.waiters.get(time)?.push(waiter) || this.waiters.set(time, [waiter]);
        if (tags)
            for (const tag of tags) {
                this.tagmap.get(tag)?.add(waiter) || this.tagmap.set(tag, new Set([waiter]));
            }
        return waiter;
    }
    finish(tags) {
        if (!tags)
            for (const [_, list] of this.waiters)
                for (const waiter of list)
                    waiter.finish();
        else
            for (const waiter of this.find(tags))
                waiter.finish();
    }
    clear(tags) {
        if (!tags)
            for (const [_, list] of this.waiters)
                for (const waiter of list)
                    waiter.stop();
        else
            for (const waiter of this.find(tags))
                waiter.stop();
    }
    createTimer(defaultTime) {
        return new OrderclockTimer(defaultTime, this);
    }
    bindTimer(time) {
        return OrderclockTimer.bind(time, this);
    }
}
Orderclock.system = (() => {
    const clock = new Orderclock();
    let last = 0;
    const tick = () => {
        clock.update(performance.now() - last);
        last = performance.now();
        requestAnimationFrame(tick);
    };
    tick();
    return clock;
})();
export class OrderclockTimer {
    constructor(defaultTime, clock) {
        this.default = defaultTime;
        this.clock = clock;
    }
    async set(p1, tags) {
        if (!this.ready)
            return await this.waiter.wait();
        if (typeof p1 === 'number')
            this.waiter = this.clock.create(p1, ['@timer', ...(tags || [])]);
        else if (p1 instanceof Array)
            this.waiter = this.clock.create(this.default, ['@timer', ...p1]);
        else
            this.waiter = this.clock.create(this.default, ['@timer']);
        const stopped = await this.waiter.wait();
        this.waiter = null;
        return stopped;
    }
    get ready() {
        return (this.waiter?.rest ?? -1) <= 0;
    }
    get start() {
        return this.waiter?.start || -1;
    }
    static bind(time, clock) {
        const timer = new OrderclockTimer(time, clock);
        return function (_target, _propertyKey, descriptor) {
            const fn = descriptor.value;
            descriptor.value = function (...args) {
                if (timer.ready) {
                    fn.apply(this, args);
                    timer.set();
                }
            };
            return descriptor;
        };
    }
    async wait() {
        return await this.waiter?.wait();
    }
}
