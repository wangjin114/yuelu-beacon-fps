import { H, NARROW_WIDTH, WIDE_WIDTH } from '../Constants.js'
import { Vector2D, bound } from '../../../lib/game2d/math.js'
import { KeyboardListener } from '../../../lib/game2d/website/input.js'
import { DEFAULT_BINDINGS, loadBindings, saveBindings } from './KeyBindings.js'
import type { InputAction } from './KeyBindings.js'
import type { Game } from '../Game.js'

/** Pointer position used for aiming, already converted to world coordinates. */
export interface AimState {
    x: number
    y: number
    visible: boolean
    source: '' | 'canvas' | 'stick'
    stickAngle: number
    /** True once the right thumb pad passes its dead zone. */
    stickActive: boolean
    held: boolean
    pointer: number | null
}

/** Virtual joystick state driven by the left thumb pad. */
export interface MoveStickState {
    pointer: number | null
    direction: number
    upward: boolean
    downward: boolean
}

/** Thresholds of the left thumb pad, with hysteresis on each axis. */
const MOVE = {
    enter: .32,
    hold: .20,
    up: .58,
    upHold: .30,
    down: .62,
    downHold: .32,
    offAxis: 1.15,
    offAxisHold: .8,
    travel: 20
}

/** Thresholds of the right thumb pad. */
const AIM = {
    enter: .31,
    hold: .20,
    travel: 18
}

/**
 * Keyboard, mouse and touch input.
 *
 * Keyboard events come from the library `KeyboardListener`; the pointer helpers
 * below only translate DOM gestures into the two input snapshots.
 */
export class InputController {
    public readonly keys: Set<string>
    /** Keyboard layout, editable from the binding screen. */
    public readonly bindings: Record<InputAction, string>
    public readonly aim: AimState
    public readonly moveStick: MoveStickState

    private readonly game: Game
    private readonly keyboard: KeyboardListener

    public constructor(game: Game) {
        this.game = game
        this.keys = new Set<string>()
        this.bindings = loadBindings()
        this.aim = {
            x: 530, y: 390, visible: false, source: '', stickAngle: 0,
            stickActive: false, held: false, pointer: null
        }
        this.moveStick = { pointer: null, direction: 0, upward: false, downward: false }
        this.keyboard = new KeyboardListener()
    }

    /** Key code bound to one gameplay action. */
    public keyFor(action: InputAction): string {
        return this.bindings[action]
    }

    /** True while the key bound to an action is held. */
    public held(action: InputAction): boolean {
        return this.keys.has(this.bindings[action])
    }

    /** Bind an action, swapping with whichever action already owned the key. */
    public setBinding(action: InputAction, code: string): void {
        if (!code) return
        const previous = this.bindings[action]
        for (const other of Object.keys(this.bindings) as InputAction[]) {
            if (this.bindings[other] === code) this.bindings[other] = previous
        }
        this.bindings[action] = code
        saveBindings(this.bindings)
    }

    /** Put every action back on its default key. */
    public resetBindings(): void {
        Object.assign(this.bindings, DEFAULT_BINDINGS)
        saveBindings(this.bindings)
    }

    /** Reset every held input, used on screen transitions. */
    public clear(): void {
        this.keys.clear()
        this.releaseMoveStick()
        this.game.jump = false
        if (this.game.player) this.game.player.jumpBuffer = 0
        this.releaseAim()
    }

    public releaseMoveStick(): void {
        const stick = this.moveStick
        stick.pointer = null
        stick.direction = 0
        stick.upward = false
        stick.downward = false
        const pad = this.game.view.movementPad
        pad.classList.toggle('held', false)
        pad.style.removeProperty('--move-x')
        pad.style.removeProperty('--move-y')
    }

    public releaseAim(): void {
        const aim = this.aim
        aim.held = false
        aim.stickActive = false
        aim.pointer = null
        aim.source = ''
        aim.visible = false
        this.game.weaponWaitRelease = false
        const pad = this.game.view.aimPad
        pad.classList.toggle('held', false)
        pad.style.removeProperty('--aim-x')
        pad.style.removeProperty('--aim-y')
    }

