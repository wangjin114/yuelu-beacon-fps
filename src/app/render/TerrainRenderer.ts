/**
 * Drawing routines ported from the draft, grouped into the renderer hierarchy
 * used by `StageRenderer`. Hand maintained: draw in world coordinates, the
 * stage renderer applies the camera transform once per frame.
 */
import { GROUND, H } from '../Constants.js'
import { EXIT_ENDINGS } from '../Data.js'
import { bound } from '../../../lib/game2d/math.js'
import { SceneryRenderer } from './SceneryRenderer.js'
import type { CanvasView } from '../CanvasView.js'
import type { Game } from '../Game.js'

export class TerrainRenderer extends SceneryRenderer {

    public constructor(game: Game, view: CanvasView) {
        super(game, view)
    }

    public drawFloorSpan(left: number, right: number, factory: boolean): void {

        const x = Math.max(0, left)
        const width = Math.min(right, this.game.width) - x
        if (width <= 0) return
        const river = this.game.levelIndex === 3
        this.block(factory ? "#42363a" : river ? "#273e4c" : "#313b4d", x, GROUND, width, H - GROUND)
        this.block(factory ? "#bd8355" : river ? "#b9e4d9" : "#85949f", x, GROUND, width, 3)
        this.block(factory ? "#523f41" : river ? "#476b75" : "#49586a", x, GROUND + 3, width, 15)
        this.block(factory ? "#2e2c35" : "#242b3f", x, GROUND + 32, width, 3)
        this.block(factory ? "#332934" : "#22293a", x, GROUND + 70, width, H - GROUND - 70)
        const start = Math.floor((x - left) / 43)
        for (let index = start; left + index * 43 < right && left + index * 43 < this.game.width; index++) {
            const tile = left + index * 43
            const tileWidth = Math.min(35, right - tile)
            if (tileWidth < 3) break
            this.block(factory ? "#5c4544" : "#425065", tile + 1, GROUND + 19, tileWidth - 1, 11)
            this.block(factory ? "#8b5b4e" : "#5c6b7b", tile + 4, GROUND + 22, 2, 2)
            this.block(factory ? "#352f38" : "#263144", tile + 3, GROUND + 47, tileWidth - 3, 6)
        }
    }

    public drawGap(left: number, right: number, factory: boolean, time: number): void {

        const width = right - left
        if (right <= 0 || left >= this.game.width) return
        const river = this.game.levelIndex === 3
        this.block(factory ? "#2b222b" : river ? "#264d61" : "#1b2338", left, GROUND + 4, width, H - GROUND - 4)
        this.block(factory ? "#773e3b" : "#2a354d", left, GROUND + 4, 7, H - GROUND - 4)
        this.block(factory ? "#773e3b" : "#2a354d", right - 7, GROUND + 4, 7, H - GROUND - 4)
        this.block("#191e2a", left, GROUND, 11, 6)
        this.block("#191e2a", right - 11, GROUND, 11, 6)
        this.block(factory ? "#f6b364" : "#c7e6df", left, GROUND, 7, 3)
        this.block(factory ? "#f6b364" : "#c7e6df", right - 7, GROUND, 7, 3)
        if (this.game.highContrast) {
            for (let step = 0; step < 4; step++) {
                const y = GROUND + step * 7
                this.block("#ffe4a0", left + step % 2 * 3, y, 6, 4)
                this.block("#ffe4a0", right - 6 - step % 2 * 3, y, 6, 4)
            }
        }
        if (factory) {
            const liquid = GROUND + 44
            this.block("#6d3233", left + 7, liquid + 2, width - 14, H - liquid - 2)
            this.block("#e67643", left + 7, liquid, width - 14, 4)
            for (let i = 0; i < 7; i++) {
                const x = left + 10 + this.seeded(i * 17) * (width - 26)
                const y = liquid + 10 + this.seeded(i * 6) * 31
                this.block(Math.sin(time * 3 + i) > .4 ? "#ee9a57" : "#a95239", x, y, 4 + i % 5, 2)
            }
        } else {
            for (let i = 0; i < 4; i++) {
                const x = left + 12 + this.seeded(i + 6) * (width - 47)
                const current = river && !this.view.reduceMotion.matches ? Math.sin(time + i * 1.2) * 9 : 0
                this.block(river ? "#7bb5b89e" : "#3f4e69", x + current, H - 13 - i * 8, 24 + i * 3, 2)
            }
        }
    }

