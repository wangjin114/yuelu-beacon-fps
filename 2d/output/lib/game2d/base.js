export var GameObjectState;
(function (GameObjectState) {
    GameObjectState[GameObjectState["born"] = 0] = "born";
    GameObjectState[GameObjectState["mounted"] = 1] = "mounted";
    GameObjectState[GameObjectState["dead"] = 2] = "dead";
    GameObjectState[GameObjectState["destroyed"] = 3] = "destroyed";
    GameObjectState[GameObjectState["freed"] = 4] = "freed";
})(GameObjectState || (GameObjectState = {}));
export class GameObject {
    constructor() {
        this.tag = 'object';
        this.state = GameObjectState.born;
    }
    ondestroyed() { }
    mount() { }
    update() { }
    destroy() {
        this.state = GameObjectState.dead;
    }
    static update(o) {
        let promise;
        if (o.state === GameObjectState.born) {
            o.state = GameObjectState.mounted;
            promise = o.mount();
        }
        if (o.state === GameObjectState.mounted)
            o.update();
        return promise;
    }
    static filter(o) {
        if (o.state === GameObjectState.dead) {
            o.state = GameObjectState.destroyed;
            const promise = o.ondestroyed();
            if (promise instanceof Promise)
                promise.then(() => o.state = GameObjectState.freed);
            else
                o.state = GameObjectState.freed;
        }
    }
}
export async function wait(delay) {
    await new Promise(resolve => setTimeout(resolve, delay));
}
export async function loop(fn, time, delay) {
    if (typeof delay === 'number')
        for (let i = 0; i < time; i++) {
            await fn(i);
            await wait(delay);
        }
    else
        for (let i = 0; i < time; i++)
            await fn(i);
}
