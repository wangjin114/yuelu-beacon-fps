import type {
    LoadedMod, ModContext, ModDefinition, ModDrawApi, ModEnemyView, ModEventHandler,
    ModGameView, ModHooks, ModLayer, ModLayerStage, ModLevelPatch, ModManifest,
    ModManifestEntry, ModModule, ModRegexHandler, ModRequirement, ModRequirementStatus,
    Unsubscribe
} from './ModTypes.js'
import { GROUND, H, MAX_SHIELD } from '../Constants.js'
import { satisfies } from './ModVersions.js'
import { bound } from '../../../lib/game2d/math.js'
import { LevelCatalog } from '../world/LevelCatalog.js'
import type { EncounterSpec, LevelData, ThreatConfig } from '../Types.js'
import type { Game } from '../Game.js'

import * as LibMath from '../../../lib/game2d/math.js'
import * as LibBase from '../../../lib/game2d/base.js'
import * as LibMotion from '../../../lib/game2d/motion.js'
import * as LibView from '../../../lib/game2d/view.js'
import * as LibCanvas from '../../../lib/game2d/website/canvas.js'
import * as LibInput from '../../../lib/game2d/website/input.js'

import * as LibObjectPool from '../../../lib/utils/ObjectPool.js'
import * as LibOrderclock from '../../../lib/utils/Orderclock.js'
import * as LibStateMachine from '../../../lib/utils/StateMachine.js'
import * as LibBasic from '../../../lib/utils/basic.js'
import * as LibEnsure from '../../../lib/utils/ensure.js'
import * as LibEvent from '../../../lib/utils/event.js'
import * as LibFrame from '../../../lib/utils/frame.js'
import * as LibRouter from '../../../lib/utils/router.js'
import * as LibSetmap from '../../../lib/utils/setmap.js'
import * as LibSound from '../../../lib/utils/sound.js'

/** Live, read only projection of the game state for mod code. */
class LiveGameView implements ModGameView {
    private readonly game: Game

    public constructor(game: Game) {
        this.game = game
    }

    public get mode() { return this.game.mode }
    public get levelIndex() { return this.game.levelIndex }
    public get levelName() { return this.game.level.name }
    public get score() { return this.game.score }
    public get kills() { return this.game.kills }
    public get playerX() { return this.game.player.x }
    public get playerY() { return this.game.player.y }
    public get playerHp() { return this.game.player.hp }
    public get playerAmmo() { return this.game.player.ammo }
    public get enemyCount() { return this.game.enemies.filter(enemy => !enemy.destroyed).length }
    public get width() { return this.game.width }
    public get height() { return H }
    public get cameraLeft() { return this.game.camera.x }
    public get cameraRight() { return this.game.camera.right }
    public get goal() { return this.game.GOAL }
    public get levelEnd() { return this.game.level.end }
    public get levelTime() { return this.game.levelTime }
    public get bossDone() { return this.game.bossDone }
}

/** One active mod: its definition, its context and its live subscriptions. */
class ModEntry {
    public readonly entry: ModManifestEntry
    public readonly hooks: ModHooks
    public readonly subscriptions: { handler: unknown, dispose: () => void }[]
    public readonly layers: string[]
    /** Level patches contributed by this mod, replayed when another is removed. */
    public readonly patches: { index: number, patch: ModLevelPatch }[]
    /** Full level pack installed by this mod, if any. */
    public levels: readonly LevelData[] | null
    public context: ModContext

    public constructor(entry: ModManifestEntry, hooks: ModHooks) {
        this.entry = entry
        this.hooks = hooks
        this.subscriptions = []
        this.layers = []
        this.patches = []
        this.levels = null
        this.context = null
    }
}

/** A registered layer plus the mod that owns it. */
interface LayerRecord {
    readonly layer: ModLayer
    readonly owner: ModEntry
}

/**
 * Runtime mod loader.
 *
 * Mods are ordinary classic scripts listed in `mods/mods.js`. The host reads
 * the manifest relative to the page, loads every entry marked `enable: true`
 * by default, and lets the player pick the rest in the mod screen; toggling off
 * replays the remaining level patches, and the selection freezes when a run or
 * a room starts. Every callback runs inside a try/catch, so one broken mod
 * cannot take down the frame loop.
 */
