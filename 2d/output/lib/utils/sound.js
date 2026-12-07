// @ts-nocheck
export class Sound {
    constructor(ctx, buffer) {
        this.ctx = ctx;
        this._loader = new Promise(res => this.ctx.decodeAudioData(buffer).then(audiobuffer => {
            this.buffer = audiobuffer;
            res();
        }));
        this.start = 0;
        this.offset = 0;
        this.playing = false;
    }
    get loader() {
        return this._loader;
    }
    play() {
        if (this.playing)
            return;
        if (this.source) {
            this.source.stop();
            this.source.disconnect();
        }
        this.source = this.ctx.createBufferSource();
        this.source.loop = this._loop;
        this.source.buffer = this.buffer;
        this.source.connect(this.ctx.destination);
        this.start = this.ctx.currentTime;
        const endp = new Promise(res => this.source.onended = () => {
            this.playing = false;
            this.offset = 0;
            this.start = 0;
            this.source?.disconnect();
            this.source = null;
            res();
        });
        this.source.start(0, this.offset);
        this.playing = true;
        return endp;
    }
    get paused() {
        return !this.playing;
    }
    pause() {
        if (!this.playing || !this.source)
            return;
        this.offset += this.ctx.currentTime - this.start;
        this.source.stop();
        this.source.disconnect();
        this.source = null;
        this.playing = false;
    }
    replay(time = 0) {
        this.pause();
        this.offset = time;
        return this.play();
    }
    get loop() {
        return this._loop;
    }
    set loop(value) {
        this._loop = value;
        if (this.source)
            this.source.loop = value;
    }
    create() {
        const source = this.ctx.createBufferSource();
        source.buffer = this.buffer;
        source.connect(this.ctx.destination);
        const endp = new Promise(res => source.onended = () => {
            source.disconnect();
            res();
        });
        source.start();
        return endp;
    }
}
export class SoundContext {
    constructor(provider) {
        this.ctx = new AudioContext();
        this.sounds = new Map();
        this.provider = provider || this.getDefaultProvider();
    }
    getDefaultProvider() {
        return {
            id: url => url,
            get: async (url) => {
                const buffer = await (await fetch(url, { method: 'GET' })).arrayBuffer();
                const sound = new Sound(this.ctx, buffer);
                await sound.loader;
                return sound;
            }
        };
    }
    async get(url) {
        const id = this.provider.id(url);
        if (this.sounds.has(id))
            return this.sounds.get(id);
        const sound = await this.provider.get(url);
        this.sounds.set(id, sound);
        return sound;
    }
    async play(url) {
        return (await this.get(url)).play();
    }
    pause(url) {
        this.sounds.get(this.provider.id(url))?.pause();
    }
    async replay(url, time = 0) {
        this.pause(url);
        return (await this.get(url)).replay(time);
    }
    async create(url) {
        return (await this.get(url)).create();
    }
    suspend() {
        return this.ctx.suspend();
    }
    resume() {
        return this.ctx.resume();
    }
}