    public drawCeasefireTower(x: number): void {

        const y = GROUND
        const lit = this.game.endingTime > 0
        for (const side of [-1, 1]) {
            const xx = x + side * 57
            const color = side < 0 ? "#9bddf0" : "#df9c85"
            this.block("#263d4b", xx - 22, y - 153, 44, 153)
            this.block(color, xx - 20, y - 153, 40, 4)
            for (let floor = 0; floor < 3; floor++) {
                this.block("#182631", xx - 14, y - 133 + floor * 37, 28, 19)
                this.block(lit ? "#cafaed" : color, xx - 10, y - 129 + floor * 37, 20, 6)
            }
        }
        this.block("#253b43", x - 33, y - 86, 66, 86)
        this.block(lit ? "#9df4cc" : "#68898b", x - 30, y - 85, 60, 3)
        this.label("停火塔", x, y - 60, 15, "#ecf5df")
        if (lit) {
            const ring = this.view.reduceMotion.matches ? .65 : Math.min(1, this.game.endingTime / 1.7)
            this.view.ctx.save()
            this.view.ctx.globalAlpha = .72 * (1 - ring * .78)
            this.view.ctx.strokeStyle = "#a8ffe6"
            this.view.ctx.lineWidth = 3
            this.view.ctx.beginPath()
            this.view.ctx.arc(x, y - 148, 18 + 126 * ring, 0, Math.PI * 2)
            this.view.ctx.stroke()
            this.view.ctx.restore()
        }
    }

    public drawServiceExit(x: number, time: number, factory: boolean): void {

        if (this.game.levelIndex === 3) {
            this.drawCeasefireTower(x)
            return
        }
        const active = this.game.bossDone || this.game.endingTime > 0
        const lamp = active ? "#9ff3ce" : "#dd756a"
        const labelText = factory ? "湖南大学 · 检修厂" : "湖南大学 · 山脊控制站"
        const exit = this.game.level.exit ?? EXIT_ENDINGS[this.game.levelIndex]
        if (exit?.collapse !== undefined && this.game.endingTime >= exit.collapse) {
            for (let i = 0; i < 13; i++) {
                const height = 5 + this.seeded(i + this.game.levelIndex * 21) * 16
                this.block(factory ? "#805c51" : "#596579", x - 119 + i * 18, GROUND - height, 16, height)
                this.block(factory ? "#c58b65" : "#91a2ae", x - 117 + i * 18, GROUND - height, 12, 2)
            }
            return
        }
        for (const side of [-1, 1]) {
            const wing = x + side * 92
            this.block(factory ? "#614743" : "#40546c", wing - 35, GROUND - 93, 70, 91)
            this.block(factory ? "#a46851" : "#7794a7", wing - 36, GROUND - 94, 72, 5)
            for (let row = 0; row < 3; row++) {
                this.block("#252f3b", wing - 23, GROUND - 77 + row * 21, 41, 10)
                this.block(factory ? "#ce9867" : "#95c3ce", wing - 21, GROUND - 75 + row * 21, 11, 6)
            }
        }
        this.block("#172331", x - 87, GROUND - 7, 174, 7)
        this.block(factory ? "#433b43" : "#34485d", x - 79, GROUND - 131, 158, 124)
        this.block(factory ? "#976251" : "#7896a7", x - 84, GROUND - 133, 168, 6)
        for (const side of [-1, 1]) {
            this.block("#202d3b", x + side * 60 - 12, GROUND - 115, 24, 108)
            this.block(lamp, x + side * 60 - 3, GROUND - 109, 6, 44)
        }
        this.block("#182632", x - 45, GROUND - 91, 90, 84)
        if (!active) {
            for (let step = 0; step < 7; step++) this.block(factory ? "#6f554e" : "#4c6175", x - 39, GROUND - 86 + step * 10, 78, 3)
        } else {
            this.block("#84e0c52f", x - 38, GROUND - 86, 76, 79)
            this.block("#d3ffe8", x - 7, GROUND - 45 + Math.sin(time * 5) * 3, 14, 3)
            this.block("#b3efcf", x - 4, GROUND - 50 + Math.sin(time * 5) * 3, 8, 14)
        }
        this.block("#171f2d", x - 77, GROUND - 121, 154, 22)
        this.label(labelText, x, GROUND - 105, 14, "#eaf6eb")
        if (!factory) this.relayMast(x, GROUND - 133, 53, "#6d889d", lamp)
    }

