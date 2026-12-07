/**
 * Drawing routines ported from the draft, grouped into the renderer hierarchy
 * used by `StageRenderer`. Hand maintained: draw in world coordinates, the
 * stage renderer applies the camera transform once per frame.
 */
import { DEATH_RESPAWN_DELAY, GROUND, H, MAX_SHIELD } from '../Constants.js'
import { EXIT_ENDINGS, RIVER_LANES, STORIES } from '../Data.js'
import { bound } from '../../../lib/game2d/math.js'
import { Enemy } from '../entities/Enemy.js'
import { ActorRenderer } from './ActorRenderer.js'
import { Painter } from './Painter.js'
import { SceneryRenderer } from './SceneryRenderer.js'
import { TerrainRenderer } from './TerrainRenderer.js'
import type { CanvasView } from '../CanvasView.js'
import type { Game } from '../Game.js'
import type { StoryBeat } from '../Types.js'
import type { ModDrawApi, ModLayerStage } from '../mods/ModTypes.js'

export class StageRenderer extends Painter {
    public readonly scenery: SceneryRenderer
    public readonly terrain: TerrainRenderer
    public readonly actors: ActorRenderer

    public constructor(game: Game, view: CanvasView) {
        super(game, view)
        this.scenery = new SceneryRenderer(game, view)
        this.terrain = new TerrainRenderer(game, view)
        this.actors = new ActorRenderer(game, view)
    }

    public drawStoryInsert(story: StoryBeat, time: number): void {

        this.view.ctx.save()
        this.view.ctx.scale(2, 2)
        const width = this.game.width / 2
        const height = H / 2
        const center = width / 2
        const accent = story.accent
        const motion = this.view.reduceMotion.matches ? 4 : time
        if (story.insert === "campus") {
            this.drawCampusMorning(width, height, motion, accent)
        } else {
            const wash = this.view.ctx.createLinearGradient(0, 0, 0, height)
            wash.addColorStop(0, "#0a1119")
            wash.addColorStop(.65, "#1b2e37")
            wash.addColorStop(1, "#101920")
            this.block(wash, 0, 0, width, height)
            for (let i = 0; i < 25; i++) {
                const px = this.seeded(i + 120) * width
                const py = 26 + this.seeded(i + 170) * (height - 55)
                this.block(i % 6 === 0 ? "#adcbcb38" : "#89b3ae1b", px, py, i % 3 + 1, 1)
            }
            if (story.insert === "bridge") {
                this.drawBridgeSignal(center, motion, accent)
            } else {
                this.drawDispatchMonitor(center, motion, story.insert, accent)
            }
        }
        this.view.ctx.restore()
    }

    public drawDispatchMonitor(center: number, time: number, scene: string, accent: string): void {

        const x = center - 132
        this.block("#070c13", x + 5, 65, 264, 128)
        this.block("#52626b", x, 61, 264, 125)
        this.block("#263541", x + 3, 64, 258, 120)
        this.block("#8c9a9b", x + 6, 66, 252, 2)
        this.block("#0a141b", x + 12, 75, 202, 94)
        this.block("#12262c", x + 15, 78, 196, 88)
        for (let y = 84; y < 165; y += 6) this.block("#8dd1b910", x + 17, y, 192, 1)
        for (let y = 90; y < 132; y += 6) this.block("#131f27", x + 229, y, 16, 2)
        this.block("#101b24", x + 229, 143, 14, 14)
        this.block(accent, x + 233, 147, 6, 6)
        this.block("#78918a", x + 229, 161, 4, 3)
        this.block("#c77e66", x + 236, 161, 4, 3)

        if (scene === "terminal") {
            this.drawCeasefireReceipt(x + 23, 87, this.view.schoolBadge, "中南 · 确认停火", time >= .25, "#abffdb")
            this.drawCeasefireReceipt(x + 23, 111, this.view.robotBadge, "湖大 · 确认停火", time >= .85, "#f9c2ac")
            if (time >= 1.45) this.label("中继离线 · 未接入山脊信标", x + 113, 155, 11, "#ffca94")
            return
        }

        const readings = scene === "radio" ? [0, 0, 7, -16, 11, -6, 0, 0] : [0, -5, 4, -13, 16, -8, 3, 0]
        let previousY = 118
        for (let i = 0; i < 42; i++) {
            const y = 118 + readings[(i + Math.floor(time * 9)) % readings.length]
            const point = x + 30 + i * 4
            this.block(accent, point, Math.min(previousY, y), 1, Math.abs(previousY - y) + 1)
            this.block(accent, point, y, 4, 1)
            previousY = y
        }
        const title = scene === "radio" ? "重复信号 · 循环播放" : "检修厂 · 信号寻址"
        const note = scene === "radio" ? "频段已记录" : "总装线 · 记录待读取"
        this.label(title, x + 113, 96, 12, "#d5e5d6")
        if (time >= .68) this.label(note, x + 113, 153, 13, accent)
    }

