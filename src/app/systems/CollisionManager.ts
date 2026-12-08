import {
    ARMOR_CONTACT_HEIGHT, ARMOR_CONTACT_WIDTH, ENEMY_CONTACT_HEIGHT, ENEMY_CONTACT_WIDTH,
    GROUND, H, ORB_HIT_RADIUS, ORB_SHOT_RADIUS
} from '../Constants.js'
import { bound } from '../../../lib/game2d/math.js'
import { UnorderedPairSet } from '../../../lib/utils/setmap.js'
import type { Blast } from '../entities/Effects.js'
import type { Bullet } from '../entities/Bullet.js'
import type { Enemy } from '../entities/Enemy.js'
import type { EnergyOrb } from '../entities/EnergyOrb.js'
import type { Pickup } from '../entities/Pickup.js'
import type { Player } from '../entities/Player.js'
import type { GameObject } from '../core/GameObject.js'
import type { CollisionTag, PickupSlot } from '../Types.js'
import type { Game } from '../Game.js'

/** Narrow phase and response bound to one tag pair. */
interface CollisionRule {
    readonly first: CollisionTag
    readonly second: CollisionTag
    readonly test: (first: GameObject, second: GameObject) => boolean
    readonly resolve: (first: GameObject, second: GameObject) => void
}

/**
 * Tag driven collision manager.
 *
 * Objects carry one or more `CollisionTag`s on `GameObject`. The manager owns
 * the set of tag pairs that are allowed to resolve, seeded once when the game
 * starts, and dispatches any overlap to the objects through their `on...`
 * callbacks. Mods may allow, block or redefine a pair at runtime.
 */
export class CollisionManager {
    private readonly game: Game
    /** Tag pairs currently resolved; deleting a pair disables its handler. */
    private readonly pairs: UnorderedPairSet<CollisionTag>
    /** Narrow phase and response of every pair, gated by `pairs`. */
    private readonly rules: Map<string, CollisionRule>

    public constructor(game: Game) {
        this.game = game
        this.pairs = new UnorderedPairSet<CollisionTag>()
        this.rules = new Map<string, CollisionRule>()
        this.configure()
    }

    /** Register a rule and allow its tag pair. */
    public define(
        first: CollisionTag,
        second: CollisionTag,
        test: (first: GameObject, second: GameObject) => boolean,
        resolve: (first: GameObject, second: GameObject) => void
    ): void {
        this.rules.set(this.pairKey(first, second), { first, second, test, resolve })
        this.pairs.add(first, second)
    }

    /** Allow a tag pair, falling back to box overlap and body contact. */
    public allow(first: CollisionTag, second: CollisionTag): void {
        const key = this.pairKey(first, second)
        if (!this.rules.has(key)) {
            this.rules.set(key, {
                first,
                second,
                test: (a, b) => a.overlaps(b),
                resolve: (a, b) => {
                    a.onBodyContact(b)
                    b.onBodyContact(a)
                }
            })
        }
        this.pairs.add(first, second)
    }

    /** Disable a tag pair without discarding its rule. */
    public block(first: CollisionTag, second: CollisionTag): boolean {
        return this.pairs.delete(first, second)
    }

    /** True when the tag pair is currently resolved. */
    public allows(first: CollisionTag, second: CollisionTag): boolean {
        return this.pairs.has(first, second)
    }

    /** Run the rule bound to any tag pair shared by the two objects. */
    public resolvePair(first: GameObject, second: GameObject): boolean {
        for (const tagA of first.tags) {
            for (const tagB of second.tags) {
                if (!this.pairs.has(tagA, tagB)) continue
                const rule = this.rules.get(this.pairKey(tagA, tagB))
                if (!rule) continue
                if (tagA === rule.first && tagB === rule.second) {
                    if (!rule.test(first, second)) continue
                    rule.resolve(first, second)
                    return true
                }
                if (tagA === rule.second && tagB === rule.first) {
                    if (!rule.test(second, first)) continue
                    rule.resolve(second, first)
                    return true
                }
            }
        }
        return false
    }

    /** Advance projectiles and resolve every impact they cause. */
    public updateShots(delta: number): void {
        if (this.game.mirroring) {
            this.updateMirroredShots(delta)
            return
        }

        const targets = this.shotTargets()
        for (const shot of this.game.shots) {
            const startX = shot.x
            const startY = shot.y
            const step = shot.hostile && this.game.slowTime > 0 ? delta * .6 : delta
            shot.update(step)

            if (shot.hasTag('rocket')) {
                this.resolveRocket(shot, startY)
                if (this.game.mode !== 'playing') break
                continue
            }

            if (!shot.hostile && !shot.contacts
                && this.interceptOrb(startX, startY, shot.x, shot.y)) {
                shot.life = 0
                continue
            }
            if (shot.life <= 0 || (this.allows(this.shotTag(shot), 'terrain')
                && (shot.y > GROUND && this.game.isFloor(shot.x) || shot.y < -20))) {
                shot.life = 0
                continue
            }

            for (const target of targets) {
                this.resolvePair(shot, target)
                if (shot.life <= 0 || this.game.mode !== 'playing') break
            }
            if (this.game.mode !== 'playing') break
        }
        this.game.shots = this.game.shots.filter(shot => shot.life > 0)
    }