    public drawExitExplosion(x: number): void {

        const ending = this.game.level.exit ?? EXIT_ENDINGS[this.game.levelIndex]
        if (!ending) return
        for (const [at, offset, rise, limit, color] of ending.bursts) {
            const age = this.game.endingTime - at
            if (age < 0 || age > .62) continue
            const radius = 16 + limit * Math.min(1, age * 2)
            const cx = x + offset
            const cy = GROUND - rise
            this.view.ctx.save()
            this.view.ctx.globalAlpha = Math.max(0, 1 - age / .62)
            const contour = []
            for (let i = 0; i < 12; i++) {
                const angle = i * Math.PI / 6
                const distance = radius * (i % 2 ? .74 : 1)
                contour.push([cx + Math.cos(angle) * distance, cy + Math.sin(angle) * distance * .76])
            }
            this.polygon(color, contour)
            this.block("#fff1bd", cx - radius * .27, cy - radius * .19, radius * .54, radius * .38)
            this.view.ctx.restore()
        }
        const age = this.game.endingTime - ending.collapse
        if (age < 0 || age > 1.65) return
        this.view.ctx.save()
        this.view.ctx.globalAlpha = .72 * (1 - age / 1.65)
        for (let i = 0; i < 14; i++) {
            const spread = i - 6.5
            const top = GROUND - 25 - age * (25 + this.seeded(i + 34) * 70)
            const size = 15 + this.seeded(i + 81) * 24
            this.block(i % 2 ? "#9a8c8b" : "#5c5761", x + spread * (13 + age * 11) - size / 2, top, size, size * .7)
        }
        this.view.ctx.restore()
    }

    public extraTerrain(cameraX: number, time: number): void {

        const factory = this.game.levelIndex === 1
        let left = 0
        for (const [start, end] of this.game.level.gaps) {
            this.drawFloorSpan(left - cameraX, start - cameraX, factory)
            this.drawGap(start - cameraX, end - cameraX, factory, time)
            left = end
        }
        this.drawFloorSpan(left - cameraX, this.game.level.end - cameraX, factory)

        for (const platform of this.game.platforms) {
            const x = Math.round(platform.x - cameraX)
            const y = Math.round(platform.y)
            const width = platform.w
            if (x + width < 0 || x > this.game.width) continue
            const moving = platform.motion
            const edge = moving ? "#c8ffd2" : this.game.highContrast ? "#f7e9be" : factory ? "#e6a16c" : "#a6cfdd"
            if (!moving && !this.game.level.gaps.some(([a, b]) => platform.x + width / 2 >= a && platform.x + width / 2 <= b)) {
                this.block(factory ? "#36323d" : "#303a50", x + 13, y + 10, 5, GROUND - y - 10)
                this.block(factory ? "#36323d" : "#303a50", x + width - 18, y + 10, 5, GROUND - y - 10)
            }
            this.block(factory ? "#604c4e" : "#42586d", x, y, width, 13)
            this.block(edge, x, y, width, this.game.highContrast ? 5 : 3)
            for (let i = 7; i < width - 4; i += 16) {
                this.block(moving && i % 3 ? "#7ddcbe" : "#27313d", x + i, y + 6, 5, 3)
            }
            if (moving) {
                for (const offset of [9, width - 22]) {
                    this.block("#354a5b", x + offset, y + 13, 13, 5)
                    this.block("#71b9ba", x + offset + 3, y + 18, 7, 3)
                }
            }
        }

        for (const section of this.game.sections.slice(1)) {
            const x = section.x - cameraX
            if (x < -74 || x > this.game.width + 74) continue
            this.block("#293743", x - 3, GROUND - 55, 6, 55)
            this.block("#1b2c39", x - 52, GROUND - 71, 104, 24)
            this.block(factory ? "#d09060" : "#82c4c7", x - 52, GROUND - 71, 104, 2)
            this.label(section.name, x, GROUND - 54, 13, "#eaf4ea")
        }
        const exit = this.game.GOAL - cameraX
        if (exit < this.game.width + 130 && exit > -130) this.drawServiceExit(exit, time, factory)
        if (this.game.level.warden && !this.game.wardenDone) {
            const x = this.game.level.warden.barrier - cameraX + 8
            if (x > -48 && x < this.game.width + 48) {
                this.block("#232f40", x - 9, GROUND - 107, 18, 107)
                for (let y = GROUND - 106; y < GROUND; y += 11) this.block("#ffd18e", x - 2, y, 4, 6)
                this.label("巡卫封锁", x, GROUND - 116, 12, "#ffe7b0")
            }
        }
        if (!this.game.bossDone) {
            const barrier = this.game.level.barrier - cameraX + 9
            if (barrier < this.game.width + 14 && barrier > -14) {
                for (let y = GROUND - 117; y < GROUND; y += 12) this.block("#fa8c7c9e", barrier, y, 4, 7)
                this.block("#754d59", barrier - 8, GROUND - 6, 20, 6)
            }
        }
    }

