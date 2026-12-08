import { Entity } from '../core/Entity.js'
import { Vector2D, bound } from '../../../lib/game2d/math.js'
import {
    CRAWL_SPEED, DAMAGE_SHAKE_DURATION, DAMAGE_SHAKE_INTERVAL, DAMAGE_SHAKE_MAGNITUDE,
    GRAVITY, GROUND, H, JUMP_SPEED, MAX_SHIELD, RESPAWN_INVINCIBLE, WALK_SPEED
} from '../Constants.js'
import { Bullet } from './Bullet.js'
import { Enemy } from './Enemy.js'
import { EnergyOrb } from './EnergyOrb.js'
import { keyLabel } from '../systems/KeyBindings.js'
import type { Platform } from '../world/Platform.js'
import type { Pickup } from './Pickup.js'
import type { GameObject } from '../core/GameObject.js'
import type { OrbView, PickupSlot, PlayerPose } from '../Types.js'
import type { Game } from '../Game.js'

/**
 * The player character: movement, aiming and the three weapon modes.
 *
 * Directions use `Vector2D`; `new Vector2D(angle)` already yields the unit
 * vector for an angle, so no trigonometry helpers are duplicated here.  The
 * smoothed `pose` block below drives the joint based sprite renderer.
 */
export class Player extends Entity {
    public facing: number
    public angle: number
    /** Angle of the last shot, kept while the body turns. */
    public fireAngle: number
    public ammo: number
    public invincible: number
    public cooldown: number
    public recoil: number
    public slash: number
    public slashAngle: number
    public prone: boolean
    public proneTime: number
    /** Last safe standing position, used after falling into a gap. */
    public safeX: number
    public ride: Platform | null
    public grounded: boolean
    /** Coyote time: a jump still works this long after leaving a ledge. */
    public jumpGrace: number
    /** Input buffer: a jump pressed just before landing still fires. */
    public jumpBuffer: number
    public animation: PlayerPose
    /** Horizontal input of the last frame, read by the animation pass. */
    public moveDirection: number
    /** True from the killing blow until a respawn puts the body back in play. */
    public dead: boolean
    /** Seconds since the body went down, drives the prompt countdown. */
    public deathTime: number
    /** What killed the player, shown by the death prompt. */
    public deathCause: string

    private readonly game: Game

    public constructor(game: Game, x: number, y: number, ammo: number) {
        super(x, y, 26, 43, MAX_SHIELD)
        this.game = game
        this.addTag('player')
        this.facing = 1
        this.angle = 0
        this.fireAngle = 0
        this.ammo = ammo
        this.invincible = 0
        this.cooldown = 0
        this.recoil = 0
        this.slash = 0
        this.slashAngle = 0
        this.prone = false
        this.proneTime = 0
        this.safeX = x
        this.ride = null
        this.grounded = true
        this.jumpGrace = 0
        this.jumpBuffer = 0
        this.moveDirection = 0
        this.dead = false
        this.deathTime = 0
        this.deathCause = ''
        this.animation = {
            yaw: 1, targetFace: 1, prone: 0, gait: 0, cycle: 0,
            air: 0, falling: 0, landing: 0, shield: 0
        }
    }

    /** Y coordinate the weapon fires from. */
    public muzzleY(): number {
        return this.y - (this.prone ? 10 : 26)
    }

    /** Current aim angle, either from the pointer, the stick or the facing. */
    public aimAngle(): number {
        const aim = this.game.input.aim
        if (aim.source === 'stick') return aim.stickAngle
        if (aim.visible) return Math.atan2(aim.y - this.muzzleY(), aim.x - this.x)
        return this.facing === 1 ? 0 : Math.PI
    }

