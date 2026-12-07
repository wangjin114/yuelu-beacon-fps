import { Vector2D } from '../math.js';
export var MouseButton;
(function (MouseButton) {
    MouseButton[MouseButton["left"] = 0] = "left";
    MouseButton[MouseButton["middle"] = 1] = "middle";
    MouseButton[MouseButton["right"] = 2] = "right";
})(MouseButton || (MouseButton = {}));
export class CanvasMouseListener {
    constructor(el, ratio) {
        this.running = true;
        el.addEventListener('mousemove', ev => {
            if (!this.running)
                return;
            const rect = el.getBoundingClientRect();
            const x = (ev.clientX - rect.left) / ratio, y = el.height - (ev.clientY - rect.top) / ratio;
            this.position = new Vector2D(x - (el.width / 2) + this.viewport.x, y - (el.height / 2) + this.viewport.y);
        });
        el.addEventListener('mouseleave', () => {
            if (!this.running)
                return;
            this.position = null;
        });
        el.addEventListener('mousedown', e => {
            if (!this.running)
                return;
            e.preventDefault();
            this.down = true;
            this.button = e.button;
        });
        el.addEventListener('mouseup', () => {
            if (!this.running)
                return;
            this.down = false;
        });
        el.addEventListener('click', () => {
            if (!this.running)
                return;
            this.click = true;
        });
        el.addEventListener('contextmenu', e => {
            if (this.running)
                e.preventDefault();
        });
    }
}
export class KeyLock {
}
export class KeyboardListener {
    constructor() {
        this.running = true;
        this.keys = {};
        this.keydown = new Set();
        this.keyup = new Set();
        this.locks = new Map();
        document.addEventListener('keydown', ev => {
            if (!this.running)
                return;
            this.keys[ev.key] = true;
            if (this.locks.has(ev.key)) {
                const lockset = this.locks.get(ev.key), set = new Set();
                for (const lock of lockset)
                    if (!lock.state) {
                        lock.kept = false;
                        set.add(lock);
                    }
                for (const lock of set)
                    lockset.delete(lock);
            }
            for (const handler of this.keydown)
                handler(ev);
        });
        document.addEventListener('keyup', ev => {
            if (!this.running)
                return;
            this.keys[ev.key] = false;
            if (this.locks.has(ev.key)) {
                const lockset = this.locks.get(ev.key), set = new Set();
                for (const lock of lockset)
                    if (lock.state) {
                        lock.kept = false;
                        set.add(lock);
                    }
                for (const lock of set)
                    lockset.delete(lock);
            }
            for (const handler of this.keyup)
                handler(ev);
        });
    }
    has(key) {
        return this.keys[key] || false;
    }
    lock(key) {
        if (!this.locks.has(key))
            this.locks.set(key, new Set());
        const lock = { start: performance.now(), state: this.has(key), kept: true };
        this.locks.get(key).add(lock);
        return lock;
    }
}
