import { CanvasView } from './CanvasView.js'
import {
    CAMERA_LEAD, CLEAR_AWARD_RULES, DEATH_RESPAWN_DELAY, GROUND, MAX_REVIVES, MAX_SHIELD,
    MELEE_DAMAGE, MISSION_RECEIPT_HOLD, ORB_DEPLOY_DELAY, ORB_DEPLOY_POINTS,
    ORB_DEPLOY_STAGGER, RESPAWN_INVINCIBLE, ORB_LOCK_DURATION, ORB_SPEED,
    ROCKET_BLAST_LIFE, ROCKET_RADIUS
} from './Constants.js'
import { LEVELS, MISSION_RECEIPTS } from './Data.js'
import { GameEvents } from './core/GameEvents.js'
import { ModHost } from './mods/ModHost.js'
import { NetLink } from './net/NetLink.js'
import { StageRenderer } from './render/StageRenderer.js'
import { AudioManager } from './systems/AudioManager.js'
import { CollisionManager } from './systems/CollisionManager.js'
import { Director } from './systems/Director.js'
import { Hud } from './systems/Hud.js'
import { InputController } from './systems/InputController.js'
import { Camera } from './world/Camera.js'
import { Platform } from './world/Platform.js'
import { Blast, Spark } from './entities/Effects.js'
import { Bullet } from './entities/Bullet.js'
import { EnergyOrb } from './entities/EnergyOrb.js'
import { Enemy } from './entities/Enemy.js'
import { Pickup } from './entities/Pickup.js'
import { Player } from './entities/Player.js'
import { Vector2D, bound } from '../../lib/game2d/math.js'
import type {
    ClearAwards, EnemyKind, GameMode, ImpactKind, ImpactMark, LevelData, PickupKind,
    RunReviewEntry, SectionData
} from './Types.js'
import type {
    NetEnemyState, NetFireCommand, NetOrbState, NetPickupCommand, NetShotSpec,
    NetShotState, NetWorldSnapshot
} from './net/NetTypes.js'

/** One player in the shared world, local or mirrored. */
export interface Combatant {
    readonly id: string
    readonly x: number
    readonly y: number
    readonly prone: boolean
    /** Seconds spent prone, so robots can decide on low shots. */
    readonly proneTime: number
    /** Downed players are neither drawn nor targeted. */
    readonly dead: boolean
}

/** Snapshot restored whenever the player dies or retries. */
export interface Checkpoint {
    index: number
    elapsed: number
    kills: number
    score: number
    ammo: number
    rocket: 'ready' | 'held' | 'spent'
    defeated: Set<number>
    bossDone: boolean
    wardenDone: boolean
    collectedGear: Set<number>
    specialAmmo: number
    guard: boolean
    slowTime: number
}

/** Running totals carried between levels. */
export interface RunTotals {
    elapsed: number
    kills: number
    score: number
}

/**
 * The world aggregate: owns the level, the entity lists, the camera and the
 * frame update. Presentation lives in `StageRenderer`, screen flow in
 * `Director`, so this class stays focused on simulation.
 */
export class Game {
    public readonly view: CanvasView
    public readonly audio: AudioManager
    public readonly hud: Hud
    public readonly input: InputController
    public readonly director: Director
    public readonly camera: Camera
    public readonly renderer: StageRenderer
    /** Runtime mod registry and hook dispatcher. */
    public readonly mods: ModHost
    /** LAN co-op link; idle until a room is opened or joined. */
    public readonly net: NetLink
    /** Typed event bus: every system and every mod listens here. */
    public readonly events: GameEvents
    /** Central overlap detection and callback dispatch. */
    public readonly collisions: CollisionManager

    public mode: GameMode
    public levelIndex: number
    public level: LevelData
    public platforms: Platform[]
    public sectionIndex: number

    public player: Player
    public enemies: Enemy[]
    public shots: Bullet[]
    public energyOrbs: EnergyOrb[]
    public sparks: Spark[]
    public blasts: Blast[]
    public impactMarks: ImpactMark[]
    public supplies: Pickup[]
    public gearPickups: Pickup[]
    public rocketPickup: Pickup | null
    public campusPlates: HTMLImageElement[]
    /** Full colour plate used by the epilogue insert. */
    public finalePlate: HTMLImageElement | null

    public checkpoint: Checkpoint
    public collectedGear: Set<number>
    public runReview: (RunReviewEntry | null)[]

