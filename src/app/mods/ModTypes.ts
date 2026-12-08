import type {
    BossCadence, BossPattern, CollisionTag, EncounterSpec, EnemyKind, ExitEnding, GameMode,
    GearSpec, LevelData, PickupKind, PlatformSpec, PlayerPose, SectionData, SpecialWeapon,
    SupplySpec, ThreatConfig
} from '../Types.js'
import type { GameObject } from '../core/GameObject.js'

/** One dependency declared by a mod entry. */
export interface ModRequirement {
    /** Id of the mod that has to be loaded first. */
    readonly id: string
    /** Version range the dependency must satisfy; omitted means any version. */
    readonly version?: string
}

/** One entry of `mods/mods.js`. */
export interface ModManifestEntry {
    readonly id: string
    readonly name: string
    readonly version?: string
    /** Module path, resolved relative to the manifest. */
    readonly entry: string
    readonly description?: string
    /** Load this mod automatically when the manifest is discovered. */
    readonly enable?: boolean
    /**
     * Mods that must be loaded before this one. Each item is either an object
     * with `id` / `version`, or a compact `id@range` string.
     */
    readonly required?: readonly (ModRequirement | string)[]
}

/** Read only view of one requirement, used by the mod screen. */
export interface ModRequirementStatus {
    readonly id: string
    readonly name: string
    /** The range declared by the dependent mod, if any. */
    readonly version?: string
    /** The manifest advertises this id. */
    readonly present: boolean
    /** The dependency is currently loaded. */
    readonly active: boolean
    /** Version of the loaded dependency, when active. */
    readonly activeVersion?: string
    /** The advertised version satisfies the range, so loading can succeed. */
    readonly available: boolean
    /** The dependency is loaded and its version satisfies the range. */
    readonly satisfied: boolean
}

/** Shape of the manifest file. */
export interface ModManifest {
    readonly mods: readonly ModManifestEntry[]
}

/** Read only snapshot of the running game, handed to every mod. */
export interface ModGameView {
    readonly mode: GameMode
    readonly levelIndex: number
    readonly levelName: string
    readonly score: number
    readonly kills: number
    readonly playerX: number
    readonly playerY: number
    readonly playerHp: number
    readonly playerAmmo: number
    readonly enemyCount: number
    /** Logical viewport size, in world pixels. */
    readonly width: number
    readonly height: number
    /** World X of the left and right edge of the camera view. */
    readonly cameraLeft: number
    readonly cameraRight: number
    /** World X of the exit gate and of the end of the map. */
    readonly goal: number
    readonly levelEnd: number
    /** Seconds since the level was loaded. */
    readonly levelTime: number
    /** True once the level boss has been destroyed. */
    readonly bossDone: boolean
}

/** A robot as seen by mod code, without the mutable internals. */
export interface ModEnemyView {
    readonly id: number
    readonly type: EnemyKind
    readonly x: number
    readonly y: number
    readonly hp: number
    readonly maxHp: number
    readonly phase: string
    readonly destroyed: boolean
    readonly tags: readonly CollisionTag[]
}

/** Request object for runtime spawns, more readable than positional arguments. */
export interface ModSpawnSpec {
    readonly kind: EnemyKind
    readonly x: number
    readonly y: number
    readonly hp?: number
    /** Extra collision tags attached to the spawned robot. */
    readonly tags?: readonly CollisionTag[]
}

/**
 * Tag based collision hooks exposed to mods.
 *
 * The manager seeds the shipped tag pairs when the game starts. These calls
 * let a mod disable one pairing, restore it, or install a custom narrow phase
 * and response for a pair of its own tags.
 */
export interface ModCollisionApi {
    /** Enable a tag pair, falling back to box overlap and body contact. */
    allow(first: CollisionTag, second: CollisionTag): void
    /** Disable a tag pair without discarding its rule. */
    block(first: CollisionTag, second: CollisionTag): void
    /** True when the tag pair is currently resolved. */
    allows(first: CollisionTag, second: CollisionTag): boolean
    /** Replace the test and response of a tag pair, and enable it. */
    define(
        first: CollisionTag,
        second: CollisionTag,
        test: (first: GameObject, second: GameObject) => boolean,
        resolve: (first: GameObject, second: GameObject) => void
    ): void
    /** Add or remove a tag on a robot by id. */
    tagEnemy(id: number, tag: CollisionTag, active?: boolean): void
    /** Add or remove a tag on the local player. */
    tagPlayer(tag: CollisionTag, active?: boolean): void
}