    public drawCeasefireReceipt(x: number, y: number, image: HTMLImageElement | null, text: string, visible: boolean, accent: string): void {

        this.block("#203a40", x, y, 177, 19)
        if (!visible) return
        this.block(accent, x, y, 2, 19)
        this.actors.badge(image, x + 7, y + 2, 15, accent)
        this.label(text, x + 85, y + 14, 12, "#e7eee1")
        this.block(accent, x + 158, y + 8, 10, 3)
    }

    public drawBridgeSignal(center: number, time: number, accent: string): void {

        const left = center - 126
        const right = center + 126
        this.block("#556c76", left, 62, 252, 122)
        this.block("#13202b", left + 2, 64, 248, 118)
        for (let row = 0; row < 11; row++) {
            for (let col = 0; col < 23; col++) this.block("#5e849448", left + 16 + col * 10, 72 + row * 10, 1, 1)
        }
        this.polygon("#234b5a", [[center - 45, 66], [center - 21, 66], [center + 49, 180], [center + 12, 180]])
        this.block("#abc3c1", left + 50, 111, 152, 2)
        this.block("#6d8890", left + 50, 134, 152, 2)
        for (let step = -4; step <= 4; step++) {
            this.block("#3d5a65", center + step * 16, 136, 2, 10)
            if (Math.abs(step) > 1) this.block(accent, center + step * 16 - 4, 123, 7, 2)
        }
        const colors = ["#91dada", "#f5a38c"]
        for (const [index, side] of [-1, 1].entries()) {
            const bank = center + side * 85
            this.actors.badge(index ? this.view.robotBadge : this.view.schoolBadge, bank - 12, 83, 24, colors[index])
            const near = bank - side * ((time * 19) % 44)
            this.block(colors[index], near - 3, 120, 6, 7)
        }
        this.polygon("#ffc297", [[center, 114], [center + 9, 125], [center, 136], [center - 9, 125]])
        this.block("#21212b", center - 1, 120, 2, 8)
        if (time > .6) this.label("停火信号 · 等待转发", center, 165, 13, "#ffd7a8")
    }

    public drawCampusMorning(width: number, height: number, time: number, accent: string): void {

        const center = width / 2
        const plate = this.game.finalePlate
        const hasPlate = plate?.complete && plate.naturalWidth
        this.block("#23454e", 0, 0, width, height)
        if (hasPlate) {
            const scale = Math.max(width / plate.naturalWidth, height / plate.naturalHeight)
            const w = plate.naturalWidth * scale
            const h = plate.naturalHeight * scale
            this.view.ctx.drawImage(plate, (width - w) / 2, (height - h) * .50, w, h)
        } else {
            this.block("#d59576", 0, 0, width, 108)
            this.polygon("#345d67", [[0, 106], [width * .26, 62], [width * .42, 87], [width * .66, 55], [width, 88], [width, 126], [0, 126]])
            this.block("#4f7b80", 0, 121, width, 149)
        }
        for (let i = 0; i < 15; i++) {
            const x = (this.seeded(i + 18) * width + time * (i % 3 + 2)) % width
            const y = 202 + this.seeded(i + 68) * 43
            this.block("#fcd6a535", x, y, i % 5 + 3, 1)
        }
        const deck = 176
        if (!hasPlate) {
            this.block("#1d3439", 0, deck, width, 16)
            this.block("#b59b7d", 0, deck, width, 2)
            this.block("#392f37", 0, deck - 13, width, 2)
            for (let x = 8; x < width; x += 25) this.block("#584550", x, deck - 13, 2, 14)
        }
        const pace = Math.min(time * 22, 130)
        for (const [index, shirt] of ["#75bdc6", "#d58372"].entries()) {
            const x = center - 92 + pace + index * 27
            const stride = Math.sin(time * 13 + index * 1.4) * 2
            this.block("#0d22295d", x - 6, deck - 1, 12, 2)
            this.block("#252d3c", x - 3 + stride, deck - 7, 3, 7)
            this.block("#333848", x + 1 - stride, deck - 7, 3, 7)
            this.block(shirt, x - 4, deck - 15, 8, 8)
            this.block("#344856", x - 6, deck - 15, 3, 7)
            this.block(accent, x + 2, deck - 13, 2, 3)
            this.block("#e8be9f", x - 3, deck - 21, 6, 6)
            this.block("#333341", x - 4, deck - 23, 7, 3)
        }
    }

