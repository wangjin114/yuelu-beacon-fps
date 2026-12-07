import { StateMachine, StateMachineFactory } from '../../../lib/utils/StateMachine.js'
import { BOSS_CADENCE, DEFAULT_BOSS_CADENCE, RIVER_OVERLOAD, RIVER_PATTERN } from '../Data.js'
import { GROUND } from '../Constants.js'
import { bound } from '../../../lib/game2d/math.js'
import type { Enemy } from './Enemy.js'

/** Phases shared by every boss encounter. */
export type BossPhase = 'idle' | 'warning' | 'charge' | 'volley' | 'sweep' | 'exposed'

/** The phase machine type used by `Enemy`. */
export type BossMachine = StateMachine<BossPhase, Enemy, [number]>

type Factory = StateMachineFactory<BossPhase, Enemy, [number]>

/**
 * Level one: the tracked breaker charges across the arena and exposes its core
 * after the run.
 *
 * Guards double as entry actions: `StateMachine.update()` calls a guard once per
 * frame and only switches when it returns true, so setup code placed inside the
 * guard runs exactly once per transition and never blocks the frame.
 */
function chargeBoss(): Factory {
    const factory = new StateMachineFactory<BossPhase, Enemy, [number]>()

    factory.define({
        idle: function () { /* waits for the player to come close */ },
        warning: function () { /* the clock is advanced by Enemy.update */ },
        charge: function (this: Enemy, delta: number) {
            const pattern = this.game!.level.boss
            this.x = bound(
                this.x + this.direction * (pattern.charge ?? 520) * delta,
                pattern.min ?? this.x,
                pattern.max ?? this.x
            )
        },
        exposed: function () { /* waits for the core window to close */ }
    })

    factory.define({ idle: { warning: { check: function (this: Enemy) {
        const game = this.game!
        const low = this.canAimLow(430)
        const target = game.nearestTarget(this.x)
        if (Math.abs(target.x - this.x) >= 390 && !low) return false
        this.clock = 0
        this.direction = Math.sign(target.x - this.x) || -1
        if (low) this.markLowAim(game.level.boss.warning ?? .78)
        game.audio.tone(51, .28, .065, 'square')
        return true
    } } } })

    factory.define({ warning: { charge: { check: function (this: Enemy) {
        if (this.clock <= (this.game!.level.boss.warning ?? .78)) return false
        this.clock = 0
        this.fireAt(this.game!.level.boss.spread ?? [0], this.lowAim)
        this.lowAim = null
        return true
    } } } })

    factory.define({ charge: { exposed: { check: function (this: Enemy) {
        const pattern = this.game!.level.boss
        const done = this.clock > 1 || this.x === pattern.min || this.x === pattern.max
        if (!done) return false
        this.clock = 0
        this.game!.playCombatCue('coreReady')
        return true
    } } } })

    factory.define({ exposed: { idle: { check: function (this: Enemy) {
        if (this.clock <= (this.game!.level.boss.exposure ?? 2.25)) return false
        this.clock = 0
        return true
    } } } })

    return factory
}

/**
 * Levels two and three: a cadence driven by `BOSS_CADENCE`, alternating ground
 * waves with aimed volleys.  The refinery variant uses `sweep` for its wave.
 */
function specialBoss(): Factory {
    const factory = new StateMachineFactory<BossPhase, Enemy, [number]>()
    // A mod supplied level may carry its own cadence; the shipped table is
    // only the fallback for the native campaign.
    const cadence = (enemy: Enemy) => enemy.game!.level.cadence
        ?? BOSS_CADENCE[enemy.game!.levelIndex] ?? DEFAULT_BOSS_CADENCE

    factory.define({
        idle: function (this: Enemy) {
            if (this.game!.levelIndex === 2) {
                this.y = this.originY - 34 - Math.sin(this.game!.threatTime * 3) * 8
            }
        },
        warning: function () { /* waits for the warning window */ },
        volley: function (this: Enemy) { this.fireSpecialVolley() },
        sweep: function (this: Enemy) { this.fireSpecialVolley() },
        exposed: function (this: Enemy) {
            if (this.game!.levelIndex === 2) {
                this.y = Math.min(this.originY, this.y + 285 * this.lastDelta)
            }
        }
    })

    factory.define({ idle: { warning: { check: function (this: Enemy) {
        const game = this.game!
        const spec = cadence(this)
        const low = this.canAimLow((spec.range ?? 420) + 42)
        const target = game.nearestTarget(this.x)
        if (Math.abs(target.x - this.x) >= (spec.range ?? 420) && !low) return false
        this.clock = 0
        this.direction = Math.sign(target.x - this.x) || -1
        if (low) this.markLowAim(spec.warning ?? .9)
        if (game.levelIndex === 1) game.playCombatCue('waveWarning')
        else if (!low) game.audio.tone(51, .24, .065, 'square')
        return true
    } } } })

    factory.define({ warning: { volley: { check: function (this: Enemy) {
        const spec = cadence(this)
        if (this.clock < (spec.warning ?? .9)) return false
        this.phase = this.game!.levelIndex === 1 ? 'sweep' : 'volley'
        this.clock = 0
        this.volley = 0
        return true
    } } } })

    const closeWindow = function (this: Enemy): boolean {
        const spec = cadence(this)
        if (this.clock < (spec.downtime ?? 1.2)) return false
        this.clock = 0
        this.game!.playCombatCue('coreReady')
        return true
    }
    factory.define({ volley: { exposed: { check: closeWindow } } })
    factory.define({ sweep: { exposed: { check: closeWindow } } })

    factory.define({ exposed: { idle: { check: function (this: Enemy) {
        const spec = cadence(this)
        if (this.clock < (spec.exposure ?? 2.2)) return false
        this.clock = 0
        return true
    } } } })

    return factory
}

