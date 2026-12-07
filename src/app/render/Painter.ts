/**
 * Drawing routines ported from the draft, grouped into the renderer hierarchy
 * used by `StageRenderer`. Hand maintained: draw in world coordinates, the
 * stage renderer applies the camera transform once per frame.
 */
import type { CanvasView } from '../CanvasView.js'
import type { Game } from '../Game.js'

export class Painter {
    protected readonly game: Game
    protected readonly view: CanvasView

    public constructor(game: Game, view: CanvasView) {
        this.game = game
        this.view = view
    }

    public block(color: string | CanvasGradient | CanvasPattern, x: number, y: number, w: number, h: number): void {
        this.view.ctx.fillStyle = color
        this.view.ctx.fillRect(Math.round(x), Math.round(y), w, h)
    }

    public polygon(color: string | CanvasGradient | CanvasPattern, points: readonly (readonly number[])[]): void {
        this.view.ctx.fillStyle = color
        this.view.ctx.beginPath()
        points.forEach(([x, y], index) => index ? this.view.ctx.lineTo(Math.round(x), Math.round(y)) : this.view.ctx.moveTo(Math.round(x), Math.round(y)))
        this.view.ctx.closePath()
        this.view.ctx.fill()
    }

    public label(text: string, x: number, y: number, size: number, color: string | CanvasGradient): void {
        this.view.ctx.fillStyle = color
        this.view.ctx.font = `bold ${size}px "Microsoft YaHei", sans-serif`
        this.view.ctx.textAlign = "center"
        this.view.ctx.fillText(text, x, y)
    }

    public seeded(n: number): number {

        const value = Math.sin(n * 127.1 + 17.73) * 43758.5453
        return value - Math.floor(value)
    }
}