    public renderStory(): void {

        const story = STORIES[this.game.director.storyIndex]
        if (this.game.introTime >= story.footage) {
            this.drawStoryInsert(story, this.game.introTime - story.footage)
            return
        }
        const t = this.view.reduceMotion.matches ? 0 : this.game.introTime
        const beat = bound(this.game.storyBeat, 0, 2)
        const pan = t * 17
        if (this.game.epilogue) {
            this.scenery.drawRiverBackground(pan, t)
            this.block("#263c47", 0, GROUND - 4, this.game.width, H - GROUND + 4)
            this.block("#c3d3b3", 0, GROUND - 5, this.game.width, 4)
            for (const [side, color] of [[-1, "#83dce7"], [1, "#de9781"]] as [number, string][]) {
                const x = this.game.width * .5 + side * this.game.width * .16
                this.block("#d0ccae", x, GROUND - 150, 3, 150)
                this.polygon(color, [[x, GROUND - 148], [x + 36, GROUND - 146], [x + 38, GROUND - 121], [x, GROUND - 124]])
            }
            return
        }
        const cameraX = beat < 2 ? (this.game.levelIndex === 0 ? pan : 430 + this.game.levelIndex * 175 + pan)
            : this.game.levelIndex === 0 ? 85 + pan : this.game.GOAL - this.game.width * .77
        if (this.game.levelIndex === 0) {
            this.scenery.scenery(cameraX)
            this.scenery.sceneLight(cameraX, t)
            this.terrain.terrain(cameraX, t)
        } else {
            if (this.game.levelIndex === 1) this.scenery.factoryBackground(cameraX, t)
            else if (this.game.levelIndex === 3) this.scenery.drawRiverBackground(cameraX, t)
            else this.scenery.ridgeBackground(cameraX, t)
            this.scenery.sceneLight(cameraX, t)
            this.terrain.extraTerrain(cameraX, t)
        }

        const heroX = this.game.width * (beat === 0 ? .24 : .29) + Math.min(1, t / 3) * 44 + (beat === 2 ? pan * .35 : 0)
        const enemyX = this.game.width * .72 - (beat === 0 ? pan * .61 : 0)
        const walking = this.view.reduceMotion.matches ? 0 : Math.sin(t * 11) * 2
        this.actors.drawPlayer(heroX, GROUND - 2 + walking, t, true)
        if (this.game.levelIndex === 0 && beat < 2) {
            for (let i = 0; i < 3; i++) {
                this.actors.drawEnemy(Enemy.preview("walker", 421, "idle", i * 25), enemyX + i * 68, t)
                this.block("#fbad764e", enemyX + i * 68 - 8, 349, 16, 2)
            }
            this.actors.drawEnemy(Enemy.preview("drone", 318 + Math.sin(t * 3) * 10), enemyX + 48, t)
        } else if (this.game.levelIndex === 1 && beat === 1) {
            this.polygon("#ffcc7d32", [[this.game.width * .64, 253], [this.game.width * .69, 253], [this.game.width * .77, 427], [this.game.width * .56, 427]])
            this.block("#a86c52", this.game.width * .58, GROUND - 10, this.game.width * .18, 10)
            this.actors.drawRocketPickup(this.game.width * .665, GROUND - 37, t)
        } else if (this.game.levelIndex === 2 && beat < 2) {
            const beaconX = this.game.width * .74
            this.scenery.relayMast(beaconX, GROUND, 157, "#415b76", "#a1e8dc")
            const wave = t % 1.65
            this.view.ctx.save()
            this.view.ctx.globalAlpha = 1 - wave / 1.65
            this.view.ctx.strokeStyle = "#96dfd9"
            this.view.ctx.lineWidth = 2
            this.view.ctx.beginPath()
            this.view.ctx.arc(beaconX, GROUND - 153, 10 + wave * 67, 0, Math.PI * 2)
            this.view.ctx.stroke()
            this.view.ctx.restore()
        } else {
            const isFlyer = this.game.levelIndex === 2
            const phase = Math.floor(t * 2) % 3 < 2 ? "warning" : "exposed"
            this.actors.drawEnemy(Enemy.preview("boss", isFlyer ? 331 + Math.sin(t * 3) * 16 : 389, phase), enemyX, t)
        }
    }

