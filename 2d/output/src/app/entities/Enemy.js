import { Entity } from '../core/Entity.js';
import { Vector2D, bound } from '../../../lib/game2d/math.js';
import { ENEMY_SCORES, GROUND, DRONE_PATROL, DRONE_STEP, ENEMY_AWAKE_MARGIN, ENEMY_WAKE_DELAY, ENEMY_WORLD_MARGIN, WALKER_PATROL, WALKER_STEP } from '../Constants.js';
import { BOSS_CADENCE, DEFAULT_BOSS_CADENCE, RIVER_LANES, RIVER_OVERLOAD, RIVER_PATTERN, RIVER_SWEEP_RANGE } from '../Data.js';
import { Bullet } from './Bullet.js';
import { createBossMachine } from './BossMachine.js';
/**
 * Every hostile robot in one class, with one AI branch per archetype.
 *
 * Patrollers use the level's threat tuning for range, spread and reaction;
 * bosses run a phase machine (`idle → warning → volley → exposed`) that the
 * renderer reads through the `ActorView` interface.
 */
export class Enemy extends Entity {
    constructor(game, id, type, x, y, hp, direction = -1) {
        super(x, y, 22, 19, hp);
        this.game = game;
        this.id = id;
        this.type = type;
        this.phase = 'idle';
        this.clock = 0;
        this.direction = direction;
        this.cooldown = .85 + (id % 4) * .23;
        this.origin = x;
        this.originY = y;
        this.lowAim = null;
        this.volley = 0;
        this.overload = false;
        this.recoil = 0;
        this.gait = id * .91;
        this.bank = 0;
        this.aimAngle = id % 2 ? 0 : Math.PI;
        this.alert = 0;
        this.shotAngle = 0;
        this.engaged = false;
        this.attackKind = 'salvo';
        this.attackTarget = null;
        this.warnedLanes = 0;
        this.shotLane = '';
        this.orbsIntroduced = false;
        this.netRemote = false;
        this.sleeping = false;
        this.machine = null;
        this.lastDelta = 0;
    }
    /** Bosses and the bridge warden take reduced damage outside `exposed`. */
    get armored() {
        return this.type === 'boss' || this.type === 'warden';
    }
    /** Build an inert copy used by the story illustrations. */
    static preview(type, y, phase = 'idle', origin = 0) {
        const enemy = new Enemy(null, 0, type, 0, y, 1, -1);
        enemy.phase = phase;
        enemy.origin = origin;
        return enemy;
    }
    /** Adopt an authoritative snapshot broadcast by the host. */
    adopt(state) {
        this.x = state.x;
        this.y = state.y;
        this.hp = state.hp;
        this.maxHp = state.maxHp;
        this.phase = state.phase;
        if (state.direction)
            this.direction = state.direction;
        this.engaged = state.engaged;
        this.overload = state.overload;
        this.recoil = state.recoil;
        this.hit = state.hit;
        this.shotLane = state.shotLane;
        this.attackKind = state.attackKind;
        this.attackTarget = state.attackTarget;
    }
    /**
     * Pick one player to shoot at. Robots choose randomly among the players in
     * range, so a group cannot hide behind a single tank.
     */
    aimTarget(range = 720) {
        const target = this.game.pickTarget(this.x, range);
        return { x: target.x, y: target.y - 23 };
    }
    /** Fire one volley of bullets, optionally aimed at a fixed point. */
    fireAt(spread, target = null) {
        const game = this.game;
        if (!game)
            return;
        const aim = target ?? this.aimTarget();
        const targetX = aim.x;
        const targetY = aim.y;
        const angle = Math.atan2(targetY - this.y, targetX - this.x);
        this.recoil = .14;
        this.shotAngle = angle;
        const speed = (this.armored ? 343 : 316) * game.level.threat.speed;
        for (const offset of spread) {
            const direction = new Vector2D(angle + offset);
            game.fireShot(new Bullet(this.x + direction.x * 18, this.y + direction.y * (target ? 18 : 8), direction.mul(speed), 1.95, true));
        }
        game.audio.tone(44, .12, .024, 'triangle');
    }
    /** True when one of the players has been crouching long enough to be hit low. */
    canAimLow(range) {
        const game = this.game;
        if (!game)
            return false;
        const delay = game.level.threat.proneDelay;
        return game.combatants().some(target => target.proneTime >= delay && this.distanceToPoint(target.x, target.y - 8) < range);
    }
    /** Queue a delayed low shot at one crouching player. */
    markLowAim(time) {
        const game = this.game;
        if (!game)
            return;
        const delay = game.level.threat.proneDelay;
        const target = game.combatants().find(item => item.proneTime >= delay) ?? game.pickTarget(this.x, 720);
        this.lowAim = { x: target.x, y: target.y - 8, time };
        game.audio.tone(57, .13, .048, 'triangle');
    }
    /** Ground hugging shock wave that has to be jumped. */
    floorWave(speed) {
        const game = this.game;
        if (!game)
            return;
        const direction = Math.sign(this.aimTarget().x - this.x) || this.direction;
        game.fireShot(new Bullet(this.x + direction * 38, GROUND - 9, new Vector2D(direction * speed, 0), 1.85, true, { wave: true }));
        game.spawnBurst(this.x + direction * 40, GROUND - 6, '#ffb373', 10);
        game.audio.tone(37, .18, .08, 'triangle');
    }
    /** Apply damage, award score and announce boss kills. */
    applyHit(x, y, damage, blade = false) {
        const game = this.game;
        if (!game || this.hp <= 0)
            return;
        const boss = this.type === 'boss';
        const killed = this.hurt(damage);
        if (this.armored && this.phase === 'exposed')
            game.combatImpact('core', x, y);
        else if (blade)
            game.combatImpact('blade', x, y);
        else
            game.spawnBurst(x, y, '#b6fff0', 5);
        if (!killed)
            return;
        game.spawnBurst(this.x, this.y, '#ffae62', this.armored ? 45 : 17);
        game.audio.tone(40, .3, .075, 'triangle');
        const reward = boss ? game.level.boss.score
            : this.type === 'warden' ? game.level.warden?.score ?? 0
                : ENEMY_SCORES[this.type] ?? 0;
        game.awardScore(reward);
        if (this.type !== 'target')
            game.kills++;
        game.events.emit('enemy:killed', this.type, this.x, this.y);
        if (boss) {
            game.bossDone = true;
            const name = game.level.cadence?.name ?? BOSS_CADENCE[game.levelIndex]?.name ?? '履带破门机';
            game.director.notice(`${name}已停机 · 继续向前`, 4);
        }
        else if (this.type === 'warden') {
            game.wardenDone = true;
            game.clearEnergyOrbs();
            game.director.notice('涡翼巡卫已停机 · 货台闸门打开', 4);
        }
    }
    /** Half extents of the type specific collision box. */
    hitbox(hullOnly = false) {
        return this.armored
            ? (hullOnly || this.phase !== 'exposed' ? HITBOXES.armor : HITBOXES.core)
            : this.type === 'drone' ? HITBOXES.drone : HITBOXES.ground;
    }
    /** Bullet collision test against the type specific hitbox. */
    touches(shot, hullOnly = false) {
        if (this.hp <= 0)
            return false;
        const box = this.hitbox(hullOnly);
        return Math.abs(this.x - shot.x) <= box.halfWidth
            && Math.abs(this.y - shot.y) <= box.halfHeight;
    }
    update(delta) {
        const game = this.game;
        if (!game || this.hp <= 0)
            return;
        this.hit = Math.max(0, this.hit - delta);
        this.recoil = Math.max(0, this.recoil - delta);
        if (this.type === 'target')
            return;
        // Remote robots are placed by the host snapshot, never by their own AI.
        if (this.netRemote)
            return;
        // A boss that has joined the fight keeps ticking even when the player
        // retreats off screen; freezing it mid-telegraph was the old bug.
        const engagedBoss = (this.type === 'boss' || this.type === 'warden') && this.engaged;
        // The host owns the camera, so a robot beside a guest would otherwise
        // sleep and stand still for that player. Every player's position keeps
        // the robot ticking, whichever client that player is playing on.
        const awake = game.hasPlayerNear(this.x, game.width + ENEMY_AWAKE_MARGIN);
        if (!engagedBoss && !awake) {
            this.sleeping = true;
            return;
        }
        if (this.sleeping) {
            // Wake up with a fresh recovery timer instead of a stale shot.
            this.sleeping = false;
            this.cooldown = Math.max(this.cooldown, ENEMY_WAKE_DELAY);
            this.alert = 0;
        }
        this.clock += delta;
        if (this.type === 'boss' || this.type === 'warden') {
            this.updateBoss(delta);
            if (this.phase !== 'idle')
                this.engaged = true;
        }
        else {
            this.updatePatrol(delta);
        }
    }
    /**
     * Walkers and drones: patrol, shoot on a timer, sometimes aim low.
     * `canStand` lets a mod replace the flat ground test with its own map.
     */
    updatePatrol(delta, canStand = null) {
        const game = this.game;
        if (!game)
            return;
        const threat = game.level.threat;
        const drone = this.type === 'drone';
        const range = drone ? DRONE_PATROL : WALKER_PATROL;
        const attackRange = drone ? threat.droneRange : threat.walkerRange;
        const previousX = this.x;
        const nextX = this.x + this.direction * (drone ? DRONE_STEP : WALKER_STEP) * threat.speed * delta;
        const insideWorld = nextX >= ENEMY_WORLD_MARGIN && nextX <= game.level.end - ENEMY_WORLD_MARGIN;
        // Ground robots stop at gaps, and every robot stops at the level edge:
        // walking past `level.end` used to leave it shooting from outside the map.
        const standable = canStand ? canStand(nextX) : game.isFloor(nextX, 12);
        if (insideWorld && (drone || standable))
            this.x = nextX;
        else
            this.direction *= -1;
        if (Math.abs(this.x - this.origin) > range) {
            this.direction = -Math.sign(this.x - this.origin);
        }
        if (drone) {
            // Own clock instead of the global threat clock, so a drone does not
            // jump vertically when it scrolls back into view.
            this.y = this.originY + Math.sin(this.clock * 3.9 + this.origin) * 23;
        }
        this.cooldown -= delta;
        const recovery = (drone ? 1.37 : 1.7) / threat.rate;
        if (this.lowAim) {
            this.lowAim.time -= delta;
            if (this.lowAim.time <= 0) {
                const wide = drone && threat.droneSpread.length > 1;
                this.fireAt(wide ? [-.06, 0, .06] : [0], this.lowAim);
                this.lowAim = null;
                this.cooldown = recovery;
            }
        }
        else if (this.cooldown <= 0 && this.canAimLow(attackRange + (drone ? 65 : 55))) {
            this.markLowAim(drone ? .55 : .48);
        }
        else if (this.cooldown <= 0 && Math.abs(game.nearestTarget(this.x).x - this.x) < attackRange) {
            const elite = threat.eliteDroneSpread && this.id % 3 === 0;
            if (drone)
                this.fireAt(elite && threat.eliteDroneSpread ? threat.eliteDroneSpread : threat.droneSpread);
            else
                this.fireAt(threat.walkerSpread);
            this.cooldown = recovery;
        }
        // Legs, lean and turret tracking are presentation only, but they need
        // the same clock the movement uses.
        const travel = this.x - previousX;
        this.gait = (this.gait + Math.abs(travel) * .135) % (Math.PI * 2);
        const bank = bound(travel / (delta || 1) / 780, -.15, .15);
        this.bank += bound(bank - this.bank, -delta * .95, delta * .95);
        // Tracking uses the closest player so the turret does not flicker
        // between targets; the volley itself picks at random when it fires.
        const nearest = game.nearestTarget(this.x);
        const tracking = this.lowAim || Math.abs(nearest.x - this.x) < attackRange;
        const aimAt = this.lowAim ?? { x: nearest.x, y: nearest.y - 23 };
        const desired = tracking ? Math.atan2(aimAt.y - this.y, aimAt.x - this.x)
            : this.direction > 0 ? 0 : Math.PI;
        const angleDelta = Math.atan2(Math.sin(desired - this.aimAngle), Math.cos(desired - this.aimAngle));
        this.aimAngle += bound(angleDelta, -delta * 10, delta * 10);
        const ready = Number(Boolean(this.lowAim) || (tracking && this.cooldown < .23));
        this.alert += bound(ready - this.alert, -delta * 8, delta * 9);
    }
    /** Bosses hand their phase sequencing to the library state machine. */
    updateBoss(delta) {
        const game = this.game;
        if (!game)
            return;
        if (!this.machine)
            this.machine = createBossMachine(this);
        // The twin tower guard overloads once its core drops below half health.
        if (game.levelIndex === 3 && !this.overload && this.hp <= this.maxHp / 2) {
            this.overload = true;
            game.director.notice('潮汐过载 · 跳过贴地波后留意粉线 · 散热时打核心', 3);
            game.audio.tone(53, .26, .065, 'triangle');
        }
        this.lastDelta = delta;
        this.machine.invoke(delta);
        const before = this.phase;
        this.machine.update();
        this.phase = this.machine.current;
        if (this.phase !== before)
            game.events.emit('boss:phase', this.type, this.phase);
        this.updateLaneWarnings();
    }
    /** One volley of the specialist bosses, shared by the volley and sweep phases. */
    fireSpecialVolley() {
        const game = this.game;
        if (!game)
            return;
        const cadence = game.level.cadence ?? BOSS_CADENCE[game.levelIndex] ?? DEFAULT_BOSS_CADENCE;
        const refinery = game.levelIndex === 1;
        const airborne = game.levelIndex === 2;
        if (airborne) {
            const pattern = game.level.boss;
            this.x = bound(this.x + this.direction * 170 * this.lastDelta, pattern.min ?? this.x, pattern.max ?? this.x);
            this.y = this.originY - 61 - Math.sin(this.clock * 5) * 11;
        }
        const rounds = cadence.rounds ?? [];
        if (this.volley >= rounds.length || this.clock < rounds[this.volley])
            return;
        if (refinery && this.volley === 0) {
            this.floorWave(294);
        }
        else {
            this.fireAt(refinery ? [-.09, .09] : [-.22, -.11, 0, .11, .22], this.lowAim);
            this.lowAim = null;
        }
        this.volley++;
    }
    /** Fire every tower sweep whose cue time has passed, then queue the warnings. */
    fireRiverSweep() {
        const game = this.game;
        if (!game)
            return;
        const pattern = this.overload ? RIVER_OVERLOAD : RIVER_PATTERN;
        while (this.volley < pattern.attacks.length) {
            const [time, lane] = pattern.attacks[this.volley];
            if (this.clock < time)
                break;
            const spec = RIVER_LANES[lane];
            this.shotLane = lane;
            this.recoil = .14;
            const x = this.x + spec.side * 43 + this.direction * 12;
            game.fireShot(new Bullet(x, spec.height, new Vector2D(this.direction * spec.speed, 0), RIVER_SWEEP_RANGE / spec.speed, true, { wave: lane === 'lower', towerLane: lane }));
            game.spawnBurst(x, spec.height, spec.color, 8);
            game.audio.tone(lane === 'lower' ? 37 : 62, .18, .065, 'triangle');
            this.volley++;
        }
    }
    /** Pre-fire audio cues for the tower sweeps, one per lane telegraph. */
    updateLaneWarnings() {
        const game = this.game;
        if (!game || game.levelIndex !== 3)
            return;
        if (this.phase !== 'warning' && this.phase !== 'volley')
            return;
        const pattern = this.overload ? RIVER_OVERLOAD : RIVER_PATTERN;
        const timer = this.phase === 'warning' ? this.clock - pattern.warning : this.clock;
        while (this.warnedLanes < pattern.attacks.length) {
            const [at, lane] = pattern.attacks[this.warnedLanes];
            if (at - timer > .52)
                break;
            game.playCombatCue(RIVER_LANES[lane].cue);
            this.warnedLanes++;
        }
    }
}
/** Per-type collision boxes, tuned to the drawn silhouettes. */
export const HITBOXES = {
    ground: { halfWidth: 31, halfHeight: 26 },
    drone: { halfWidth: 36, halfHeight: 25 },
    armor: { halfWidth: 54, halfHeight: 56 },
    core: { halfWidth: 28, halfHeight: 21 }
};
