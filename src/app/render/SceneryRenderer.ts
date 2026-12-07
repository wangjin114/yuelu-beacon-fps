/**
 * Drawing routines ported from the draft, grouped into the renderer hierarchy
 * used by `StageRenderer`. Hand maintained: draw in world coordinates, the
 * stage renderer applies the camera transform once per frame.
 */
import { GROUND, H } from '../Constants.js'
import { Painter } from './Painter.js'
import type { CanvasView } from '../CanvasView.js'
import type { Game } from '../Game.js'

export class SceneryRenderer extends Painter {

    public constructor(game: Game, view: CanvasView) {
        super(game, view)
    }

    public ridgeline(cameraX: number, depth: number, baseline: number, amplitude: number, color: string, seed: number): void {

        const spacing = 25
        const offset = cameraX * depth
        const first = Math.floor(offset / spacing)
        const points = [[-spacing, H]]
        for (let n = first - 1; n <= first + 40; n++) {
            const x = n * spacing
            const contour = .47 + .21 * Math.sin(x / 99 + seed) + .18 * Math.sin(x / 181 - seed) + .13 * this.seeded(n + seed * 47)
            points.push([x - offset, baseline - amplitude * contour])
        }
        points.push([this.game.width + spacing, H])
        this.polygon(color, points)
    }

    public pine(x: number, y: number, height: number, color: string): void {

        const w = Math.round(height * .3)
        this.block(color, x - 2, y - height + 4, 4, height)
        for (let i = 0; i < 4; i++) {
            const spread = w * (.41 + i * .19)
            const peak = y - height + i * height * .17
            this.polygon(color, [[x, peak], [x + spread, peak + height * .40], [x - spread, peak + height * .40]])
        }
    }

    public gate(x: number, y: number, scale: number): void {

        this.view.ctx.save()
        this.view.ctx.translate(Math.round(x), Math.round(y))
        this.view.ctx.scale(scale, scale)
        this.block("#3e3537", -153, -11, 306, 11)
        this.block("#534440", -145, -24, 290, 13)
        this.block("#986a55", -139, -26, 278, 5)
        this.block("#5c4740", -133, -86, 68, 61)
        this.block("#5c4740", 65, -86, 68, 61)
        this.block("#3b3034", -134, -89, 268, 17)
        for (const pillar of [-112, -62, 47, 97]) {
            this.block("#7c4036", pillar, -107, 15, 84)
            this.block("#b46c4d", pillar + 2, -106, 4, 78)
            this.block("#c48a64", pillar - 4, -27, 23, 9)
        }
        this.polygon("#212f36", [[-156, -103], [-132, -113], [-116, -131], [-77, -134], [-60, -145], [60, -145], [77, -134], [116, -131], [132, -113], [156, -103], [133, -96], [-133, -96]])
        this.polygon("#4c4d43", [[-152, -105], [-128, -117], [-118, -131], [-76, -138], [-62, -148], [62, -148], [76, -138], [118, -131], [128, -117], [152, -105], [128, -107], [103, -124], [68, -126], [55, -138], [-55, -138], [-68, -126], [-103, -124], [-128, -107]])
        this.block("#bb825c", -132, -98, 264, 5)
        this.block("#2c292d", -62, -100, 124, 31)
        this.block("#e6bd83", -57, -97, 114, 2)
        this.block("#8a644d", -57, -73, 114, 2)
        this.label("湖南大学", 0, -77, 19, "#f6d39a")
        for (const side of [-1, 1]) {
            this.block("#efac64", side * 75 - 5, -76, 10, 13)
            this.block("#ffd18a", side * 75 - 3, -74, 5, 8)
            this.block("#52373a", side * 75 - 5, -77, 10, 2)
        }
        this.view.ctx.restore()
    }