    /** Mirror client: only the local player is hit tested against host shots. */
    private updateMirroredShots(delta: number): void {
        const player = this.game.player
        for (const shot of this.game.shots) {
            const step = shot.hostile && this.game.slowTime > 0 ? delta * .6 : delta
            shot.update(step)
            if (!shot.hostile || player.dead) continue
            this.resolvePair(shot, player)
        }
        this.game.shots = this.game.shots.filter(shot => shot.life > 0)
    }

    /** Hostile and friendly projectile targets, in resolution order. */
    private shotTargets(): GameObject[] {
        const targets: GameObject[] = [this.game.player]
        for (const enemy of this.game.enemies) targets.push(enemy)
        for (const pickup of this.game.supplies) targets.push(pickup)
        for (const pickup of this.game.gearPickups) targets.push(pickup)
        if (this.game.rocketPickup) targets.push(this.game.rocketPickup)
        for (const platform of this.game.platforms) targets.push(platform)
        return targets
    }

    /** Rocket impact: one detonation for terrain, platforms or a robot hull. */
    private resolveRocket(shot: Bullet, startY: number): void {
        const game = this.game
        const escaped = shot.life <= 0 || shot.y < -20 || shot.y > H + 20
            || shot.x < 0 || shot.x > game.level.end
        const floor = shot.y > GROUND && game.isFloor(shot.x)
        if (this.allows('rocket', 'terrain') && (floor || escaped)) {
            this.detonateShot(shot)
            return
        }
        const hitsPlatform = shot.velocity.y > 0 && game.platforms.some(platform =>
            startY <= platform.y && shot.y >= platform.y
            && shot.x >= platform.x && shot.x <= platform.x + platform.w)
        if (this.allows('rocket', 'platform') && hitsPlatform) {
            this.detonateShot(shot)
            return
        }
        if (this.allows('rocket', 'enemy') && game.enemies.some(enemy => enemy.touches(shot, true))) {
            this.detonateShot(shot)
        }
    }

    private detonateShot(shot: Bullet): void {
        shot.life = 0
        this.game.detonate(shot.x, shot.y)
    }

    /** Resolve one bullet against one robot; host only. */
    public hitEnemy(shot: Bullet, enemy: Enemy): boolean {
        if (!this.allows('player-shot', 'enemy')) return false
        if (!this.bulletTouchesEnemy(shot, enemy)) return false
        return enemy.onShotHit(shot)
    }

    /** Intercept friendly fire with the warden's energy orbs. */
    public interceptOrb(startX: number, startY: number, endX: number, endY: number): boolean {
        if (!this.allows('player-shot', 'orb')) return false
        const dx = endX - startX
        const dy = endY - startY
        const travelSquared = dx * dx + dy * dy
        if (!travelSquared) return false

        let target: EnergyOrb | null = null
        let closest = Infinity
        for (const orb of this.game.energyOrbs) {
            if (orb.life <= 0) continue
            const t = bound(((orb.x - startX) * dx + (orb.y - startY) * dy) / travelSquared, 0, 1)
            const gapX = startX + t * dx - orb.x
            const gapY = startY + t * dy - orb.y
            if (gapX * gapX + gapY * gapY > ORB_SHOT_RADIUS * ORB_SHOT_RADIUS || t >= closest) continue
            target = orb
            closest = t
        }
        if (!target) return false
        this.game.breakEnergyOrb(target)
        return true
    }

    /** Contact damage from one robot. */
    public resolveEnemyContact(enemy: Enemy): void {
        this.resolvePair(enemy, this.game.player)
    }

    /** Contact between an energy orb and the local body. */
    public resolveOrbContact(orb: EnergyOrb): boolean {
        return this.resolvePair(orb, this.game.player)
    }

    /** Everything caught inside a rocket blast. */
    public resolveBlast(blast: Blast): void {
        for (const enemy of this.game.enemies) this.resolvePair(blast, enemy)
        this.resolvePair(blast, this.game.player)
        if (!this.allows('blast', 'player')) return
        // Remote bodies are not objects, so their share is applied explicitly.
        for (const combatant of this.game.combatants()) {
            if (combatant.dead || combatant.id === this.game.net.id) continue
            if (Math.hypot(combatant.x - blast.x, combatant.y - 23 - blast.y) > blast.radius) continue
            this.game.net.sendDamage(combatant.id, '火箭爆炸')
        }
    }

    /** Collect every drop the body overlaps, according to the tag rules. */
    public collectPickups(): void {
        const items: Pickup[] = [...this.game.supplies, ...this.game.gearPickups]
        if (this.game.rocketPickup) items.push(this.game.rocketPickup)
        for (const pickup of items) this.resolvePair(pickup, this.game.player)
    }

