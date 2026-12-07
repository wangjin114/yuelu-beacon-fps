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
    constructor(defaults) {
        this.defaults = defaults;
        this.pack = defaults;
        this.overrides = new Map();
    }
    /** Number of levels in the active pack. */
    get count() {
        return this.pack.length;
    }
    /** True when the active pack has been replaced by a mod. */
    get replaced() {
        return this.pack !== this.defaults;
    }
    /** Level data with patches applied; undefined outside the active pack. */
    levelFor(index) {
        return this.overrides.get(index) ?? this.pack[index];
    }
    /** True when this is the last playable level of the active pack. */
    isFinal(index) {
        return index >= this.pack.length - 1;
    }
    /** Name of the next level, or an empty string at the end of the pack. */
    nextName(index) {
        return this.pack[index + 1]?.name ?? '';
    }
    /** Install a whole level pack; a null or empty pack restores the default. */
    install(pack) {
        this.pack = pack && pack.length ? pack : this.defaults;
    }
    /** Record merged level data for one index, replacing any previous patch. */
    setOverride(index, level) {
        this.overrides.set(index, level);
    }
    /** Drop every merged override while keeping the active pack. */
    clearOverrides() {
        this.overrides.clear();
    }
}