    public levelTime: number
    public introTime: number
    public filmState: 'none' | 'loading' | 'playing'
    public filmUrl: string
    public filmWait: number
    public epilogue: boolean
    public storyBeat: number
    public elapsed: number
    public kills: number
    public score: number
    public revivesRemaining: number
    public levelStartScore: number
    public levelRunTime: number
    public clearAwards: ClearAwards | null
    public timer: number
    public jump: boolean
    public bossDone: boolean
    public wardenDone: boolean
    public endingTime: number
    public rocketState: 'ready' | 'held' | 'spent'
    public rocketArmed: boolean
    public weaponWaitRelease: boolean
    public specialArmed: boolean
    public specialAmmo: number
    public guard: boolean
    public guardTime: number
    public slowTime: number
    public threatTime: number
    public lostMessage: string
    public muted: boolean
    public highContrast: boolean
    /** Identity counters for mod spawned entities, kept out of level ids. */
    private modEnemyId: number
    private modPickupId: number
    /** Host side: identity counters for everything the server simulates. */
    private nextShotId: number
    private nextOrbId: number
    /** Client side: shots and blade hits waiting to be sent to the host. */
    private pendingShots: Bullet[]
    private pendingBladeEnemy: number
    private pendingBladeOrb: number

    public constructor() {
        this.view = new CanvasView()
        this.audio = new AudioManager(this)
        this.hud = new Hud(this)
        this.input = new InputController(this)
        this.director = new Director(this)
        this.camera = new Camera()
        this.renderer = new StageRenderer(this, this.view)
        this.events = new GameEvents()
        this.collisions = new CollisionManager(this)
        this.net = new NetLink(this)
        this.mods = new ModHost(this, LEVELS)

        this.mode = 'title'
        this.levelIndex = 0
        this.level = this.mods.levelFor(0)
        this.platforms = []
        this.sectionIndex = 0

        this.player = new Player(this, this.level.sections[0].spawn, GROUND, this.level.sections[0].ammo)
        this.enemies = []
        this.shots = []
        this.energyOrbs = []
        this.sparks = []
        this.blasts = []
        this.impactMarks = []
        this.pendingShots = []
        this.pendingBladeEnemy = -1
        this.pendingBladeOrb = -1
        this.supplies = []
        this.gearPickups = []
        this.rocketPickup = null
        this.campusPlates = []
        this.finalePlate = null

        this.checkpoint = this.freshCheckpoint(0, { elapsed: 0, kills: 0, score: 0 })
        this.collectedGear = new Set<number>()
        this.runReview = []

        this.levelTime = 0
        this.introTime = 0
        this.filmState = 'none'
        this.filmUrl = ''
        this.filmWait = 0
        this.epilogue = false
        this.storyBeat = -1
        this.elapsed = 0
        this.kills = 0
        this.score = 0
        this.revivesRemaining = MAX_REVIVES
        this.levelStartScore = 0
        this.levelRunTime = 0
        this.clearAwards = null
        this.timer = 0
        this.jump = false
        this.bossDone = false
        this.wardenDone = false
        this.endingTime = 0
        this.rocketState = 'spent'
        this.rocketArmed = false
        this.weaponWaitRelease = false
        this.specialArmed = false
        this.specialAmmo = 0
        this.guard = false
        this.guardTime = 0
        this.slowTime = 0
        this.threatTime = 0
        this.lostMessage = ''
        this.muted = false
        this.highContrast = false
        this.modEnemyId = 9000
        this.modPickupId = 9000
        this.nextShotId = 1
        this.nextOrbId = 1
        this.pendingShots = []
        this.pendingBladeEnemy = -1
        this.pendingBladeOrb = -1

        this.loadLevel(0)
    }

    /** Logical viewport width, owned by the view. */
    public get width(): number {
        return this.view.width
    }

    /** Checkpoints of the active level. */
    public get sections(): readonly SectionData[] {
        return this.level.sections
    }

    /** World X coordinate of the exit gate. */
    public get GOAL(): number {
        return this.level.goal
    }

    /** Revives available on a fresh run. */
    public get maxRevives(): number {
        return MAX_REVIVES
    }

    // Level lifecycle

    private freshCheckpoint(index: number, totals: RunTotals): Checkpoint {
        return {
            index,
            elapsed: totals.elapsed,
            kills: totals.kills,
            score: totals.score,
            ammo: this.level.sections[0]?.ammo ?? 50,
            rocket: 'spent',
            defeated: new Set<number>(),
            bossDone: false,
            wardenDone: false,
            collectedGear: new Set<number>(),
            specialAmmo: 0,
            guard: false,
            slowTime: 0
        }
    }

    /** Snapshot the current run so a retry can restore it. */
    private captureCheckpoint(index: number, ammo: number): Checkpoint {
        return {
            index,
            elapsed: this.elapsed,
            kills: this.kills,
            score: this.score,
            ammo,
            rocket: this.rocketState,
            bossDone: this.bossDone,
            wardenDone: this.wardenDone,
            defeated: new Set(this.enemies.filter(enemy => enemy.destroyed).map(enemy => enemy.id)),
            collectedGear: new Set(this.collectedGear),
            specialAmmo: this.specialAmmo,
            guard: this.guard,
            slowTime: this.slowTime
        }
    }

