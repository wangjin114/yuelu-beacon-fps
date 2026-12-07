import { BATTLE_MIX_PROFILES, CHIP_TRACKS } from '../Data.js'
import { COMBAT_SOUNDS } from '../Constants.js'
import type { Game } from '../Game.js'
import type { ImpactKind } from '../Types.js'

/** One looping soundtrack layer, with the filters of the battle stem. */
interface ChipLayer {
    gain: GainNode
    source: AudioBufferSourceNode
    lowpass?: BiquadFilterNode
    lowshelf?: BiquadFilterNode
}

/**
 * Music and sound effects.
 *
 * Short effects are synthesised through the Web Audio API. The three layer
 * chiptune soundtrack is decoded once, mixed by cue, and the battle stem is
 * filtered through a low pass plus a low shelf that open up as the run gets
 * harder. When Web Audio is unavailable a plain `<audio>` element takes over.
 */
export class AudioManager {
    private readonly game: Game
    private context: AudioContext | null
    private bus: GainNode | null
    private musicBus: DynamicsCompressorNode | null
    private muted: boolean
    private layers: Record<string, ChipLayer> | null
    private buffers: [string, AudioBuffer][] | null
    private cue: string
    private startedAt: number
    private offset: number
    private nativeFailed: boolean
    private loading: Promise<void> | null
    private failed: boolean
    private nativeCue: string
    /** Source currently loaded into the <audio> fallback. */
    private nativeSrc: string
    private bossHold: number
    private currentMix: number
    private lastCueAt: Map<string, number>
    /** Object URL of a user supplied replacement track. */
    public objectUrl: string

    public constructor(game: Game) {
        this.game = game
        this.context = null
        this.bus = null
        this.musicBus = null
        this.muted = false
        this.layers = null
        this.buffers = null
        this.cue = ''
        this.startedAt = 0
        this.offset = 0
        this.nativeFailed = false
        this.loading = null
        this.failed = false
        this.nativeCue = ''
        this.nativeSrc = ''
        this.bossHold = 0
        this.currentMix = -1
        this.lastCueAt = new Map()
        this.objectUrl = ''
    }

    public get isMuted(): boolean {
        return this.muted
    }

    /** Shared audio graph, exposed so the ending fanfare can be scheduled. */
    public get audioContext(): AudioContext | null {
        return this.context
    }

    public setMuted(value: boolean): void {
        this.muted = value
        this.sync()
    }

    /** Create (or resume) the shared audio graph. */
    public init(): void {
        const Constructor = window.AudioContext
        if (!this.context && Constructor) {
            this.context = new Constructor()
            this.bus = this.context.createGain()
            this.bus.gain.value = this.muted ? 0 : 1
            this.bus.connect(this.context.destination)

            this.musicBus = this.context.createDynamicsCompressor()
            this.musicBus.threshold.value = -17
            this.musicBus.knee.value = 21
            this.musicBus.ratio.value = 2.5
            this.musicBus.attack.value = .025
            this.musicBus.release.value = .24
            this.musicBus.connect(this.context.destination)
        }
        if (this.context?.state === 'suspended') void this.context.resume().catch((): void => undefined)
    }