    public stadium(x: number, y: number, scale: number): void {

        this.view.ctx.save()
        this.view.ctx.translate(x, y)
        this.view.ctx.scale(scale, scale)
        this.block("#596575", -153, -6, 306, 6)
        this.polygon("#4e6072", [[-151, -68], [-114, -102], [-62, -113], [68, -113], [118, -101], [150, -70], [141, -38], [120, -13], [-120, -13], [-142, -38]])
        this.polygon("#c1cbcb", [[-150, -69], [-111, -97], [-63, -108], [66, -108], [115, -97], [149, -69], [112, -79], [63, -85], [-64, -85], [-111, -80]])
        this.polygon("#283948", [[-106, -83], [-53, -98], [57, -98], [105, -83], [56, -72], [-62, -72]])
        this.polygon("#778f9e", [[-146, -68], [-103, -79], [-58, -76], [61, -76], [106, -79], [146, -68], [134, -42], [113, -17], [-113, -17], [-134, -42]])
        this.block("#283a4b", -110, -25, 220, 12)
        this.view.ctx.save()
        this.view.ctx.beginPath();
        [[-146, -68], [-103, -79], [-58, -76], [61, -76], [106, -79], [146, -68], [134, -42], [113, -17], [-113, -17], [-134, -42]].forEach(([px, py], i) => {
            if (i) this.view.ctx.lineTo(px, py)
            else this.view.ctx.moveTo(px, py)
        })
        this.view.ctx.closePath()
        this.view.ctx.clip()
        for (let n = -170; n < 170; n += 30) {
            this.polygon("#ced5d1", [[n, -93], [n + 7, -93], [n + 77, -11], [n + 69, -11]])
            this.polygon("#9eafba", [[n + 73, -97], [n + 81, -97], [n + 12, -10], [n + 4, -10]])
        }
        this.view.ctx.restore()
        this.block("#bcc3bc", -121, -17, 242, 4)
        this.block("#314d60", -78, -44, 156, 24)
        this.label("中南大学 · 中南鸟巢", 0, -27, 15, "#d3eef5")
        this.view.ctx.restore()
    }

    public roof(y: number, width: number, height: number): void {

        const half = width / 2
        this.polygon("#20453f", [[-half, y], [-half + 23, y - 9], [-half + 39, y - height + 11], [-half + 57, y - height], [half - 57, y - height], [half - 39, y - height + 11], [half - 23, y - 9], [half, y], [half - 9, y + 8], [-half + 9, y + 8]])
        this.polygon("#66876a", [[-half, y], [-half + 25, y - 12], [-half + 45, y - height + 4], [half - 45, y - height + 4], [half - 25, y - 12], [half, y], [half - 16, y - 2], [half - 48, y - height + 9], [-half + 48, y - height + 9], [-half + 16, y - 2]])
        this.block("#d09b62", -half + 14, y + 5, width - 28, 3)
    }

    public auditorium(x: number, y: number, scale: number): void {

        this.view.ctx.save()
        this.view.ctx.translate(x, y)
        this.view.ctx.scale(scale, scale)
        this.block("#816251", -143, -11, 286, 11)
        this.block("#aa795b", -137, -18, 274, 8)
        this.block("#7f4941", -131, -79, 262, 60)
        this.block("#a8624f", -83, -104, 166, 83)
        this.roof(-81, 282, 32)
        this.block("#8c4f45", -73, -119, 146, 47)
        this.roof(-120, 194, 37)
        this.polygon("#c59767", [[-8, -113], [8, -113], [14, -107], [14, -95], [8, -89], [-8, -89], [-14, -95], [-14, -107]])
        this.polygon("#483c3d", [[-6, -109], [6, -109], [10, -104], [10, -98], [6, -93], [-6, -93], [-10, -98], [-10, -104]])
        for (const pillar of [-104, -71, -38, 27, 60, 93]) {
            this.block("#723e38", pillar, -68, 12, 50)
            this.block("#b37a58", pillar + 2, -66, 3, 42)
        }
        this.block("#49373b", -28, -67, 56, 47)
        this.block("#d08959", -4, -52, 9, 31)
        this.block("#4d3b39", -83, -63, 166, 22)
        this.label("湖南大学 · 大礼堂", 0, -47, 15, "#ffdbab")
        this.view.ctx.restore()
    }

