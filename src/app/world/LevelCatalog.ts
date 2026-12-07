import type { LevelData } from '../Types.js'

/**
 * The active level pack.
 *
 * Gameplay code never imports the shipped campaign directly; it asks this
 * catalog which level to load. The default pack is injected at construction and
 * a mod can swap the whole pack at runtime, so replacing a map never requires
 * touching `Game`, `Director` or the HUD. Per-level patches still layer on top
 * of whichever pack is active.
 */
export class LevelCatalog {
    private readonly defaults: readonly LevelData[]
    private readonly overrides: Map<number, LevelData>
    private pack: readonly LevelData[]

    public constructor(defaults: readonly LevelData[]) {
        this.defaults = defaults
        this.pack = defaults
        this.overrides = new Map<number, LevelData>()
    }

    /** Number of levels in the active pack. */
    public get count(): number {
        return this.pack.length
    }

    /** True when the active pack has been replaced by a mod. */
    public get replaced(): boolean {
        return this.pack !== this.defaults
    }

    /** Level data with patches applied; undefined outside the active pack. */
    public levelFor(index: number): LevelData {
        return this.overrides.get(index) ?? this.pack[index]
    }

    /** True when this is the last playable level of the active pack. */
    public isFinal(index: number): boolean {
        return index >= this.pack.length - 1
    }

    /** Name of the next level, or an empty string at the end of the pack. */
    public nextName(index: number): string {
        return this.pack[index + 1]?.name ?? ''
    }

    /** Install a whole level pack; a null or empty pack restores the default. */
    public install(pack: readonly LevelData[] | null): void {
        this.pack = pack && pack.length ? pack : this.defaults
    }

    /** Record merged level data for one index, replacing any previous patch. */
    public setOverride(index: number, level: LevelData): void {
        this.overrides.set(index, level)
    }

    /** Drop every merged override while keeping the active pack. */
    public clearOverrides(): void {
        this.overrides.clear()
    }
}
