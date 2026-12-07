import { ManualTransport } from './ManualTransport.js';
import { PeerTransport } from './PeerTransport.js';
import { shareText } from './Signal.js';
import { MAX_PLAYERS } from './NetTypes.js';
/** How often the host publishes the world, and a client reports itself. */
const SNAPSHOT_RATE = 1 / 20;
/** Easing applied to remote avatars so 20 Hz updates look smooth. */
const PEER_DAMPING = 14;
/** A remote that stops reporting is dropped after this many seconds. */
const PEER_TIMEOUT = 6;
/** Shown when the two sides did not load the same mods. */
const MOD_MISMATCH = 'MOD 不一致，双方需要加载相同的 MOD';
/**
 * Shared world link: a small server-client pair over one data channel.
 *
 * The host is the server. It simulates robots, projectiles, orbs and pickups
 * and publishes one authoritative snapshot at a fixed rate. Clients only
 * simulate their own avatar; they report it, ask the host to spawn their
 * shots, and adopt whatever the snapshot says. Nothing a client does can
 * change the world on its own, so every screen shows the same fight.
 */
export class NetLink {
    constructor(game) {
        this.game = game;
        this.id = `p${Math.random().toString(36).slice(2, 6)}`;
        this.name = `玩家-${this.id.slice(-2).toUpperCase()}`;
        this.code = '';
        this.rejection = '';
        this.remotes = [];
        this.mode = 'peer';
        this.statusListeners = new Set();
        this.mirrors = new Map();
        this.fromIds = new Map();
        this.transport = new PeerTransport();
        this.timer = 0;
        this.closing = false;
        this.leaveNotice = false;
        this.rejected = new Set();
        this.bindTransport();
        this.bindGame();
    }
    /** Role of this client, empty while offline. */
    get role() {
        return this.transport.role;
    }
    get connected() {
        return this.transport.connected;
    }
    /** True once another player is actually in the world. */
    get inSession() {
        return this.connected;
    }
    get status() {
        return this.transport.status;
    }
    /** True when this client owns the world. */
    get isHost() {
        return this.transport.role === 'host';
    }
    /** True when robots are driven by host snapshots. */
    get isGuest() {
        return this.transport.role === 'guest';
    }
    /** True when this client mirrors the host instead of simulating the world. */
    get isClient() {
        return this.isGuest && this.connected;
    }
    /**
     * Pausing is solo only. As soon as somebody else shares the world the clock
     * has to keep running for everyone.
     */
    get canPause() {
        return !this.inSession;
    }
    /** Swap connectors, dropping any session in progress. */
    setMode(mode) {
        if (mode === this.mode)
            return;
        this.closeTransport();
        this.mode = mode;
        this.transport = mode === 'peer' ? new PeerTransport() : new ManualTransport();
        this.code = '';
        this.remotes = [];
        this.mirrors.clear();
        this.fromIds.clear();
        this.bindTransport();
        for (const listener of this.statusListeners)
            listener(this.transport.status);
    }
    /** Text the host shares: a room id, or a link when manual over http. */
    share() {
        if (!this.code)
            return '';
        return this.mode === 'peer' ? this.code : shareText(this.code);
    }
    bindTransport() {
        this.transport.onOpen = from => {
            // Announce our mod signature; the host validates it before starting.
            this.transport.send({
                t: 'hello', id: this.id, name: this.name, mods: this.game.mods.signature()
            }, { to: from });
            if (!this.isHost)
                this.game.director.notice('已连上房主 · 正在核对 MOD', 2.5);
        };
        this.transport.onStatus = (status, detail) => {
            if (status === 'failed')
                this.game.director.notice(detail ?? '联机失败', 3.5);
            if (status === 'open')
                this.leaveNotice = false;
            if (status === 'closed') {
                // Do not replace the "<name> 退出了游戏" banner shown for the
                // same event; only report a bare disconnect when nobody left.
                if (this.leaveNotice)
                    this.leaveNotice = false;
                else
                    this.game.director.notice('联机已断开', 3);
            }
            this.game.director.refreshPauseButton();
            for (const listener of this.statusListeners)
                listener(status, detail);
        };
        this.transport.onMessage = (message, from) => this.receive(message, from);
        this.transport.onClose = from => this.dropPeer(from);
    }
    /** Local events that have to reach the room. */
    bindGame() {
        const game = this.game;
        game.events.on('pickup:taken', (kind, id) => {
            if (!this.isClient)
                return;
            this.transport.send({ t: 'pickup', p: { kind, id } });
        });
        game.events.on('combat:blast', (x, y) => {
            if (this.isHost)
                this.transport.send({ t: 'blast', x, y });
        });
        game.events.on('player:died', () => {
            // Report the wipe-out immediately so nobody keeps shooting a corpse.
            if (this.isClient)
                this.transport.send({ t: 'player', p: this.localState() });
        });
    }
    /** Host: tell one client which level, checkpoint and pickups are current. */
    sendWorld(only) {
        this.transport.send({ t: 'world', w: this.snapshot() }, only ? { to: only } : undefined);
    }
    /** Host: everything a client needs to draw the shared world. */
    snapshot() {
        const game = this.game;
        const mode = game.mode;
        return {
            level: game.levelIndex,
            section: game.sectionIndex,
            score: game.score,
            kills: game.kills,
            elapsed: game.elapsed,
            bossDone: game.bossDone,
            wardenDone: game.wardenDone,
            phase: mode === 'ending' ? 'ending' : mode === 'cleared' ? 'cleared' : 'playing',
            supplies: game.supplies.map(item => item.id),
            gear: game.gearPickups.map(item => item.id),
            rocket: game.rocketPickup !== null,
            players: [this.localState(), ...[...this.mirrors.values()].map(mirror => mirror.target)],
            enemies: game.enemies
                .filter(enemy => !enemy.destroyed)
                .map(enemy => ({
                id: enemy.id, type: enemy.type,
                x: Math.round(enemy.x), y: Math.round(enemy.y),
                hp: enemy.hp, maxHp: enemy.maxHp,
                phase: enemy.phase, direction: enemy.direction,
                engaged: enemy.engaged, overload: enemy.overload,
                recoil: enemy.recoil, hit: enemy.hit,
                shotLane: enemy.shotLane, attackKind: enemy.attackKind,
                attackTarget: enemy.attackTarget
            })),
            shots: game.shots.map(shot => ({
                id: shot.id,
                x: Math.round(shot.x), y: Math.round(shot.y),
                vx: shot.velocity.x, vy: shot.velocity.y,
                life: shot.life,
                rocket: shot.rocket, wave: shot.wave,
                weapon: shot.weapon, power: shot.power,
                hostile: shot.hostile, towerLane: shot.towerLane,
                piercing: shot.contacts !== null
            })),
            orbs: game.energyOrbs
                .filter(orb => orb.life > 0)
                .map(orb => ({
                id: orb.id,
                x: Math.round(orb.x), y: Math.round(orb.y),
                age: orb.age, delay: orb.delay, life: orb.life,
                launched: orb.launched,
                vx: orb.velocity.x, vy: orb.velocity.y,
                target: orb.target
            }))
        };
    }
    /** Host a room; returns the room id or invite blob to hand over. */
    async host() {
        this.rejection = '';
        try {
            const code = await this.transport.host();
            this.code = code;
            this.game.mods.lock();
            this.game.director.notice(`房间已创建 · 最多 ${MAX_PLAYERS} 人同屏`, 3);
            return code;
        }
        catch (error) {
            this.game.director.notice(`创建房间失败 · ${this.describe(error)}`, 3.5);
            return '';
        }
    }
    /** Join a room; returns the answer blob, empty when the mode needs none. */
    async join(code) {
        this.rejection = '';
        try {
            const answer = await this.transport.join(code);
            this.game.mods.lock();
            return answer;
        }
        catch (error) {
            this.game.director.notice(`加入失败 · ${this.describe(error)}`, 3.5);
            return '';
        }
    }
    /** Manual mode only: finish the handshake with the guest answer. */
    async acceptAnswer(answer) {
        try {
            await this.transport.accept(answer);
            return true;
        }
        catch (error) {
            this.game.director.notice(`应答无效 · ${this.describe(error)}`, 3.5);
            return false;
        }
    }
    /** Observe connection status changes; the lobby uses this. */
    onStatusChange(listener) {
        this.statusListeners.add(listener);
        listener(this.transport.status);
        return () => this.statusListeners.delete(listener);
    }
    disconnect() {
        this.closeTransport();
        this.code = '';
        this.remotes = [];
        this.mirrors.clear();
        this.fromIds.clear();
        this.rejected.clear();
        // A failed join leaves the player on the title, free to change mods.
        if (this.game.mode === 'title')
            this.game.mods.unlock();
    }
    /** Close the connector without treating its own close as a peer leaving. */
    closeTransport() {
        this.closing = true;
        this.transport.close();
        this.closing = false;
    }
    /** Publish a mod message to the room. */
    sendMod(channel, data) {
        this.transport.send({ t: 'mod', channel, data });
    }
    /** Host: tell one client that its avatar was caught in a blast. */
    sendDamage(target, source) {
        if (!this.isHost)
            return;
        this.transport.send({ t: 'hurt', id: target, source }, { to: target });
    }
    describe(error) {
        return error instanceof Error ? error.message : String(error);
    }
    /** Snapshot of this client's own player. */
    localState() {
        const player = this.game.player;
        return {
            id: this.id,
            name: this.name,
            x: Math.round(player.x),
            y: Math.round(player.y),
            hp: player.hp,
            facing: player.facing,
            angle: player.angle,
            prone: player.prone,
            guard: this.game.guardTime > 0,
            dead: player.dead,
            pose: { ...player.animation }
        };
    }
    /** One network tick: publish, adopt, prune and smooth. */
    update(delta) {
        if (!this.connected)
            return;
        for (const [id, mirror] of this.mirrors) {
            mirror.age += delta;
            if (mirror.age > PEER_TIMEOUT) {
                this.mirrors.delete(id);
                this.announceLeave(`${mirror.target.name} 退出了游戏`);
                continue;
            }
            const k = Math.min(1, delta * PEER_DAMPING);
            mirror.shown = {
                ...mirror.target,
                x: mirror.shown.x + (mirror.target.x - mirror.shown.x) * k,
                y: mirror.shown.y + (mirror.target.y - mirror.shown.y) * k
            };
        }
        this.remotes = [...this.mirrors.entries()].map(([id, mirror]) => ({
            id,
            name: mirror.target.name,
            state: mirror.shown
        }));
        // A client's shots exist only on the host, so every attack is sent.
        if (this.isClient && this.game.hasPendingFire()) {
            this.transport.send({ t: 'fire', f: this.game.drainFire() });
        }
        this.timer += delta;
        if (this.timer < SNAPSHOT_RATE)
            return;
        this.timer = 0;
        if (this.isHost)
            this.sendWorld();
        else
            this.transport.send({ t: 'player', p: this.localState() });
    }
    /** Both sides must have loaded exactly the same mod id/version pairs. */
    sameMods(remote) {
        const mine = this.game.mods.signature();
        return mine.length === remote.length && mine.every((mod, index) => mod === remote[index]);
    }
    /** Drop the avatar behind a transport id that went away. */
    dropPeer(from) {
        const id = this.fromIds.get(from);
        this.fromIds.delete(from);
        // A rejected handshake never joined, so it is not someone leaving.
        if (this.rejected.delete(from))
            return;
        // Closing our own connector is not another player leaving.
        if (this.closing) {
            this.mirrors.clear();
            return;
        }
        if (id) {
            const name = this.mirrors.get(id)?.target.name;
            this.mirrors.delete(id);
            if (name)
                this.announceLeave(`${name} 退出了游戏`);
            return;
        }
        // A guest only ever talks to the host, so losing it ends the room.
        if (!this.isHost && this.mirrors.size) {
            this.mirrors.clear();
            this.announceLeave('房主退出了游戏');
        }
    }
    /** Show the leave banner and keep the generic disconnect notice from stomping it. */
    announceLeave(text) {
        this.leaveNotice = true;
        this.game.director.notice(text, 3);
    }
    /** Accept or refresh one mirrored player. */
    mirror(state) {
        const existing = this.mirrors.get(state.id);
        if (existing) {
            existing.target = state;
            existing.age = 0;
            return;
        }
        this.mirrors.set(state.id, { target: state, shown: state, age: 0 });
        this.game.director.notice(`${state.name} 加入 · 当前 ${this.mirrors.size + 1} 人`, 3);
        this.game.events.emit('net:join', state.name);
    }
    receive(message, from) {
        const game = this.game;
        switch (message.t) {
            case 'hello': {
                if (!this.sameMods(message.mods ?? [])) {
                    this.rejection = MOD_MISMATCH;
                    if (this.isHost) {
                        // Reject this guest only. The room stays open on the
                        // host side; the guest closes its own connection.
                        this.transport.send({ t: 'reject', reason: 'mods' }, { to: from });
                        this.rejected.add(from);
                        this.transport.closePeer(from);
                    }
                    else {
                        this.disconnect();
                    }
                    game.director.notice(MOD_MISMATCH, 6);
                    break;
                }
                this.rejected.delete(from);
                if (!this.isHost)
                    break;
                // The host starts the room once the guest's signature matches.
                const mode = game.mode;
                if (mode === 'title' || mode === 'intro' || mode === 'paused') {
                    // Rebuilding from the title applies the selected mod patches.
                    if (mode === 'title')
                        game.loadLevel(game.levelIndex);
                    game.director.enterWorld();
                }
                this.sendWorld(from);
                break;
            }
            case 'player':
                if (!this.isHost)
                    break;
                this.fromIds.set(from, message.p.id);
                this.mirror(message.p);
                break;
            case 'fire':
                if (this.isHost)
                    game.applyPeerFire(message.f);
                break;
            case 'pickup':
                if (this.isHost)
                    game.removePickup(message.p);
                break;
            case 'hurt':
                if (this.isClient && message.id === this.id) {
                    game.player.damage('被同伴的火箭爆炸波及，护盾耗尽。', message.source);
                }
                break;
            case 'world': {
                if (this.isHost)
                    break;
                // The roster in the snapshot is authoritative.
                const seen = new Set();
                for (const state of message.w.players) {
                    if (state.id === this.id)
                        continue;
                    seen.add(state.id);
                    this.mirror(state);
                }
                for (const id of [...this.mirrors.keys()]) {
                    if (seen.has(id))
                        continue;
                    const name = this.mirrors.get(id)?.target.name;
                    this.mirrors.delete(id);
                    if (name)
                        this.announceLeave(`${name} 退出了游戏`);
                }
                game.applyNetWorld(message.w);
                break;
            }
            case 'blast':
                if (this.isClient)
                    game.spawnNetBlast(message.x, message.y);
                break;
            case 'mod':
                game.events.emit('net:message', message.channel, message.data);
                if (this.isHost)
                    this.transport.send(message, { except: from });
                break;
            case 'full':
                game.director.notice(`房间已满 · 最多 ${message.max} 人`, 4);
                this.disconnect();
                break;
            case 'reject':
                this.rejection = message.reason === 'mods' ? MOD_MISMATCH : '房主拒绝了连接';
                this.disconnect();
                game.director.notice(this.rejection, 6);
                break;
            case 'bye':
                this.dropPeer(from);
                break;
        }
    }
}