/** Any event name published by the game bus. */
export type ModEventName =
    | 'mode:change'
    | 'level:load'
    | 'level:clear'
    | 'checkpoint'
    | 'player:damaged'
    | 'player:fire'
    | 'player:jump'
    | 'player:heal'
    | 'pickup:collect'
    | 'enemy:killed'
    | 'boss:phase'
    | 'score:change'
    | 'frame:update'
    | 'frame:render'
    | 'net:open'
    | 'net:join'
    | 'net:message'

/** Handler for a string event subscription. */
export type ModEventHandler = (context: ModContext, ...args: unknown[]) => void

/** Handler for a regular expression subscription; receives the event name. */
export type ModRegexHandler = (context: ModContext, event: string, ...args: unknown[]) => void

/** Removes a previously added listener. */
export type Unsubscribe = () => void

/** A partial level override. Every field is optional; omitted ones are kept. */
export interface ModLevelPatch {
    readonly name?: string
    readonly clearBonus?: number
    readonly goal?: number
    readonly end?: number
    readonly barrier?: number
    readonly gaps?: LevelData['gaps']
    readonly sections?: readonly SectionData[]
    readonly platforms?: readonly PlatformSpec[]
    readonly encounter?: readonly EncounterSpec[]
    readonly supplies?: readonly SupplySpec[]
    readonly rocket?: { readonly x: number; readonly y: number }
    readonly special?: SpecialWeapon
    readonly gear?: readonly GearSpec[]
    readonly boss?: BossPattern
    readonly warden?: { readonly score: number; readonly barrier: number }
    readonly threat?: Partial<ThreatConfig>
    readonly exit?: ExitEnding
    readonly cadence?: BossCadence
    readonly receipt?: string
}

/** Where a mod layer is painted. */
export type ModLayerStage = 'background' | 'world' | 'overlay'

/** Drawing helpers handed to a mod layer. */
export interface ModDrawApi {
    readonly ctx: CanvasRenderingContext2D
    /** World X of the camera's left edge. */
    readonly cameraLeft: number
    readonly width: number
    readonly height: number
    /** Seconds since the page started. */
    readonly time: number
    /** Convert a world X to a screen X for background and overlay layers. */
    screenX(worldX: number): number
}

/** A custom renderer contributed by a mod. */
export interface ModLayer {
    readonly id: string
    /** Background draws before the world, world inside the camera transform. */
    readonly stage?: ModLayerStage
    /** Lower numbers paint first inside the same stage. */
    readonly order?: number
    draw(api: ModDrawApi, context: ModContext): void
}

/** Data channel access for mods that want to sync their own features. */
export interface ModNetApi {
    readonly connected: boolean
    readonly role: '' | 'host' | 'guest'
    /** Send a message tagged with the given channel name. */
    send(channel: string, data: unknown): void
}

/** A provided library for mods. */
export interface ModLib {
    readonly utils: object
    readonly game2d: object
}