export class ModHost {
    private readonly game: Game
    private readonly entries: ModEntry[]
    private readonly failures: LoadedMod[]
    /** Active level pack plus every patch merged on top of it. */
    private readonly catalog: LevelCatalog
    private readonly layers: LayerRecord[]
    private available: readonly ModManifestEntry[]
    private base: URL | null
    private discovering: Promise<void> | null
    /** Classic script currently being loaded and the module it should register. */
    private pending: { id: string, resolve: (module: ModModule) => void, reject: (error: Error) => void } | null
    /** Modules that registered before their entry asked for them. */
    private readonly queued: Map<string, ModModule>
    /** True once the run or a room starts; the selection is frozen. */
    private frozen: boolean

    public constructor(game: Game, levels: readonly LevelData[]) {
        this.game = game
        this.entries = []
        this.failures = []
        this.catalog = new LevelCatalog(levels)
        this.layers = []
        this.available = []
        this.base = null
        this.discovering = null
        this.pending = null
        this.queued = new Map()
        this.frozen = false
        this.bindRegistry()
        this.bindHooks()
    }

    /** Every mod that is currently active. */
    public get loaded(): readonly ModEntry[] {
        return this.entries
    }

    /** Mods that failed or were skipped, kept for diagnostics. */
    public get rejected(): readonly LoadedMod[] {
        return this.failures
    }

    /** Entries advertised by the manifest, whether loaded or not. */
    public get manifest(): readonly ModManifestEntry[] {
        return this.available
    }

    /** True while the run or a room is active: the mod screen is read only. */
    public get locked(): boolean {
        return this.frozen
    }

    /** True when this page can fetch the manifest and import modules. */
    public get supported(): boolean {
        return this.canLoad()
    }

    /** Freeze the selection for the run or room that is about to start. */
    public lock(): void {
        this.frozen = true
    }

    /** Allow editing again when the player returns to the title screen. */
    public unlock(): void {
        this.frozen = false
    }

    /** True when the mod with this id is currently loaded. */
    public isActive(id: string): boolean {
        return this.entries.some(entry => entry.entry.id === id)
    }

    /** Sorted id/version pairs, exchanged during the co-op handshake. */
    public signature(): string[] {
        return this.entries
            .map(entry => `${entry.entry.id}@${entry.entry.version ?? '0'}`)
            .sort()
    }

    /** Requirements declared by one manifest entry, already normalized. */
    public dependenciesOf(entry: ModManifestEntry): readonly ModRequirement[] {
        const required = entry.required
        if (!Array.isArray(required)) return []
        const result: ModRequirement[] = []
        for (const item of required) {
            if (typeof item === 'string') {
                const at = item.lastIndexOf('@')
                const id = (at > 0 ? item.slice(0, at) : item).trim()
                const version = at > 0 ? item.slice(at + 1).trim() : ''
                if (id) result.push(version ? { id, version } : { id })
                continue
            }
            if (!item || typeof item.id !== 'string' || !item.id.trim()) continue
            const version = typeof item.version === 'string' ? item.version.trim() : ''
            result.push(version ? { id: item.id.trim(), version } : { id: item.id.trim() })
        }
        return result
    }

    /** Whether one version string satisfies an optional range. */
    private versionMatches(version: string | undefined, range: string | undefined): boolean {
        return range ? satisfies(version, range) : true
    }

    /** Requirements of one entry together with their current state. */
    public requirementStatus(entry: ModManifestEntry): readonly ModRequirementStatus[] {
        return this.dependenciesOf(entry).map(requirement => {
            const advertised = this.available.find(item => item.id === requirement.id)
            const loaded = this.entries.find(item => item.entry.id === requirement.id)
            const available = !!advertised && this.versionMatches(advertised.version, requirement.version)
            const satisfied = !!loaded && this.versionMatches(loaded.entry.version, requirement.version)
            return {
                id: requirement.id,
                name: advertised?.name ?? requirement.id,
                version: requirement.version,
                present: !!advertised,
                active: !!loaded,
                activeVersion: loaded?.entry.version,
                available,
                satisfied
            }
        })
    }

