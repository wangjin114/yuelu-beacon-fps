export class MotionControl {
    constructor(path) {
        this.path = path;
        this._total = 1;
        this._current = 0;
    }
    generate() {
        this.point = this.path.lerp(this.process);
    }
    update() {
        this._current += 1;
        this.generate();
        return this;
    }
    control(object) {
        if (!this.point)
            this.generate();
        object.position.set(this.point);
        return this;
    }
    get total() {
        return this._total;
    }
    set total(value) {
        this.point = null;
        this._total = Math.round(value);
    }
    get current() {
        return this._current;
    }
    set current(value) {
        this.point = null;
        this._current = Math.round(value);
    }
    get process() {
        return this._current / this.total;
    }
    set process(value) {
        this.point = null;
        this._current = Math.round(value * this.total);
    }
}
