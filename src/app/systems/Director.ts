import { EXIT_ENDINGS, FILM_URLS, PANELS, STORIES, voiceUrl } from '../Data.js'
import {
    DEATH_RESPAWN_DELAY, GROUND, NOTICE_DEFAULT, NOTICE_LONG, POINTS_PER_UNUSED_REVIVE,
    RESPAWN_INVINCIBLE, STORY_TITLE_HOLD, VOICE_SEEK_TOLERANCE
} from '../Constants.js'
import { keyLabel } from './KeyBindings.js'
import type { GameMode, RunReviewEntry } from '../Types.js'
import type { Game } from '../Game.js'

/**
 * Screen flow: title, cinematics, gameplay, ending.
 *
 * The director owns every transition between `GameMode` values, the overlay
 * copy, the story dialogue and its synthesised voice line, so gameplay code
 * never touches the panels directly.
 */
export class Director {
    private readonly game: Game
    private playingVoice: string

    public constructor(game: Game) {
        this.game = game
        this.playingVoice = ''
    }

    /** Chapter currently being played; the epilogue is the last entry. */
    public get storyIndex(): number {
        return this.game.epilogue ? STORIES.length - 1 : this.game.levelIndex
    }

    /** True while a story voice line is audible, used to duck the music. */
    public get voiceIsPlaying(): boolean {
        const game = this.game
        const voice = game.view.voice
        return game.mode === 'intro' && Boolean(this.playingVoice)
            && !game.muted && !voice.paused && !voice.ended
    }

    /** Switch screens and refresh every overlay, HUD and audio state. */
    public changeMode(next: GameMode, reviveBonus: number = 0): void {
        const game = this.game
        const view = game.view
        if (next !== 'intro') {
            if (game.filmState !== 'none') this.stopFilm()
            this.stopVoice()
        }
        const previous = game.mode
        game.mode = next
        // Returning to the title outside a room lets the player pick mods again.
        if (next === 'title' && !game.net.inSession) game.mods.unlock()
        game.input.clear()
        if (previous !== next) game.events.emit('mode:change', next, previous)

        view.byId('hud').hidden = next !== 'playing' && next !== 'paused'
        view.byId('intro').hidden = next !== 'intro'
        const pause = view.byId<HTMLButtonElement>('pause')
        pause.disabled = !game.net.canPause || (next !== 'playing' && next !== 'paused')
        pause.textContent = next === 'paused' ? '继续' : '暂停'
        pause.title = game.net.canPause ? '暂停' : '联机中不能暂停'

        view.canvas.parentElement?.classList.toggle('playing', next === 'playing')

        const panel = PANELS[next]
        const overlay = view.byId('overlay')
        overlay.hidden = !panel
        overlay.classList.toggle('title-screen', next === 'title')
        view.byId('title-run-info').hidden = next !== 'title'
        const startOptions = view.byId<HTMLDetailsElement>('start-options')
        startOptions.hidden = next !== 'title'
        if (next !== 'title') startOptions.open = false

        view.byId('secondary').hidden = next === 'title'
        const restart = view.byId<HTMLButtonElement>('restart')
        restart.hidden = next !== 'paused'
        restart.disabled = game.revivesRemaining === 0
        view.byId('touch-controls').classList.toggle('active', next === 'playing')

        const cleared = next === 'cleared' || next === 'won'
        const scoreSummary = view.byId('score-summary')
        scoreSummary.hidden = !cleared && next !== 'failed'
        this.showRunReview(cleared || next === 'failed')

        const awardSummary = view.byId('clear-awards')
        awardSummary.hidden = !cleared || !game.clearAwards
        if (!awardSummary.hidden && game.clearAwards) {
            const awards = game.clearAwards
            awardSummary.textContent = `本关用时 ${Math.floor(awards.seconds)} 秒 +${awards.time} 分`
                + ` · 余弹 ${awards.rounds} 发 +${awards.ammo} 分`
        }
        if (cleared) {
            const levelScore = game.score - game.levelStartScore - reviveBonus
            scoreSummary.textContent = `本关 ${levelScore} 分（含通关奖励 ${game.level.clearBonus}） · 总分 ${game.score}`
        } else if (next === 'failed') {
            scoreSummary.textContent = `总分 ${game.score} 分 · 击退 ${game.kills} 台训练机`
        }

        const reviveSummary = view.byId('revive-summary')
        reviveSummary.hidden = next !== 'won'
        if (next === 'won') {
            reviveSummary.textContent = `剩余 ${game.revivesRemaining} 次复活 · 奖励 +${reviveBonus} 分`
        }

        if (panel) {
            const [tag, title, description, action] = panel
            view.byId('tag').textContent = tag
            view.byId('heading').textContent = next === 'cleared' ? `${game.level.name}已通过` : title
            view.byId('description').textContent = next === 'won'
                ? `击退 ${game.kills} 台训练机 · 用时 ${Math.floor(game.elapsed)} 秒`
                : next === 'cleared'
                    ? `下一关 · ${game.mods.nextLevelName(game.levelIndex)}`
                    : next === 'lost'
                        ? `${game.lostMessage || description}还可复活 ${game.revivesRemaining} 次。`
                        : next === 'paused'
                            ? `按 ${keyLabel(game.input.keyFor('pause'))} 或点击继续。`
                            : description
            view.byId('primary').textContent = action
        }

        if (next !== 'playing') view.byId('banner').hidden = true
        game.hud.update()
        game.audio.sync()
    }