    /** Melee when something is close, otherwise fire the selected weapon. */
    public attack(): void {
        if (this.dead || this.game.weaponWaitRelease) return
        if (this.game.rocketArmed) {
            this.fireRocket()
            return
        }

        const height = this.muzzleY() - 2
        let target: Enemy | null = null
        let nearest = Infinity
        for (const enemy of this.game.enemies) {
            if (enemy.destroyed || enemy.type === 'target') continue
            const offset = enemy.position.sub(this.position)
            const reach = enemy.armored ? 83 : 58
            const cost = Math.abs(offset.x) + Math.abs(offset.y)
            if (Math.abs(offset.x) > reach || Math.abs(enemy.y - height) > 34 || cost >= nearest) continue
            target = enemy
            nearest = cost
        }

        let orbTarget: OrbView | null = null
        for (const orb of this.game.energyOrbs) {
            if (orb.life <= 0) continue
            const cost = Math.abs(orb.x - this.x) + Math.abs(orb.y - height)
            if (Math.abs(orb.x - this.x) > 65 || Math.abs(orb.y - height) > 38 || cost >= nearest) continue
            orbTarget = orb
            nearest = cost
        }

        if (orbTarget) {
            this.slashAngle = Math.atan2(orbTarget.y - height, orbTarget.x - this.x)
            this.slash = .20
            this.cooldown = .38
            this.game.audio.tone(57, .125, .047, 'triangle')
            this.game.bladeOrb(orbTarget as EnergyOrb)
            return
        }

        if (target) {
            this.slashAngle = Math.atan2(target.y - height, target.x - this.x)
            this.slash = .20
            this.cooldown = .38
            this.game.audio.tone(57, .125, .047, 'triangle')
            this.game.bladeEnemy(target)
            return
        }

        if (this.game.specialArmed) this.fireSpecial()
        else this.fireRifle()
    }

    /** Standard rifle shot. */
    public fireRifle(): void {
        if (!this.ammo) {
            this.cooldown = .35
            this.game.audio.tone(37, .07, .025, 'triangle')
            this.game.director.notice('弹药耗尽 · 寻找补给，或从检查点重试')
            return
        }
        const angle = this.aimAngle()
        const direction = new Vector2D(angle)
        this.angle = angle
        this.fireAngle = angle
        this.ammo--
        this.cooldown = .113
        this.recoil = .075
        this.game.fireShot(new Bullet(
            this.x + direction.x * 18,
            this.muzzleY() + direction.y * 18,
            direction.mul(1060),
            .80,
            false
        ))
        this.game.audio.tone(50, .07, .038, 'square')
        this.game.events.emit('player:fire', 'rifle')
    }

    /** Scatter or pulse shot, depending on the level's secondary weapon. */
    public fireSpecial(): void {
        const weapon = this.game.level.special?.kind ?? 'scatter'
        const scatter = weapon === 'scatter'
        const angle = this.aimAngle()
        const speed = scatter ? 890 : 1240
        this.game.specialAmmo--
        this.cooldown = scatter ? .37 : .47
        this.recoil = .13
        this.angle = angle
        this.fireAngle = angle
        const offsets = scatter ? [-.23, -.115, 0, .115, .23] : [0]
        for (const offset of offsets) {
            const direction = new Vector2D(angle + offset)
            this.game.fireShot(new Bullet(
                this.x + direction.x * 18,
                this.muzzleY() + direction.y * 18,
                direction.mul(speed),
                scatter ? .28 : .62,
                false,
                {
                    weapon,
                    power: scatter ? 1 : 3,
                    contacts: scatter ? null : new Set<number>()
                }
            ))
        }
        this.game.audio.tone(scatter ? 48 : 63, .18, .075, scatter ? 'square' : 'triangle')
        this.game.events.emit('player:fire', 'special')
        if (!this.game.specialAmmo) {
            this.game.specialArmed = false
            this.game.director.notice('特殊弹药耗尽 · 已切回步枪', 2)
        }
        this.game.hud.update()
    }