    /** Switch to another level and restore its first checkpoint. */
    public loadLevel(index: number, totals: RunTotals = { elapsed: 0, kills: 0, score: 0 }): void {
        if (index === 0) this.runReview = []
        this.runReview[index] = { downs: [], bossRetries: 0, rounds: null }
        this.levelIndex = index
        this.view.canvas.parentElement?.setAttribute('data-stage', String(index + 1))
        this.level = this.mods.levelFor(index)
        this.camera.resize(this.level.end, this.width)
        this.levelStartScore = totals.score
        this.levelRunTime = 0
        this.clearAwards = null

        this.checkpoint = this.freshCheckpoint(0, totals)
        this.checkpoint.ammo = this.level.sections[0].ammo
        this.checkpoint.rocket = this.level.rocket ? 'ready' : 'spent'
        this.resetWorld()
        this.events.emit('level:load', index, this.level.name)
    }

    /**
     * Late join: drop into the host's world at its latest checkpoint.
     * Used by the guest as soon as the host reports its position.
     */
    public joinAt(level: number, section: number): void {
        if (level !== this.levelIndex) this.loadLevel(level)
        const index = Math.min(Math.max(0, section), this.sections.length - 1)
        this.resetWorld(index)
        this.player.invincible = RESPAWN_INVINCIBLE
        this.director.changeMode('playing')
    }

    /** Rebuild the current level so mod level patches take effect at once. */
    public reloadLevel(): void {
        this.loadLevel(this.levelIndex, { elapsed: this.elapsed, kills: this.kills, score: this.score })
    }

    /** Rebuild the world from the current checkpoint. */
    public resetWorld(index: number = 0): void {
        const start = this.sections[index]
        this.sectionIndex = index
        this.elapsed = this.checkpoint.elapsed
        this.kills = this.checkpoint.kills
        this.score = this.checkpoint.score
        this.camera.snap(start.spawn, CAMERA_LEAD)

        this.player = new Player(this, start.spawn, GROUND, this.checkpoint.ammo)
        this.player.safeX = start.spawn

        this.enemies = this.level.encounter
            .map(([type, x, y, hp], id) => ({ type, x, y, hp, id }))
            .filter(spec => spec.x >= start.x)
            .map((spec, order) => new Enemy(
                this, spec.id, spec.type, spec.x, spec.y, spec.hp, order % 2 ? 1 : -1
            ))
        for (const enemy of this.enemies) {
            if (this.checkpoint.defeated.has(enemy.id)) enemy.hp = 0
        }

        this.shots = []
        this.energyOrbs = []
        this.sparks = []
        this.blasts = []
        this.impactMarks = []
        // Ids come from the level table so host and clients agree on which
        // supply is which, even after a checkpoint filter.
        this.supplies = this.level.supplies
            .map(([x, y, kind, amount], id) => ({ x, y, kind, amount, id }))
            .filter(spec => spec.x >= start.x)
            .map(spec => new Pickup(spec.x, spec.y, spec.kind, spec.amount ?? 0, spec.id).addTag('supply'))
        this.platforms = this.level.platforms.map(([x, y, width, motion]) => new Platform(x, y, width, motion ?? null))

        this.levelTime = 0
        this.updatePlatforms(0)

        this.rocketState = this.checkpoint.rocket
        this.rocketPickup = this.rocketState === 'ready' && this.level.rocket
            ? new Pickup(this.level.rocket.x, this.level.rocket.y, 'weapon').addTag('launcher')
            : null
        this.rocketArmed = false
        this.specialArmed = false
        this.specialAmmo = this.checkpoint.specialAmmo
        this.collectedGear = new Set(this.checkpoint.collectedGear)
        this.gearPickups = (this.level.gear ?? [])
            .map(([x, y, kind, amount], id) => new Pickup(x, y, kind, amount ?? 0, id).addTag('gear'))
            .filter(item => !this.collectedGear.has(item.id))

        this.guard = this.checkpoint.guard
        this.guardTime = 0
        this.slowTime = this.checkpoint.slowTime
        this.threatTime = 0
        this.bossDone = this.checkpoint.bossDone
        this.wardenDone = this.checkpoint.wardenDone
        this.endingTime = 0
        this.jump = false
    }

    /** True when `x` is above solid ground rather than a gap. */
    public isFloor(x: number, margin: number = 0): boolean {
        return !this.level.gaps.some(([left, right]) => x > left - margin && x < right + margin)
    }

    private updatePlatforms(delta: number): void {
        this.levelTime += delta
        for (const platform of this.platforms) platform.advance(this.levelTime, this.player)
    }