    /** Active mods that still require this id and would block unloading it. */
    public dependentsOf(id: string): readonly ModManifestEntry[] {
        return this.entries
            .map(entry => entry.entry)
            .filter(entry => entry.id !== id &&
                this.dependenciesOf(entry).some(requirement => requirement.id === id))
    }

    private canLoad(): boolean {
        return typeof document !== 'undefined'
    }

    private canFetch(): boolean {
        return typeof location !== 'undefined' && /^https?:$/.test(location.protocol)
            && typeof fetch === 'function'
    }

    /**
     * Classic mods register themselves here.
     *
     * A `<script>` tag is the only way to load sibling files from `file://`,
     * so mods are plain scripts instead of ES modules. They call
     * `globalThis.yueluMods.register(id, module)` when executed.
     */
    private bindRegistry(): void {
        const scope = globalThis as {
            yueluMods?: { register: (id: string, module: ModModule) => void },
            yueluModQueue?: readonly { id: string, module: ModModule }[]
        }
        scope.yueluMods = { register: (id, module) => this.receiveMod(id, module) }
        for (const item of scope.yueluModQueue ?? []) this.queued.set(item.id, item.module)
        scope.yueluModQueue = []
    }

    private receiveMod(id: string, module: ModModule): void {
        const pending = this.pending
        if (!pending || pending.id !== id) {
            this.queued.set(id, module)
            return
        }
        this.pending = null
        pending.resolve(module)
    }

    /** Route the four lifecycle hooks to the mods. */
    private bindHooks(): void {
        const bus = this.game.events
        bus.on('frame:update', delta => this.run(mod => mod.hooks.update?.(mod.context, delta)))
        bus.on('frame:render', time => this.run(mod => mod.hooks.afterRender?.(mod.context, time)))
        bus.on('level:load', (index, name) => this.run(mod => mod.hooks.levelStart?.(mod.context, index, name)))
        bus.on('level:clear', (index, score) => this.run(mod => mod.hooks.levelClear?.(mod.context, index, score)))
    }

    /** Call one mod, isolating exceptions. */
    private guard(entry: ModEntry, label: string, action: () => void): void {
        try {
            action()
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            console.warn(`[mod] ${entry.entry.name ?? entry.entry.id} ${label} threw: ${message}`)
        }
    }

    private run(action: (entry: ModEntry) => void): void {
        for (const entry of this.entries) this.guard(entry, 'hook', () => action(entry))
    }

    // Level overrides

    /** Level data with every mod patch applied, consulted by `Game.loadLevel`. */
    public levelFor(index: number): LevelData {
        return this.catalog.levelFor(index)
    }

    /** Number of levels in the active pack. */
    public get levelCount(): number {
        return this.catalog.count
    }

    /** True when this index is the last level of the active pack. */
    public isFinalLevel(index: number): boolean {
        return this.catalog.isFinal(index)
    }

    /** Name of the level after this one, or an empty string at the end. */
    public nextLevelName(index: number): string {
        return this.catalog.nextName(index)
    }

    /** True when a mod replaced the shipped level pack. */
    public get levelsReplaced(): boolean {
        return this.catalog.replaced
    }

    /** Merge a partial override into one level. */
    public patchLevel(index: number, patch: ModLevelPatch): void {
        this.mergePatch(index, patch)
    }

    /** Remember one mod's patch so it can be removed or replayed later. */
    private patchFor(entry: ModEntry, index: number, patch: ModLevelPatch): void {
        entry.patches.push({ index, patch })
        this.mergePatch(index, patch)
    }

    /** Remember a mod's full level pack, or null to restore the shipped one. */
    private replaceLevelsFor(entry: ModEntry, levels: readonly LevelData[] | null): void {
        if (levels !== null && (!Array.isArray(levels) || !levels.length)) return
        entry.levels = levels
        // `setup` runs before the entry joins `entries`, so include it explicitly.
        this.rebuildOverrides(entry)
    }