    /** Fill the retry summary shown on the clear and failure panels. */
    public showRunReview(visible: boolean): void {
        const review = this.game.view.byId<HTMLDetailsElement>('run-review')
        review.open = false
        review.hidden = !visible
        if (!visible) return

        const rows: HTMLElement[] = []
        this.game.runReview.forEach((entry: RunReviewEntry | null, index: number) => {
            if (!entry) return
            const ammo = entry.rounds === null ? '' : ` · 余弹 ${entry.rounds} 发`
            const list = document.createElement('li')
            list.textContent = `第 ${index + 1} 关 · 倒下 ${entry.downs.length} 次`
                + ` · 首领战重试 ${entry.bossRetries} 次${ammo}`
            if (entry.downs.length) {
                const detail = document.createElement('div')
                detail.textContent = entry.downs
                    .map(down => `${down.section} ${down.progress}%（${down.source}）`)
                    .join('、')
                list.append(detail)
            }
            rows.push(list)
        })
        this.game.view.byId('run-review-list').replaceChildren(...rows)
    }

    /** Show the transient banner for a few seconds. */
    public notice(message: string, seconds: number = NOTICE_DEFAULT): void {
        const banner = this.game.view.byId('banner')
        banner.textContent = message
        banner.hidden = false
        this.game.timer = seconds
    }

    /** Begin a fresh run from the title screen. */
    public start(): void {
        const game = this.game
        game.mods.lock()
        game.audio.init()
        game.audio.stopTransport(true)
        game.revivesRemaining = game.maxRevives
        game.loadLevel(0)
        const track = game.view.soundtrack
        if (track.readyState) track.currentTime = 0
        this.beginStory()
    }

    /** The local body ran out of shields. */
    public playerDown(): void {
        const game = this.game
        if (game.net.inSession) {
            // A shared world cannot stop for one player: the body stays down
            // for a moment, then gets back up at the host's checkpoint.
            this.notice(`护盾耗尽 · ${DEATH_RESPAWN_DELAY} 秒后从检查点复活`, DEATH_RESPAWN_DELAY)
            return
        }
        this.changeMode(game.revivesRemaining > 0 ? 'lost' : 'failed')
        game.view.byId<HTMLButtonElement>('primary').focus({ preventScroll: true })
    }

    /** Keep the pause button in sync when a peer joins or leaves. */    public refreshPauseButton(): void {
        const game = this.game
        const pause = game.view.byId<HTMLButtonElement>('pause')
        pause.disabled = !game.net.canPause || (game.mode !== 'playing' && game.mode !== 'paused')
        pause.title = game.net.canPause ? '暂停' : '联机中不能暂停'
    }