    /** Time and ammo bonus for the level that was just completed. */
    public calculateClearAwards(index: number, seconds: number, rounds: number): ClearAwards {
        const rule = CLEAR_AWARD_RULES[index]
        return {
            seconds,
            rounds,
            time: Math.round(rule.timeCap * bound((rule.slow - seconds) / (rule.slow - rule.fast), 0, 1)),
            ammo: bound(rounds, 0, rule.ammoCap)
        }
    }

    /** True when this client mirrors the host instead of simulating the world. */
    public get mirroring(): boolean {
        return this.net.isClient
    }

    /** Every player in the shared world: local first, then mirrored peers. */
    public combatants(): Combatant[] {
        const list: Combatant[] = [{
            id: this.net.id,
            x: this.player.x,
            y: this.player.y,
            prone: this.player.prone,
            proneTime: this.player.proneTime,
            dead: this.player.dead
        }]
        for (const remote of this.net.remotes) {
            list.push({
                id: remote.id,
                x: remote.state.x,
                y: remote.state.y,
                prone: remote.state.prone,
                proneTime: remote.state.prone ? 9 : 0,
                dead: remote.state.dead
            })
        }
        return list
    }

    /** Players still standing; robots never aim at a downed body. */
    private standing(): Combatant[] {
        const alive = this.combatants().filter(combatant => !combatant.dead)
        return alive.length ? alive : this.combatants()
    }

    /** True when any standing player, local or mirrored, is within `range`. */
    public hasPlayerNear(fromX: number, range: number): boolean {
        return this.combatants().some(combatant =>
            !combatant.dead && Math.abs(combatant.x - fromX) <= range)
    }

    /** Closest standing player to a world x, used for AI engagement ranges. */
    public nearestTarget(fromX: number): Combatant {
        const list = this.standing()
        let best = list[0]
        let distance = Math.abs(best.x - fromX)
        for (const combatant of list) {
            const next = Math.abs(combatant.x - fromX)
            if (next < distance) {
                best = combatant
                distance = next
            }
        }
        return best
    }

    /** Random standing player within range, falling back to the whole roster. */
    public pickTarget(fromX: number, range: number = Infinity): Combatant {
        const all = this.standing()
        const inRange = all.filter(combatant => Math.abs(combatant.x - fromX) <= range)
        const pool = inRange.length ? inRange : all
        return pool[Math.floor(Math.random() * pool.length)]
    }

    // Attack seam: the host spawns every projectile, clients ask for it

    /**
     * Fire one projectile. On the host it enters the simulation; on a client
     * it is queued and sent, so the server stays the only place bullets exist.
     */
    public fireShot(shot: Bullet): void {
        if (this.mirroring) {
            this.pendingShots.push(shot)
            return
        }
        shot.id = this.nextShotId++
        this.shots.push(shot)
    }

    /** Blade against a robot: applied by the host, reported by a client. */
    public bladeEnemy(enemy: Enemy): void {
        if (this.mirroring) {
            this.pendingBladeEnemy = enemy.id
            return
        }
        if (enemy.armored && enemy.phase !== 'exposed') {
            this.combatImpact('armor', enemy.x, enemy.y)
            return
        }
        this.damageEnemy(enemy, enemy.x, enemy.y, MELEE_DAMAGE, true)
    }

    /** Blade against an orb: applied by the host, reported by a client. */
    public bladeOrb(orb: EnergyOrb): void {
        if (this.mirroring) {
            this.pendingBladeOrb = orb.id
            return
        }
        this.breakEnergyOrb(orb)
    }

    /** True when a client has an attack waiting for the host. */
    public hasPendingFire(): boolean {
        return this.pendingShots.length > 0 || this.pendingBladeEnemy >= 0 || this.pendingBladeOrb >= 0
    }

    /** Everything a client queued since the last send. */
    public drainFire(): NetFireCommand {
        const command: NetFireCommand = {
            shots: this.pendingShots.map(shot => ({
                x: shot.x, y: shot.y,
                vx: shot.velocity.x, vy: shot.velocity.y,
                life: shot.life, rocket: shot.rocket, weapon: shot.weapon,
                power: shot.power, piercing: shot.contacts !== null
            })),
            bladeEnemy: this.pendingBladeEnemy,
            bladeOrb: this.pendingBladeOrb
        }
        this.pendingShots = []
        this.pendingBladeEnemy = -1
        this.pendingBladeOrb = -1
        return command
    }

    /** Damage only ever resolves on the host. */
    public damageEnemy(enemy: Enemy, x: number, y: number, damage: number, blade: boolean = false): void {
        if (enemy.netRemote || this.mirroring) return
        enemy.applyHit(x, y, damage, blade)
    }

