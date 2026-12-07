/**
 * Copy the PeerJS browser bundle into `vendor/`.
 *
 * The game is a static page, so the runtime must never reach into
 * `node_modules`. PeerJS ships a self contained IIFE that installs
 * `window.Peer`; we keep our own copy next to the page and load it with a
 * classic script tag, which also works from `file://`.
 *
 * Run `npm run vendor` after upgrading the dependency.
 */
import { copyFile, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SOURCE = path.join(ROOT, 'node_modules', 'peerjs', 'dist', 'peerjs.min.js')
const TARGET = path.join(ROOT, 'vendor', 'peerjs.min.js')

await mkdir(path.dirname(TARGET), { recursive: true })
await copyFile(SOURCE, TARGET)

const info = await stat(TARGET)
console.log(`vendor/peerjs.min.js updated (${(info.size / 1024).toFixed(1)} kB)`)