    public scenery(cameraX: number): void {

        const gradient = this.view.ctx.createLinearGradient(0, 0, 0, 455)
        gradient.addColorStop(0, "#1e344e")
        gradient.addColorStop(.49, "#a46959")
        gradient.addColorStop(.76, "#e6a775")
        gradient.addColorStop(1, "#e8ba8a")
        this.block(gradient, 0, 0, this.game.width, H)
        const sun = this.game.width * .79 - cameraX * .029
        this.polygon("#fbd19a", [[sun - 27, 105], [sun + 28, 105], [sun + 53, 129], [sun + 53, 174], [sun + 27, 200], [sun - 28, 200], [sun - 53, 174], [sun - 53, 129]])
        for (let i = 0; i < 18; i++) {
            const x = ((i * 137 + 122 - cameraX * .075) % 1120 + 1120) % 1120 - 90
            const y = 79 + this.seeded(i + 20) * 169
            this.block(i % 3 === 0 ? "#fbc58e72" : "#fbc58e3c", x, y, 22 + Math.floor(this.seeded(i) * 95), 2 + i % 3)
        }
        this.ridgeline(cameraX, .13, 351, 158, "#83646b", 3)
        this.ridgeline(cameraX, .22, 378, 135, "#665960", 2)
        this.ridgeline(cameraX, .33, 421, 116, "#484d57", 4)
        for (let n = -2; n < 38; n++) {
            const x = ((n * 52 - cameraX * .46) % 1976 + 1976) % 1976 - 72
            const variation = this.seeded(n + 44)
            this.pine(x, 428 + variation * 14, 33 + variation * 63, n % 3 === 0 ? "#3b4b50" : "#424f51")
        }
        for (let n = 0; n < 6; n++) this.block("#efb47c26", (n * 168 - cameraX * .3) % this.game.width, 355 + n * 10, 135, 3)
        const compact = this.game.width === 720 ? .85 : 1
        const west = this.game.width * .225 - cameraX * .126
        if (west > -160) this.stadium(west, 402, compact * 1.04)
        const distantHall = this.game.width * .765 - cameraX * .33
        if (distantHall > -155) this.auditorium(distantHall, 397, compact * .93)
        const nearHall = 4235 - cameraX
        if (nearHall > -185 && nearHall < this.game.width + 185) this.auditorium(nearHall, GROUND - 17, 1.2)
    }

    public factoryBackground(cameraX: number, time: number): void {

        const sky = this.view.ctx.createLinearGradient(0, 0, 0, GROUND)
        sky.addColorStop(0, "#141a2b")
        sky.addColorStop(.62, "#4e4145")
        sky.addColorStop(1, "#876052")
        this.block(sky, 0, 0, this.game.width, H)
        this.ridgeline(cameraX, .09, 338, 130, "#3e3e48", 3)
        this.ridgeline(cameraX, .16, 381, 134, "#443d43", 7)

        const start = Math.floor(cameraX * .18 / 145)
        for (let n = start - 1; n < start + Math.ceil(this.game.width / 145) + 1; n++) {
            const x = n * 145 - cameraX * .18
            const top = 245 + Math.round(this.seeded(n + 40) * 60)
            this.block("#3a353c", x, top, 134, GROUND - top)
            this.block("#51444a", x, top - 4, 134, 7)
            this.block("#35343d", x + 19, top - 38, 11, 39)
            this.block("#59464b", x + 16, top - 40, 17, 4)
            for (let j = 0; j < 5; j++) {
                const lit = this.seeded(n * 11 + j + 3) > .37
                this.block(lit ? "#885c45" : "#332e37", x + 7 + j * 24, top + 26, 13, 24)
                if (lit) this.block("#ac7556", x + 9 + j * 24, top + 29, 3, 17)
            }
        }

        const spacing = 265
        const frame = Math.floor(cameraX * .42 / spacing)
        for (let n = frame - 1; n <= frame + Math.ceil(this.game.width / spacing) + 1; n++) {
            const x = n * spacing - cameraX * .42
            const roof = 138 + (n % 2 ? 14 : 0)
            this.polygon("#242932", [[x, roof + 36], [x + 95, roof], [x + spacing, roof + 36],
            [x + spacing, roof + 43], [x + 95, roof + 9], [x, roof + 43]])
            this.block("#262a32", x - 9, roof + 34, 18, GROUND - roof - 34)
            this.block("#414046", x - 4, roof + 38, 4, GROUND - roof - 38)
            this.block("#303037", x, 218, spacing, 6)
            this.block("#584348", x, 219, spacing, 2)
            this.block("#262630", x + 129, 224, 4, 54)
            this.block("#4d4044", x + 105, 274, 54, 15)
            this.block("#c98958", x + 114, 286, 36, 3)
            this.polygon("#e9a16f17", [[x + 113, 289], [x + 150, 289], [x + 185, GROUND], [x + 77, GROUND]])
        }

        for (let n = 0; n < 17; n++) {
            const offset = n * 129 + time * (7 + n % 3) - cameraX * .07
            const x = ((offset % (this.game.width + 90)) + (this.game.width + 90)) % (this.game.width + 90) - 45
            const y = 153 + this.seeded(n + 9) * 241
            this.block(n % 3 ? "#c99b7237" : "#f4be7964", x, y, n % 4 + 1, 2)
        }
    }