    /** Host: spawn what a client fired and resolve its blade hits. */
    public applyPeerFire(command: NetFireCommand): void {
        for (const spec of command.shots) this.spawnPeerShot(spec)
        if (command.bladeEnemy >= 0) {
            const enemy = this.enemies.find(item => item.id === command.bladeEnemy && !item.destroyed)
            if (enemy) this.bladeEnemy(enemy)
        }
        if (command.bladeOrb >= 0) {
            const orb = this.energyOrbs.find(item => item.id === command.bladeOrb && item.life > 0)
            if (orb) this.breakEnergyOrb(orb)
        }
    }

    private spawnPeerShot(spec: NetShotSpec): void {
        const shot = new Bullet(
            spec.x, spec.y,
            new Vector2D(spec.vx, spec.vy),
            spec.life,
            false,
            {
                rocket: spec.rocket,
                weapon: spec.weapon,
                power: spec.power,
                contacts: spec.piercing ? new Set<number>() : null
            }
        )
        shot.id = this.nextShotId++
        this.shots.push(shot)
    }

    /** Host: a client took this pickup, so it leaves the shared world. */
    public removePickup(command: NetPickupCommand): void {
        if (command.kind === 'supply') this.supplies = this.supplies.filter(item => item.id !== command.id)
        else if (command.kind === 'gear') this.gearPickups = this.gearPickups.filter(item => item.id !== command.id)
        else this.rocketPickup = null
    }

    /** Add (or subtract) score and publish it. */
    public awardScore(delta: number): void {
        this.score += delta
        this.events.emit('score:change', this.score, delta)
    }

    /** Spawn a robot at runtime; used by mods for custom waves. */
    public spawnEnemy(kind: EnemyKind, x: number, y: number, hp: number): Enemy {
        const id = this.modEnemyId++
        const enemy = new Enemy(this, id, kind, x, y, hp, x >= this.player.x ? -1 : 1)
        this.enemies.push(enemy)
        return enemy
    }

    /** Drop a supply or gear chip at runtime. */
    public spawnPickup(kind: PickupKind, x: number, y: number, amount: number = 0): Pickup {
        const pickup = new Pickup(x, y, kind, amount, this.modPickupId++)
        if (kind === 'weapon' || kind === 'guard' || kind === 'slow') {
            pickup.addTag('gear')
            this.gearPickups.push(pickup)
        } else {
            pickup.addTag('supply')
            this.supplies.push(pickup)
        }
        return pickup
    }

    // Client side: adopt the host's world

    /** Adopt one authoritative snapshot; nothing here is simulated locally. */
    public applyNetWorld(snapshot: NetWorldSnapshot): void {
        // A client that is not playing yet follows the room into the world.
        const waiting = this.mode === 'title' || this.mode === 'intro' || this.mode === 'paused'
            || this.mode === 'lost' || this.mode === 'failed'
        // Late joiners and clients following the host into another level drop
        // in at the host's checkpoint. Without this the local body stayed at
        // the level start while the host, robots and bullets were simulated
        // far ahead, so the newcomer saw an empty screen.
        if (snapshot.level !== this.levelIndex || waiting) {
            // Reload even when the index matches so the selected mods' level
            // patches are applied before the host snapshot is adopted.
            this.loadLevel(snapshot.level)
            this.joinAt(snapshot.level, snapshot.section)
            // The checkpoint can be more than a screen behind the fight, so
            // land next to the host whenever the ground there is solid. Then
            // the newcomer immediately sees the running battle and its bullets.
            const host = snapshot.players[0]
            if (host && !host.dead && this.isFloor(host.x, 27)) {
                this.player.x = host.x
                this.player.safeX = host.x
                this.camera.snap(host.x, CAMERA_LEAD)
            }
        }
        const section = Math.min(Math.max(0, snapshot.section), this.sections.length - 1)
        this.sectionIndex = section
        this.checkpoint.index = section
        this.score = snapshot.score
        this.kills = snapshot.kills
        this.elapsed = snapshot.elapsed
        this.bossDone = snapshot.bossDone
        this.wardenDone = snapshot.wardenDone
        this.applyNetPickups(snapshot.supplies, snapshot.gear, snapshot.rocket)
        this.applyNetEnemies(snapshot.enemies)
        this.applyNetShots(snapshot.shots)
        this.applyNetOrbs(snapshot.orbs)
        if (snapshot.phase !== 'playing' && this.mode === 'playing') {
            this.director.changeMode(snapshot.phase === 'ending' ? 'ending' : 'cleared')
        }
    }

    private applyNetPickups(supplies: readonly number[], gear: readonly number[], rocket: boolean): void {
        const kept = new Set(supplies)
        this.supplies = this.supplies.filter(item => kept.has(item.id))
        const chips = new Set(gear)
        this.gearPickups = this.gearPickups.filter(item => chips.has(item.id))
        if (!rocket) this.rocketPickup = null
    }