    /** Seed the rules once when the game starts. */
    private configure(): void {
        this.define('player', 'enemy',
            (player, enemy) => this.playerTouchesEnemy(player, enemy as Enemy),
            (player, enemy) => player.onBodyContact(enemy))
        this.define('player', 'enemy-shot',
            (player, shot) => this.hitsPlayer(shot as Bullet),
            (player, shot) => {
                const bullet = shot as Bullet
                bullet.life = 0
                player.onShotHit(bullet)
            })
        this.define('enemy', 'player-shot',
            (enemy, shot) => this.bulletTouchesEnemy(shot as Bullet, enemy as Enemy),
            (enemy, shot) => {
                const bullet = shot as Bullet
                if (!this.game.hitEnemy(bullet, enemy as Enemy)) return
                if (!bullet.contacts) bullet.life = 0
            })
        this.define('orb', 'player',
            (orb, player) => this.orbTouchesPlayer(orb as EnergyOrb, player),
            (orb, player) => player.onBodyContact(orb))
        this.define('pickup', 'player',
            (pickup, player) => (pickup as Pickup).touches(player),
            (pickup, player) => {
                const item = pickup as Pickup
                if (player.onCollect(item, item.slot)) this.removePickup(item, item.slot)
            })
        this.define('blast', 'enemy',
            (blast, enemy) => this.blastTouchesEnemy(blast as Blast, enemy as Enemy),
            (blast, enemy) => {
                const area = blast as Blast
                enemy.onBlast(area.x, area.y, area.radius)
            })
        this.define('blast', 'player',
            (blast, player) => this.blastTouchesPlayer(blast as Blast, player),
            (blast, player) => {
                const area = blast as Blast
                player.onBlast(area.x, area.y, area.radius)
            })
        // Environment and interception pairs are checked by the shot passes
        // rather than the generic object loop, so enabling them is enough.
        this.allow('player-shot', 'terrain')
        this.allow('enemy-shot', 'terrain')
        this.allow('player-shot', 'orb')
        this.allow('rocket', 'terrain')
        this.allow('rocket', 'platform')
        this.allow('rocket', 'enemy')
    }

    private removePickup(pickup: Pickup, slot: PickupSlot): void {
        if (slot === 'rocket') this.game.rocketPickup = null
        else if (slot === 'gear') this.game.gearPickups = this.game.gearPickups.filter(item => item !== pickup)
        else this.game.supplies = this.game.supplies.filter(item => item !== pickup)
    }

    private playerTouchesEnemy(player: GameObject, enemy: Enemy): boolean {
        const width = enemy.armored ? ARMOR_CONTACT_WIDTH : ENEMY_CONTACT_WIDTH
        const height = enemy.armored ? ARMOR_CONTACT_HEIGHT : ENEMY_CONTACT_HEIGHT
        return Math.abs(enemy.x - player.x) < width
            && Math.abs(enemy.y - (player.y - 23)) < height
    }

    private bulletTouchesEnemy(shot: Bullet, enemy: Enemy): boolean {
        if (shot.mirror || this.game.mirroring) return false
        if (shot.contacts?.has(enemy.id)) return false
        return enemy.touches(shot)
    }

    private hitsPlayer(shot: Bullet): boolean {
        const player = this.game.player
        const width = (player.prone ? 22 : 15) + (shot.wave ? 12 : 0)
        const height = player.prone ? 15 : 43
        return Math.abs(shot.x - player.x) < width
            && shot.y > player.y - height && shot.y < player.y
    }

    private orbTouchesPlayer(orb: EnergyOrb, player: GameObject): boolean {
        const local = player as Player
        if (local.dead) return false
        const top = local.y - (local.prone ? 15 : 43)
        const halfWidth = local.prone ? 22 : 15
        const gapX = orb.x - bound(orb.x, local.x - halfWidth, local.x + halfWidth)
        const gapY = orb.y - bound(orb.y, top, local.y)
        return gapX * gapX + gapY * gapY <= ORB_HIT_RADIUS * ORB_HIT_RADIUS
    }

    private blastTouchesEnemy(blast: Blast, enemy: Enemy): boolean {
        return !enemy.destroyed && enemy.distanceToPoint(blast.x, blast.y) <= blast.radius
    }

    private blastTouchesPlayer(blast: Blast, player: GameObject): boolean {
        const local = player as Player
        if (local.dead) return false
        return Math.hypot(local.x - blast.x, local.y - 23 - blast.y) <= blast.radius
    }

    private shotTag(shot: Bullet): CollisionTag {
        return shot.hasTag('enemy-shot') ? 'enemy-shot' : 'player-shot'
    }

    private pairKey(first: CollisionTag, second: CollisionTag): string {
        return first < second ? `${first}|${second}` : `${second}|${first}`
    }
}