    /** Single rocket, armed through the equipment switch. */
    public fireRocket(): void {
        const angle = this.aimAngle()
        const direction = new Vector2D(angle)
        this.game.rocketState = 'spent'
        this.game.rocketArmed = false
        this.angle = angle
        this.fireAngle = angle
        this.cooldown = .42
        this.recoil = .14
        this.game.fireShot(new Bullet(
            this.x + direction.x * 19,
            this.muzzleY() + direction.y * 19,
            direction.mul(510),
            1.3,
            false,
            { rocket: true }
        ))
        this.game.audio.tone(39, .25, .085, 'sawtooth')
        this.game.events.emit('player:fire', 'rocket')
        this.game.hud.update()
    }

    /** Take one shield segment; `cause` bypasses invincibility frames. */
    public damage(cause: string = '', source: string = '敌方攻击', impactX: number = this.x): void {
        if (this.dead || (!cause && this.invincible > 0) || this.game.mode !== 'playing') return
        this.hp = Math.max(0, this.hp - 1)
        this.invincible = 1.2
        // Shake only this client's camera: remote players are mirrored states,
        // never `Player` instances, so their damage does not reach this method.
        this.game.camera.shake(DAMAGE_SHAKE_MAGNITUDE, DAMAGE_SHAKE_DURATION, DAMAGE_SHAKE_INTERVAL)
        this.game.spawnBurst(this.x, this.y - 24, '#ff795f')
        this.game.audio.tone(38, .22, .09, 'sawtooth')
        this.game.events.emit('player:damaged', source, this.hp)
        if (this.hp) return
        this.die(cause || source, source, impactX)
    }

    // Collision callbacks: `CollisionManager` detected the overlap

    /** Hostile fire reached the body. */
    public onShotHit(shot: Bullet): boolean {
        if (this.game.guardTime > 0 && !shot.wave) {
            this.game.spawnBurst(shot.x, shot.y, '#9af5ed', 7)
            this.game.playCombatCue('shieldBlock')
            return true
        }
        const name = shot.wave ? '贴地波'
            : shot.towerLane === 'middle' ? '中位扫射'
                : shot.towerLane === 'upper' ? '上层扫射' : '敌弹'
        this.damage('', name)
        return true
    }

    /** A robot body or an energy orb touched the player. */
    public onBodyContact(other: GameObject): void {
        if (other instanceof Enemy) {
            this.damage('', other.armored ? '首领碰撞' : '训练机碰撞')
            return
        }
        if (!(other instanceof EnergyOrb)) return
        if (this.game.mirroring) other.life = 0
        else this.game.breakEnergyOrb(other)
        this.game.spawnBurst(other.x, other.y, '#dbbaff', 10)
        this.damage('', '能量球')
    }

    /** A rocket blast caught the body. */
    public onBlast(_x: number, _y: number, _radius: number): void {
        this.game.director.notice('被自己的爆炸波及 · 护盾 −1', 2.5)
        this.damage('被自己的火箭爆炸波及，护盾耗尽。', '火箭爆炸')
    }

    /** The body overlaps a floating pickup. */
    public onCollect(pickup: Pickup, slot: PickupSlot): boolean {
        if (slot === 'supply') return this.collectSupply(pickup)
        if (slot === 'gear') return this.collectGear(pickup)
        return this.collectRocket(pickup)
    }

    /** Ammo and shield packs. */
    private collectSupply(item: Pickup): boolean {
        const game = this.game
        if (item.kind === 'shield' && this.hp >= MAX_SHIELD) return false
        if (item.kind === 'ammo') {
            this.ammo += item.amount
            game.director.notice(`弹药 +${item.amount}`, 1.2)
        } else {
            this.hp++
        }
        game.events.emit('pickup:collect', item.kind, item.amount)
        game.events.emit('pickup:taken', 'supply', item.id)
        if (item.kind === 'shield') game.events.emit('player:heal', this.hp)
        game.spawnBurst(item.x, item.y, item.kind === 'ammo' ? '#ffcf80' : '#9df3dd')
        game.audio.tone(81, .22, .055, 'triangle')
        return true
    }