    public drawImpactMarks(): void {

        for (const impact of this.game.impactMarks) {
            const x = impact.x
            const y = impact.y
            const fade = bound(impact.left / .16, 0, 1)
            const offset = this.view.reduceMotion.matches ? 0 : (1 - fade) * 8
            this.view.ctx.save()
            this.view.ctx.globalAlpha = Math.min(1, fade * 2.5)
            if (impact.kind === "armor") {
                this.polygon("#ffe2a8", [[x - 1, y - 2], [x + 9 + offset, y - 11], [x + 4, y], [x + 10 + offset, y + 5]])
                this.block("#edb579", x - 7 - offset, y - 5, 4, 2)
            } else if (impact.kind === "blade") {
                this.polygon("#ccfff2", [[x - 11 - offset, y + 6], [x - 3, y - 2], [x + 12 + offset, y - 8], [x + 6, y - 2]])
                this.block("#5ee2d1", x + 4, y + 6 + offset, 8, 2)
            } else {
                const radius = 10 + offset
                this.view.ctx.strokeStyle = "#fff4cc"
                this.view.ctx.lineWidth = 2
                this.view.ctx.beginPath()
                this.view.ctx.moveTo(x, y - radius)
                this.view.ctx.lineTo(x + radius, y)
                this.view.ctx.lineTo(x, y + radius)
                this.view.ctx.lineTo(x - radius, y)
                this.view.ctx.closePath()
                this.view.ctx.stroke()
                this.block("#ddffe6", x - 3, y - 3, 6, 6)
            }
            this.view.ctx.restore()
        }
    }

    public drawTitleCampus(image: HTMLImageElement | null, side: number, fill: string, edge: string): void {

        const split = this.game.width * .541
        this.view.ctx.save()
        this.view.ctx.beginPath()
        if (side === 0) {
            this.view.ctx.moveTo(0, 0)
            this.view.ctx.lineTo(split + 54, 0)
            this.view.ctx.lineTo(split - 66, H)
            this.view.ctx.lineTo(0, H)
        } else {
            this.view.ctx.moveTo(split + 54, 0)
            this.view.ctx.lineTo(this.game.width, 0)
            this.view.ctx.lineTo(this.game.width, H)
            this.view.ctx.lineTo(split - 66, H)
        }
        this.view.ctx.closePath()
        this.view.ctx.clip()
        const origin = side === 0 ? 0 : split - 66
        const visibleWidth = side === 0 ? split + 54 : this.game.width - origin
        this.block(fill, origin, 0, visibleWidth, H)
        if (image?.complete && image.naturalWidth) {
            const displayHeight = H + 16
            const scale = Math.max(visibleWidth / image.naturalWidth, displayHeight / image.naturalHeight)
            const width = image.naturalWidth * scale
            const height = image.naturalHeight * scale
            this.view.ctx.drawImage(image, origin + (visibleWidth - width) * .5, (displayHeight - height) * .48 - 8, width, height)
        }
        this.block(edge, origin, 0, visibleWidth, H)
        this.view.ctx.restore()
    }

