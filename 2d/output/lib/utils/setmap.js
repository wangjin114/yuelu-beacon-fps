// @ts-nocheck
export class OrderedPairSet {
    constructor(entries) {
        this.map = new Map();
        this.counter = 0;
        this.pairs = new Map();
        if (entries)
            for (const pair of entries)
                this.add(pair.former, pair.latter);
    }
    assign(object) {
        if (this.map.has(object))
            return this.map.get(object);
        this.counter += 1;
        const r = { index: 0, id: this.counter };
        this.map.set(object, r);
        return r;
    }
    add(former, latter) {
        const f = this.assign(former), l = this.assign(latter);
        f.index += 1;
        l.index += 1;
        this.pairs.set(`${f.id}:${l.id}`, { former, latter });
        return this;
    }
    has(former, latter) {
        return this.pairs.has(`${this.map.get(former)?.id}:${this.map.get(latter)?.id}`);
    }
    delete(former, latter) {
        const f = this.map.get(former), l = this.map.get(latter);
        if (!(f && l))
            return false;
        if (f.id === l.id) {
            const id = f.id;
            f.index -= 1;
            if (f.index === 0)
                this.map.delete(former);
            return this.pairs.delete(id.toString());
        }
        f.index -= 1;
        if (f.index === 0)
            this.map.delete(former);
        l.index -= 1;
        if (l.index === 0)
            this.map.delete(latter);
        return this.pairs.delete(`${f.id}:${l.id}`);
    }
    get size() {
        return this.pairs.size;
    }
    forEach(fn) {
        this.pairs.forEach(value => fn(value.former, value.latter));
    }
    [Symbol.iterator]() {
        const iter = this.pairs[Symbol.iterator]();
        return {
            next() {
                const next = iter.next();
                if (next.done)
                    return { value: null, done: true };
                return { value: next.value, done: false };
            }
        };
    }
}
export class UnorderedPairSet {
    constructor(entries) {
        this.map = new Map();
        this.counter = 0;
        this.pairs = new Map();
        if (entries)
            for (const pair of entries)
                this.add(pair.former, pair.latter);
    }
    assign(object) {
        if (this.map.has(object))
            return this.map.get(object);
        this.counter += 1;
        const r = { index: 0, id: this.counter };
        this.map.set(object, r);
        return r;
    }
    add(former, latter) {
        if (former === latter) {
            const addr = this.assign(former);
            addr.index += 1;
            this.pairs.set(addr.id.toString(), { former, latter });
        }
        else {
            const f = this.assign(former), l = this.assign(latter);
            f.index += 1;
            l.index += 1;
            if (f.id < l.id)
                this.pairs.set(`${f.id}:${l.id}`, { former, latter });
            else
                this.pairs.set(`${l.id}:${f.id}`, { former: latter, latter: former });
        }
        return this;
    }
    has(former, latter) {
        if (former === latter)
            return this.pairs.has(`${this.map.get(former)?.id}`);
        else {
            const f = this.map.get(former), l = this.map.get(latter);
            if (!(f && l))
                return false;
            return this.pairs.has(f.id < l.id ? `${f.id}:${l.id}` : `${l.id}:${f.id}`);
        }
    }
    delete(former, latter) {
        const f = this.map.get(former), l = this.map.get(latter);
        if (!(f && l))
            return false;
        if (f.id === l.id) {
            const id = f.id;
            f.index -= 1;
            if (f.index === 0)
                this.map.delete(former);
            return this.pairs.delete(id.toString());
        }
        f.index -= 1;
        if (f.index === 0)
            this.map.delete(former);
        l.index -= 1;
        if (l.index === 0)
            this.map.delete(latter);
        return this.pairs.delete(f.id < l.id ? `${f.id}:${l.id}` : `${l.id}:${f.id}`);
    }
    get size() {
        return this.pairs.size;
    }
    forEach(fn) {
        this.pairs.forEach(value => fn(value.former, value.latter));
    }
    [Symbol.iterator]() {
        const iter = this.pairs[Symbol.iterator]();
        return {
            next() {
                const next = iter.next();
                if (next.done)
                    return { value: null, done: true };
                return { value: next.value, done: false };
            }
        };
    }
}
export class BiMap {
    constructor() {
        this.map = new Map();
        this.inverse = new Map();
    }
    set(key, value) {
        let repeated = false;
        if (this.map.has(key)) {
            const _value = this.map.get(key);
            this.inverse.delete(_value);
            repeated = true;
        }
        if (this.inverse.has(value)) {
            const _key = this.inverse.get(value);
            this.map.delete(_key);
            repeated = false;
        }
        this.map.set(key, value);
        this.inverse.set(value, key);
        return repeated;
    }
    key(value) {
        return this.inverse.get(value);
    }
    value(key) {
        return this.map.get(key);
    }
    hasKey(key) {
        return this.map.has(key);
    }
    hasValue(value) {
        return this.inverse.has(value);
    }
    contain(key, value) {
        return this.map.has(key) && this.inverse.has(value) && this.map.get(key) === value;
    }
    removeKey(key) {
        const value = this.map.get(key);
        return this.map.delete(key) && this.inverse.delete(value);
    }
    removeValue(value) {
        const key = this.inverse.get(value);
        return this.map.delete(key) && this.inverse.delete(value);
    }
    delete(key, value) {
        if (!this.contain(key, value))
            return false;
        this.map.delete(key);
        this.inverse.delete(value);
        return true;
    }
    forEach(fn) {
        this.map.forEach((value, key) => fn(key, value));
    }
    [Symbol.iterator]() {
        const iter = this.map[Symbol.iterator]();
        return {
            next() {
                const next = iter.next();
                if (next.done)
                    return { value: null, done: true };
                return { value: next.value, done: false };
            }
        };
    }
}
