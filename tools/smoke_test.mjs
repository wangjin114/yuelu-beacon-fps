/**
 * Headless smoke test for the compiled ES modules.
 *
 * Provides just enough DOM to boot the game and run a few frames, then checks
 * that the title screen, a playing frame and a story frame all complete
 * without throwing.  No real browser is required.
 */
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const noop = () => {}
const gradient = { addColorStop: noop }

function context() {
    const target = {
        canvas: null,
        createLinearGradient: () => gradient,
        getImageData: () => ({ data: [] }),
        measureText: () => ({ width: 10 })
    }
    return new Proxy(target, {
        get(obj, key) {
            if (key in obj) return obj[key]
            return noop
        },
        set(obj, key, value) {
            obj[key] = value
            return true
        }
    })
}

function element(id = '') {
    const el = {
        id,
        width: 960,
        height: 540,
        hidden: false,
        textContent: '',
        value: '',
        files: [],
        currentTime: 0,
        currentSrc: '',
        naturalWidth: 100,
        naturalHeight: 100,
        complete: true,
        children: [],
        dataset: {},
        classList: { toggle: noop, add: noop, remove: noop, contains: () => false },
        style: { setProperty: noop, removeProperty: noop },
        parentElement: { classList: { toggle: noop }, setAttribute: noop },
        getContext: () => context(),
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 540 }),
        addEventListener: noop,
        removeEventListener: noop,
        append: noop,
        prepend: noop,
        replaceChildren: noop,
        innerHTML: '',
        appendChild: noop,
        remove: noop,
        select: noop,
        setAttribute: noop,
        removeAttribute: noop,
        focus: noop,
        blur: noop,
        play: () => Promise.resolve(),
        pause: noop,
        load: noop,
        click: noop
    }
    return el
}

const elements = new Map()
const documentStub = {
    hidden: false,
    readyState: 'complete',
    head: element('head'),
    body: element('body'),
    activeElement: element('active'),
    getElementById(id) {
        if (!elements.has(id)) elements.set(id, element(id))
        return elements.get(id)
    },
    createElement(tag) {
        return element(tag)
    },
    querySelector() {
        return null
    },
    addEventListener: noop
}

const frames = []
globalThis.document = documentStub
globalThis.window = {
    addEventListener: noop,
    AudioContext: undefined,
    webkitAudioContext: undefined
}
globalThis.matchMedia = () => ({ matches: false, addEventListener: noop })
globalThis.Image = class {
    constructor() {
        this.src = ''
        this.complete = true
        this.naturalWidth = 100
        this.naturalHeight = 100
    }
}
globalThis.getComputedStyle = () => ({ display: 'block' })
globalThis.URL.createObjectURL = () => 'blob:test'
globalThis.URL.revokeObjectURL = noop
globalThis.requestAnimationFrame = callback => frames.push(callback)

process.on('unhandledRejection', error => {
    console.error('unhandled rejection:', error)
    process.exitCode = 1
})

const entry = pathToFileURL(path.join(root, 'output/src/main.js')).href
await import(entry)
await new Promise(resolve => setTimeout(resolve, 0))

const app = globalThis.yuelu
if (!app) throw new Error('the module entry did not expose its app instance')
const game = app.game

if (!frames.length) throw new Error('the frame loop was not scheduled')

// Title frame.
frames.shift()(16)
// Gameplay frame, including collision and weapon paths.
game.mode = 'playing'
frames.shift()(32)
// Intro / story frame.
game.mode = 'intro'
game.filmState = 'none'
frames.shift()(48)

console.log('smoke test passed: modules boot, title / playing / intro frames render')