    public drawTitleBackdrop(time: number): void {

        const horizon = 428
        this.drawTitleCampus(this.game.campusPlates[1], 0, "#304b5c", "#25445a45")
        this.drawTitleCampus(this.game.campusPlates[2], 1, "#6e463c", "#522a2632")
        const light = this.view.ctx.createLinearGradient(0, 0, 0, H)
        light.addColorStop(0, "#0d1d2b83")
        light.addColorStop(.22, "#101b263a")
        light.addColorStop(.55, "#101b2600")
        light.addColorStop(1, "#101b26e5")
        this.block(light, 0, 0, this.game.width, H)
        this.polygon("#f4cf9190", [[this.game.width * .541 + 53, 0], [this.game.width * .541 + 55, 0], [this.game.width * .541 - 65, H], [this.game.width * .541 - 67, H]])
        this.block("#152638", 0, horizon, this.game.width, H - horizon)
        this.block("#d6b784", 0, horizon, this.game.width, 3)
        this.block("#59737b", 0, horizon + 7, this.game.width, 2)
        for (let x = 0; x < this.game.width; x += 43) this.block("#354854", x, horizon + 13, 24, 2)
        this.view.ctx.save()
        this.view.ctx.translate(this.game.width * .785, horizon)
        this.view.ctx.scale(1.56, 1.56)
        this.actors.drawPlayer(0, 0, time, true)
        this.view.ctx.restore()
        this.block("#101c28e8", this.game.width * .567, horizon + 25, this.game.width * .39, 47)
        this.block("#a2cbd0", this.game.width * .567, horizon + 25, 2, 47)
        this.label("中南鸟巢　/　湖大大礼堂", this.game.width * .762, horizon + 54, 19, "#f0dbc1")
    }

