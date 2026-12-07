import { Vector2D } from '../math.js'

export enum MouseButton {
    left = 0,
    middle = 1,
    right = 2
}

export class CanvasMouseListener {
    public running: boolean
    public position: Vector2D
    public click: boolean
    public down: boolean
    public button: MouseButton
    public viewport: Vector2D

    public constructor(el: HTMLCanvasElement, ratio: number) {
        this.running = true

        el.addEventListener('mousemove', ev => {
            if (!this.running) return
            const rect = el.getBoundingClientRect()
            const x = (ev.clientX - rect.left) / ratio, y = el.height - (ev.clientY - rect.top) / ratio
            this.position = new Vector2D(x - (el.width / 2) + this.viewport.x, y - (el.height / 2) + this.viewport.y)
        })

        el.addEventListener('mouseleave', () => {
            if (!this.running) return
            this.position = null
        })

        el.addEventListener('mousedown', e => {
            if (!this.running) return
            e.preventDefault()
            this.down = true
            this.button = e.button
        })

        el.addEventListener('mouseup', () => {
            if (!this.running) return
            this.down = false
        })

        el.addEventListener('click', () => {
            if (!this.running) return
            this.click = true
        })

        el.addEventListener('contextmenu', e => {
            if (this.running) e.preventDefault()
        })
    }
}

export class KeyLock {
    start: number
    state: boolean
    kept: boolean
}

export class KeyboardListener {
    public running: boolean
    private keys: { [key: string]: boolean }
    public keydown: Set<(ev: KeyboardEvent) => any>
    public keyup: Set<(ev: KeyboardEvent) => any>
    private locks: Map<string, Set<KeyLock>>

    public constructor() {
        this.running = true
        this.keys = {}
        this.keydown = new Set()
        this.keyup = new Set()
        this.locks = new Map()

        document.addEventListener('keydown', ev => {
            if (!this.running) return
            this.keys[ev.key] = true
            if (this.locks.has(ev.key)) {
                const lockset = this.locks.get(ev.key), set = new Set<KeyLock>()
                for (const lock of lockset) if (!lock.state) {
                    lock.kept = false
                    set.add(lock)
                }
                for (const lock of set) lockset.delete(lock)
            }
            for (const handler of this.keydown) handler(ev)
        })

        document.addEventListener('keyup', ev => {
            if (!this.running) return
            this.keys[ev.key] = false
            if (this.locks.has(ev.key)) {
                const lockset = this.locks.get(ev.key), set = new Set<KeyLock>()
                for (const lock of lockset) if (lock.state) {
                    lock.kept = false
                    set.add(lock)
                }
                for (const lock of set) lockset.delete(lock)
            }
            for (const handler of this.keyup) handler(ev)
        })
    }

    public has(key: string): boolean {
        return this.keys[key] || false
    }

    public lock(key: string): KeyLock {
        if (!this.locks.has(key)) this.locks.set(key, new Set())
        const lock: KeyLock = { start: performance.now(), state: this.has(key), kept: true }
        this.locks.get(key).add(lock)
        return lock
    }
}