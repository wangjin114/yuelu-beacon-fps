// @ts-nocheck
import { EventLock, millisWaitF } from '../utils/event.js';
import { Orderclock, OrderclockTimer } from '../utils/Orderclock.js';
export class FrameCounter extends Orderclock {
    constructor() {
        super();
        this._waitF = delay => {
            const lock = new EventLock();
            this.create(delay).wait().then(() => lock.release());
            return lock;
        };
    }
    get waitF() {
        return this._waitF;
    }
    count() {
        this.update(1);
    }
    createTimer(time) {
        return new OrderclockTimer(time, this);
    }
    bindTimer(time) {
        return OrderclockTimer.bind(time, this);
    }
}
export class Frames {
    constructor(defaultDelay, waitF = millisWaitF) {
        this.loop = false;
        this.controller = null;
        this.index = 0;
        this.defaultDelay = defaultDelay;
        this.onupdate = null;
        this._paused = true;
        this._lock = null;
        this._end = false;
        this.waitF = waitF;
        this.keyframe = { value: null, last: false };
        this.waiter = null;
    }
    reset() {
        this.index = 0;
        this.keyframe.last = false;
    }
    _onupdate(index, value) {
        if (this.onupdate)
            this.onupdate(index, value);
    }
    async play() {
        if (this.paused) {
            this._paused = false;
            this._lock = new EventLock();
            this._end = false;
            this._lock.wait().then(() => {
                this.waiter?.release();
                this.waiter = null;
            });
            while (true) {
                if (this.keyframe.last) {
                    if (!this.loop || this._paused)
                        break;
                    this.reset();
                }
                await this.waiter?.wait();
                if (!this.controller)
                    break;
                this.keyframe = await this.controller(this.index);
                this._onupdate(this.index, this.keyframe.value);
                if (this._paused && !this._end)
                    break;
                this.waiter = this.waitF(this.keyframe?.delay || this.defaultDelay);
                if (this._paused && !this._end)
                    break;
                this.index++;
            }
            if (this._paused ? this._end : true)
                this.reset();
            this._lock.release();
            this._lock = null;
            this._paused = true;
        }
        await this.wait();
    }
    async pause(end = false) {
        this._lock?.release();
        this._end = end;
        this._paused = true;
        await this.wait();
    }
    async replay() {
        await this.pause();
        this.reset();
        await this.play();
    }
    async wait() {
        await this._lock?.wait();
    }
    get value() {
        return this.keyframe.value;
    }
    get paused() {
        return this._paused && !this._lock;
    }
    static of(frames, delay, waitF = millisWaitF) {
        if (typeof delay === 'number')
            delay = { default: delay };
        const object = new Frames(delay.default, waitF);
        if (frames instanceof Array)
            object.controller = index => ({
                value: frames[index],
                last: index >= frames.length - 1,
                delay: delay.specific?.(index)
            });
        else
            object.controller = frames;
        return object;
    }
    static range(start, end, delay, step = 1, waitF = millisWaitF) {
        if (typeof delay === 'number')
            delay = { default: delay };
        return this.of(index => {
            const value = start + index * step;
            return { value, last: Math.sign(value - end) * Math.sign(step) >= 0, delay: delay.specific?.(index) };
        }, delay.default, waitF);
    }
}