/**
 * Final level: the twin tower guard sweeps three fixed heights and overloads
 * once its core drops below half health.
 */
function riverBoss(): Factory {
    const factory = new StateMachineFactory<BossPhase, Enemy, [number]>()
    const pattern = (enemy: Enemy) => enemy.overload ? RIVER_OVERLOAD : RIVER_PATTERN

    factory.define({
        idle: function () { /* waits for the player to enter range */ },
        warning: function () { /* lane cues are emitted by Enemy.update */ },
        volley: function (this: Enemy) { this.fireRiverSweep() },
        exposed: function () { /* core window */ }
    })

    factory.define({ idle: { warning: { check: function (this: Enemy) {
        const target = this.game!.nearestTarget(this.x)
        if (Math.abs(target.x - this.x) >= pattern(this).range) return false
        this.clock = 0
        this.volley = 0
        this.warnedLanes = 0
        this.direction = Math.sign(target.x - this.x) || -1
        return true
    } } } })

    factory.define({ warning: { volley: { check: function (this: Enemy) {
        if (this.clock < pattern(this).warning) return false
        this.clock -= pattern(this).warning
        return true
    } } } })

    factory.define({ volley: { exposed: { check: function (this: Enemy) {
        if (this.clock < pattern(this).active) return false
        this.clock = 0
        this.game!.playCombatCue('coreReady')
        return true
    } } } })

    factory.define({ exposed: { idle: { check: function (this: Enemy) {
        if (this.clock < pattern(this).exposure) return false
        this.clock = 0
        return true
    } } } })

    return factory
}

/**
 * Bridge gatekeeper: hovers, then either drops energy orbs or fires a salvo
 * depending on how far away the player is.
 */
function bridgeWarden(): Factory {
    const factory = new StateMachineFactory<BossPhase, Enemy, [number]>()

    factory.define({
        idle: function (this: Enemy) {
            this.y = this.originY + Math.sin(this.game!.threatTime * 3.6) * 8
            this.x = this.origin + Math.sin(this.game!.threatTime * 1.6) * 32
        },
        warning: function () { /* waits for the warning window */ },
        volley: function (this: Enemy) {
            if (this.attackKind === 'salvo' && !this.volley && this.clock >= .58) {
                this.fireAt([-.19, 0, .19])
                this.volley = 1
            }
        },
        exposed: function (this: Enemy) {
            this.y = Math.min(387, this.y + 260 * this.lastDelta)
        }
    })

    factory.define({ idle: { warning: { check: function (this: Enemy) {
        const game = this.game!
        const target = game.pickTarget(this.x, 395)
        const distance = Math.abs(target.x - this.x)
        if (distance >= 395) return false
        this.clock = 0
        this.attackKind = distance > 145 && target.y > GROUND - 55
            && !game.energyOrbs.some(orb => orb.life > 0) ? 'orbs' : 'salvo'
        this.attackTarget = { x: target.x, y: target.y - (target.prone ? 8 : 28) }
        game.audio.tone(59, .22, .055, 'triangle')
        return true
    } } } })

    factory.define({ warning: { volley: { check: function (this: Enemy) {
        if (this.clock < .78) return false
        this.clock = 0
        this.volley = 0
        if (this.attackKind === 'orbs') {
            this.game!.deployEnergyOrbs(this)
        } else if (this.attackTarget) {
            this.fireAt([-.10, 0, .10], { ...this.attackTarget, time: 0 })
        }
        return true
    } } } })

    factory.define({ volley: { exposed: { check: function (this: Enemy) {
        if (this.clock < 1.01) return false
        this.clock = 0
        this.game!.playCombatCue('coreReady')
        return true
    } } } })

    factory.define({ exposed: { idle: { check: function (this: Enemy) {
        if (this.clock < 2.06) return false
        this.clock = 0
        return true
    } } } })

    return factory
}

/** Build the machine that fits the boss, owned by the enemy instance. */
export function createBossMachine(enemy: Enemy): BossMachine {
    const level = enemy.game ? enemy.game.levelIndex : 0
    if (enemy.type === 'warden') return bridgeWarden().create('idle', enemy)
    if (level === 3) return riverBoss().create('idle', enemy)
    if (level > 0) return specialBoss().create('idle', enemy)
    return chargeBoss().create('idle', enemy)
}