    public relayMast(x: number, y: number, height: number, color: string, light: string): void {

        this.polygon(color, [[x - 19, y], [x - 4, y - height], [x + 3, y - height],
        [x + 20, y], [x + 13, y], [x, y - height + 18], [x - 12, y]])
        for (let step = 20; step < height - 10; step += 22) {
            const half = 17 * (1 - step / height)
            this.block(color, x - half, y - step, half * 2, 3)
        }
        this.block(color, x - 22, y - height + 12, 44, 4)
        this.block(color, x - 13, y - height + 26, 26, 3)
        this.block(light, x - 2, y - height - 2, 5, 5)
    }

    public sceneLight(cameraX: number, time: number): void {

        if (this.game.highContrast) {
            this.block("#10172558", 0, 0, this.game.width, H)
            return
        }
        if (!this.game.levelIndex) {
            const warm = this.view.ctx.createLinearGradient(0, GROUND - 170, 0, GROUND)
            warm.addColorStop(0, "#edb58400")
            warm.addColorStop(1, "#e5ab762a")
            this.block(warm, 0, GROUND - 170, this.game.width, 170)
            return
        }
        const motion = this.view.reduceMotion.matches ? 0 : time
        const mist = this.view.ctx.createLinearGradient(0, 210, 0, GROUND)
        mist.addColorStop(0, "#d6eafa00")
        mist.addColorStop(.56, this.game.levelIndex === 1 ? "#f3b56a16" : "#aed9e621")
        mist.addColorStop(1, "#090c2100")
        this.block(mist, 0, 210, this.game.width, GROUND - 210)
        if (this.game.levelIndex === 1) {
            for (let i = 0; i < 3; i++) {
                const x = ((this.game.width * (i + .52) / 3 - cameraX * .09) % this.game.width + this.game.width) % this.game.width
                const end = x + Math.sin(motion * .8 + i * 2) * 40
                this.polygon("#fdb76d1c", [[x - 7, 145], [x + 7, 145], [end + 60, GROUND], [end - 60, GROUND]])
                this.block("#ffc9947a", x - 9, 145, 18, 3)
            }
        } else if (this.game.levelIndex === 3) {
            const beamX = this.game.width * .68 - Math.sin(motion * .71) * 80
            this.polygon("#ffe6aa19", [[beamX - 17, 184], [beamX + 21, 184], [beamX + 198, GROUND], [beamX - 118, GROUND]])
        } else {
            const x = (this.game.width * .78 - cameraX * .14 + Math.sin(motion * 1.1) * 72) % this.game.width
            this.polygon("#a1d9e919", [[x, 171], [x + 152, GROUND], [x + 54, GROUND], [x - 3, 175]])
        }
    }

    public drawRiverBackground(cameraX: number, time: number): void {

        const sky = this.view.ctx.createLinearGradient(0, 0, 0, H)
        sky.addColorStop(0, "#22334f")
        sky.addColorStop(.48, "#6b827f")
        sky.addColorStop(.69, "#e2ac86")
        sky.addColorStop(1, "#3e7484")
        this.block(sky, 0, 0, this.game.width, H)
        const sunX = this.game.width * .78 - cameraX * .046
        this.polygon("#ffdf9c", [[sunX - 35, 220], [sunX - 27, 198], [sunX - 10, 190], [sunX + 11, 190], [sunX + 29, 202], [sunX + 35, 220]])
        this.ridgeline(cameraX, .10, 316, 140, "#546b78", 16)
        this.ridgeline(cameraX, .17, 352, 109, "#3e5666", 12)
        const step = Math.floor(cameraX * .22 / 57)
        for (let i = step; i < step + Math.ceil(this.game.width / 57) + 1; i++) {
            const x = i * 57 - cameraX * .22
            const y = 254 + this.seeded(i + 41) * 63
            const w = 17 + this.seeded(i) * 31
            this.block("#394b59", x, y, w, 342 - y)
            if (i % 3 === 0) this.block("#8f9d9a", x + 3, y + 10, w - 6, 3)
            if (i % 2 === 0) this.block("#d5a77b", x + 4, y + 21, 4, 2)
        }
        this.block("#4d7b892b", 0, 336, this.game.width, H - 336)
        for (let i = 0; i < 21; i++) {
            const wave = this.view.reduceMotion.matches ? 0 : Math.sin(time * .9 + i) * 11
            const x = ((this.seeded(i + 9) * this.game.width - cameraX * .13 + wave) % this.game.width + this.game.width) % this.game.width
            const y = 351 + this.seeded(i + 6) * (H - 353)
            this.block(i % 4 ? "#b4d8d54a" : "#e8b58188", x, y, 17 + this.seeded(i + 48) * 94, 2)
        }
    }