    /** The host owns the roster, so mirror it exactly. */
    public applyNetEnemies(list: readonly NetEnemyState[]): void {
        const seen = new Set<number>()
        for (const state of list) {
            seen.add(state.id)
            let local = this.enemies.find(enemy => enemy.id === state.id)
            if (!local) {
                local = new Enemy(this, state.id, state.type, state.x, state.y, Math.max(1, state.hp), state.direction)
                this.enemies.push(local)
            }
            // Every mirrored robot stops running its own AI from now on.
            local.netRemote = true
            local.adopt(state)
        }
        // Robots the host no longer reports were destroyed.
        this.enemies = this.enemies.filter(enemy => seen.has(enemy.id))
    }

    /** Rebuild the projectile list from the snapshot, reusing what we have. */
    public applyNetShots(list: readonly NetShotState[]): void {
        const existing = new Map(this.shots.map(shot => [shot.id, shot]))
        const next: Bullet[] = []
        for (const state of list) {
            let shot = existing.get(state.id)
            if (!shot) {
                shot = new Bullet(
                    state.x, state.y,
                    new Vector2D(state.vx, state.vy),
                    state.life,
                    state.hostile,
                    {
                        rocket: state.rocket,
                        wave: state.wave,
                        weapon: state.weapon,
                        power: state.power,
                        towerLane: state.towerLane,
                        contacts: state.piercing ? new Set<number>() : null
                    }
                )
                shot.id = state.id
                shot.mirror = true
            } else {
                shot.x = state.x
                shot.y = state.y
                shot.velocity.set(new Vector2D(state.vx, state.vy))
                shot.life = state.life
            }
            next.push(shot)
        }
        this.shots = next
    }

    /** Rebuild the orb list from the snapshot. */
    public applyNetOrbs(list: readonly NetOrbState[]): void {
        const existing = new Map(this.energyOrbs.map(orb => [orb.id, orb]))
        const next: EnergyOrb[] = []
        for (const state of list) {
            let orb = existing.get(state.id)
            if (!orb) orb = new EnergyOrb(state.x, state.y, state.delay)
            orb.id = state.id
            orb.x = state.x
            orb.y = state.y
            orb.age = state.age
            orb.life = state.life
            orb.launched = state.launched
            orb.target = state.target
            orb.velocity.set(new Vector2D(state.vx, state.vy))
            next.push(orb)
        }
        this.energyOrbs = next
    }

    /** Cosmetic copy of a rocket blast the host resolved. */
    public spawnNetBlast(x: number, y: number): void {
        this.blasts.push(new Blast(x, y, ROCKET_RADIUS, ROCKET_BLAST_LIFE))
        this.spawnBurst(x, y, '#ffc173', 32)
        this.audio.tone(27, .37, .15, 'triangle')
    }

    /** Put the downed body back at the checkpoint without rebuilding the world. */
    public reviveAtCheckpoint(): void {
        if (this.revivesRemaining > 0) this.revivesRemaining--
        const index = Math.min(this.checkpoint.index, this.sections.length - 1)
        const section = this.sections[index]
        this.sectionIndex = index
        this.player.revive(section.spawn)
        this.player.ammo = Math.max(this.player.ammo, section.ammo)
        this.camera.snap(section.spawn, CAMERA_LEAD)
        // Fire aimed at the old spot must not land on the fresh body.
        this.shots = this.shots.filter(shot => !shot.hostile)
        this.energyOrbs = []
        this.events.emit('player:respawn', section.spawn)
        this.director.notice(`复活保护 ${RESPAWN_INVINCIBLE} 秒 · ${section.hint}`, 3.6)
    }

    /** Remember where a life was lost, for the retry summary. */
    public recordDown(source: string, impactX: number): void {
        const entry = this.runReview[this.levelIndex]
        if (!entry) return
        const start = this.sections[0].spawn
        entry.downs.push({
            section: this.sections[this.sectionIndex].name,
            progress: Math.round(bound((impactX - start) / (this.GOAL - start), 0, 1) * 100),
            source
        })
        entry.rounds = this.player.ammo
    }

    // Effects

    /** Spray `amount` particles out of a point. */
    public spawnBurst(x: number, y: number, color: string, amount: number = 9): void {
        for (let index = 0; index < amount; index++) {
            const angle = Math.random() * Math.PI * 2
            const speed = 35 + Math.random() * 155
            this.sparks.push(new Spark(
                x,
                y,
                new Vector2D(Math.cos(angle) * speed, Math.sin(angle) * speed - 40),
                .22 + Math.random() * .34,
                color
            ))
        }
    }