    public render(time: number): void {

        this.view.ctx.imageSmoothingEnabled = false
        if (this.game.mode === "title") {
            this.drawTitleBackdrop(time)
            return
        }
        if (this.game.mode === "intro") {
            if (this.game.filmState !== "playing") this.renderStory()
            return
        }
        const waveTime = (this.game.level.exit ?? EXIT_ENDINGS[this.game.levelIndex])?.collapse ?? 0
        const impact = this.game.mode === "ending" && this.game.levelIndex !== 3 && !this.view.reduceMotion.matches && this.game.endingTime >= waveTime
            ? Math.max(0, .42 - this.game.endingTime + waveTime) * 13 : 0
        // The camera owns the visible slice of the world; every entity below is
        // drawn in world coordinates after a single translation.
        const displayCamera = Math.round(this.game.camera.x + Math.sin(this.game.endingTime * 88) * impact)
        this.paintMods("background", time, displayCamera)
        if (this.game.levelIndex === 0) {
            this.scenery.scenery(displayCamera)
            this.scenery.drawCampusPlate(displayCamera)
            this.scenery.sceneLight(displayCamera, time)
            this.terrain.terrain(displayCamera, time)
        } else {
            if (this.game.levelIndex === 1) this.scenery.factoryBackground(displayCamera, time)
            else if (this.game.levelIndex === 3) this.scenery.drawRiverBackground(displayCamera, time)
            else this.scenery.ridgeBackground(displayCamera, time)
            if (this.game.levelIndex !== 3) this.scenery.drawCampusPlate(displayCamera)
            this.scenery.sceneLight(displayCamera, time)
            this.terrain.extraTerrain(displayCamera, time)
        }

        this.view.ctx.save()
        this.view.ctx.translate(-displayCamera, 0)
        for (const item of this.game.supplies) {
            const x = item.x
            if (x < displayCamera - 20 || x > displayCamera + this.game.width + 20) continue
            const y = item.y + Math.sin(time * 4) * 4
            this.block("#253c42", x - 11, y - 10, 22, 20)
            if (item.kind === "ammo") {
                this.block("#f4c67f", x - 9, y - 8, 18, 3)
                for (const offset of [-6, -1, 4]) this.block("#f4c67f", x + offset, y - 3, 3, 11)
            } else {
                this.block("#a6ebcb", x - 9, y - 8, 18, 3)
                this.block("#a6ebcb", x - 2, y - 5, 4, 11)
                this.block("#a6ebcb", x - 6, y - 1, 12, 4)
            }
        }
        for (const item of this.game.gearPickups) {
            const x = item.x
            if (x < displayCamera - 50 || x > displayCamera + this.game.width + 50) continue
            const y = item.y + (this.view.reduceMotion.matches ? 0 : Math.sin(time * 5) * 4)
            if (item.kind === "guard") {
                this.actors.drawCrestShield(x, y, .79)
                this.block("#182830", x - 42, y - 35, 84, 17)
                this.label("中南校徽盾牌", x, y - 22, 12, "#b6f1e8")
                continue
            }
            const color = item.kind === "weapon" ? this.game.level.special.color : "#d4b5ff"
            const caption = item.kind === "weapon" ? this.game.level.special.label : "缓速模块"
            this.block("#11222b", x - 18, y - 12, 36, 24)
            this.block(color, x - 18, y - 12, 36, 3)
            if (item.kind === "weapon") {
                this.block(color, x - 12, y - 4, 25, 4)
                this.block(color, x - 8, y, 6, 7)
            } else {
                this.block(color, x - 7, y - 5, 14, 12)
                this.block("#223846", x - 3, y - 2, 6, 6)
            }
            this.block("#182830", x - 39, y - 33, 78, 17)
            this.label(caption, x, y - 20, 12, color)
        }
        if (this.game.rocketPickup) {
            const x = this.game.rocketPickup.x
            if (x > displayCamera - 48 && x < displayCamera + this.game.width + 48) this.actors.drawRocketPickup(x, this.game.rocketPickup.y, time)
        }
        for (const enemy of this.game.enemies) {
            const x = enemy.x
            if (enemy.hp > 0 && x > displayCamera - 70 && x < displayCamera + this.game.width + 70) this.actors.drawEnemy(enemy, x, time)
        }
        if (this.game.player.dead) this.drawDown(this.game.player.x, this.game.player.y)
        else this.actors.drawPlayer(this.game.player.x, this.game.player.y, time)
        this.drawPeers(time)
        for (const orb of this.game.energyOrbs) {
            if (orb.life > 0) this.actors.drawEnergyOrb(orb)
        }
        for (const shot of this.game.shots) {
            const x = shot.x
            const angle = Math.atan2(shot.velocity.y, shot.velocity.x)
            this.view.ctx.save()
            this.view.ctx.translate(Math.round(x), Math.round(shot.y))
            this.view.ctx.rotate(angle)
            if (shot.rocket) {
                this.block("#fbb67b73", -24, -2, 16, 4)
                this.block("#ffd382", -14, -3, 13, 6)
                this.polygon("#fae9ac", [[-2, -4], [4, -4], [9, 0], [4, 4], [-2, 4]])
            } else if (shot.towerLane && !shot.wave) {
                this.block("#2b2444", -24, -6, 28, 12)
                this.polygon(this.game.highContrast ? "#fff6b9" : RIVER_LANES[shot.towerLane].color, [[-23, -2], [1, -4], [14, 0], [1, 4], [-23, 2]])
                this.block("#fff3fb", -10, -1, 15, 2)
            } else if (shot.wave) {
                this.polygon("#402032", [[-33, 9], [-12, -9], [5, -10], [27, 8]])
                this.polygon(this.game.highContrast ? "#fff175" : "#ffc36f", [[-26, 7], [-9, -6], [5, -8], [18, 7]])
                this.block("#fff5d6", -8, 4, 23, 3)
            } else if (shot.weapon) {
                const pulse = shot.weapon === "pulse"
                this.block(pulse ? "#b0d9ff" : "#ffc880", pulse ? -26 : -8, -2, pulse ? 28 : 11, 4)
                this.block("#fff5d9", pulse ? -13 : -4, -1, pulse ? 16 : 6, 2)
            } else if (shot.hostile) {
                this.block("#2a1826", -14, -4, 19, 8)
                this.block(this.game.highContrast ? "#ffda6b" : "#ff9276", -11, -2, 15, 4)
                this.block("#fff0ba", -3, -1, 7, 2)
            } else {
                this.block("#9af6dc", -11, -2, 13, 4)
                this.block("#e4ffee", -4, -1, 7, 2)
            }
            this.view.ctx.restore()
        }
        if (this.game.mode === "ending") {
            if (this.game.levelIndex === 0) this.actors.drawBlast(this.game.GOAL)
            else if (this.game.levelIndex !== 3) this.terrain.drawExitExplosion(this.game.GOAL)
        }
        for (const blast of this.game.blasts) this.actors.drawRocketBurst(blast)
        for (const spark of this.game.sparks) this.block(spark.color, spark.x, spark.y, 3, 3)
        this.drawImpactMarks()
        this.paintMods("world", time, displayCamera)
        this.view.ctx.restore()

        this.paintMods("overlay", time, displayCamera)
        this.drawDeathPrompt()
        if (this.game.mode === "playing" && !this.game.player.dead && this.game.input.aim.visible) {
            const stick = this.game.input.aim.source === "stick"
            const x = bound(stick ? this.game.player.x - displayCamera + Math.cos(this.game.player.angle) * 130 : this.game.input.aim.x - displayCamera, 10, this.game.width - 10)
            const y = bound(stick ? this.game.player.muzzleY() + Math.sin(this.game.player.angle) * 130 : this.game.input.aim.y, 10, H - 10)
            this.block("#112c32", x - 11, y - 1, 22, 3)
            this.block("#112c32", x - 1, y - 11, 3, 22)
            this.block("#eaffdf", x - 9, y, 6, 1)
            this.block("#eaffdf", x + 4, y, 6, 1)
            this.block("#eaffdf", x, y - 9, 1, 6)
            this.block("#eaffdf", x, y + 4, 1, 6)
            this.block("#f7c582", x, y, 1, 1)
        }
    }

