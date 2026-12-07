/**
 * Flatten the compiled ES modules into one classic script.
 *
 * Browsers refuse to load `type="module"` over `file://`, so `index.html` uses
 * this bundle instead. Every module keeps its own function scope and is wired
 * through a tiny `__require` registry, so two files may declare the same
 * top-level name (for example `GameObject` in `app/core` and in `lib/game2d`)
 * without colliding.
 */
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const ENTRY = path.join(ROOT, 'output', 'src', 'main.js')
const TARGET = path.join(ROOT, 'output', 'game.js')

const IMPORT_WITH_FROM = /^import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"];?[ \t]*\r?$/gm
const IMPORT_BARE = /^import\s+['"]([^'"]+)['"];?[ \t]*\r?$/gm

const EXPORT_DECL = /^export\s+(?:async\s+)?(?:class|function|const|let|var|enum)\s+([A-Za-z_$][\w$]*)/gm
const EXPORT_LIST = /^export\s*\{([^}]*)\}\s*;?[ \t]*\r?$/gm
const EXPORT_STAR = /^export\s+\*\s+from\s+['"]([^'"]+)['"];?[ \t]*\r?$/gm
const EXPORT_DEFAULT = /^export\s+default\s+/gm

/** Stable module id: path relative to the repo root, forward slashes. */
const idFor = file => path.relative(ROOT, file).replaceAll('\\', '/')

/** Resolve a relative specifier against the importing file. */
const resolveId = (file, specifier) =>
    idFor(path.resolve(path.dirname(file), specifier))

/** Resolve one module and its dependencies, dependencies first. */
async function collect(file, seen, ordered) {
    const absolute = path.normalize(file)
    if (seen.has(absolute)) return
    seen.add(absolute)

    const source = await readFile(absolute, 'utf8')
    const dependencies = [
        ...source.matchAll(IMPORT_WITH_FROM),
        ...source.matchAll(IMPORT_BARE)
    ].map(match => path.resolve(path.dirname(absolute), match[2] ?? match[1]))

    for (const dependency of dependencies) {
        await collect(dependency, seen, ordered)
    }
    ordered.push({ file: absolute, source })
}

/** Turn one import clause into `const` bindings backed by `__require`. */
function rewriteImport(clause, id) {
    const target = JSON.stringify(id)
    const load = `__require(${target})`
    const text = clause.trim()
    if (text.startsWith('* as ')) {
        return `const ${text.slice(5).trim()} = ${load};`
    }

    const parts = []
    let rest = text
    if (!rest.startsWith('{')) {
        const comma = rest.indexOf(',')
        const name = (comma >= 0 ? rest.slice(0, comma) : rest).trim()
        parts.push(`const ${name} = ${load}.default;`)
        rest = comma >= 0 ? rest.slice(comma + 1).trim() : ''
    }
    if (rest.startsWith('{')) {
        const bindings = rest.slice(1, rest.lastIndexOf('}'))
            .split(',')
            .map(part => part.trim())
            .filter(Boolean)
            .map(part => {
                const [original, alias] = part.split(/\s+as\s+/)
                return alias ? `${original}: ${alias}` : original
            })
            .join(', ')
        if (bindings) parts.push(`const { ${bindings} } = ${load};`)
    }
    return parts.join(' ')
}

/**
 * Rewrite module syntax into a factory body: imports become `__require` calls,
 * exports become `__exports` assignments, and every other declaration stays
 * local to the factory.
 */
function transform(source, file) {
    const declared = [...source.matchAll(EXPORT_DECL)].map(match => match[1])
    const listed = []
    const body = source
        .replace(EXPORT_STAR, (_, specifier) => {
            const target = JSON.stringify(resolveId(file, specifier))
            return `{ const __star = __require(${target}); for (const __key of Object.keys(__star)) if (__key !== 'default') __exports[__key] = __star[__key]; }`
        })
        .replace(EXPORT_LIST, (_, names) => {
            for (const part of names.split(',')) {
                const item = part.trim()
                if (!item) continue
                const [original, alias] = item.split(/\s+as\s+/)
                listed.push(alias ? [alias, original] : [original, original])
            }
            return ''
        })
        .replace(EXPORT_DEFAULT, '__exports.default = ')
        .replace(/^export\s+(?=(?:async\s+)?(?:class|function|const|let|var|enum)\b)/gm, '')
        .replace(IMPORT_WITH_FROM, (_, clause, specifier) =>
            rewriteImport(clause, resolveId(file, specifier)))
        .replace(IMPORT_BARE, (_, specifier) =>
            `__require(${JSON.stringify(resolveId(file, specifier))});`)
        .trim()

    const exports = new Map()
    for (const name of declared) exports.set(name, name)
    for (const [exported, local] of listed) exports.set(exported, local)
    const assignments = [...exports]
        .map(([exported, local]) => `    __exports.${exported} = ${local};`)
        .join('\n')

    return assignments ? `${body}\n${assignments}` : body
}

const ordered = []
await collect(ENTRY, new Set(), ordered)

const modules = ordered
    .map(({ file, source }) => {
        const id = JSON.stringify(idFor(file))
        return `__define(${id}, (__exports, __require) => {\n${transform(source, file)}\n})`
    })
    .join('\n\n')

const bundle = `/* Generated by tools/bundle.mjs — do not edit. */
(() => {
'use strict'

const __factories = Object.create(null)
const __cache = Object.create(null)

function __define(id, factory) {
    __factories[id] = factory
}

function __require(id) {
    const cached = __cache[id]
    if (cached) return cached.exports
    const factory = __factories[id]
    if (!factory) throw new Error('bundle: unknown module ' + id)
    const module = __cache[id] = { exports: {} }
    factory(module.exports, __require)
    return module.exports
}

${modules}

__require(${JSON.stringify(idFor(ENTRY))})
})()
`
await writeFile(TARGET, bundle, 'utf8')

const size = (bundle.length / 1024).toFixed(1)
console.log(`bundled ${ordered.length} modules -> output/game.js (${size} kB)`)
