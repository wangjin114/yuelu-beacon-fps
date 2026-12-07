import { MAX_REVIVES } from './Constants.js'
import { STORIES } from './Data.js'
import { Game } from './Game.js'
import { ModScreen } from './mods/ModScreen.js'
import { NetScreen } from './net/NetScreen.js'
import { KeyMapScreen } from './systems/KeyMapScreen.js'

/**
 * Application shell.
 *
 * Mirrors the reference project: a single `App` singleton owns the frame loop
 * and wires the DOM controls, while `Game` owns the simulation.
 */
export class App {
    public readonly game: Game
    /** LAN lobby; built with the rest of the UI so it can report link state. */
    public netScreen: NetScreen | null
    /** Keyboard layout editor opened from the masthead. */
    public keyScreen: KeyMapScreen | null
    /** Mod picker opened from the masthead. */
    public modScreen: ModScreen | null
    private running: boolean
    private last: number

    private constructor() {
        this.game = new Game()
        this.netScreen = null
        this.keyScreen = null
        this.modScreen = null
        this.running = true
        this.last = 0
    }

    private static cached: App | null = null

    /** Lazily built so the script can be parsed before the DOM is ready. */
    public static get instance(): App {
        return (App.cached ??= new App())
    }

    /** Boot the world, bind every control and start the loop. */
    public main(): void {
        const game = this.game
        game.renderer.scenery.loadCampusPlates()
        game.loadLevel(0)
        game.input.bind()
        this.bindUI()
        // The lobby pauses an ongoing run so the world does not move behind it.
        let pausedByLobby = false
        this.netScreen = new NetScreen(
            game.net,
            () => {
                if (game.mode !== 'playing' || !game.net.canPause) return
                game.director.togglePause()
                pausedByLobby = true
            },
            () => {
                if (!pausedByLobby) return
                pausedByLobby = false
                if (game.mode === 'paused') game.director.togglePause()
            }
        )
        // The binding editor follows the same pause rules as the lobby.
        let pausedByKeys = false
        this.keyScreen = new KeyMapScreen(
            game.input,
            () => {
                if (game.mode !== 'playing' || !game.net.canPause) return
                game.director.togglePause()
                pausedByKeys = true
            },
            () => {
                if (!pausedByKeys) return
                pausedByKeys = false
                if (game.mode === 'paused') game.director.togglePause()
            }
        )
        // The mod picker shares the same pause rules as the other screens.
        let pausedByMods = false
        this.modScreen = new ModScreen(
            game.mods,
            () => {
                if (game.mode !== 'playing' || !game.net.canPause) return
                game.director.togglePause()
                pausedByMods = true
            },
            () => {
                if (!pausedByMods) return
                pausedByMods = false
                if (game.mode === 'paused') game.director.togglePause()
            }
        )
        // Advertise the manifest; nothing is loaded until the player picks it.
        void game.mods.discover('mods/mods.js').then(() => this.modScreen?.refresh())
        // A share link opens the lobby with the invite already filled in.
        this.netScreen.openFromUrl()
        game.director.changeMode('title')
        requestAnimationFrame(time => this.frame(time))
    }

    private frame(time: number): void {
        const game = this.game
        const delta = this.last ? Math.min((time - this.last) / 1000, .025) : 0
        this.last = time

        if (game.mode === 'intro') this.updateIntro(delta)
        else if (game.mode === 'playing') game.updatePlaying(delta)
        else if (game.mode === 'ending') game.director.updateEnding(delta)

        // One camera tick per frame for every mode: the view owns the visible
        // slice of the world, the renderer only reads it.
        game.camera.update()
        game.renderer.render(time / 1000)
        game.view.present()
        if (this.running) requestAnimationFrame(next => this.frame(next))
    }

    /** Advance the cinematic clock, following the video when it is playing. */
    private updateIntro(delta: number): void {
        const game = this.game
        const film = game.view.film
        if (game.filmState === 'playing' && film.currentTime > game.introTime) {
            game.introTime = film.currentTime
            game.filmWait = 0
        } else if (game.filmState === 'none') {
            game.introTime += delta
        } else {
            game.filmWait += delta
            if (game.filmWait > 1.5) game.director.stopFilm()
        }
        game.director.updateCaption()
        if (game.filmState === 'none' && game.introTime >= STORIES[game.director.storyIndex].duration) {
            game.director.finishStory()
        }
    }

    /** Wire the static controls declared in index.html. */
    private bindUI(): void {
        const game = this.game
        const view = game.view
        const track = view.soundtrack
        const file = view.byId<HTMLInputElement>('audio-file')

        track.addEventListener('error', () => game.audio.useFallback())

        view.byId('music').onclick = () => file.click()
        file.onchange = () => {
            const selected = file.files?.[0]
            if (!selected) return
            track.pause()
            if (game.audio.objectUrl) URL.revokeObjectURL(game.audio.objectUrl)
            game.audio.objectUrl = URL.createObjectURL(selected)
            track.src = game.audio.objectUrl
            game.audio.init()
            game.audio.sync()
        }

        view.byId('mute').onclick = () => {
            game.audio.init()
            game.muted = !game.muted
            game.audio.setMuted(game.muted)
            const button = view.byId('mute')
            button.textContent = game.muted ? '开启声音' : '静音'
            button.setAttribute('aria-pressed', String(game.muted))
        }

        view.byId('contrast').onclick = () => {
            game.highContrast = !game.highContrast
            view.byId('contrast').setAttribute('aria-pressed', String(game.highContrast))
            view.canvas.parentElement?.classList.toggle('high-contrast', game.highContrast)
        }

        view.film.addEventListener('playing', () => {
            if (game.mode !== 'intro' || !game.filmUrl || view.film.currentSrc !== game.filmUrl) return
            game.filmState = 'playing'
            game.filmWait = 0
            view.film.hidden = false
            view.byId('intro').classList.toggle('film-playing', true)
        })
        view.film.addEventListener('error', () => {
            if (game.filmUrl) game.director.stopFilm()
        })
        view.film.addEventListener('ended', () => {
            if (game.mode !== 'intro' || game.filmState !== 'playing') return
            // The drawn insert takes over from where the footage stops.
            game.introTime = Math.max(game.introTime, STORIES[game.director.storyIndex].footage)
            game.director.stopFilm()
            game.director.updateCaption()
        })

        for (const event of ['playing', 'pause', 'ended', 'error'] as const) {
            view.voice.addEventListener(event, () => game.audio.onVoiceChange())
        }

        view.byId('primary').onclick = () => {
            if (game.mode === 'paused') return game.director.togglePause()
            if (game.mode === 'lost') return game.director.retryCheckpoint()
            if (game.mode === 'cleared') {
                game.loadLevel(game.levelIndex + 1, {
                    elapsed: game.elapsed,
                    kills: game.kills,
                    score: game.score
                })
                game.director.beginStory()
                return
            }
            game.director.start()
        }
        view.byId('restart').onclick = () => game.director.retryCheckpoint()
        view.byId('secondary').onclick = () => {
            game.revivesRemaining = MAX_REVIVES
            game.loadLevel(0)
            game.director.changeMode('title')
            view.byId<HTMLButtonElement>('primary').focus({ preventScroll: true })
        }
        view.byId('skip').onclick = () => game.director.finishStory()
        view.byId('pause').onclick = () => game.director.togglePause()
        view.byId('rocket-touch').onclick = () => game.hud.cycleWeapon()
        view.byId('guard-touch').onclick = () => game.hud.raiseCrestShield()
    }
}
