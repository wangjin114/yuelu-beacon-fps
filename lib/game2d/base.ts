export enum GameObjectState {
    born = 0,
    mounted,
    dead,
    destroyed,
    freed
}

export class GameObject {
    public tag: string
    public state: GameObjectState

    public constructor() {
        this.tag = 'object'
        this.state = GameObjectState.born
    }

    public ondestroyed(): Promise<void> | void { }

    public mount(): Promise<void> | void { }

    public update(): void { }

    public destroy(): void {
        this.state = GameObjectState.dead
    }

    public static update(o: GameObject): Promise<void> | void {
        let promise: void | Promise<void>
        if (o.state === GameObjectState.born) {
            o.state = GameObjectState.mounted
            promise = o.mount()
        }
        if (o.state === GameObjectState.mounted) o.update()
        return promise
    }

    public static filter(o: GameObject): void {
        if (o.state === GameObjectState.dead) {
            o.state = GameObjectState.destroyed
            const promise = o.ondestroyed()
            if (promise instanceof Promise) promise.then(() => o.state = GameObjectState.freed)
            else o.state = GameObjectState.freed
        }
    }
}

export async function wait(delay: number): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, delay))
}

export async function loop(fn: (index: number) => any, time: number): Promise<void>
export async function loop(fn: (index: number) => any, time: number, delay: number): Promise<void>

export async function loop(fn: (index: number) => any, time: number, delay?: number): Promise<void> {
    if (typeof delay === 'number') for (let i = 0; i < time; i++) {
        await fn(i)
        await wait(delay)
    }
    else for (let i = 0; i < time; i++) await fn(i)
}