    /** Mark a hit on armour, blade or core and play its cue. */
    public combatImpact(kind: ImpactKind, x: number, y: number): void {
        const color = kind === 'armor' ? '#d6a474' : kind === 'blade' ? '#96ffdc' : '#fff3bd'
        this.impactMarks.push({ kind, x, y, left: .16 })
        this.spawnBurst(x, y, color, kind === 'core' ? 8 : 5)
        this.audio.playCombatCue(kind)
    }

    public playCombatCue(name: Parameters<AudioManager['playCombatCue']>[0]): void {
        this.audio.playCombatCue(name)
    }

    public updateSparks(delta: number): void {
        for (const spark of this.sparks) spark.update(delta)
        this.sparks = this.sparks.filter(spark => !spark.expired)
        for (const impact of this.impactMarks) impact.left -= delta
        this.impactMarks = this.impactMarks.filter(impact => impact.left > 0)
        for (const blast of this.blasts) blast.update(delta)
        this.blasts = this.blasts.filter(blast => !blast.expired)
    }

    /** Rocket impact: area damage, particles and self damage. Host only. */
    public detonate(x: number, y: number): void {
        if (this.mirroring) return
        const blast = new Blast(x, y, ROCKET_RADIUS, ROCKET_BLAST_LIFE)
        this.blasts.push(blast)
        this.spawnBurst(x, y, '#ffc173', 32)
        this.audio.tone(27, .37, .15, 'triangle')
        this.events.emit('combat:blast', x, y)
        this.collisions.resolveBlast(blast)
    }

    // Energy orbs

    /** Drop the warden's three orbs in front of the player. */
    public deployEnergyOrbs(enemy: Enemy): void {
        ORB_DEPLOY_POINTS.forEach(([offset, y], index) => {
            const x = enemy.origin + offset
            const orb = new EnergyOrb(x, y, ORB_DEPLOY_DELAY + index * ORB_DEPLOY_STAGGER)
            orb.id = this.nextOrbId++
            this.energyOrbs.push(orb)
            this.spawnBurst(x, y, '#c5a3ff', 7)
        })
        if (!enemy.orbsIntroduced) {
            this.director.notice('能量球闪烁后锁定并冲刺 · 射击或手刃可清除', 3.2)
            enemy.orbsIntroduced = true
        }
        this.audio.tone(63, .22, .06, 'triangle')
    }

    /** Pop one orb, whether by bullet or blade. */
    public breakEnergyOrb(orb: { x: number; y: number; life: number }): void {
        orb.life = 0
        this.spawnBurst(orb.x, orb.y, '#dbbaff', 10)
        this.audio.tone(72, .10, .04, 'triangle')
    }

    /** Remove every orb when the warden goes down. */
    public clearEnergyOrbs(): void {
        for (const orb of this.energyOrbs) if (orb.life > 0) this.breakEnergyOrb(orb)
        this.energyOrbs = []
    }

    /** Charge, lock and dash the orbs; contact costs a shield segment. */
    public updateEnergyOrbs(delta: number): void {
        const step = this.slowTime > 0 ? delta * .6 : delta

        for (const orb of this.energyOrbs) {
            if (orb.life <= 0) continue
            orb.age += step
            orb.life -= step

            // A mirrored orb already knows its target and its heading.
            if (!this.mirroring && !orb.target && orb.age >= orb.delay) {
                const target = this.pickTarget(orb.x)
                orb.target = { x: target.x, y: target.y - (target.prone ? 8 : 22) }
                this.playCombatCue('orbLock')
            }
            if (orb.life <= 0 || orb.age < orb.delay + ORB_LOCK_DURATION) continue

            if (!orb.launched && orb.target) {
                const angle = Math.atan2(orb.target.y - orb.y, orb.target.x - orb.x)
                orb.launched = true
                orb.velocity.set(new Vector2D(Math.cos(angle) * ORB_SPEED, Math.sin(angle) * ORB_SPEED))
            }
            orb.x += orb.velocity.x * step
            orb.y += orb.velocity.y * step

            if (orb.y > GROUND + 12 || orb.y < -20 || orb.x < 0 || orb.x > this.level.end) {
                orb.life = 0
                continue
            }
            if (this.collisions.resolveOrbContact(orb) && this.mode !== 'playing') break
        }
        this.energyOrbs = this.energyOrbs.filter(orb => orb.life > 0)
    }

    /** Intercept orbs along the bullet's travel segment. */
    public hitEnergyOrb(startX: number, startY: number, endX: number, endY: number): boolean {
        return this.collisions.interceptOrb(startX, startY, endX, endY)
    }

    // Simulation

    /** Advance projectiles and resolve every collision they cause. */
    public updateShots(delta: number): void {
        this.collisions.updateShots(delta)
    }

    /** Resolve one bullet against one robot; host only. Mods wrap this seam. */
    public hitEnemy(shot: Bullet, enemy: Enemy): boolean {
        return this.collisions.hitEnemy(shot, enemy)
    }

