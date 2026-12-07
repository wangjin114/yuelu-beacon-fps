// @ts-nocheck
export class OrderedPairSet<F, L> {
    private map: Map<F | L, { index: number, id: number }>
    private counter: number
    private pairs: Map<string, { former: F, latter: L }>

    public constructor()
    public constructor(entries: { former: F, latter: L }[])

    public constructor(entries?: { former: F, latter: L }[]) {
        this.map = new Map()
        this.counter = 0
        this.pairs = new Map()
        if (entries) for (const pair of entries) this.add(pair.former, pair.latter)
    }

    private assign(object: F | L): { index: number, id: number } {
        if (this.map.has(object)) return this.map.get(object)
        this.counter += 1
        const r = { index: 0, id: this.counter }
        this.map.set(object, r)
        return r
    }

    public add(former: F, latter: L): this {
        const f = this.assign(former), l = this.assign(latter)
        f.index += 1
        l.index += 1
        this.pairs.set(`${f.id}:${l.id}`, { former, latter })
        return this
    }

    public has(former: F, latter: L): boolean {
        return this.pairs.has(`${this.map.get(former)?.id}:${this.map.get(latter)?.id}`)
    }

    public delete(former: F, latter: L): boolean {
        const f = this.map.get(former), l = this.map.get(latter)
        if (!(f && l)) return false

        if (f.id === l.id) {
            const id = f.id
            f.index -= 1
            if (f.index === 0) this.map.delete(former)
            return this.pairs.delete(id.toString())
        }

        f.index -= 1
        if (f.index === 0) this.map.delete(former)
        l.index -= 1
        if (l.index === 0) this.map.delete(latter)
        return this.pairs.delete(`${f.id}:${l.id}`)
    }

    public get size(): number {
        return this.pairs.size
    }

    public forEach(fn: (former: F, latter: L) => any): void {
        this.pairs.forEach(value => fn(value.former, value.latter))
    }

    [Symbol.iterator](): Iterator<{ former: F, latter: L }> {
        const iter = this.pairs[Symbol.iterator]()

        return {
            next() {
                const next = iter.next()
                if (next.done) return { value: null, done: true }
                return { value: next.value, done: false }
            }
        }
    }
}

export class UnorderedPairSet<T> {
    private map: Map<T, { index: number, id: number }>
    private counter: number
    private pairs: Map<string, { former: T, latter: T }>

    public constructor()
    public constructor(entries: { former: T, latter: T }[])

    public constructor(entries?: { former: T, latter: T }[]) {
        this.map = new Map()
        this.counter = 0
        this.pairs = new Map()
        if (entries) for (const pair of entries) this.add(pair.former, pair.latter)
    }

    private assign(object: T): { index: number, id: number } {
        if (this.map.has(object)) return this.map.get(object)
        this.counter += 1
        const r = { index: 0, id: this.counter }
        this.map.set(object, r)
        return r
    }

    public add(former: T, latter: T): this {
        if (former === latter) {
            const addr = this.assign(former)
            addr.index += 1
            this.pairs.set(addr.id.toString(), { former, latter })
        }
        else {
            const f = this.assign(former), l = this.assign(latter)
            f.index += 1
            l.index += 1
            if (f.id < l.id) this.pairs.set(`${f.id}:${l.id}`, { former, latter })
            else this.pairs.set(`${l.id}:${f.id}`, { former: latter, latter: former })
        }
        return this
    }

    public has(former: T, latter: T): boolean {
        if (former === latter) return this.pairs.has(`${this.map.get(former)?.id}`)
        else {
            const f = this.map.get(former), l = this.map.get(latter)
            if (!(f && l)) return false
            return this.pairs.has(f.id < l.id ? `${f.id}:${l.id}` : `${l.id}:${f.id}`)
        }
    }

    public delete(former: T, latter: T): boolean {
        const f = this.map.get(former), l = this.map.get(latter)
        if (!(f && l)) return false

        if (f.id === l.id) {
            const id = f.id
            f.index -= 1
            if (f.index === 0) this.map.delete(former)
            return this.pairs.delete(id.toString())
        }

        f.index -= 1
        if (f.index === 0) this.map.delete(former)
        l.index -= 1
        if (l.index === 0) this.map.delete(latter)
        return this.pairs.delete(f.id < l.id ? `${f.id}:${l.id}` : `${l.id}:${f.id}`)
    }

    public get size(): number {
        return this.pairs.size
    }

    public forEach(fn: (former: T, latter: T) => any): void {
        this.pairs.forEach(value => fn(value.former, value.latter))
    }

    [Symbol.iterator](): Iterator<{ former: T, latter: T }> {
        const iter = this.pairs[Symbol.iterator]()

        return {
            next() {
                const next = iter.next()
                if (next.done) return { value: null, done: true }
                return { value: next.value, done: false }
            }
        }
    }
}

export class BiMap<K, V> {
    private map: Map<K, V>
    private inverse: Map<V, K>

    public constructor() {
        this.map = new Map()
        this.inverse = new Map()
    }

    public set(key: K, value: V): boolean {
        let repeated = false
        if (this.map.has(key)) {
            const _value = this.map.get(key)
            this.inverse.delete(_value)
            repeated = true
        }
        if (this.inverse.has(value)) {
            const _key = this.inverse.get(value)
            this.map.delete(_key)
            repeated = false
        }
        this.map.set(key, value)
        this.inverse.set(value, key)
        return repeated
    }

    public key(value: V): K {
        return this.inverse.get(value)
    }

    public value(key: K): V {
        return this.map.get(key)
    }

    public hasKey(key: K): boolean {
        return this.map.has(key)
    }

    public hasValue(value: V): boolean {
        return this.inverse.has(value)
    }

    public contain(key: K, value: V): boolean {
        return this.map.has(key) && this.inverse.has(value) && this.map.get(key) === value
    }

    public removeKey(key: K): boolean {
        const value = this.map.get(key)
        return this.map.delete(key) && this.inverse.delete(value)
    }

    public removeValue(value: V): boolean {
        const key = this.inverse.get(value)
        return this.map.delete(key) && this.inverse.delete(value)
    }

    public delete(key: K, value: V): boolean {
        if (!this.contain(key, value)) return false
        this.map.delete(key)
        this.inverse.delete(value)
        return true
    }

    public forEach(fn: (key: K, value: V) => any): void {
        this.map.forEach((value, key) => fn(key, value))
    }

    [Symbol.iterator](): Iterator<[K, V]> {
        const iter = this.map[Symbol.iterator]()

        return {
            next() {
                const next = iter.next()
                if (next.done) return { value: null, done: true }
                return { value: next.value, done: false }
            }
        }
    }
}