    private mergePatch(index: number, patch: ModLevelPatch): void {
        const base = this.levelFor(index)
        if (!base) return
        const threat: ThreatConfig = { ...base.threat, ...(patch.threat ?? {}) }
        const merged: LevelData = {
            ...base,
            ...patch,
            threat,
            boss: { ...base.boss, ...(patch.boss ?? {}) },
            warden: base.warden || patch.warden ? { ...base.warden, ...(patch.warden ?? {}) } : undefined
        }
        this.catalog.setOverride(index, merged)
    }

    /** Append robots to a level's encounter list. */
    public addEnemies(index: number, specs: readonly EncounterSpec[]): void {
        const base = this.levelFor(index)
        if (!base) return
        this.mergePatch(index, { encounter: [...base.encounter, ...specs] })
    }

    private addEnemiesFor(entry: ModEntry, index: number, specs: readonly EncounterSpec[]): void {
        const base = this.levelFor(index)
        if (!base) return
        this.patchFor(entry, index, { encounter: [...base.encounter, ...specs] })
    }

    /** Rebuild the pack and the aggregate from the mods still active. */
    private rebuildOverrides(extra: ModEntry | null = null): void {
        this.catalog.clearOverrides()
        let pack: readonly LevelData[] | null = null
        for (const entry of this.entries) {
            if (entry.levels) pack = entry.levels
        }
        if (extra?.levels) pack = extra.levels
        this.catalog.install(pack)
        const apply = (entry: ModEntry): void => {
            for (const { index, patch } of entry.patches) this.mergePatch(index, patch)
        }
        for (const entry of this.entries) apply(entry)
        if (extra && !this.entries.includes(extra)) apply(extra)
    }

    // Custom renderers

    /** Layers registered by id, ready for the stage renderer. */
    public layersFor(stage: ModLayerStage): readonly ModLayer[] {
        return this.layers
            .filter(record => (record.layer.stage ?? 'world') === stage)
            .sort((a, b) => (a.layer.order ?? 50) - (b.layer.order ?? 50))
            .map(record => record.layer)
    }

    /** Paint one stage, isolating exceptions per layer. */
    public paint(stage: ModLayerStage, api: ModDrawApi): void {
        for (const record of this.layers) {
            if ((record.layer.stage ?? 'world') !== stage) continue
            this.guard(record.owner, `layer ${record.layer.id}`, () => record.layer.draw(api, record.owner.context))
        }
    }

    private addLayer(entry: ModEntry, layer: ModLayer): Unsubscribe {
        if (!layer || typeof layer.draw !== 'function' || !layer.id) return () => undefined
        this.layers.push({ layer, owner: entry })
        entry.layers.push(layer.id)
        return () => this.removeLayer(layer.id)
    }

    /** Remove a layer by id, whoever registered it. */
    public removeLayer(id: string): void {
        const index = this.layers.findIndex(record => record.layer.id === id)
        if (index >= 0) this.layers.splice(index, 1)
    }

    // Context

