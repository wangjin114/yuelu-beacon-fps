/**
 * Tiny semantic version helper for mod dependencies.
 *
 * Mods are plain scripts, so the loader cannot rely on npm's `semver` package.
 * This file implements the small, common subset needed by the manifest:
 *
 * - `*` or an empty range accepts any version
 * - exact versions such as `1.2.3`
 * - comparators: `>`, `>=`, `<`, `<=`, `=`
 * - caret ranges such as `^1.2.3` (compatible within a major version)
 * - tilde ranges such as `~1.2.3` (compatible within a minor version)
 * - space separated comparators are combined with AND, `||` with OR
 *
 * Missing version segments are treated as zero, so `1.2` parses as `1.2.0`.
 */

export interface ParsedVersion {
    readonly major: number
    readonly minor: number
    readonly patch: number
}

const VERSION_PATTERN = /^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?\s*$/
const ANY_PATTERN = /^(\*|x|X|latest)$/

/** Parse a version string, or return null when it is not numeric. */
export function parseVersion(text: string | null | undefined): ParsedVersion | null {
    if (!text) return null
    const match = VERSION_PATTERN.exec(text)
    if (!match) return null
    return {
        major: Number(match[1]),
        minor: Number(match[2] ?? 0),
        patch: Number(match[3] ?? 0)
    }
}

/** Compare two parsed versions: negative, zero or positive. */
export function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
    return a.major - b.major || a.minor - b.minor || a.patch - b.patch
}

function atLeast(version: ParsedVersion, bound: ParsedVersion): boolean {
    return compareVersions(version, bound) >= 0
}

function below(version: ParsedVersion, bound: ParsedVersion): boolean {
    return compareVersions(version, bound) < 0
}

function majorOnly(text: string): boolean {
    return /^\s*v?\d+\s*$/.test(text)
}

/** Test one comparator token, such as `^1.2.3` or `>=2.0.0`. */
function matchesToken(version: ParsedVersion, token: string): boolean {
    const text = token.trim()
    if (!text || ANY_PATTERN.test(text)) return true

    const match = /^(>=|<=|>|<|=|\^|~)?\s*(.+)$/.exec(text)
    if (!match) return false
    const operator = match[1] ?? '='
    const raw = match[2].trim()
    if (ANY_PATTERN.test(raw)) return true

    const target = parseVersion(raw)
    if (!target) return false

    switch (operator) {
        case '>':
            return compareVersions(version, target) > 0
        case '>=':
            return atLeast(version, target)
        case '<':
            return below(version, target)
        case '<=':
            return compareVersions(version, target) <= 0
        case '^': {
            const upper: ParsedVersion = target.major > 0
                ? { major: target.major + 1, minor: 0, patch: 0 }
                : target.minor > 0
                    ? { major: 0, minor: target.minor + 1, patch: 0 }
                    : { major: 0, minor: 0, patch: target.patch + 1 }
            return atLeast(version, target) && below(version, upper)
        }
        case '~': {
            const upper: ParsedVersion = majorOnly(raw)
                ? { major: target.major + 1, minor: 0, patch: 0 }
                : { major: target.major, minor: target.minor + 1, patch: 0 }
            return atLeast(version, target) && below(version, upper)
        }
        default:
            return compareVersions(version, target) === 0
    }
}

/** True when `version` falls inside `range`; an empty range accepts anything. */
export function satisfies(version: string | null | undefined, range: string | null | undefined): boolean {
    const text = (range ?? '').trim()
    if (!text || ANY_PATTERN.test(text)) return true
    const parsed = parseVersion(version)
    if (!parsed) return false
    return text.split('||').some(group => {
        const normalized = group.replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1').trim()
        return normalized.split(/\s+/).filter(Boolean).every(token => matchesToken(parsed, token))
    })
}
