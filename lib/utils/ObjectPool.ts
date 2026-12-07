// @ts-nocheck
export interface Recyclable<Args extends any[]> {
    construct(...args: Args): void
    recycle?(): void
}

export type RecyclableObjectCreator<T> = T extends Recyclable<infer _Args> ? new () => T : never

type ConstructorArgs<T> = T extends Recyclable<infer Args> ? Args : never

export class ObjectPool<T extends Recyclable<any[]>> {
    private pools: T[][]
    private RecyclableObject: RecyclableObjectCreator<T>
    private pageSize: number
    private pageLimit: number

    public static defaultPageSize: number = 1000

    public constructor(RecyclableObject: RecyclableObjectCreator<T>, pageLimit: number, size: number = 0, pageSize: number = ObjectPool.defaultPageSize) {
        this.RecyclableObject = RecyclableObject
        this.pools = []
        this.pageSize = pageSize
        this.pageLimit = pageLimit
        this.embrace(size)
    }

    public get size(): number {
        return this.pools.reduce((p, c) => p + c.length, 0)
    }

    public allocate(...args: ConstructorArgs<T>): T {
        let object: T = null
        if (!this.pools.length) object = new this.RecyclableObject() as T
        else {
            const last = this.pools[this.pools.length - 1]
            object = last.pop()
            if (!last.length) this.pools.pop()
        }
        object.construct(...args)
        return object
    }

    public recycle(object: T): void
    public recycle(objects: T[]): void

    public recycle(objects: T | T[]): void {
        if (objects instanceof this.RecyclableObject) objects = [objects as any]
        if (!objects.length) return
        if (objects[0].recycle) for (const object of objects) object.recycle()
        let i = 0
        if (this.pools.length) {
            const last = this.pools[this.pools.length - 1], start = last.length, delta = this.pageSize - start
            if (delta < objects.length) {
                for (; i < delta; i++)last[start + i] = objects[i]
                if (this.pools.length === this.pageLimit) return
            }
            else {
                for (; i < objects.length; i++)last[start + i] = objects[i]
                return
            }
        }
        while (true) {
            if (this.pools.length === this.pageLimit) return
            const next = i + this.pageSize
            if (next < objects.length) {
                this.pools.push(objects.slice(i, next))
                i += this.pageSize
            }
            else {
                this.pools.push(objects.slice(i, objects.length))
                return
            }
        }
    }

    public ensure(size: number): void {
        const delta = size - this.size
        if (delta > 0) this.embrace(delta)
    }

    public embrace(size: number): void {
        if (this.pools.length) {
            const last = this.pools[this.pools.length - 1], start = last.length, delta = this.pageSize - start
            if (delta > 0) {
                if (size > delta) {
                    for (let i = 0; i < delta; i++)last[start + i] = new this.RecyclableObject() as T
                    size -= delta
                }
                else {
                    for (let i = 0; i < size; i++)last[start + i] = new this.RecyclableObject() as T
                    return
                }
            }
        }
        while (true) if (size > this.pageSize) {
            const pool: T[] = new Array(this.pageSize)
            for (let j = 0; j < this.pageSize; j++)pool[j] = new this.RecyclableObject() as T
            this.pools.push(pool)
            size -= this.pageSize
        }
        else {
            const pool: T[] = new Array(size)
            for (let j = 0; j < size; j++)pool[j] = new this.RecyclableObject() as T
            this.pools.push(pool)
            return
        }
    }
}