    /** Ease an audio parameter toward a value without clicks. */
    private ramp(param: AudioParam, value: number, seconds: number): void {
        const context = this.context
        if (!context) return
        const now = context.currentTime
        if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now)
        else {
            const current = param.value
            param.cancelScheduledValues(now)
            param.setValueAtTime(current, now)
        }
        param.setTargetAtTime(value, now, seconds)
    }

    /** Play a short square/triangle tone at the given MIDI note. */
    public tone(
        note: number,
        duration: number,
        volume: number,
        type: OscillatorType,
        at?: number
    ): void {
        const context = this.context
        if (!context || this.muted || !this.bus) return
        const when = at ?? context.currentTime
        const oscillator = context.createOscillator()
        const gain = context.createGain()
        oscillator.type = type
        oscillator.frequency.value = 440 * 2 ** ((note - 69) / 12)
        gain.gain.setValueAtTime(volume, when)
        gain.gain.exponentialRampToValueAtTime(.0001, when + duration)
        oscillator.connect(gain).connect(this.bus)
        oscillator.start(when)
        oscillator.stop(when + duration)
    }

    /** Throttled combat feedback cue, keyed by the impact kind. */
    public playCombatCue(name: ImpactKind | 'coreReady' | 'waveWarning' | 'upperWarning'
        | 'middleWarning' | 'orbLock' | 'shieldRaise' | 'shieldBlock'): void {
        const context = this.context
        if (!context || this.muted) return
        const now = context.currentTime
        const sound = COMBAT_SOUNDS[name]
        if (now - (this.lastCueAt.get(name) ?? -Infinity) < sound.interval) return
        this.lastCueAt.set(name, now)
        for (const [note, time, volume, type, delay = 0] of sound.notes) {
            this.tone(note, time, volume, type as OscillatorType, now + delay)
        }
    }

    /** Decode the three soundtrack layers once. */
    private async load(): Promise<void> {
        const context = this.context
        if (!context || !this.canDecode) return
        const tracks = Object.entries(CHIP_TRACKS)
        this.buffers = await Promise.all(tracks.map(async ([name, url]): Promise<[string, AudioBuffer]> => {
            const response = await fetch(url)
            return [name, await context.decodeAudioData(await response.arrayBuffer())]
        }))
    }

    /**
     * `fetch` and `decodeAudioData` are unavailable on `file://`, so the page
     * falls back to the plain `<audio>` element there instead of erroring.
     */
    private get canDecode(): boolean {
        return typeof location === 'undefined' || location.protocol !== 'file:'
    }

    /** Which mix profile the current level should use. */
    private desiredMix(): number {
        return Math.min(BATTLE_MIX_PROFILES.length - 1, this.game.levelIndex + (this.bossHold > 0 ? 1 : 0))
    }

    /** Start the looping layers if they are not running yet. */
    private start(): void {
        const context = this.context
        if (!context || this.layers || !this.buffers) return
        this.startedAt = context.currentTime + .025
        const loopEnd = Math.min(...this.buffers.map(([, buffer]) => buffer.duration))
        this.offset %= loopEnd
        this.layers = {}
        this.currentMix = -1
        for (const [name, buffer] of this.buffers) {
            const source = context.createBufferSource()
            const gain = context.createGain()
            gain.gain.value = 0
            source.buffer = buffer
            source.loop = true
            source.loopEnd = loopEnd
            const layer: ChipLayer = { gain, source }
            if (name === 'battle') {
                const profile = BATTLE_MIX_PROFILES[this.desiredMix()]
                const lowpass = context.createBiquadFilter()
                lowpass.type = 'lowpass'
                lowpass.frequency.value = profile.brightness
                lowpass.Q.value = .42
                const lowshelf = context.createBiquadFilter()
                lowshelf.type = 'lowshelf'
                lowshelf.frequency.value = 180
                lowshelf.gain.value = profile.bass
                source.connect(lowpass).connect(lowshelf).connect(gain)
                layer.lowpass = lowpass
                layer.lowshelf = lowshelf
            } else {
                source.connect(gain)
            }
            gain.connect(this.musicBus ?? context.destination)
            source.start(this.startedAt, this.offset)
            this.layers[name] = layer
        }
    }

    /** Fade the layers out, remembering the playback offset. */
    public stopTransport(restart: boolean = false): void {
        const context = this.context
        if (this.layers && context) {
            const now = context.currentTime
            this.offset += Math.max(0, now - this.startedAt)
            for (const { gain, source, lowpass, lowshelf } of Object.values(this.layers)) {
                this.ramp(gain.gain, 0, .032)
                source.onended = () => {
                    source.disconnect()
                    lowpass?.disconnect()
                    lowshelf?.disconnect()
                    gain.disconnect()
                }
                source.stop(now + .13)
            }
            this.layers = null
        }
        if (restart) this.offset = 0
    }

    /** Cross-fade the layers towards the active cue and mix profile. */
    private mixCue(): void {
        if (!this.layers) return
        const profile = BATTLE_MIX_PROFILES[this.desiredMix()]
        const index = this.desiredMix()
        if (index !== this.currentMix) {
            const battle = this.layers.battle
            if (battle?.lowpass) this.ramp(battle.lowpass.frequency, profile.brightness, .31)
            if (battle?.lowshelf) this.ramp(battle.lowshelf.gain, profile.bass, .35)
            this.currentMix = index
        }
        const speaking = this.game.mode === 'intro' && this.game.director.voiceIsPlaying
        for (const [name, layer] of Object.entries(this.layers)) {
            const volume = this.game.mode === 'intro'
                ? (speaking ? .105 : .30)
                : name === 'battle' ? profile.gain : .51
            this.ramp(layer.gain.gain, this.cue === name ? volume : 0, speaking ? .075 : .22)
        }
    }

    /** Raise the mix while a robot fight is in progress. */
    public updateBattleMix(delta: number): void {
        if (!this.layers || this.cue !== 'battle') return
        const inFight = this.game.enemies.some(enemy =>
            enemy.engaged && enemy.hp > 0 && Math.abs(enemy.x - this.game.player.x) < 485)
        this.bossHold = inFight ? .72 : Math.max(0, this.bossHold - delta)
        if (this.desiredMix() !== this.currentMix) this.mixCue()
    }

    /** Resolve the cue that matches the current screen. */
    private resolveCue(): string {
        if (this.game.mode === 'intro') return this.game.epilogue ? 'victory' : 'opening'
        if (this.game.mode === 'playing') return 'battle'
        if (this.game.mode === 'ending' || this.game.mode === 'cleared' || this.game.mode === 'won') {
            return 'victory'
        }
        return ''
    }

    /** Keep music, mute state and the status label in sync with the screen. */
    public sync(): void {
        const track = this.game.view.soundtrack
        const cue = this.resolveCue()
        if (this.bus) this.bus.gain.value = !this.muted && cue ? 1 : 0
        this.cue = this.muted || this.objectUrl ? '' : cue
        if (!cue || this.objectUrl) this.stopTransport(this.game.mode === 'title')
        else this.start()
        this.mixCue()

        if (this.cue && this.context && this.canDecode && !this.loading) {
            this.loading = this.load().then(() => this.sync()).catch(() => {
                this.failed = true
                this.sync()
            })
        }

        this.updateTrackVolume()
        const useNative = !this.objectUrl && (this.failed || !this.context || !this.canDecode)
            && !this.nativeFailed
        if (useNative && cue && !this.muted) {
            try {
                const url = CHIP_TRACKS[cue as keyof typeof CHIP_TRACKS]
                if (this.nativeSrc !== url) {
                    this.nativeSrc = url
                    track.src = url
                }
                this.nativeCue = cue
            } catch {
                this.nativeFailed = true
            }
        }

        if ((this.objectUrl || (useNative && !this.nativeFailed)) && !this.muted && cue) {
            const source = track.src
            track.play().catch(error => {
                if (track.src === source && error.name !== 'AbortError' && error.name !== 'NotAllowedError') {
                    this.useFallback()
                }
            })
        } else {
            track.pause()
        }

        const suffix: Readonly<Record<string, string>> = { opening: '序曲', battle: '战斗', victory: '凯旋' }
        const label = this.muted ? '配乐已静音'
            : this.objectUrl ? '配乐：自选音频'
                : this.nativeFailed && (this.failed || !this.context) ? '配乐暂不可用'
                    : `配乐：《爽爽的中南》8-bit 完整曲${suffix[cue] ? ' · ' + suffix[cue] : ''}`
        this.game.view.byId('sound-status').textContent = label
    }

    /** Re-balance music after the story voice starts, pauses or ends. */
    public onVoiceChange(): void {
        this.updateTrackVolume()
        this.mixCue()
    }

    /** Duck the soundtrack under the story voice track. */
    public updateTrackVolume(): void {
        const track = this.game.view.soundtrack
        const mode = this.game.mode
        track.volume = mode === 'intro'
            ? (this.game.director.voiceIsPlaying ? .11 : .27)
            : mode === 'playing' ? .36 : .52
    }

    /** Drop a broken source and fall back to the shipped soundtrack. */
    public useFallback(): void {
        const track = this.game.view.soundtrack
        track.pause()
        if (this.objectUrl) {
            URL.revokeObjectURL(this.objectUrl)
            this.objectUrl = ''
        } else if (this.nativeCue) {
            this.nativeFailed = true
        }
        this.sync()
    }
}
