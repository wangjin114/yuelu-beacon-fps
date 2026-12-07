// @ts-nocheck
import { millisWaitF } from '../utils/event.js';
import { Frames } from '../utils/frame.js';
import { bound, Vector2D, zero } from './math.js';
class ShakingViewAnimation2D extends Frames {
    constructor(magnitude, duration, interval, start, waitF) {
        super(interval, waitF);
        this._offset = new Vector2D();
        this.magnitude = magnitude;
        this.duration = duration;
        this.controller = index => ({
            value: index,
            last: index * this.defaultDelay >= this.duration
        });
        if (start)
            this.play();
    }
    _onupdate(index, value) {
        this.update();
        super._onupdate(index, value);
    }
    update() {
        const a = Math.random() * 2 * Math.PI;
        this._offset.x = Math.cos(a) * this.magnitude;
        this._offset.y = Math.sin(a) * this.magnitude;
    }
    get offset() {
        return this._offset.clone();
    }
}
export class SlidingViewer2D {
    constructor(focus, size, options) {
        this._focus = focus;
        this._position = focus.position.clone();
        this._shaking = null;
        this._offset = options?.offset?.clone() || new Vector2D();
        this.size = size.clone();
        this.maxL = this.size.mag / 4;
        this.waitF = options?.waitF || millisWaitF;
        this.lerp = options?.lerp || SlidingViewer2D.defaultLerp;
        this.fixed = null;
        this.boundary = null;
    }
    get position() {
        if (this._shaking)
            return this._position.add(this._offset).add(this._shaking.offset);
        return this._position.add(this._offset);
    }
    set offset(value) {
        this._offset.set(value);
    }
    move(movement) {
        const l = movement.mag;
        if (!zero(l))
            movement = movement.unit();
        if (l >= this.maxL)
            this._position = this._position.add(movement.mul(this.maxL));
        else
            this._position = this._position.add(movement.mul(this.lerp(l / this.maxL) * this.maxL));
    }
    moveTo(position) {
        this.move(position.sub(this._position));
    }
    update() {
        if (this.fixed)
            this.moveTo(this.fixed);
        else if (this.boundary?.position && this.boundary?.size) {
            const X = this.boundary.position.x + this.boundary.size.x - this.size.x / 2, Y = this.boundary.position.y + this.boundary.size.y - this.size.y / 2;
            this.moveTo(new Vector2D(bound(this._focus.position.x, this.boundary.position.x, Math.max(this.boundary.position.x, X)), bound(this._focus.position.y, this.boundary.position.y, Math.max(this.boundary.position.y, Y))));
        }
        else
            this.moveTo(this._focus.position);
    }
    shake(magnitude, duration, interval, start = true) {
        if (this._shaking)
            return;
        this._shaking = new ShakingViewAnimation2D(magnitude, duration, interval, start, this.waitF);
        this._shaking.wait().then(() => this._shaking = null);
        return this._shaking;
    }
    focus(object, offset) {
        const old = this._focus;
        if (offset)
            this.offset = offset;
        this._focus = object;
        return old;
    }
    static defaultLerp(process) {
        return Math.exp(Math.sqrt(Math.E * Math.PI / 7) * process - 1) - Math.exp(-1);
    }
}