    public loadCampusPlates(): void {

        try {
            const sources = JSON.parse(this.view.byId("cinematic-plates").textContent)
            for (const source of sources) {
                const plate = new Image()
                plate.src = `data:image/webp;base64,${source}`
                this.game.campusPlates.push(plate)
            }
            const finaleSource = JSON.parse(this.view.byId("story-finale-plate").textContent)
            this.game.finalePlate = new Image()
            this.game.finalePlate.src = `data:image/webp;base64,${finaleSource}`
        } catch {
            // The pixel backgrounds still work when the optional painted plates cannot load.
        }
    }

    public drawCampusPlate(cameraX: number): void {

        const image = this.game.campusPlates[this.game.levelIndex === 0 ? (cameraX < 760 ? 1 : 3) : this.game.levelIndex === 1 ? 2 : 3]
        if (!image?.complete || !image.naturalWidth || this.game.highContrast) return
        const progress = cameraX / Math.max(1, this.game.GOAL)
        const opacity = this.game.levelIndex === 0 ? .43 * Math.min(1, Math.abs(cameraX - 760) / 170)
            : this.game.levelIndex === 1 ? .35 * Math.max(0, 1 - progress * 2.9) : .35
        if (opacity <= .01) return
        const height = GROUND + 8
        const scale = Math.max((this.game.width + 36) / image.naturalWidth, height / image.naturalHeight)
        const width = image.naturalWidth * scale
        const drawnHeight = image.naturalHeight * scale
        const left = (this.game.width - width) / 2 + Math.sin(cameraX * .002) * 13
        this.view.ctx.save()
        this.view.ctx.globalAlpha = opacity
        this.view.ctx.imageSmoothingEnabled = true
        this.view.ctx.drawImage(image, left, (height - drawnHeight) * .42, width, drawnHeight)
        this.view.ctx.restore()
    }

    public ridgeBackground(cameraX: number, time: number): void {

        const sky = this.view.ctx.createLinearGradient(0, 0, 0, GROUND)
        sky.addColorStop(0, "#101e35")
        sky.addColorStop(.50, "#385273")
        sky.addColorStop(1, "#878ca0")
        this.block(sky, 0, 0, this.game.width, H)
        const moon = this.game.width * .77 - cameraX * .035
        this.polygon("#dbe0d0", [[moon - 15, 101], [moon + 15, 101], [moon + 29, 115],
        [moon + 29, 140], [moon + 14, 154], [moon - 15, 154], [moon - 29, 140], [moon - 29, 115]])
        for (let n = 0; n < 30; n++) {
            const x = this.seeded(n + 110) * this.game.width
            const y = 50 + this.seeded(n + 95) * 140
            this.block(n % 5 === 0 ? "#e7ece5a8" : "#c7cede68", x, y, n % 5 === 0 ? 3 : 2, 2)
        }
        this.ridgeline(cameraX, .11, 331, 185, "#576783", 13)
        this.ridgeline(cameraX, .22, 377, 180, "#445874", 7)
        for (let n = 0; n < 7; n++) {
            const x = (n * 211 - cameraX * .15) % (this.game.width + 100)
            const y = 256 + n * 18
            this.block("#98aabb2b", x, y, 139, 3)
            this.block("#98aabb1f", x + 23, y + 9, 193, 2)
        }
        this.ridgeline(cameraX, .42, 430, 143, "#303f57", 3)

        const spacing = 295
        const start = Math.floor(cameraX * .52 / spacing)
        for (let n = start - 1; n <= start + Math.ceil(this.game.width / spacing) + 1; n++) {
            const x = n * spacing - cameraX * .52
            const y = 382 + this.seeded(n + 70) * 18
            const height = 96 + this.seeded(n + 12) * 67
            this.relayMast(x, y, height, "#25354b", Math.sin(time * 2.2 + n) > .15 ? "#ef8278" : "#9e6472")
            this.block("#303f56", x + 27, y - 31, 57, 31)
            this.block("#4d5c70", x + 25, y - 34, 62, 5)
            this.block("#6d98ab", x + 36, y - 23, 12, 6)
            this.block("#658694", x + 56, y - 23, 12, 6)
        }
        for (let n = 0; n < 7; n++) {
            const x = (n * 187 - cameraX * .45) % (this.game.width + 150)
            this.block("#a2c8dc22", x, 393 + n * 7, 142, 3)
        }
    }
}