    /** Paint one stage of the mod layers, in screen or world space. */
    private paintMods(stage: ModLayerStage, time: number, cameraLeft: number): void {
        const api: ModDrawApi = {
            ctx: this.view.ctx,
            cameraLeft,
            width: this.game.width,
            height: H,
            time,
            screenX: worldX => worldX - cameraLeft
        }
        this.game.mods.paint(stage, api)
    }

    /** Draw every mirrored player of the shared world. */
    private drawPeers(time: number): void {
        for (const remote of this.game.net.remotes) {
            const state = remote.state
            if (state.dead) {
                this.drawDown(state.x, state.y)
                this.label(`${remote.name} · 阵亡`, state.x, state.y - 26, 12, "#ff9c85")
                continue
            }
            this.view.ctx.save()
            this.view.ctx.globalAlpha *= .82
            this.actors.drawPlayer(state.x, state.y, time, false, state.pose)
            this.view.ctx.restore()
            this.drawPeerShields(state.x, state.y - 60, state.hp)
            this.label(remote.name, state.x, state.y - 67, 12, "#d8d8d8")
        }
    }

    /** Shield cells above a peer, drawn in the same style as the HUD bar. */
    private drawPeerShields(x: number, y: number, hp: number): void {
        const width = 10
        const gap = 2
        const left = x - (MAX_SHIELD * width + (MAX_SHIELD - 1) * gap) / 2
        for (let index = 0; index < MAX_SHIELD; index++) {
            const sx = left + index * (width + gap)
            const filled = index < hp
            this.block(filled ? "#a8f4df" : "#72958f", sx, y, width, 4)
            this.block(filled ? "#8de8ce" : "#182e33", sx + 1, y + 1, width - 2, 2)
        }
    }

    /** Marker left where a body went down. */
    private drawDown(x: number, y: number): void {
        this.block("#101618", x - 17, y - 4, 34, 4)
        this.block("#ff7a5f", x - 12, y - 3, 24, 2)
        this.block("#ffd9c9", x - 2, y - 20, 4, 14)
        this.block("#ffd9c9", x - 7, y - 15, 14, 4)
    }

    /** Full screen prompt shown while the local body lies down. */
    private drawDeathPrompt(): void {
        const player = this.game.player
        if (!player.dead || this.game.mode !== "playing") return
        const wait = Math.max(0, DEATH_RESPAWN_DELAY - player.deathTime)
        const center = this.game.width / 2
        const top = H * .40
        const ctx = this.view.ctx
        ctx.save()
        ctx.fillStyle = "#000000b8"
        ctx.fillRect(0, 0, this.game.width, H)
        ctx.restore()
        this.block("#ff7a5f", center - 96, top - 54, 192, 3)
        this.label("阵亡", center, top, 46, "#ff8a70")
        this.label(player.deathCause || "护盾耗尽", center, top + 34, 17, "#f3ddd6")
        this.label(`${wait.toFixed(1)} 秒后从检查点复活`, center, top + 64, 14, "#cfcfcf")
        this.block("#ff7a5f", center - 96, top + 78, 192, 3)
    }

}