    /** Build the context handed to one mod. */
    private contextFor(entry: ModEntry): ModContext {
        const game = this.game
        return {
            game: new LiveGameView(game),
            net: {
                get connected() { return game.net.connected },
                get role() { return game.net.role },
                send: (channel, data) => game.net.sendMod(channel, data)
            },
            lib: {
                utils: { ObjectPool: LibObjectPool, Orderclock: LibOrderclock, StateMachine: LibStateMachine, basic: LibBasic, ensure: LibEnsure, event: LibEvent, frame: LibFrame, router: LibRouter, setmap: LibSetmap, sound: LibSound },
                game2d: { math: LibMath, base: LibBase, motion: LibMotion, view: LibView, canvas: LibCanvas, input: LibInput }
            },
            collisions: {
                allow: (first, second) => { game.collisions.allow(first, second) },
                block: (first, second) => { game.collisions.block(first, second) },
                allows: (first, second) => game.collisions.allows(first, second),
                define: (first, second, test, resolve) => {
                    game.collisions.define(first, second, test, resolve)
                },
                tagEnemy: (id, tag, active = true) => {
                    const enemy = game.enemies.find(item => item.id === id)
                    if (enemy) enemy.setTag(tag, active)
                },
                tagPlayer: (tag, active = true) => { game.player.setTag(tag, active) }
            },
            log: (message, ...rest) => console.log(`[mod:${entry.entry.id}]`, message, ...rest),
            notice: (text, seconds) => game.director.notice(text, seconds),
            addScore: points => game.awardScore(points),
            spawnBurst: (x, y, color, amount) => game.spawnBurst(x, y, color, amount),
            shake: (magnitude, duration, interval = .05) => game.camera.shake(magnitude, duration, interval),
            addAmmo: rounds => { game.player.ammo = Math.max(0, game.player.ammo + rounds) },
            addShield: segments => {
                game.player.hp = bound(game.player.hp + segments, 0, MAX_SHIELD)
                game.events.emit('player:heal', game.player.hp)
            },
            addSpecialAmmo: rounds => { game.specialAmmo = Math.max(0, game.specialAmmo + rounds) },
            slowTime: seconds => { game.slowTime = Math.max(game.slowTime, seconds) },
            invincible: seconds => {
                game.player.invincible = Math.max(game.player.invincible, seconds)
            },
            teleport: (x, y) => {
                game.player.x = bound(x, 22, game.level.end - 22)
                game.player.y = bound(y, 0, GROUND)
                game.player.velocity.y = 0
            },
            spawnEnemy: (kind, x, y, hp, tags) => {
                const enemy = game.spawnEnemy(kind, x, y, hp)
                for (const tag of tags ?? []) enemy.addTag(tag)
            },
            spawnEnemies: specs => {
                for (const spec of specs) {
                    const enemy = game.spawnEnemy(spec.kind, spec.x, spec.y, spec.hp ?? 3)
                    for (const tag of spec.tags ?? []) enemy.addTag(tag)
                }
            },
            spawnPickup: (kind, x, y, amount, tags) => {
                const pickup = game.spawnPickup(kind, x, y, amount)
                for (const tag of tags ?? []) pickup.addTag(tag)
            },
            enemies: () => game.enemies.map<ModEnemyView>(enemy => ({
                id: enemy.id,
                type: enemy.type,
                x: enemy.x,
                y: enemy.y,
                hp: enemy.hp,
                maxHp: enemy.maxHp,
                phase: enemy.phase,
                destroyed: enemy.destroyed,
                tags: [...enemy.tags]
            })),
            replaceLevels: levels => this.replaceLevelsFor(entry, levels),
            patchLevel: (index, patch) => this.patchFor(entry, index, patch),
            addEnemies: (index, specs) => this.addEnemiesFor(entry, index, specs),
            setThreat: (index, patch) => this.patchFor(entry, index, { threat: patch }),
            reloadLevel: () => game.reloadLevel(),
            addLayer: layer => this.addLayer(entry, layer),
            removeLayer: id => this.removeLayer(id),
            on: (event, handler) => this.subscribe(entry, event, handler),
            off: (_event, handler) => this.unsubscribe(entry, handler)
        }
    }

    /** Subscribe one mod to one event, remembering the teardown. */
    private subscribe(
        entry: ModEntry,
        event: string | RegExp,
        handler: ModEventHandler | ModRegexHandler
    ): Unsubscribe {
        const bus = this.game.events
        const wrapped = event instanceof RegExp
            ? (name: string, ...args: unknown[]): void =>
                this.guard(entry, `event ${name}`, () => (handler as ModRegexHandler)(entry.context, name, ...args))
            : (...args: unknown[]): void =>
                this.guard(entry, `event ${String(event)}`, () => (handler as ModEventHandler)(entry.context, ...args))

        if (event instanceof RegExp) bus.on(event, wrapped as never)
        else bus.on(event, wrapped)

        const dispose = (): void => {
            const index = entry.subscriptions.findIndex(item => item.dispose === dispose)
            if (index >= 0) entry.subscriptions.splice(index, 1)
            if (event instanceof RegExp) bus.off(event, wrapped as never)
            else bus.off(event, wrapped)
        }
        entry.subscriptions.push({ handler, dispose })
        return dispose
    }