    /** Tick every robot and apply contact damage. */
    public updateEnemies(delta: number): void {
        const step = this.slowTime > 0 ? delta * .6 : delta
        this.threatTime += step
        for (const enemy of this.enemies) {
            if (enemy.destroyed) continue
            enemy.update(step)
            this.collisions.resolveEnemyContact(enemy)
            if (this.mode !== 'playing') return
        }
    }

    /** Collect supplies, gear and the rocket launcher. */
    private collectPickups(): void {
        this.collisions.collectPickups()
    }

    /** Save the checkpoint when the player reaches the next section. */
    private saveCheckpoint(): void {
        // The host decides progress for the whole room.
        if (this.mirroring) return
        const next = this.sections[this.sectionIndex + 1]
        if (!next || this.player.x < next.x) return
        this.sectionIndex++
        this.checkpoint = this.captureCheckpoint(this.sectionIndex, Math.max(this.player.ammo, next.ammo))
        this.player.hp = MAX_SHIELD
        this.player.ammo = this.checkpoint.ammo
        this.events.emit('checkpoint', this.sectionIndex, next.name)
        this.director.notice(next.hint)
        this.audio.tone(76, .26, .065, 'triangle')
    }

    /** One frame of gameplay. */
    public updatePlaying(delta: number): void {
        this.net.update(delta)
        this.events.emit('frame:update', delta)
        this.elapsed += delta
        this.levelRunTime += delta
        this.slowTime = Math.max(0, this.slowTime - delta)
        this.guardTime = Math.max(0, this.guardTime - delta)
        this.timer -= delta
        if (this.timer <= 0) this.view.byId('banner').hidden = true

        const player = this.player
        player.invincible = Math.max(0, player.invincible - delta)
        player.recoil = Math.max(0, player.recoil - delta)
        player.slash = Math.max(0, player.slash - delta)
        player.cooldown -= delta
        this.updatePlatforms(delta)

        if (player.dead) {
            // The body is out of play: the world keeps running around it and
            // only the co-op respawn timer is ticking here.
            player.deathTime += delta
            if (this.net.inSession && player.deathTime >= DEATH_RESPAWN_DELAY) this.reviveAtCheckpoint()
        } else {
            const previousX = player.x
            const wasGrounded = player.grounded
            player.update(delta)
            if (this.mode !== 'playing') return

            this.camera.follow(player.x, this.width, delta)
            player.angle = player.aimAngle()
            if (this.input.aim.held && player.cooldown <= 0) player.attack()

            const distance = Math.abs(player.x - previousX)
            player.animate(delta, distance > .01 && distance <= 254 * delta + .01, wasGrounded)

            this.saveCheckpoint()
            this.collectPickups()
        }

        this.updateEnemies(delta)
        if (this.mode !== 'playing') return
        this.audio.updateBattleMix(delta)
        this.updateShots(delta)
        if (this.mode !== 'playing') return
        if (this.energyOrbs.length) this.updateEnergyOrbs(delta)
        if (this.mode !== 'playing') return
        this.updateSparks(delta)

        // The host decides when the room is done: one standing player at the
        // exit is enough, everybody else follows through the snapshot phase.
        if (!this.mirroring && this.bossDone && this.mode === 'playing' && this.reachedExit()) {
            const entry = this.runReview[this.levelIndex]
            if (entry) entry.rounds = player.ammo
            this.clearAwards = this.calculateClearAwards(this.levelIndex, this.levelRunTime, player.ammo)
            this.awardScore(this.level.clearBonus + this.clearAwards.time + this.clearAwards.ammo)
            this.events.emit('level:clear', this.levelIndex, this.score)
            this.director.changeMode('ending')
            this.guardTime = 0
            this.director.notice(this.level.receipt ?? MISSION_RECEIPTS[this.levelIndex] ?? '', MISSION_RECEIPT_HOLD)
            this.shots = []
            if (!this.levelIndex) {
                this.spawnBurst(this.GOAL, GROUND - 50, '#ffbf6c', 48)
                this.spawnBurst(this.GOAL - 37, GROUND - 91, '#e17a54', 32)
                this.spawnBurst(this.GOAL + 42, GROUND - 83, '#f0e1b9', 28)
                this.audio.tone(26, .4, .16, 'sawtooth')
                this.audio.tone(39, .22, .10, 'triangle')
            }
        }
        this.hud.update()
    }

    /** True when a standing player stands on the exit platform. */
    private reachedExit(): boolean {
        const player = this.player
        if (!player.dead && player.x >= this.GOAL && player.grounded && !player.ride) return true
        return this.net.remotes.some(remote => !remote.state.dead && remote.state.x >= this.GOAL)
    }
}
