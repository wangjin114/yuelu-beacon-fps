import { ASSETS } from './Data.js'
import { H, VOICE_VOLUME, WIDE_WIDTH } from './Constants.js'
import { CanvasPen2D, OffscreenCanvas } from '../../lib/game2d/website/canvas.js'

/**
 * Canvas and DOM bridge.
 *
 * The visible canvas is only ever written by `present()`; everything else is
 * drawn into an offscreen buffer supplied by `lib/game2d`, which keeps the
 * original top-left drawing coordinates while still going through the library's
 * pen abstraction.
 */
export class CanvasView {
    public readonly canvas: HTMLCanvasElement
    public readonly film: HTMLVideoElement
    public readonly soundtrack: HTMLAudioElement
    /** Synthesised story voice track. */
    public readonly voice: HTMLAudioElement
    public readonly movementPad: HTMLElement
    public readonly aimPad: HTMLElement
    public readonly touchControls: HTMLElement
    public readonly portrait: MediaQueryList
    public readonly reduceMotion: MediaQueryList
    public readonly schoolBadge: HTMLImageElement
    public readonly robotBadge: HTMLImageElement

    /** Library pen bound to the visible canvas. */
    public pen: CanvasPen2D
    /** Offscreen frame buffer every renderer draws into. */
    public buffer: OffscreenCanvas
    /** 2D context of the offscreen buffer. */
    public ctx: CanvasRenderingContext2D
    /** Current logical width, in game pixels. */
    public width: number
    /** Device pixels per game pixel: the frame is rasterised at screen density. */
    public scale: number

    public constructor() {
        this.canvas = this.byId<HTMLCanvasElement>('game')
        this.film = this.byId<HTMLVideoElement>('story-film')
        this.soundtrack = this.byId<HTMLAudioElement>('soundtrack')
        this.voice = this.byId<HTMLAudioElement>('story-voice')
        this.voice.volume = VOICE_VOLUME
        this.movementPad = this.byId('move-stick')
        this.aimPad = this.byId('aim-touch')
        this.touchControls = this.byId('touch-controls')
        this.portrait = matchMedia('(max-width: 600px) and (orientation: portrait)')
        this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')

        this.schoolBadge = new Image()
        this.schoolBadge.src = ASSETS.csuBadge
        this.robotBadge = new Image()
        this.robotBadge.src = ASSETS.schoolEmblem

        this.width = this.canvas.width || WIDE_WIDTH
        this.scale = 1
        // `resize` builds the pens and the frame buffer; they only exist once the
        // canvas is in the document and its displayed size is known.
        this.pen = new CanvasPen2D(this.canvas)
        this.buffer = new OffscreenCanvas(this.canvas, this.width, H, 1)
        this.ctx = this.buffer.pen.context
        this.resize(this.width)
        this.watchResize()
    }

    /** Typed `getElementById` for the static markup in index.html. */
    public byId<T extends HTMLElement = HTMLElement>(id: string): T {
        const element = document.getElementById(id)
        if (!element) throw new Error(`missing element #${id}`)
        return element as T
    }

    /**
     * Resize both canvases at once and rebuild the pens.
     *
     * `width` stays in logical game pixels: the camera, HUD and renderers all
     * work in that space, and the logic never changes with the window. The
     * backing stores, however, follow the displayed size times the device pixel
     * ratio, so a 960 wide frame is rasterised at 1440 or 1920 real pixels
     * instead of being stretched up from 960. Every drawing command keeps using
     * game pixels; the scale lives in the context transform.
     */
    public resize(width: number): void {
        this.width = width
        const ratio = window.devicePixelRatio || 1
        const shown = this.canvas.getBoundingClientRect().width || this.canvas.parentElement?.clientWidth || width
        // Three times is plenty for 540 logical rows and keeps the buffer small
        // enough to clear and blit every frame on a 4K screen.
        this.scale = Math.min(3, Math.max(1, shown * ratio / width))
        this.canvas.width = Math.round(width * this.scale)
        this.canvas.height = Math.round(H * this.scale)
        this.pen = new CanvasPen2D(this.canvas)
        this.pen.context.scale(this.scale, this.scale)
        this.pen.smoothimage = false
        // The buffer matches the visible canvas pixel for pixel, so `blit` is a
        // straight copy rather than an upscale.
        this.buffer = new OffscreenCanvas(this.canvas, width, H, this.scale)
        this.ctx = this.buffer.pen.context
        this.ctx.imageSmoothingEnabled = false
    }

    /** Follow window and monitor changes so the frame never gets stretched. */
    private watchResize(): void {
        let timer = 0
        const schedule = (): void => {
            window.clearTimeout(timer)
            timer = window.setTimeout(() => this.resize(this.width), 120)
        }
        window.addEventListener('resize', schedule)
        window.addEventListener('orientationchange', schedule)
    }

    /** Upload the finished frame to the visible canvas. */
    public present(): void {
        this.buffer.blit(this.pen)
    }
}