    public terrain(cameraX: number, time: number): void {

        const start = Math.floor(cameraX / 44)
        this.block("#252d33", 0, GROUND, this.game.width, H - GROUND)
        this.block("#be8b63", 0, GROUND, this.game.width, 3)
        this.block("#524742", 0, GROUND + 3, this.game.width, 10)
        this.block("#1b242b", 0, H - 20, this.game.width, 20)
        const stoneStart = bound(this.game.sections[2].x - cameraX, 0, this.game.width)
        if (stoneStart < this.game.width) {
            this.block("#3a3334", stoneStart, GROUND + 3, this.game.width - stoneStart, H - GROUND - 3)
            this.block("#c49b7f", stoneStart, GROUND, this.game.width - stoneStart, 3)
            for (let y = GROUND + 18; y < H; y += 18) this.block("#27282e", stoneStart, y, this.game.width - stoneStart, 2)
        }
        for (let n = start - 1; n <= start + 24; n++) {
            const x = n * 44 - cameraX
            const r = this.seeded(n + 3)
            if (n * 44 >= this.game.sections[2].x) {
                this.block("#6e504a", x + 5, GROUND + 8, 31, 2)
                for (let row = 0; row < 5; row++) this.block("#20272c", x + (row % 2) * 21, GROUND + 3 + row * 18, 2, 15)
                continue
            }
            this.block("#3e403f", x + 2, GROUND + 17 + r * 34, 12 + Math.floor(r * 21), 2 + n % 3)
            this.block("#172129", x + 2, GROUND + 11, 2, 9)
            this.block("#70574b", x + 4, GROUND + 6, 16 + Math.floor(r * 13), 2)
            if (n % 3 === 0) {
                this.block("#493c39", x + 5, GROUND + 57, 32, 3)
                this.block("#333e40", x + 36, GROUND + 43, 6, 17)
            }
            if (n % 2 === 0) {
                this.block("#4b4a42", x + 17, GROUND - 11, 2, 9)
                this.block("#6b6950", x + 22, GROUND - 5, 4, 3)
            }
        }
        for (const platform of this.game.platforms) {
            const x = platform.x - cameraX
            if (x + platform.w < 0 || x > this.game.width) continue
            this.block("#21353b", x + 9, platform.y, 7, GROUND - platform.y)
            this.block("#21353b", x + platform.w - 17, platform.y, 7, GROUND - platform.y)
            this.block("#716457", x, platform.y, platform.w, 13)
            this.block("#e4ac73", x, platform.y, platform.w, 3)
            for (let i = 7; i < platform.w - 4; i += 16) this.block("#31383a", x + i, platform.y + 6, 4, 3)
        }
        for (let x = 315; x < this.game.GOAL - 170; x += 370) {
            const sx = x - cameraX
            if (sx < -30 || sx > this.game.width + 30) continue
            this.block("#2b373b", sx, GROUND - 56, 4, 56)
            this.block("#30393b", sx - 7, GROUND - 58, 19, 7)
            this.block("#f1c180", sx - 4, GROUND - 53, 13, 3)
        }
        for (const section of this.game.sections.slice(1)) {
            const x = section.x - cameraX
            if (x < -60 || x > this.game.width + 60) continue
            this.block("#343e40", x - 4, GROUND - 64, 8, 64)
            this.block("#283136", x - 39, GROUND - 76, 78, 25)
            this.block("#c59665", x - 39, GROUND - 76, 78, 2)
            this.label(section.name, x, GROUND - 58, 13, "#ffe8c1")
        }
        if (this.game.GOAL - cameraX < this.game.width + 170) {
            const x = this.game.GOAL - cameraX
            if (this.game.endingTime > .12 || this.game.mode === "won") {
                for (const [offset, width, height, color] of [[-133, 46, 20, "#865d4c"], [-96, 36, 10, "#a87654"], [-43, 21, 13, "#6a5853"], [39, 52, 15, "#9a6d52"], [111, 31, 29, "#785043"]] as [number, number, number, string][]) {
                    this.block(color, x + offset, GROUND - height, width, height)
                    this.block("#c99a67", x + offset + 4, GROUND - height, width - 9, 3)
                }
            } else {
                this.gate(x, GROUND, 1.16)
                this.block("#1e3b40", x - 10, GROUND - 32, 20, 25)
                this.block(this.game.bossDone && Math.sin(time * 5) > -.35 ? "#b6fff0" : "#4b7773", x - 6, GROUND - 32, 12, 8)
            }
        }
        if (!this.game.bossDone && cameraX + this.game.width >= 4430) {
            const x = 4442 - cameraX
            for (let y = GROUND - 130; y < GROUND; y += 12) this.block("#ffb17591", x, y, 4, 7)
            this.block("#9a5d46", x - 9, GROUND - 6, 22, 6)
        }
    }
}