    /** Enter gameplay directly, used when a co-op session starts. */
    public enterWorld(): void {
        const game = this.game
        game.audio.init()
        if (game.mode !== 'playing') this.changeMode('playing')
    }

    /** Open the chapter that precedes a level. */
    public beginStory(finale: boolean = false): void {
        const game = this.game
        const view = game.view
        const story = STORIES[this.storyIndex]
        game.epilogue = finale
        game.introTime = 0
        game.storyBeat = -1
        view.byId('story-chapter').textContent = finale
            ? '虚构结局 · 合成配音'
            : `第 ${game.levelIndex + 1} 关 · 合成配音`
        view.byId('story-title').textContent = story.title
        view.byId('story-dialogue').hidden = true
        view.byId('film-location').hidden = true
        view.byId('intro').style.setProperty('--shot-accent', story.accent)
        view.byId('intro').classList.toggle('epilogue', finale)
        const skip = view.byId('skip')
        if (skip.firstChild) skip.firstChild.nodeValue = finale ? '跳过结局 ' : '跳过剧情 '
        this.changeMode('intro')
        this.updateCaption()
        this.playFilm()
        view.byId<HTMLButtonElement>('skip').focus({ preventScroll: true })
    }

    /** Start the level cinematic, silently, if the browser allows it. */
    public playFilm(): void {
        const game = this.game
        const film = game.view.film
        if (game.view.reduceMotion.matches || typeof film.play !== 'function') return
        try {
            const source = FILM_URLS[this.storyIndex]
            if (!source) return
            game.filmUrl = source
            game.filmState = 'loading'
            game.filmWait = 0
            film.muted = true
            film.src = source
            film.play().catch(() => {
                if (game.filmUrl === source) this.stopFilm()
            })
        } catch {
            this.stopFilm()
        }
    }

    /** Hide the cinematic and release its source. */
    public stopFilm(): void {
        const game = this.game
        const film = game.view.film
        game.filmState = 'none'
        film.hidden = true
        if (!game.filmUrl) return
        game.filmUrl = ''
        film.pause()
        film.removeAttribute('src')
        film.load()
    }

    /** Stop the current voice line, if any. */
    public stopVoice(): void {
        const voice = this.game.view.voice
        if (!this.playingVoice) return
        this.playingVoice = ''
        voice.pause()
        voice.removeAttribute('src')
        voice.load()
    }

    /** Play the voice line that belongs to the current story beat. */
    public syncVoice(): void {
        const game = this.game
        const voice = game.view.voice
        if (game.mode !== 'intro' || game.muted || game.storyBeat < 0) {
            this.stopVoice()
            return
        }
        const key = `${this.storyIndex}-${game.storyBeat}`
        if (key === this.playingVoice) return
        const source = voiceUrl(this.storyIndex, game.storyBeat)
        if (!source) return
        this.stopVoice()
        this.playingVoice = key
        voice.src = source
        const [cueTime] = STORIES[this.storyIndex].beats[game.storyBeat]
        if (game.introTime - cueTime > VOICE_SEEK_TOLERANCE) {
            voice.currentTime = game.introTime - cueTime
        }
        voice.play().catch((): void => undefined)
    }

    /** Player pressed skip, or the chapter finished. */
    public finishStory(): void {
        const game = this.game
        if (game.mode !== 'intro') return
        if (!game.epilogue) {
            this.beginMission()
            return
        }
        const bonus = game.revivesRemaining * POINTS_PER_UNUSED_REVIVE
        game.score += bonus
        this.changeMode('won', bonus)
        game.view.byId<HTMLButtonElement>('primary').focus({ preventScroll: true })
    }

