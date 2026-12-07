// @ts-nocheck
export class Sound {
    private ctx: AudioContext
    private _loader: Promise<void>
    private source: AudioBufferSourceNode
    private buffer: AudioBuffer
    private start: number
    private offset: number
    private playing: boolean
    private _loop: boolean

    public constructor(ctx: AudioContext, buffer: ArrayBuffer) {
        this.ctx = ctx
        this._loader = new Promise<void>(res => this.ctx.decodeAudioData(buffer).then(audiobuffer => {
            this.buffer = audiobuffer
            res()
        }))
        this.start = 0
        this.offset = 0
        this.playing = false
    }

    public get loader(): Promise<void> {
        return this._loader
    }

    public play(): Promise<void> {
        if (this.playing) return

        if (this.source) {
            this.source.stop()
            this.source.disconnect()
        }

        this.source = this.ctx.createBufferSource()
        this.source.loop = this._loop
        this.source.buffer = this.buffer
        this.source.connect(this.ctx.destination)

        this.start = this.ctx.currentTime

        const endp = new Promise<void>(res => this.source.onended = () => {
            this.playing = false
            this.offset = 0
            this.start = 0
            this.source?.disconnect()
            this.source = null
            res()
        })

        this.source.start(0, this.offset)
        this.playing = true

        return endp
    }

    public get paused(): boolean {
        return !this.playing
    }

    public pause(): void {
        if (!this.playing || !this.source) return
        this.offset += this.ctx.currentTime - this.start
        this.source.stop()
        this.source.disconnect()
        this.source = null
        this.playing = false
    }

    public replay(time: number = 0): Promise<void> {
        this.pause()
        this.offset = time
        return this.play()
    }

    public get loop(): boolean {
        return this._loop
    }

    public set loop(value: boolean) {
        this._loop = value
        if (this.source) this.source.loop = value
    }

    public create(): Promise<void> {
        const source = this.ctx.createBufferSource()
        source.buffer = this.buffer
        source.connect(this.ctx.destination)

        const endp = new Promise<void>(res => source.onended = () => {
            source.disconnect()
            res()
        })

        source.start()
        return endp
    }
}

export interface SoundProvider {
    id(url: string): string
    get(url: string): Promise<Sound>
}

export class SoundContext {
    private ctx: AudioContext
    private sounds: Map<string, Sound>
    private provider: SoundProvider

    public constructor(provider?: SoundProvider) {
        this.ctx = new AudioContext()
        this.sounds = new Map()
        this.provider = provider || this.getDefaultProvider()
    }

    public getDefaultProvider(): SoundProvider {
        return {
            id: url => url,
            get: async url => {
                const buffer = await (await fetch(url, { method: 'GET' })).arrayBuffer()
                const sound = new Sound(this.ctx, buffer)
                await sound.loader
                return sound
            }
        }
    }

    private async get(url: string): Promise<Sound> {
        const id = this.provider.id(url)
        if (this.sounds.has(id)) return this.sounds.get(id)
        const sound = await this.provider.get(url)
        this.sounds.set(id, sound)
        return sound
    }

    public async play(url: string): Promise<void> {
        return (await this.get(url)).play()
    }

    public pause(url: string): void {
        this.sounds.get(this.provider.id(url))?.pause()
    }

    public async replay(url: string, time: number = 0): Promise<void> {
        this.pause(url)
        return (await this.get(url)).replay(time)
    }

    public async create(url: string): Promise<void> {
        return (await this.get(url)).create()
    }

    public suspend(): Promise<void> {
        return this.ctx.suspend()
    }

    public resume(): Promise<void> {
        return this.ctx.resume()
    }
}