    /** Remove every subscription created with the given handler. */
    private unsubscribe(entry: ModEntry, handler: unknown): void {
        for (const subscription of [...entry.subscriptions]) {
            if (subscription.handler === handler) subscription.dispose()
        }
    }

    // Loading

    /**
     * Read the manifest once, advertise its entries and load the defaults.
     *
     * `mods/mods.js` is both the manifest and a classic script that assigns
     * `globalThis.yueluModCatalog`, so it can be read over http(s) and from
     * `file://` without a build step. Plain JSON files are still accepted when
     * the page can fetch. Entries with `enable: true` are loaded immediately;
     * everything else waits for the player in the mod screen.
     */
    public async discover(url: string): Promise<void> {
        if (!this.canLoad()) return
        if (this.discovering) return this.discovering
        if (this.available.length) return
        this.discovering = this.readManifest(url)
        try {
            await this.discovering
        } finally {
            this.discovering = null
        }
    }

    private async readManifest(url: string): Promise<void> {
        const page = typeof location !== 'undefined' ? location.href : 'file:///'
        try {
            let manifest: ModManifest | null = null
            if (this.canFetch()) {
                try {
                    const response = await fetch(url)
                    if (response.ok) manifest = await response.json() as ModManifest
                } catch {
                    // A JS wrapped manifest makes `json()` throw; load it below.
                }
            }
            if (!manifest) manifest = await this.readScriptManifest(url, page)
            if (!manifest) throw new Error('没有找到 MOD 清单')
            this.available = manifest.mods ?? []
            this.base = new URL(url, page)
            await this.enableDefaults()
        } catch (error) {
            this.report({ id: '-', name: 'manifest', entry: url }, error)
        }
    }

    /** Load the manifest as a classic script; works from `file://`. */
    private async readScriptManifest(manifestUrl: string, page: string): Promise<ModManifest | null> {
        const scope = globalThis as { yueluModCatalog?: ModManifest }
        scope.yueluModCatalog = undefined
        await this.loadScript(new URL(manifestUrl, page).href)
        return scope.yueluModCatalog ?? null
    }

    /** Load every manifest entry flagged with `enable: true`, in order. */
    private async enableDefaults(): Promise<void> {
        for (const entry of this.available) {
            if (!entry.enable || this.isActive(entry.id)) continue
            await this.setEnabled(entry.id, true)
        }
    }

    /** Inject a classic script; works from `file://` and from a server. */
    private loadScript(url: string): Promise<void> {
        return new Promise((resolve, reject) => {
            const script = document.createElement('script')
            script.src = url
            script.async = true
            script.onload = () => {
                script.remove()
                resolve()
            }
            script.onerror = () => {
                script.remove()
                reject(new Error(`无法加载 ${url}`))
            }
            document.head.append(script)
        })
    }

    /** Load or unload one manifest entry; frozen once the run or room starts. */
    public async setEnabled(id: string, enabled: boolean): Promise<void> {
        if (this.frozen || !this.canLoad()) return
        const entry = this.available.find(item => item.id === id)
        if (!entry) return
        if (!enabled) {
            this.unload(id)
            return
        }
        if (this.isActive(id)) return
        try {
            await this.loadWithDependencies(entry, [])
        } catch (error) {
            this.report(entry, error)
        }
    }