    /** Rare gear chips: special ammo, the crest shield and the slow module. */
    private collectGear(item: Pickup): boolean {
        const game = this.game
        if (item.kind === 'guard' && game.guard) return false
        game.collectedGear.add(item.id)
        game.events.emit('pickup:taken', 'gear', item.id)
        if (item.kind === 'weapon') {
            game.specialAmmo += item.amount
            const control = game.input.touchControlsVisible
                ? '点切换武器'
                : `按 ${keyLabel(game.input.keyFor('special'))} 切换`
            game.director.notice(`拾取${game.level.special?.label ?? '特殊武器'} · ${item.amount} 发 · ${control}`, 3.6)
        } else if (item.kind === 'guard') {
            game.guard = true
            const control = game.input.touchControlsVisible
                ? '点举盾'
                : `按 ${keyLabel(game.input.keyFor('guard'))} 举盾`
            game.director.notice(`中南校徽盾牌 · ${control} · 抵挡敌弹 1 秒`, 3.6)
        } else {
            game.slowTime = item.amount
            game.director.notice(`缓速模块 · 机器人和敌弹减速 ${item.amount} 秒`, 3.2)
        }
        game.events.emit('pickup:collect', item.kind, item.amount)
        game.spawnBurst(item.x, item.y,
            item.kind === 'weapon' ? game.level.special?.color ?? '#b5eaf6' : '#b5eaf6', 18)
        game.audio.tone(85, .24, .07, 'triangle')
        return true
    }

    /** The single rocket launcher drop. */
    private collectRocket(item: Pickup): boolean {
        const game = this.game
        game.events.emit('pickup:collect', 'weapon', 1)
        game.events.emit('pickup:taken', 'rocket', 0)
        game.spawnBurst(item.x, item.y, '#ffcb76', 16)
        game.rocketState = 'held'
        game.director.notice(game.input.touchControlsVisible
            ? '拾取火箭筒 · 仅 1 发 · 点切换武器'
            : `拾取火箭筒 · 仅 1 发 · 按 ${keyLabel(game.input.keyFor('rocket'))} 切换`, 4)
        game.audio.tone(82, .26, .08, 'triangle')
        return true
    }

    /** Kill the body: it leaves the world and the director shows the prompt. */
    private die(cause: string, source: string, impactX: number): void {
        const game = this.game
        this.dead = true
        this.deathTime = 0
        this.deathCause = cause
        this.hp = 0
        this.prone = false
        // A bigger burst than a regular hit so the spot reads as a wipe-out.
        game.spawnBurst(this.x, this.y - 22, '#ff9a76', 26)
        game.spawnBurst(this.x, this.y - 34, '#ffe1b8', 14)
        game.audio.tone(31, .42, .11, 'sawtooth')
        game.lostMessage = cause
        game.recordDown(source, impactX)
        game.events.emit('player:died', source, impactX)
        game.director.playerDown()
    }

    /** Put the body back on its feet without rebuilding the world. */
    public revive(x: number): void {
        this.x = x
        this.y = GROUND
        this.velocity.set(new Vector2D(0, 0))
        this.hp = MAX_SHIELD
        this.dead = false
        this.deathTime = 0
        this.deathCause = ''
        this.invincible = RESPAWN_INVINCIBLE
        this.grounded = true
        this.ride = null
        this.safeX = x
        this.prone = false
        this.proneTime = 0
        this.jumpGrace = 0
        this.jumpBuffer = 0
        this.slash = 0
        this.recoil = 0
    }