    /** Number of touch pads currently visible, used for the hint copy. */
    public get touchControlsVisible(): boolean {
        return getComputedStyle(this.game.view.touchControls).display !== 'none'
    }

    /** Re-fit the canvas after a rotation and re-clamp the camera. */
    public fitCanvas(): void {
        const view = this.game.view
        const width = view.portrait.matches ? NARROW_WIDTH : WIDE_WIDTH
        view.resize(width)
        this.game.camera.resize(this.game.level.end, width)
        this.clear()
    }

    /** Normalised offset of a thumb gesture inside its pad, in -1..1. */
    private stickVector(event: PointerEvent, pad: HTMLElement): Vector2D {
        const rect = pad.getBoundingClientRect()
        const radius = Math.min(rect.width, rect.height) / 2 || 1
        const offset = new Vector2D(
            (event.clientX - rect.left - rect.width / 2) / radius,
            (event.clientY - rect.top - rect.height / 2) / radius
        )
        const length = Math.max(1, offset.mag)
        return offset.div(length)
    }

    private aimAt(event: PointerEvent): void {
        const game = this.game
        const rect = game.view.canvas.getBoundingClientRect()
        // Pointer events arrive in canvas space; the aim state is world space so
        // gameplay code never has to know where the camera happens to be.
        const screenX = bound((event.clientX - rect.left) * game.width / rect.width, 0, game.width)
        this.aim.x = game.camera.x + screenX
        this.aim.y = bound((event.clientY - rect.top) * H / rect.height, 0, H)
        this.aim.visible = true
    }

    private beginAim(event: PointerEvent, source: 'canvas' | 'stick', update: (e: PointerEvent) => void): void {
        const game = this.game
        if (event.button !== 0 || game.mode !== 'playing' || this.aim.held) return
        ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
        this.aim.pointer = event.pointerId
        this.aim.source = source
        this.aim.held = true
        update(event)
        if (game.player.cooldown <= 0) game.player.attack()
    }

    private releasePointer(event: PointerEvent): void {
        if (this.aim.held && this.aim.pointer === event.pointerId) {
            const mouseRelease = this.aim.source === 'canvas'
                && event.pointerType === 'mouse'
                && event.type === 'pointerup'
            if (mouseRelease) {
                this.aim.pointer = null
                this.aim.held = false
                this.game.weaponWaitRelease = false
            } else {
                this.releaseAim()
            }
        }
        if (this.moveStick.pointer === event.pointerId) this.releaseMoveStick()
    }

    private steer(event: PointerEvent): void {
        const pad = this.game.view.movementPad
        const vector = this.stickVector(event, pad)
        pad.style.setProperty('--move-x', `${vector.x * MOVE.travel}px`)
        pad.style.setProperty('--move-y', `${vector.y * MOVE.travel}px`)

        const stick = this.moveStick
        const horizontal = Math.sign(vector.x)
        const threshold = stick.direction === horizontal ? MOVE.hold : MOVE.enter
        stick.direction = Math.abs(vector.x) >= threshold ? horizontal : 0

        // A mostly horizontal drag steers without triggering jump or crawl.
        const up = -vector.y >= (stick.upward ? MOVE.upHold : MOVE.up)
            && -vector.y >= Math.abs(vector.x) * (stick.upward ? MOVE.offAxisHold : MOVE.offAxis)
        const down = vector.y >= (stick.downward ? MOVE.downHold : MOVE.down)
            && vector.y >= Math.abs(vector.x) * (stick.downward ? MOVE.offAxisHold : MOVE.offAxis)
        if (up && !stick.upward) this.game.jump = true
        stick.upward = up
        stick.downward = down
    }