    /**
     * Load one entry after every mod it requires.
     *
     * Requirements are resolved recursively and validated against the
     * versions advertised by the manifest. A missing or mismatched dependency
     * rejects the request as a whole, so a mod never runs with half of its
     * requirements satisfied. Mods without `required` keep the old behavior.
     */
    private async loadWithDependencies(entry: ModManifestEntry, stack: readonly string[]): Promise<void> {
        if (this.isActive(entry.id)) return
        const chain = [...stack, entry.id]
        if (stack.includes(entry.id)) {
            throw new Error(`MOD 依赖出现循环：${chain.join(' → ')}`)
        }
        for (const requirement of this.dependenciesOf(entry)) {
            const dependency = this.available.find(item => item.id === requirement.id)
            const range = requirement.version ? `（要求 ${requirement.version}）` : ''
            if (!dependency) {
                throw new Error(`缺少依赖 MOD ${requirement.id}${range}`)
            }
            if (!this.versionMatches(dependency.version, requirement.version)) {
                throw new Error(`依赖 MOD ${dependency.name ?? dependency.id} 版本 ${dependency.version ?? '未知'} 不满足 ${requirement.version}`)
            }
            const loaded = this.entries.find(item => item.entry.id === requirement.id)
            if (loaded && !this.versionMatches(loaded.entry.version, requirement.version)) {
                throw new Error(`已加载的依赖 MOD ${dependency.name ?? dependency.id} 版本 ${loaded.entry.version ?? '未知'} 不满足 ${requirement.version}`)
            }
            await this.loadWithDependencies(dependency, chain)
        }
        await this.activate(entry)
    }

    /** Inject one entry's script and keep the resulting mod record. */
    private async activate(entry: ModManifestEntry): Promise<void> {
        const url = new URL(entry.entry, this.base ?? location.href).href
        this.entries.push(await this.instantiate(entry, url))
        console.info(`[mod] loaded ${entry.name ?? entry.id}`)
    }

    /** Load one classic mod script and turn it into a live mod entry. */
    private async instantiate(entry: ModManifestEntry, url: string): Promise<ModEntry> {
        const module = await this.loadMod(entry, url)
        const candidate = module.default ?? module.mod
        const hooks: ModHooks = candidate
            ? ('hooks' in candidate ? (candidate as ModDefinition).hooks : candidate as ModHooks) ?? {}
            : {}

        const record = new ModEntry(entry, hooks)
        record.context = this.contextFor(record)

        if (typeof module.setup === 'function') {
            const extra = module.setup(record.context)
            if (extra) Object.assign(hooks, extra)
        }

        // Declarative subscriptions are registered after setup so both paths merge.
        for (const [name, handler] of Object.entries(hooks.events ?? {})) {
            this.subscribe(record, name, handler)
        }
        return record
    }

    /** Inject the mod script and wait for it to register itself. */
    private loadMod(entry: ModManifestEntry, url: string): Promise<ModModule> {
        const queued = this.queued.get(entry.id)
        if (queued) {
            this.queued.delete(entry.id)
            return Promise.resolve(queued)
        }
        return new Promise((resolve, reject) => {
            const script = document.createElement('script')
            script.src = url
            script.async = true
            this.pending = { id: entry.id, resolve, reject }
            script.onload = () => {
                script.remove()
                if (this.pending?.id !== entry.id) return
                this.pending = null
                reject(new Error(`MOD ${entry.id} 没有注册自己`))
            }
            script.onerror = () => {
                script.remove()
                this.pending = null
                reject(new Error(`无法加载 ${entry.entry}`))
            }
            document.head.append(script)
        })
    }

    /** Detach one mod by id, removing every listener and layer it registered. */
    public unload(id: string): boolean {
        const index = this.entries.findIndex(entry => entry.entry.id === id)
        if (index < 0) return false
        const dependents = this.dependentsOf(id)
        if (dependents.length) {
            const names = dependents.map(entry => entry.name ?? entry.id).join('、')
            console.warn(`[mod] 无法卸载 ${id}：仍被 ${names} 依赖`)
            return false
        }
        const [entry] = this.entries.splice(index, 1)
        for (const subscription of entry.subscriptions) subscription.dispose()
        for (const layer of [...entry.layers]) this.removeLayer(layer)
        this.rebuildOverrides()
        return true
    }

    private report(entry: ModManifestEntry, error: unknown): void {
        const message = error instanceof Error ? error.message : String(error)
        this.failures.push({ entry, status: 'failed', error: message })
        console.warn(`[mod] failed ${entry.name ?? entry.id}: ${message}`)
    }
}