    /** Horizontal movement, jumping, landing and falling out of the level. */
    public update(delta: number): void {
        if (this.dead) return
        super.update(delta)
        const input = this.game.input
        const direction = Number(input.held('right') || input.moveStick.direction === 1)
            - Number(input.held('left') || input.moveStick.direction === -1)
        this.moveDirection = direction
        if (direction) this.facing = direction

        const level = this.game.level
        const limit = level.warden && !this.game.wardenDone
            ? level.warden.barrier
            : this.game.bossDone ? this.game.GOAL + 55 : level.barrier
        const wantsProne = input.held('prone') || input.moveStick.downward
        const crawling = wantsProne && this.grounded
        this.x = bound(this.x + direction * (crawling ? CRAWL_SPEED : WALK_SPEED) * delta, 22, limit)

        // Coyote time plus an input buffer keeps jumps forgiving on platforms.
        this.jumpGrace = this.grounded ? .085 : Math.max(0, this.jumpGrace - delta)
        this.jumpBuffer = this.game.jump ? .10 : Math.max(0, this.jumpBuffer - delta)
        this.game.jump = false
        if (wantsProne) this.jumpBuffer = 0
        if (this.jumpBuffer > 0 && this.jumpGrace > 0) {
            this.velocity.y = -JUMP_SPEED
            this.jumpGrace = 0
            this.jumpBuffer = 0
            this.game.events.emit('player:jump', this.x, this.y)
        }

        const oldY = this.y
        this.velocity.y += GRAVITY * delta
        this.y += this.velocity.y * delta

        const landing = this.velocity.y >= 0
            ? this.game.platforms.find(platform => this.x > platform.x - 8
                && this.x < platform.x + platform.w + 8
                && (this.ride === platform || oldY <= Math.max(platform.previousY, platform.y) + .01)
                && this.y >= platform.y) ?? null
            : null
        const floor = this.game.isFloor(this.x) && oldY <= GROUND + .01 && this.y >= GROUND
        this.grounded = Boolean(landing || floor)
        this.ride = landing
        if (this.grounded) {
            this.y = landing ? landing.y : GROUND
            this.velocity.y = 0
            if (!landing && this.game.isFloor(this.x, 27)) this.safeX = this.x
        }

        if (this.y > H + 34) {
            const fallX = this.x
            this.x = this.safeX
            this.jumpGrace = 0
            this.jumpBuffer = 0
            this.y = GROUND
            this.velocity.y = 0
            this.grounded = true
            this.game.director.notice('跌落 · 护盾 −1 · 已回到安全路面')
            this.damage('跌落后护盾耗尽。', '跌落', fallX)
        }

        this.prone = wantsProne && this.grounded
        this.proneTime = this.prone ? this.proneTime + delta : 0
    }

    /** Smooth the rig towards the current movement state. */
    public animate(delta: number, moving: boolean, wasGrounded: boolean): void {
        const pose = this.animation
        const motionless = this.game.view.reduceMotion.matches
        const lowTarget = Number(this.prone)
        const riseDuration = this.grounded ? .17 : .095
        const postureStep = delta / (this.prone ? .14 : riseDuration)

        pose.shield += bound(Number(this.game.guardTime > 0) - pose.shield, -delta * 10, delta * 15)
        pose.prone = motionless
            ? lowTarget
            : pose.prone + bound(lowTarget - pose.prone, -postureStep, postureStep)

        const gaitTarget = Number(moving && this.grounded)
        const gaitStep = delta * (gaitTarget ? 12 : 10)
        pose.gait += bound(gaitTarget - pose.gait, -gaitStep, gaitStep)
        if (pose.gait > 0) pose.cycle = (pose.cycle + delta * (15 - pose.prone * 5.5)) % (Math.PI * 2)

        pose.air += bound(Number(!this.grounded) - pose.air, -delta * 17, delta * 13)
        const fallTarget = bound((this.velocity.y + 55) / 225, 0, 1)
        pose.falling += bound(fallTarget - pose.falling, -delta * 10, delta * 10)
        pose.landing = !wasGrounded && this.grounded ? .13 : Math.max(0, pose.landing - delta)

        if (this.moveDirection) {
            pose.targetFace = this.moveDirection
        } else if (this.game.input.aim.held || this.slash > 0) {
            const aimX = Math.cos(this.slash > 0 ? this.slashAngle : this.angle)
            if (Math.abs(aimX) > .20) pose.targetFace = Math.sign(aimX)
        }
        const turnDuration = this.prone ? .25 : this.grounded ? .20 : .16
        const turnStep = 2 * delta / turnDuration
        pose.yaw = motionless
            ? pose.targetFace
            : pose.yaw + bound(pose.targetFace - pose.yaw, -turnStep, turnStep)
    }
}