/** Services a mod may call. Everything else stays private to the game. */
export interface ModContext {
    readonly game: ModGameView
    readonly net: ModNetApi
    readonly lib: ModLib
    /** Tag pair rules for the shared collision manager. */
    readonly collisions: ModCollisionApi
    /** Console wrapper so mod output is prefixed with its id. */
    log(message: string, ...rest: unknown[]): void
    /** Show the in-game banner. */
    notice(text: string, seconds?: number): void
    /** Award (or deduct) score. */
    addScore(points: number): void
    /** Spawn a particle burst in world coordinates. */
    spawnBurst(x: number, y: number, color: string, amount?: number): void
    /** Shake the camera; duration and interval are in seconds. */
    shake(magnitude: number, duration: number, interval?: number): void
    /** Add rifle rounds. */
    addAmmo(rounds: number): void
    /** Restore shield segments, clamped to the maximum. */
    addShield(segments: number): void
    /** Add secondary weapon rounds. */
    addSpecialAmmo(rounds: number): void
    /** Apply the slow-motion field for a number of seconds. */
    slowTime(seconds: number): void
    /** Grant invincibility frames. */
    invincible(seconds: number): void
    /** Teleport the player, clamped to the level bounds. */
    teleport(x: number, y: number): void
    /** Spawn a robot; returns nothing so mods cannot mutate it. */
    spawnEnemy(kind: EnemyKind, x: number, y: number, hp: number, tags?: readonly CollisionTag[]): void
    /** Spawn a batch of robots in one call. */
    spawnEnemies(specs: readonly ModSpawnSpec[]): void
    /** Spawn a supply or gear chip, optionally with extra collision tags. */
    spawnPickup(kind: PickupKind, x: number, y: number, amount?: number, tags?: readonly CollisionTag[]): void
    /** Snapshot of the living robots. */
    enemies(): readonly ModEnemyView[]
    /** Replace the whole level pack; null restores the shipped campaign. */
    replaceLevels(levels: readonly LevelData[] | null): void
    /** Merge a partial level override; applies on the next load of that level. */
    patchLevel(index: number, patch: ModLevelPatch): void
    /** Append robots to the encounter list of a level. */
    addEnemies(index: number, specs: readonly EncounterSpec[]): void
    /** Merge threat tuning (speed, cadence, ranges) of a level. */
    setThreat(index: number, patch: Partial<ThreatConfig>): void
    /** Rebuild the current level so patches take effect immediately. */
    reloadLevel(): void
    /** Register a custom renderer; returns a function that removes it. */
    addLayer(layer: ModLayer): Unsubscribe
    /** Remove a layer by id. */
    removeLayer(id: string): void
    /** Subscribe to a game event; returns an unsubscribe function. */
    on(event: ModEventName | string, handler: ModEventHandler): Unsubscribe
    /** Subscribe to every event matching a pattern; handler also gets the name. */
    on(event: RegExp, handler: ModRegexHandler): Unsubscribe
    /** Remove a listener added with `on`. */
    off(event: string | RegExp, handler: ModEventHandler | ModRegexHandler): void
}

/**
 * Lifecycle hooks a mod can implement; all of them are optional.
 * Everything else is an event subscription.
 */
export interface ModHooks {
    /** Once per gameplay frame, before the world moves. */
    update?: (context: ModContext, delta: number) => void
    /** Once per frame after the stage has been drawn. */
    afterRender?: (context: ModContext, time: number) => void
    /** A level finished loading and the world was rebuilt. */
    levelStart?: (context: ModContext, levelIndex: number, levelName: string) => void
    /** The player reached the exit of a level. */
    levelClear?: (context: ModContext, levelIndex: number, score: number) => void
    /**
     * Declarative event subscriptions, keyed by event name. Equivalent to
     * calling `context.on` for each entry.
     */
    events?: Readonly<Record<string, ModEventHandler>>
}

/** What a mod module must expose (`default`, `mod` or `setup`). */
export interface ModDefinition {
    readonly id?: string
    readonly name?: string
    readonly version?: string
    readonly hooks?: ModHooks
}

/** Module shape accepted by the loader. */
export interface ModModule {
    readonly default?: ModDefinition | ModHooks
    readonly mod?: ModDefinition | ModHooks
    /** Fallback for script style mods that export a factory. */
    readonly setup?: (context: ModContext) => ModHooks | void
}

/** Result of one load attempt, kept for the debug overlay. */
export interface LoadedMod {
    readonly entry: ModManifestEntry
    readonly status: 'loaded' | 'failed' | 'skipped'
    readonly error?: string
    readonly hooks?: ModHooks
}

/** Internal record: one loaded mod plus its context and teardown hooks. */
export interface ModRecord extends LoadedMod {
    readonly context: ModContext
    /** Removes every listener and layer this mod registered. */
    readonly dispose: () => void
}

/** Pose of the peer avatar, re-exported for mod renderers. */
export type ModPlayerPose = PlayerPose