    private aimStick(event: PointerEvent): void {
        const pad = this.game.view.aimPad
        const vector = this.stickVector(event, pad)
        this.aim.stickActive = vector.mag >= (this.aim.stickActive ? AIM.hold : AIM.enter)
        if (this.aim.stickActive) this.aim.stickAngle = Math.atan2(vector.y, vector.x)
        const travel = this.aim.stickActive ? AIM.travel : 0
        pad.style.setProperty('--aim-x', `${vector.x * travel}px`)
        pad.style.setProperty('--aim-y', `${vector.y * travel}px`)
        this.aim.visible = true
    }

    /** True when `code` belongs to one of the rebindable actions. */
    private handles(code: string): boolean {
        return Object.values(this.bindings).includes(code)
    }

    /** Install every listener once, at startup. */
    public bind(): void {
        const game = this.game
        const view = game.view

        this.keyboard.keydown.add(event => {
            if (event.code === this.keyFor('pause') && !event.repeat) {
                if (game.mode === 'intro') game.director.finishStory()
                else game.director.togglePause()
                return
            }
            if (game.mode !== 'playing' || !this.handles(event.code)) return
            event.preventDefault()
            if (event.code === this.keyFor('guard')) {
                if (!event.repeat) game.hud.raiseCrestShield()
                return
            }
            if (event.code === this.keyFor('rocket')) {
                if (!event.repeat) game.hud.toggleRocket()
                return
            }
            if (event.code === this.keyFor('special')) {
                if (!event.repeat && game.specialAmmo) {
                    game.hud.selectEquipment(game.specialArmed ? 'rifle' : 'special')
                }
                return
            }
            this.keys.add(event.code)
            if (event.code === this.keyFor('jump') && !event.repeat) game.jump = true
        })
        this.keyboard.keyup.add(event => this.keys.delete(event.code))

        window.addEventListener('blur', () => {
            if (game.mode === 'playing' && game.net.canPause) game.director.togglePause()
        })
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && game.mode === 'playing' && game.net.canPause) {
                game.director.togglePause()
            }
        })

        view.canvas.addEventListener('pointermove', event => {
            if (game.mode !== 'playing') return
            const dragging = this.aim.held
                ? this.aim.source === 'canvas' && this.aim.pointer === event.pointerId
                : event.pointerType === 'mouse'
            if (!dragging) return
            this.aim.source = 'canvas'
            this.aimAt(event)
        })
        view.canvas.addEventListener('pointerdown', event => this.beginAim(event, 'canvas', e => this.aimAt(e)))
        view.canvas.addEventListener('pointerleave', () => {
            if (!this.aim.held && this.aim.source === 'canvas') this.aim.visible = false
        })

        view.movementPad.addEventListener('pointerdown', event => {
            if (game.mode !== 'playing' || event.button !== 0 || this.moveStick.pointer !== null) return
            event.preventDefault()
            ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
            this.moveStick.pointer = event.pointerId
            view.movementPad.classList.toggle('held', true)
            this.steer(event)
        })
        view.movementPad.addEventListener('pointermove', event => {
            if (this.moveStick.pointer === event.pointerId) this.steer(event)
        })

        view.aimPad.addEventListener('pointerdown', event => {
            if (game.mode !== 'playing' || event.button !== 0 || this.aim.held) return
            this.aim.stickAngle = game.player.angle
            this.beginAim(event, 'stick', e => this.aimStick(e))
            if (this.aim.source === 'stick') {
                event.preventDefault()
                view.aimPad.classList.toggle('held', true)
            }
        })
        view.aimPad.addEventListener('pointermove', event => {
            if (this.aim.source === 'stick' && this.aim.pointer === event.pointerId) this.aimStick(event)
        })

        for (const widget of [view.canvas, view.aimPad, view.movementPad]) {
            widget.addEventListener('lostpointercapture', event => this.releasePointer(event))
        }
        window.addEventListener('pointerup', event => this.releasePointer(event))
        window.addEventListener('pointercancel', event => this.releasePointer(event))

        view.portrait.addEventListener('change', () => this.fitCanvas())
        this.fitCanvas()
    }
}
