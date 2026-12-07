export class ObjectPool {
    constructor(RecyclableObject, pageLimit, size = 0, pageSize = ObjectPool.defaultPageSize) {
        this.RecyclableObject = RecyclableObject;
        this.pools = [];
        this.pageSize = pageSize;
        this.pageLimit = pageLimit;
        this.embrace(size);
    }
    get size() {
        return this.pools.reduce((p, c) => p + c.length, 0);
    }
    allocate(...args) {
        let object = null;
        if (!this.pools.length)
            object = new this.RecyclableObject();
        else {
            const last = this.pools[this.pools.length - 1];
            object = last.pop();
            if (!last.length)
                this.pools.pop();
        }
        object.construct(...args);
        return object;
    }
    recycle(objects) {
        if (objects instanceof this.RecyclableObject)
            objects = [objects];
        if (!objects.length)
            return;
        if (objects[0].recycle)
            for (const object of objects)
                object.recycle();
        let i = 0;
        if (this.pools.length) {
            const last = this.pools[this.pools.length - 1], start = last.length, delta = this.pageSize - start;
            if (delta < objects.length) {
                for (; i < delta; i++)
                    last[start + i] = objects[i];
                if (this.pools.length === this.pageLimit)
                    return;
            }
            else {
                for (; i < objects.length; i++)
                    last[start + i] = objects[i];
                return;
            }
        }
        while (true) {
            if (this.pools.length === this.pageLimit)
                return;
            const next = i + this.pageSize;
            if (next < objects.length) {
                this.pools.push(objects.slice(i, next));
                i += this.pageSize;
            }
            else {
                this.pools.push(objects.slice(i, objects.length));
                return;
            }
        }
    }
    ensure(size) {
        const delta = size - this.size;
        if (delta > 0)
            this.embrace(delta);
    }
    embrace(size) {
        if (this.pools.length) {
            const last = this.pools[this.pools.length - 1], start = last.length, delta = this.pageSize - start;
            if (delta > 0) {
                if (size > delta) {
                    for (let i = 0; i < delta; i++)
                        last[start + i] = new this.RecyclableObject();
                    size -= delta;
                }
                else {
                    for (let i = 0; i < size; i++)
                        last[start + i] = new this.RecyclableObject();
                    return;
                }
            }
        }
        while (true)
            if (size > this.pageSize) {
                const pool = new Array(this.pageSize);
                for (let j = 0; j < this.pageSize; j++)
                    pool[j] = new this.RecyclableObject();
                this.pools.push(pool);
                size -= this.pageSize;
            }
            else {
                const pool = new Array(size);
                for (let j = 0; j < size; j++)
                    pool[j] = new this.RecyclableObject();
                this.pools.push(pool);
                return;
            }
    }
}
ObjectPool.defaultPageSize = 1000;