    /** Leave the cinematic and hand control back to the player. */
    public beginMission(): void {
        const game = this.game
        if (game.mode !== 'intro') return
        this.changeMode('playing')
        this.notice(`第 ${game.levelIndex + 1} 关 · ${game.level.name}　${game.sections[0].hint}`, NOTICE_LONG)
        ;(document.activeElement as HTMLElement | null)?.blur()
    }

    /** Keep the location, dialogue and voice in sync with the story clock. */
    public updateCaption(): void {
        const game = this.game
        const story = STORIES[this.storyIndex]
        const view = game.view
        const location = story.locations.filter(([time]) => time <= game.introTime).pop()?.[1]
        const tag = view.byId('film-location')
        if (tag.textContent !== location) tag.textContent = location ?? ''
        tag.hidden = !location

        view.byId('story-title').hidden = game.introTime >= STORY_TITLE_HOLD
        let next = -1
        story.beats.forEach(([time], index) => {
            if (time <= game.introTime) next = index
        })
        if (next === game.storyBeat) return
        game.storyBeat = next
        if (next < 0) return
        const [, speaker, caption] = story.beats[next]
        view.byId('story-speaker').textContent = speaker
        view.byId('opening-caption').textContent = caption
        view.byId('story-dialogue').hidden = false
        this.syncVoice()
    }

    /** Toggle pause, used by Esc, the button and the blur handler. */
    public togglePause(): void {
        const game = this.game
        if (!game.net.canPause) {
            // A shared world cannot stop for one player.
            this.notice('联机中不能暂停', 2)
            return
        }
        if (game.mode === 'playing') {
            this.changeMode('paused')
            game.view.byId<HTMLButtonElement>('primary').focus({ preventScroll: true })
        } else if (game.mode === 'paused') {
            this.changeMode('playing')
            ;(document.activeElement as HTMLElement | null)?.blur()
        }
    }

    /** Restart from the last checkpoint, spending one revive. */
    public retryCheckpoint(): void {
        const game = this.game
        if (!game.revivesRemaining || (game.mode !== 'lost' && game.mode !== 'paused')) return
        game.revivesRemaining--
        if (game.enemies.some(enemy =>
            enemy.engaged && enemy.hp > 0 && Math.abs(enemy.x - game.player.x) < 500)) {
            game.runReview[game.levelIndex]!.bossRetries++
        }
        game.resetWorld(game.checkpoint.index)
        game.player.invincible = RESPAWN_INVINCIBLE
        this.changeMode('playing')
        this.notice(`复活保护 ${RESPAWN_INVINCIBLE} 秒 · ${game.sections[game.sectionIndex].hint}`, NOTICE_LONG)
        ;(document.activeElement as HTMLElement | null)?.blur()
    }

    /** Fly the camera to the exit and play the scripted demolition. */
    public updateEnding(delta: number): void {
        const game = this.game
        const previousTime = game.endingTime
        game.endingTime += delta
        game.player.animation.shield = Math.max(0, game.player.animation.shield - delta * 10)
        game.camera.glide(game.GOAL - game.width * .55, delta)
        game.updateSparks(delta)

        const ending = game.level.exit ?? EXIT_ENDINGS[game.levelIndex]
        if (ending) {
            for (const [at, offset, rise, radius, color] of ending.bursts) {
                if (previousTime < at && game.endingTime >= at) {
                    game.spawnBurst(game.GOAL + offset, GROUND - rise, color, radius > 100 ? 64 : 30)
                    game.audio.tone(game.levelIndex === 3 ? 67 : radius > 100 ? 25 : 38, .34, .1, 'triangle')
                }
            }
        }
        if (game.endingTime < (ending?.duration ?? 1.8)) return

        if (game.mods.isFinalLevel(game.levelIndex)) {
            this.beginStory(true)
            return
        }
        this.changeMode('cleared')
        game.view.byId<HTMLButtonElement>('primary').focus({ preventScroll: true })
        const notes = [72, 76, 79, 84]
        notes.forEach((note, index) => {
            const context = game.audio.audioContext
            if (context) game.audio.tone(note, .35, .07, 'triangle', context.currentTime + index * .105)
        })
    }
}
