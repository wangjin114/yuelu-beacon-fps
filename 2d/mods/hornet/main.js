; (function () {
    'use strict'

    /*
     * 大黄蜂 · Hollow Knight Hornet boss mod.
     *
     * This file is a classic script with no import/export. Everything the
     * project already ships is taken from `context.lib`, bound once in `setup`
     * before the first class instance exists:
     *   - lib/game2d/math.ts         Vector2D / bound
     *   - lib/game2d/base.ts         GameObject / GameObjectState
     *   - lib/utils/Orderclock.ts    cooldowns and one-shot waits
     *   - lib/utils/StateMachine.ts  the boss action state machine
     *   - lib/utils/event.ts         EventLock / EventForwarder / EventServer
     *   - lib/utils/sound.ts         SoundContext for the mod mp3s
     *   - lib/utils/ObjectPool.ts    particle pooling
     *
     * Only what `context.lib` does not expose stays local: the app core model
     * (src/app/core/GameObject.ts + Entity.ts) and the shipped constants
     * (src/app/Constants.ts GROUND / H).
     *
     * exlib-specific things that do not fit this game are dropped:
     *   - Zero / ZeroAttack / controlZero (the project owns the player)
     *   - the 1357x725 / y-up stage (the project is y-down, GROUND = 443)
     *   - Rectangle2D (Entity position + size is the project collision box)
     *   - silk's stun/control payload (the project has no equivalent)
     *
     * Frame values are converted to delta-time units. The original ran at
     * 60 fps: durations become milliseconds and per-frame speeds become px/s.
     *
     * Multiplayer is host-authoritative: the host simulates the boss and its
     * projectiles and publishes snapshots on a custom channel; guests only
     * render the mirrored state. Player damage travels on the mod channel as
     * a targeted event, so it does not depend on the stock `sendDamage`
     * player-id / peer-id mapping.
     */

    const id = 'hollow-knight-hornet'
    const name = '大黄蜂'
    const version = '1.14.3'

    const FPS = 60
    const FRAME_MS = 1000 / FPS
    /*
     * exlib's stage was 1357x725 and its player was 40x110 -> 50x80. This game
     * is 960x540 with a 15x43 player, so every exlib spatial value (sprites,
     * hitboxes, throw offsets, particle spread) is shrunk by this factor to
     * keep Hornet ~1.4x the player instead of ~2.6x. Speeds and timers are
     * intentionally left alone: they were already delta-converted 1:1.
     */
    const MODEL_SCALE = 0.55
    const px = value => value * MODEL_SCALE
    const scaledSize = size => ({ width: px(size.width), height: px(size.height) })
    const scaledVector = vector => ({ x: px(vector.x), y: px(vector.y) })
    const NET_RATE = 1 / 15
    /*
     * Co-op targeting. The boss commits to one player for a few seconds
     * instead of re-rolling a random player every frame (exlib had only one
     * player). When the lock expires it prefers another nearby player, so
     * aggression rotates instead of permanently focusing a single guest.
     */
    const TARGET_LOCK = 4.5
    const TARGET_RANGE = 1600
    // exlib's cooldowns are 300/600/600 frames; scale them down so this game's
    // shorter arena still sees a steady stream of moves (sword 3s, barb/silk 6s).
    const ATTACK_INTERVAL = 0.6
    const CH_STATE = 'hornet/state'
    const CH_EVENT = 'hornet/event'
    const CH_DAMAGE = 'hornet/damage'

    // Combat data adapted from draft/exlib/config.json. Only the fields the
    // port still reads are kept; exlib's player block, canvas, silk control
    // payload, dash power and unused sound entries are gone.
    const CONFIG = {
        src: {
            sound: {
                barb_break: 1,
                enemy_barbs_thrown: 1,
                enemy_dash: 1,
                enemy_hurt: 3,
                enemy_jump: 3,
                enemy_run: 1,
                enemy_sho: 2,
                enemy_silk_thrown: 1,
                enemy_sword_thrown: 1,
                enemy_throw_silk: 2
            },
            enemy: {
                aim: 9,
                barb_break: 3,
                barb_loose: 5,
                dash_in_air: 2,
                dash_on_floor: 2,
                fall: 4,
                idle: 6,
                jump: 8,
                run: 8,
                silk: 9,
                squat: 10,
                sword: 3,
                throw_barb: 8,
                throw_silk: 17,
                throw_sword: 16,
                vfx_dash_in_air: 5,
                vfx_dash_on_floor: 6
            }
        },
        game: {
            enemy: {
                init: {
                    position: { x: 900 },
                    size: { width: 40, height: 110 },
                    hp: 100
                },
                dying: 40,
                sword: {
                    size: { width: 150, height: 10 },
                    speed: 20,
                    'throw-frame': 12,
                    'slow-duration': 15,
                    'slow-rate': 0.2
                },
                barb: {
                    size: { width: 35, height: 35 },
                    speed: 20,
                    'pre-idle-duration': 15,
                    'idle-duration': { c: 300, amp: 300 },
                    'aim-duration': 120,
                    amplitude: { period: 120, x: 3, y: 30 },
                    number: 3,
                    init: { 'height-c': 300, 'height-amp': 200 }
                },
                silk: {
                    size: { width: 250, height: 250 },
                    duration: 60
                },
                cooldown: { sword: 300, barb: 600, silk: 600 },
                'throw-offset': {
                    sword: { x: 30, y: 20 },
                    barb: { x: 10, y: 10 }
                },
                dash: { 'post-duration': 15 },
                speed: { run: 6, jump: 25, dash: 25 }
            },
            gravity: 0.8,
            'animation-delay': 6,
            'short-animation-delay': 3
        }
    }

    // Config access + frame -> delta conversion
    function $(path) {
        let found = true
        const value = path.split('.').reduce((object, key) => {
            if (object instanceof Object && key in object) return object[key]
            found = false
            return null
        }, CONFIG)
        if (!found) console.warn('[hornet] config not found:', path)
        return value
    }

    /** A duration written as 60 fps frames. */
    const framesToMs = frames => frames * FRAME_MS
    /** A speed written as pixels per 60 fps frame. */
    const speedPerSec = frames => frames * FPS
    /** An acceleration written as pixels per frame squared. */
    const accelPerSec2 = frames => frames * FPS * FPS

    const ENEMY = $('game.enemy')
    const TUNING = {
        gravity: accelPerSec2($('game.gravity')),
        animationDelay: framesToMs($('game.animation-delay')),
        shortAnimationDelay: framesToMs($('game.short-animation-delay')),
        init: {
            position: ENEMY.init.position,
            size: { width: px(ENEMY.init.size.width), height: px(ENEMY.init.size.height) },
            hp: ENEMY.init.hp
        },
        dying: ENEMY.dying,
        sword: {
            size: scaledSize(ENEMY.sword.size),
            speed: speedPerSec(ENEMY.sword.speed),
            throwFrame: ENEMY.sword['throw-frame'],
            slowDuration: framesToMs(ENEMY.sword['slow-duration']),
            slowRate: ENEMY.sword['slow-rate']
        },
        barb: {
            size: scaledSize(ENEMY.barb.size),
            speed: speedPerSec(ENEMY.barb.speed),
            preIdle: framesToMs(ENEMY.barb['pre-idle-duration']),
            idleC: framesToMs(ENEMY.barb['idle-duration'].c),
            idleAmp: framesToMs(ENEMY.barb['idle-duration'].amp),
            aim: framesToMs(ENEMY.barb['aim-duration']),
            amplitude: { period: ENEMY.barb.amplitude.period, x: px(ENEMY.barb.amplitude.x), y: px(ENEMY.barb.amplitude.y) },
            period: framesToMs(ENEMY.barb.amplitude.period),
            number: ENEMY.barb.number,
            initHeightC: px(ENEMY.barb.init['height-c']),
            initHeightAmp: px(ENEMY.barb.init['height-amp'])
        },
        silk: {
            size: scaledSize(ENEMY.silk.size),
            duration: framesToMs(ENEMY.silk.duration)
        },
        cooldown: {
            sword: framesToMs(ENEMY.cooldown.sword) * ATTACK_INTERVAL,
            barb: framesToMs(ENEMY.cooldown.barb) * ATTACK_INTERVAL,
            silk: framesToMs(ENEMY.cooldown.silk) * ATTACK_INTERVAL
        },
        throwOffset: {
            sword: scaledVector(ENEMY['throw-offset'].sword),
            barb: scaledVector(ENEMY['throw-offset'].barb)
        },
        dashPost: framesToMs(ENEMY.dash['post-duration']),
        speed: {
            run: speedPerSec(ENEMY.speed.run),
            jump: speedPerSec(ENEMY.speed.jump),
            dash: speedPerSec(ENEMY.speed.dash)
        }
    }

    // src/app/Constants.ts, the only shipped numbers that are not in the mod
    // library. Everything else comes from `context.lib`.
    const GROUND = 443
    const H = 540

    /*
     * The project already ships every one of these pieces; `context.lib` hands
     * them over at load time, so the old inlined ports are gone. `setup` binds
     * them before the first class instance or level hook runs, and every use is
     * inside a method or a factory called after that.
     */
    let bound
    let Vector2D
    let GameObjectState
    let GameObject
    let EventLock
    let EventForwarder
    let EventServer
    let StateMachineFactory
    let Orderclock
    let ObjectPool
    let SoundContext

    function bindLib(context) {
        const lib = context.lib
        bound = lib.game2d.math.bound
        Vector2D = lib.game2d.math.Vector2D
        GameObjectState = lib.game2d.base.GameObjectState
        GameObject = lib.game2d.base.GameObject
        EventLock = lib.utils.event.EventLock
        EventForwarder = lib.utils.event.EventForwarder
        EventServer = lib.utils.event.EventServer
        StateMachineFactory = lib.utils.StateMachine.StateMachineFactory
        Orderclock = lib.utils.Orderclock.Orderclock
        ObjectPool = lib.utils.ObjectPool.ObjectPool
        SoundContext = lib.utils.sound.SoundContext
    }

    // src/app/core/GameObject.ts + Entity.ts. Position is the project anchor:
    // x is the centre and y is the bottom (feet), matching Player and Enemy.
    // The app core is not part of `context.lib`, so this stays a local model.
    class Entity {
        constructor(x = 0, y = 0, width = 0, height = 0, hp = 1) {
            this.position = new Vector2D(x, y)
            this.size = new Vector2D(width, height)
            this.velocity = new Vector2D()
            this.hp = hp
            this.maxHp = hp
            this.hit = 0
        }

        get x() { return this.position.x }
        set x(value) { this.position.x = value }
        get y() { return this.position.y }
        set y(value) { this.position.y = value }
        get w() { return this.size.x }
        get h() { return this.size.y }

        hurt(amount) {
            if (this.hp <= 0) return false
            this.hp = Math.max(0, this.hp - amount)
            this.hit = 0.11
            return this.hp === 0
        }

        update(delta) {
            this.hit = Math.max(0, this.hit - delta)
        }
    }

    // Asset locations relative to this script and small utilities
    const scriptUrl = (document.currentScript && document.currentScript.src) || location.href
    const assetUrl = path => new URL(path, scriptUrl).href

    const Random = {
        wave() { return Math.random() * 2 - 1 },
        pint(max) { return Math.floor(Math.random() * max) + 1 },
        uniform(center, amp) { return center + this.wave() * amp },
        run(task, p) {
            if (Math.random() < p) {
                task()
                return true
            }
            return false
        }
    }

    /**
     * A delta-time sprite animation. The project ships a timer-based `Frames`
     * helper in lib/utils/frame.ts, but this mod is ticked by the game delta,
     * so the animation advances from the same delta as the simulation.
     */
    class Animation {
        constructor(frameCount, delay, loop = true) {
            this.frameCount = Math.max(1, frameCount | 0)
            this.delay = Math.max(1, delay || 1)
            this.loop = loop
            this.index = 0
            this.elapsed = 0
            this.onupdate = null
            this._paused = true
            this._promise = null
            this._resolve = null
        }

        get value() { return this.index + 1 }
        get paused() { return this._paused }

        play() {
            if (!this._paused) return this._promise ?? Promise.resolve()
            this._paused = false
            this.index = 0
            this.elapsed = 0
            this._promise = new Promise(resolve => { this._resolve = resolve })
            if (this.onupdate) this.onupdate(this.index, this.value)
            return this._promise
        }

        update(deltaMs) {
            if (this._paused) return
            this.elapsed += deltaMs
            let guard = 0
            while (this.elapsed >= this.delay && !this._paused && guard++ < 1000) {
                this.elapsed -= this.delay
                this.index++
                const last = this.index >= this.frameCount
                if (last) this.index = this.loop ? 0 : this.frameCount - 1
                if (this.onupdate) this.onupdate(this.index, this.value)
                if (last && !this.loop) {
                    this.finish()
                    break
                }
            }
        }

        finish() {
            if (this._paused) return
            this._paused = true
            const resolve = this._resolve
            this._resolve = null
            this._promise = null
            if (resolve) resolve()
        }

        pause() { this.finish() }
    }

    // Images are loaded from mods/hornet/assets/image/<item>/<n>.png.
    const atlasCache = new Map()
    let atlasWarmup

    class Atlas {
        constructor(item) {
            this.item = item
            this.count = $('src.enemy.' + item) || 0
            this.images = []
            this.ready = false
            const urls = Array.from({ length: this.count }, (_, index) =>
                assetUrl(`assets/image/${item}/${index + 1}.png`))
            this.loading = Promise.all(urls.map(url => loadImage(url).catch(() => null))).then(images => {
                this.images = images.filter(Boolean)
                this.ready = this.images.length > 0
            })
        }

        image(frame) {
            if (!this.images.length) return null
            return this.images[Math.max(0, Math.min(this.images.length - 1, frame - 1))]
        }
    }

    function loadImage(url) {
        return new Promise((resolve, reject) => {
            const image = new Image()
            image.decoding = 'async'
            image.onload = () => {
                if (typeof image.decode !== 'function') resolve(image)
                else image.decode().catch(() => undefined).then(() => resolve(image))
            }
            image.onerror = () => reject(new Error(url))
            image.src = url
        })
    }

    function getAtlas(item) {
        if (!atlasCache.has(item)) atlasCache.set(item, new Atlas(item))
        return atlasCache.get(item)
    }

    function preloadAtlases() {
        const items = Object.keys($('src.enemy'))
        return atlasWarmup ??= Promise.all(items.map(item => getAtlas(item).loading))
    }

    // Mod shell. It registers immediately; the project modules are imported
    // asynchronously so a failed import cannot stop the mod loader.
    const state = {
        context: null,
        api: null,
        ready: null,
        pendingLevel: null,
        error: null
    }

    const windRegion = Symbol('wind hall map')
    const gateMap = Symbol.for('yuelu.arithmetic-gates.map')
    const gateStep = Symbol.for('yuelu.arithmetic-gates.step')
    const fifthLink = Symbol.for('yuelu.wind-hall.fifth')
    const fifthModId = 'hnu-relay-maze'
    const unlockKey = 'yuelu.wind-hall.unlocked'
    const windTitle = '岳麓风洞'
    const groundY = 443
    // The floor faces are traced from the 1502 x 770 exploration reference.
    const windWidth = 1502 * 2
    const windX = x => x * 2
    const windY = y => groundY + (y - 714) * 2
    const windRoof = windY(62)
    const screenHeight = 540
    const colors = { west: '#549bff', east: '#ffa867', neutral: '#adc3cb' }
    const windFloors = Object.fromEntries([
        ['entry', 533, 1022, 714, 'neutral'],
        ['westFoot', 200, 539, 630, 'west'],
        ['westShelf', 171, 514, 538, 'west'],
        ['westSteps', 341, 595, 442, 'west'],
        ['westHigh', 265, 674, 365, 'west'],
        ['eastFoot', 1024, 1376, 620, 'east'],
        ['eastShelf', 1062, 1378, 526, 'east'],
        ['eastSteps', 994, 1265, 420, 'east'],
        ['eastHigh', 869, 1267, 347, 'east'],
        ['bridge', 465, 1056, 488, 'neutral'],
        ['hub', 596, 954, 285, 'neutral'],
        ['gate', 595, 924, 181, 'neutral']
    ].map(([name, left, right, top, route]) =>
        [name, { left, right, top, color: colors[route] }]))
    const onFloor = (name, x) => ({ x: windX(x), y: windY(windFloors[name].top) })
    const lever = onFloor('hub', 753)
    const door = onFloor('gate', 753)
    const relayObjective = { ...lever, name: '汇线台', task: '接通汇线台' }
    const doorObjective = { ...door, name: '听风台密门', task: '前往听风台密门' }
    const arenaWidth = 1840
    const arenaCenter = arenaWidth / 2
    const cabinet = { x: arenaWidth - 76, y: groundY }
    const windWireSize = 6
    const windWireInput = windWireSize * Math.floor((windWireSize - 1) / 2)
    const windWireOutput = windWireInput + windWireSize - 1
    const windMachines = [
        { ...onFloor('westHigh', 472), name: '回风校准器', color: '#83b9ff', kind: 'wire' },
        { ...onFloor('eastSteps', 1150), name: '测向译码台', color: '#ffb477', kind: 'frequency' },
        { ...onFloor('bridge', 764), name: '横梁配电盒', color: '#91dbc3', kind: 'lights' },
        { ...onFloor('westFoot', 308), name: '风闸顺序锁', color: '#eccd91', kind: 'order' }
    ]
    const allWindPuzzles = (1 << windMachines.length) - 1
    const pipeGlyphs = { 3: '└', 5: '│', 6: '┌', 9: '┘', 10: '─', 12: '┐' }
    const frequencyLabels = ['主频', '倍频', '带宽', '校验值']
    const frequencyRange = 8
    const lockLabels = ['水滴', '石片', '风叶', '铜栓', '灯芯']
    const rotatePipe = pipe => ((pipe << 1) & 15) | (pipe >> 3)

    function poweredWindCells(board) {
        const seen = new Set()
        const pending = board[windWireInput] & 8 ? [windWireInput] : []
        while (pending.length) {
            const cell = pending.pop()
            if (seen.has(cell)) continue
            seen.add(cell)
            const col = cell % windWireSize
            const neighbors = [
                [1, cell - windWireSize, 4, cell >= windWireSize],
                [2, cell + 1, 8, col < windWireSize - 1],
                [4, cell + windWireSize, 1, cell < board.length - windWireSize],
                [8, cell - 1, 2, col > 0]
            ]
            for (const [port, next, reverse, valid] of neighbors) {
                if (valid && (board[cell] & port) && (board[next] & reverse)) pending.push(next)
            }
        }
        return seen
    }

    const solvedWindBoard = board => poweredWindCells(board).has(windWireOutput) && Boolean(board[windWireOutput] & 2)

    function solvedWindPuzzle(machine, board) {
        if (!Array.isArray(board) || board.length !== machine.solution.length) return false
        if (machine.kind !== 'wire') return machine.solution.every((value, index) => board[index] === value)
        return machine.solution.every((piece, index) => Number.isInteger(board[index]) && Object.hasOwn(pipeGlyphs, board[index]) &&
            ((piece === 5 || piece === 10) === (board[index] === 5 || board[index] === 10))) && solvedWindBoard(board)
    }

    function toggleWindLights(board, index) {
        const row = Math.floor(index / 3)
        const col = index % 3
        for (let i = 0; i < 9; i++) {
            if (Math.abs(Math.floor(i / 3) - row) + Math.abs(i % 3 - col) <= 1) board[i] ^= 1
        }
    }

    function frequencyQuestion(solution, [base, pair, offset, check]) {
        const [a, b, c, d] = [base, pair, offset, check].map(index => frequencyLabels[index])
        const difference = index => {
            const value = solution[index] - solution[base]
            return value ? `比${a}${value > 0 ? '高' : '低'} ${Math.abs(value)}` : `等于${a}`
        }
        const initial = solution.map((value, index) => (value + [7, 5, 4, 3][index]) % frequencyRange)
        const total = solution.reduce((sum, value) => sum + value, 0)
        return {
            solution, initial,
            hint: `点击调节读数（0–7），调好后提交校验。\n${d}${difference(check)}，${c}${difference(offset)}。\n${b}与${c}之和为 ${solution[pair] + solution[offset]}，四路读数之和为 ${total}。`
        }
    }

    function orderQuestion(solution, index) {
        const [a, b, c, d, e] = solution.map(symbol => lockLabels[symbol])
        const clues = index % 2
            ? `${d}在${a}之后，中间隔两枚。\n${e}在${d}之后，${c}紧跟${b}。`
            : `${b}在${a}和${e}之间，${a}在前。\n${c}紧跟${b}，${d}与${e}相邻。\n${a}与${d}之间隔着两枚符号。`
        return { solution, initial: [], hint: `按推理出的顺序点亮五枚符号。\n${clues}` }
    }

    const windPuzzleBanks = {
        wire: [
            ['66AAC9', '53C93C', 'C53C53', '3C65A6', '95A5CA', '63A959'],
            ['6AC9AC', '595CA9', '993CA6', 'A56965', '6556A9', '653939'],
            ['9AC36C', '53C695', 'AC93C3', '956A96', '555A56', '9393C6'],
            ['5A566C', '96C355', 'AC6C53', '955396', 'C55693', 'C39393'],
            ['936C5A', '5693C6', 'A99656', 'C36A95', '9A3C69', '969393'],
            ['5AC653', '5396C6', 'AC6956', '539695', '5393C5', 'C6C639'],
            ['C69A9A', 'C36C56', 'C693C6', '39C355', '966A95', 'CA3AA9'],
            ['9656CA', '96C553', 'A93956', '9A9355', '569639', 'CAC6CA'],
            ['6AC6CA', '3C395A', 'A9C696', '935569', 'CA953C', '9AC3A9'],
            ['C36AAC', '969369', 'A99696', '939569', 'CA5393', 'C6C393']
        ].map(rows => {
            // Each hexadecimal digit encodes the four ports of one pipe.
            const solution = Array.from(rows.join(''), digit => parseInt(digit, 16))
            const initial = solution.map((pipe, index) => {
                const turns = (index * 3 + Math.floor(index / windWireSize)) % 4
                for (let turn = 0; turn < turns; turn++) pipe = rotatePipe(pipe)
                return pipe
            })
            if (solvedWindBoard(initial)) initial[windWireOutput] = rotatePipe(initial[windWireOutput])
            return { solution, initial, hint: '旋转线路格，将左侧输入接通到右侧输出。' }
        }),
        frequency: [
            [[3, 7, 5, 3], [0, 1, 2, 3]],
            [[2, 4, 6, 5], [1, 0, 2, 3]],
            [[6, 3, 2, 5], [3, 1, 0, 2]],
            [[2, 1, 4, 7], [2, 1, 3, 0]],
            [[5, 0, 4, 6], [0, 3, 1, 2]],
            [[1, 6, 3, 4], [1, 2, 0, 3]],
            [[4, 5, 1, 2], [3, 2, 1, 0]],
            [[7, 4, 6, 2], [2, 3, 0, 1]],
            [[3, 2, 0, 7], [1, 3, 2, 0]],
            [[0, 7, 4, 3], [3, 0, 2, 1]]
        ].map(([solution, roles]) => frequencyQuestion(solution, roles)),
        lights: [
            [0, 4, 8], [1, 2, 6], [1, 5, 8], [0, 2, 5, 7], [1, 3, 7, 8],
            [0, 1, 4, 6, 8], [0, 2, 3, 5, 7], [1, 2, 4, 6, 7], [2, 3, 4, 5, 6, 8], [0, 1, 3, 5, 6, 8]
        ].map(switches => {
            const solution = Array(9).fill(1)
            const initial = [...solution]
            for (const index of switches) toggleWindLights(initial, index)
            return { solution, initial, hint: '每次按下会切换这盏灯和上下左右的灯。点亮全部指示灯。' }
        }),
        order: [
            [3, 2, 0, 4, 1], [2, 0, 4, 1, 3], [1, 4, 2, 3, 0], [4, 1, 3, 0, 2], [0, 3, 4, 2, 1],
            [1, 3, 2, 0, 4], [2, 1, 0, 4, 3], [0, 4, 1, 3, 2], [4, 3, 2, 1, 0], [3, 0, 1, 2, 4]
        ].map(orderQuestion)
    }

    function dealWindPuzzles(random = Math.random) {
        return windMachines.map(({ kind }) => Math.floor(random() * windPuzzleBanks[kind].length))
    }

    class WindPuzzlePanel {
        constructor(chapter) {
            this.chapter = chapter
            const make = (tag, className, text = '') => {
                const node = document.createElement(tag)
                node.className = className
                node.textContent = text
                return node
            }
            this.hud = make('div', 'wind-puzzle-hud')
            this.hud.hidden = true
            this.prompt = make('button', 'wind-puzzle-interact')
            this.prompt.type = 'button'
            this.prompt.hidden = true
            this.prompt.onclick = () => chapter.requestWindPuzzle()
            this.hud.append(this.prompt)

            this.overlay = make('div', 'wind-puzzle-overlay')
            this.overlay.hidden = true
            const dialog = make('div', 'wind-puzzle-dialog')
            this.dialog = dialog
            dialog.setAttribute('role', 'dialog')
            dialog.setAttribute('aria-modal', 'true')
            dialog.setAttribute('aria-label', '风廊设备解谜')
            this.title = make('h2', 'wind-puzzle-title')
            this.description = make('p', 'wind-puzzle-description')
            this.description.setAttribute('aria-live', 'polite')
            this.grid = make('div', 'wind-puzzle-grid')
            const cellCount = windWireSize ** 2
            this.cells = Array.from({ length: cellCount }, (_, index) => {
                const cell = make('button', 'wind-puzzle-cell')
                cell.type = 'button'
                if (index === windWireInput) cell.setAttribute('data-port', 'input')
                if (index === windWireOutput) cell.setAttribute('data-port', 'output')
                cell.onclick = () => chapter.turnWindTile(index)
                return cell
            })
            this.grid.append(...this.cells)
            const actions = make('div', 'wind-puzzle-actions')
            this.submit = make('button', 'wind-puzzle-close', '提交校验')
            this.submit.type = 'button'
            this.submit.hidden = true
            this.submit.onclick = () => chapter.submitWindFrequency()
            this.dismiss = make('button', 'wind-puzzle-close', '返回探索')
            this.dismiss.type = 'button'
            this.dismiss.onclick = () => chapter.leaveWindPuzzle()
            actions.append(this.submit, this.dismiss)
            dialog.append(this.title, this.description, this.grid, actions)
            this.overlay.append(dialog)
            const host = chapter.game.view.canvas.parentElement
            host.append(this.hud, this.overlay)
            this.style = make('style', '')
            this.style.textContent = `
                .wind-puzzle-hud[hidden], .wind-puzzle-overlay[hidden], .wind-puzzle-interact[hidden],
                .wind-puzzle-grid[hidden], .wind-puzzle-cell[hidden], .wind-puzzle-close[hidden] { display:none!important }
                .wind-puzzle-hud {position:absolute;inset:0;z-index:5;pointer-events:none}
                .screen:has(.wind-puzzle-hud:not([hidden])) #progress {position:absolute;clip-path:inset(50%)}
                .wind-puzzle-interact,.wind-puzzle-close {pointer-events:auto;cursor:pointer;color:#eef8ec;background:#283e48;
                    border:1px solid #91dbc3;padding:6px 13px;border-radius:4px}
                .wind-puzzle-interact {position:absolute;bottom:9%;left:50%;transform:translateX(-50%);white-space:nowrap}
                .wind-puzzle-overlay {position:absolute;inset:0;z-index:18;display:grid;place-items:center;overflow:auto;
                    background:#07101b85;backdrop-filter:blur(7px)}
                .wind-puzzle-dialog {box-sizing:border-box;width:min(87%,350px);padding:clamp(8px,2vw,17px);display:grid;gap:6px;
                    justify-items:center;background:#142630;border:1px solid #719eab;border-radius:8px;color:#edf7f1;text-align:center;
                    box-shadow:0 12px 36px #060b12a0}
                .wind-puzzle-dialog[data-kind="wire"] {width:min(92%,440px);gap:9px}
                .wind-puzzle-actions {display:flex;gap:8px}
                .wind-puzzle-title,.wind-puzzle-description {margin:0;color:inherit}
                .wind-puzzle-title {font-size:clamp(13px,2.35vw,21px)}
                .wind-puzzle-description {font-size:clamp(10px,1.65vw,13px);white-space:pre-line}
                .wind-puzzle-grid {--cell:clamp(22px,6.5vw,49px);display:grid;grid-template-columns:repeat(3,var(--cell));gap:3px}
                .wind-puzzle-cell {position:relative;width:var(--cell);height:var(--cell);padding:0;min-height:0;background:#233a46;
                    border:1px solid #57717d;color:#99adb9;cursor:pointer;font:clamp(18px,4.8vw,34px)/1 monospace}
                .wind-puzzle-cell[data-on="true"] {background:#264842;color:#aeffce}
                .wind-puzzle-grid:is([data-kind="frequency"],[data-kind="order"]) {--cell:clamp(52px,12vw,85px)}
                .wind-puzzle-grid[data-kind="frequency"] {--cell:clamp(65px,14vw,105px);grid-template-columns:repeat(2,var(--cell))}
                .wind-puzzle-grid:is([data-kind="frequency"],[data-kind="order"]) .wind-puzzle-cell {height:38px;font:clamp(11px,2vw,15px) sans-serif}
                .wind-puzzle-grid[data-kind="wire"] {--cell:clamp(20px,min(9vw,8.8vh),56px);grid-template-columns:repeat(${windWireSize},var(--cell));gap:3px}
                .wind-puzzle-grid[data-kind="wire"] .wind-puzzle-cell {font-size:clamp(18px,min(6.5vw,7vh),40px)}
                .wind-puzzle-grid[data-kind="wire"] [data-port="input"]::before,
                .wind-puzzle-grid[data-kind="wire"] [data-port="output"]::after {position:absolute;top:50%;transform:translateY(-50%);
                    font:clamp(10px,2.75vw,14px) sans-serif;color:#ffd89e;white-space:nowrap}
                .wind-puzzle-grid[data-kind="wire"] [data-port="input"]::before {content:'输入';right:calc(100% + 5px)}
                .wind-puzzle-grid[data-kind="wire"] [data-port="output"]::after {content:'输出';left:calc(100% + 5px)}
                .wind-puzzle-close {font-size:12px;min-height:0;padding:4px 9px}
            `
            host.append(this.style)
        }

        refresh(near, visible) {
            this.hud.hidden = !visible
            this.prompt.hidden = !visible || near < 0 || Boolean(this.chapter.puzzleLock)
            if (!this.prompt.hidden && near !== this.near) this.prompt.textContent = `Q · ${windMachines[near].name}`
            this.near = near
        }

        show(lock, local) {
            this.overlay.hidden = !lock
            if (!lock) return
            const machine = this.chapter.windPuzzle(lock.index)
            this.dialog.setAttribute('data-kind', machine.kind)
            this.title.textContent = machine.name
            this.description.textContent = local ? machine.hint : '队友正在检修，探索已暂停'
            this.grid.hidden = this.dismiss.hidden = !local
            this.submit.hidden = !local || machine.kind !== 'frequency'
            if (local) this.cells[0].focus({ preventScroll: true })
        }

        paintBoard(machine, board) {
            this.grid.setAttribute('data-kind', machine.kind)
            const powered = machine.kind === 'wire' ? poweredWindCells(board) : null
            const count = machine.solution.length
            const columns = machine.kind === 'wire' ? windWireSize : 3
            for (const [index, cell] of this.cells.entries()) {
                cell.hidden = index >= count
                if (cell.hidden) continue
                const order = board.indexOf(index)
                const label = machine.kind === 'wire' ? pipeGlyphs[board[index]] : machine.kind === 'lights' ? (board[index] ? '●' : '○')
                    : machine.kind === 'frequency' ? `${frequencyLabels[index]} ${board[index]}` : `${lockLabels[index]}${order < 0 ? '' : ` ${order + 1}`}`
                const on = powered ? powered.has(index) : machine.kind === 'order' ? order >= 0 : machine.kind === 'lights' && board[index] === 1
                cell.textContent = label
                cell.setAttribute('aria-label', powered || machine.kind === 'lights' ?
                    `第 ${Math.floor(index / columns) + 1} 行第 ${index % columns + 1} 列，${label}` : label)
                cell.setAttribute('data-on', String(on))
            }
        }

        remove() {
            for (const element of [this.hud, this.overlay, this.style]) element.remove()
        }
    }
    const smallHornet = 'wind-small-hornet'
    const stinger = 'wind-stinger'
    const windNests = [['westShelf', 345], ['eastShelf', 1232], ['westHigh', 462], ['eastHigh', 1130], ['gate', 830]]
        .map(([floor, position], nestIndex) => {
            const { x, y: surface } = onFloor(floor, position)
            const y = surface + 40
            const eggs = [[-22, 10, 13], [0, 15, 15], [22, 8, 12]].map(([dx, neck, radius], flight) => ({
                id: 48000 + nestIndex * 3 + flight, x: x + dx, y, neck, radius, flight, nestIndex
            }))
            return { x, y, eggs }
        })
    const hornetFlights = [
        { reach: 93, lift: 6, rhythm: 2.15, vertical: 1, drop: 25, speed: 128, cooldown: 1.4 },
        { reach: 49, lift: 18, rhythm: 1.8, vertical: 2, drop: 26, speed: 105, cooldown: 1.55 },
        { reach: 68, lift: 23, rhythm: 2.55, vertical: 1, drop: 30, speed: 144, cooldown: 1.25 }
    ]
    const droneFlights = [
        { lift: 8, rhythm: 2.3, pace: .90 },
        { lift: 22, rhythm: 2.9, pace: 1.06 },
        { lift: 16, rhythm: 4.4, pace: 1.12 }
    ]
    const turnLandingHalfWidth = 25
    const windLoot = {
        ammo: { name: '弹药包', color: '#f4c67f', amount: 16 },
        shield: { name: '护盾补给', color: '#a6ebcb', amount: 1 },
        pulse: { name: '蓝脉护罩', color: '#81dcff', amount: 1 },
        liner: { name: '防弹衬片', color: '#d2ed90', amount: 2 },
        heavy: { name: '重芯弹匣', color: '#f5b78e', amount: 4 }
    }
    const windLootDistricts = [
        {
            quota: { ammo: 2, shield: 1, liner: 1 }, spots: [
                ['entry', 700, 829], ['westFoot', 330, 462], ['westShelf', 241, 337],
                ['eastFoot', 1114, 1250], ['eastShelf', 1128, 1198]
            ]
        },
        {
            quota: { ammo: 3, shield: 1, pulse: 1, heavy: 1 }, spots: [
                ['westSteps', 393, 485], ['westHigh', 356, 548], ['eastSteps', 1086, 1207],
                ['eastHigh', 1039, 1217], ['bridge', 627, 810], ['hub', 700, 847], ['gate', 803, 844]
            ]
        }
    ]

    function shuffleWindLoot(values, random) {
        const order = [...values]
        for (let i = order.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1))
                ;[order[i], order[j]] = [order[j], order[i]]
        }
        return order
    }

    function dealWindLoot(random = Math.random) {
        return windLootDistricts.flatMap(({ quota, spots }) => {
            const kinds = shuffleWindLoot(Object.entries(quota).flatMap(([kind, count]) => Array(count).fill(kind)), random)
            return shuffleWindLoot(spots, random).slice(0, kinds.length).map(([floor, ...positions], index) => {
                const point = onFloor(floor, positions[Math.floor(random() * positions.length)])
                return { id: floor, kind: kinds[index], x: point.x, y: point.y - 22 }
            })
        })
    }

    function buildWindStair(from, fromX, to, toX, bends, side) {
        const start = onFloor(from, fromX)
        const end = onFloor(to, toX)
        const points = [start, ...bends.map(([x, y]) => ({ x: windX(x), y: windY(y) })), end]
        const treads = []
        const turns = []
        const segments = []
        const landings = new Map()
        for (let i = 1; i < points.length - 1; i++) {
            const [before, point, after] = points.slice(i - 1, i + 2)
            const direction = Math.sign(after.x - point.x)
            if (before.y <= point.y || point.y <= after.y || Math.sign(point.x - before.x) === direction) continue
            const edge = { x: point.x + direction * turnLandingHalfWidth, y: point.y }
            const landing = {
                x: point.x - turnLandingHalfWidth, w: turnLandingHalfWidth * 2, y: point.y, h: 12,
                landing: true, edge, direction, lower: null, upper: null
            }
            landings.set(i, landing)
            treads.push(landing)
            turns.push({ ...point, direction })
        }
        for (let index = 1; index < points.length; index++) {
            const lowerLanding = landings.get(index - 1)
            const upperLanding = landings.get(index)
            const a = lowerLanding?.edge ?? points[index - 1]
            const b = upperLanding?.edge ?? points[index]
            const flight = { a, b, direction: Math.sign(b.x - a.x), entry: index === 1 }
            if (lowerLanding) lowerLanding.upper = flight
            if (upperLanding) upperLanding.lower = flight
            segments.push(flight)
            const count = Math.max(1, Math.ceil((a.y - b.y) / 10))
            for (let step = 0; step < count; step++) {
                const x1 = a.x + (b.x - a.x) * step / count
                const x2 = a.x + (b.x - a.x) * (step + 1) / count
                const y = a.y + (b.y - a.y) * (step + 1) / count
                treads.push({ x: Math.min(x1, x2), w: Math.abs(x2 - x1), y, h: 10, flight })
            }
        }
        const x = Math.min(...treads.map(tread => tread.x))
        const right = Math.max(...treads.map(tread => tread.x + tread.w))
        return {
            from, to, start, end, points, treads, turns, segments, color: colors[side],
            bounds: { x, y: end.y, w: right - x, h: start.y - end.y + 10 }
        }
    }

    const windRoutes = [
        ['entry', 676, 'westFoot', 510, [[548, 630]], 'west'],
        ['westFoot', 273, 'westShelf', 225, [[95, 580], [163, 538]], 'west'],
        ['westShelf', 306, 'westSteps', 369, [[125, 484], [331, 442]], 'west'],
        ['westSteps', 551, 'westHigh', 623, [[689, 411], [790, 389], [683, 365]], 'west'],
        ['westHigh', 432, 'hub', 652, [[587, 285]], 'west'],
        ['entry', 883, 'eastFoot', 1061, [[1015, 620]], 'east'],
        ['eastFoot', 1298, 'eastShelf', 1331, [[1400, 585], [1471, 553], [1388, 526]], 'east'],
        ['eastShelf', 1240, 'eastSteps', 1232, [[1421, 477], [1275, 420]], 'east'],
        ['eastSteps', 1155, 'eastHigh', 1205, [[1284, 395], [1360, 374], [1277, 347]], 'east'],
        ['eastHigh', 1083, 'hub', 904, [[963, 285]], 'east'],
        ['westShelf', 388, 'bridge', 520, [[456, 488]], 'neutral'],
        ['eastShelf', 1169, 'bridge', 1000, [[1065, 488]], 'neutral'],
        ['hub', 814, 'gate', 891, [[1045, 230], [934, 181]], 'neutral']
    ].map(spec => buildWindStair(...spec))
    const stairTreads = windRoutes.flatMap(route => route.treads)
    const gateStair = windRoutes.find(route => route.from === 'hub')

    function overlaps(a0, a1, b0, b1) {
        return a1 > b0 && a0 < b1
    }

    function slabContact(x, y, tx, ty, part) {
        let first = 0
        let last = 1
        for (const [start, delta, low, high] of [
            [x, tx - x, part.x, part.x + part.w], [y, ty - y, part.y, part.y + part.h]
        ]) {
            if (!delta) {
                if (start < low || start > high) return Infinity
                continue
            }
            const near = (low - start) / delta
            const far = (high - start) / delta
            first = Math.max(first, Math.min(near, far))
            last = Math.min(last, Math.max(near, far))
            if (first > last) return Infinity
        }
        return first
    }
    const windThreat = {
        rate: .9, speed: .9, droneRange: 330, walkerRange: 300, proneDelay: 1.2,
        walkerSpread: [0], droneSpread: [-.07, .07]
    }
    const approachGates = [
        ['entry', 704, '+'], ['westFoot', 352, '÷'], ['westShelf', 343, '×'],
        ['westSteps', 521, '×', 46, 30], ['westHigh', 355, '−'],
        ['eastFoot', 1194, '−'], ['eastShelf', 1270, '÷'], ['eastSteps', 1106, '−', 38, 20], ['eastHigh', 1235, '×'],
        ['bridge', 689, '+'], ['hub', 862, '+'], ['gate', 797, '−']
    ].map(([name, x, operator, rise = 50, radius]) => {
        const point = onFloor(name, x)
        return { x: point.x, y: point.y - rise, floorY: point.y, operator, radius }
    })
    const arenaPlatforms = [253, arenaCenter, arenaWidth - 253].map(x => [x - 130, 362, 260])
    const arenaGates = [
        [253, arenaPlatforms[0][1], '+'], [716, groundY, '×'], [arenaCenter, arenaPlatforms[1][1], '+'],
        [1114, groundY, '×'], [arenaWidth - 253, arenaPlatforms[2][1], '+']
    ].map(([x, floorY, operator]) => ({ x, y: floorY - 50, floorY, operator }))
    const arenaAmmoX = [130, arenaWidth - 130]
    const arenaAmmoInterval = 10
    const firstArenaAmmoId = -2
    const arenaAmmoSlot = id => Number.isSafeInteger(id) && id <= firstArenaAmmoId
        ? (firstArenaAmmoId - id) % arenaAmmoX.length : -1
    const maps = [
        {
            [gateMap]: approachGates,
            [windRegion]: 'approach', name: windTitle, end: windWidth, goal: windWidth + 50, barrier: windWidth, clearBonus: 0,
            sections: [
                { x: 0, spawn: windX(768), y: groundY, band: 0, ammo: 78, name: '旧站入口', hint: '沿左右楼梯进入旧风洞或测风回廊。' },
                { x: 0, spawn: windX(270), y: windY(538), band: 1, ammo: 52, name: '旧风洞检查点', hint: '从旧风洞向上，或经检修横梁换线。' },
                { x: 0, spawn: windX(1220), y: windY(526), band: 1, ammo: 52, name: '测风回廊检查点', hint: '沿测风回廊向上，或经检修横梁换线。' },
                { x: 0, spawn: lever.x, y: lever.y, band: 2, ammo: 70, name: '汇线台检查点', hint: '完成四台设备的检修，才能接通汇线台。' },
                { x: 0, spawn: door.x, y: door.y, band: 3, ammo: 70, name: '听风台密门检查点', hint: '从密门进入独立发射厅。' }
            ],
            gaps: [[0, windX(windFloors.entry.left)], [windX(windFloors.entry.right), windWidth]],
            boss: {}, threat: windThreat,
            platforms: Object.values(windFloors).map(({ left, right, top }) => [windX(left), windY(top), windX(right - left)]),
            encounter: [
                ['walker', 'entry', 916, 3], ['drone', 'entry', 651, 3],
                ['walker', 'westFoot', 385, 3], ['drone', 'westFoot', 459, 3],
                ['walker', 'westShelf', 422, 3], ['drone', 'westShelf', 355, 3],
                ['walker', 'westSteps', 420, 3], ['drone', 'westSteps', 491, 4],
                ['walker', 'westHigh', 535, 3], ['drone', 'westHigh', 432, 4],
                ['walker', 'eastFoot', 1168, 3], ['drone', 'eastFoot', 1275, 3],
                ['walker', 'eastShelf', 1300, 3], ['drone', 'eastShelf', 1178, 3],
                ['walker', 'eastSteps', 1085, 3], ['drone', 'eastSteps', 1167, 4],
                ['walker', 'eastHigh', 1178, 3], ['drone', 'eastHigh', 1090, 4],
                ['walker', 'bridge', 889, 3], ['drone', 'bridge', 739, 4],
                ['drone', 'hub', 849, 4], ['drone', 'gate', 677, 3]
            ].map(([type, floor, x, hp]) => {
                const point = onFloor(floor, x)
                return [type, point.x, point.y - (type === 'walker' ? 22 : 62), hp]
            }),
            supplies: []
        },
        {
            [gateMap]: arenaGates,
            [windRegion]: 'arena', name: '岳麓听风台 · 发射厅', end: arenaWidth, goal: arenaWidth - 55, barrier: arenaWidth, clearBonus: 1800,
            sections: [{ x: 0, spawn: arenaCenter, ammo: 100, name: '听风台 · 门前检查点', hint: '击退大黄蜂，关闭发射柜。' }],
            gaps: [], platforms: arenaPlatforms, encounter: [],
            supplies: [],
            boss: {}, threat: windThreat
        }
    ]
    const windStories = {
        approach: {
            title: windTitle, duration: 11.4, lines: [
                '湖大值班员：两岸都收到了停火广播。岳麓山这边，还有一条短波在反复发送。',
                '湖大值班员：测向结果指向听风台。它还在发旧演练坐标，搜救机可能把它当成调度指令。',
                '前锋：检修四台设备后，我到汇线台接通密门，再进发射厅关掉发射机。'
            ], beats: [0, 3.45, 7.12],
            withLog: '湖大值班员：你带回的值班记录对上了。停火广播已恢复，旧风洞还有一路短波。'
        },
        arena: {
            title: '听风台 · 发射厅', lines: [
                '湖大值班员：密门打开了。发射柜在大厅尽头。',
                '前锋：有个红衣守卫拦在前面。先想办法过她这关。'
            ]
        },
        exit: {
            title: '风廊静默', lines: [
                '湖大值班员：拉下停机柄，切断测试坐标。',
                '前锋：发射柜已停。搜救机可以按原路线飞了。'
            ]
        }
    }
    const skipWarning = `将进入隐藏关「${windTitle}」。这条路线会跳过第五关的线索和剧情，可能影响剧情体验。确定进入吗？`

    class WindHallChapter {
        constructor(context) {
            this.context = context
            this.game = context.game.game
            this.app = globalThis.yuelu
            this.story = null
            this.routed = false
            this.shieldCharged = false
            this.loot = []
            this.lootTaken = new Map()
            this.lootRequests = new Map()
            this.savedLoot = null
            this.linerCharges = 0
            this.heavyRounds = 0
            this.pointer = null
            this.stairFlight = null
            this.stairLanding = null
            this.dropStairTo = null
            this.nests = []
            this.firingStinger = false
            this.packIndex = null
            this.detach = []
            this.puzzleMask = 0
            this.puzzleVariants = null
            this.puzzleLock = null
            this.puzzleBoard = null
            this.puzzleWaiting = false
            this.paintTime = 0
            this.arenaAmmoId = firstArenaAmmoId
            this.nextArenaAmmoAt = 0
            this.takenArenaAmmo = arenaAmmoX.map(() => 0)
            this.button = document.createElement('button')
            this.button.id = 'wind-hall-entry'
            this.button.type = 'button'
            this.button.className = 'secondary'
            this.button.textContent = '追查短波'
            this.button.hidden = true
            this.button.onclick = () => {
                if (!this.button.hidden) this.enter()
            }
            this.game.view.byId('primary').after(this.button)
            this.puzzlePanel = new WindPuzzlePanel(this)
            const key = event => { if (!this.windPuzzleKey(event)) this.quickKey(event) }
            document.addEventListener('keydown', key, true)
            this.detach.push(() => document.removeEventListener('keydown', key, true))
            const outsidePointer = event => {
                if (!this.puzzleLock || this.puzzlePanel.overlay.contains(event.target)) return
                event.preventDefault()
                event.stopPropagation()
            }
            for (const type of ['pointerdown', 'click']) {
                document.addEventListener(type, outsidePointer, true)
                this.detach.push(() => document.removeEventListener(type, outsidePointer, true))
            }
            this.install()
        }

        get region() { return this.game.level?.[windRegion] }
        get hasFifth() { return this.game.mods.isActive(fifthModId) }
        get guest() { return this.game.net.isClient }

        windPuzzleDone(index) { return Boolean(this.puzzleMask & (1 << index)) }
        get windPuzzlesReady() { return this.puzzleMask === allWindPuzzles }
        get windNextObjective() { return this.windPuzzlesReady ? (this.routed ? doorObjective : relayObjective) : null }

        windPuzzle(index) {
            const machine = windMachines[index]
            return { ...machine, ...windPuzzleBanks[machine.kind][this.puzzleVariants[index]] }
        }

        nearWindMachine(player = this.game.player) {
            if (this.region !== 'approach' || this.game.mode !== 'playing' || this.story || !this.puzzleVariants || player.dead) return -1
            return windMachines.findIndex((machine, index) => !this.windPuzzleDone(index) &&
                Math.abs(player.x - machine.x) <= 58 && Math.abs(player.y - machine.y) <= 42)
        }

        refreshWindPuzzles() {
            this.puzzlePanel.refresh(this.nearWindMachine(), this.region === 'approach' && this.game.mode === 'playing' && !this.story)
        }

        windPuzzleKey(event) {
            if (this.puzzleLock) {
                if (event.code === 'Tab') {
                    const { cells, submit, dismiss } = this.puzzlePanel
                    const controls = this.puzzleBoard ? [...cells, submit, dismiss].filter(control => !control.hidden) : []
                    if (controls.length) {
                        const current = controls.indexOf(document.activeElement)
                        controls[(current + (event.shiftKey ? controls.length - 1 : 1)) % controls.length].focus()
                    }
                    event.preventDefault()
                } else if (event.code === 'Escape') {
                    event.preventDefault()
                    if (!event.repeat) this.leaveWindPuzzle()
                } else if (event.code !== 'Enter' && event.code !== 'Space') event.preventDefault()
                event.stopPropagation()
                return true
            }
            if (event.code !== 'KeyQ' || event.repeat || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
                this.app.modScreen?.open || this.app.keyScreen?.open || this.app.netScreen?.open ||
                event.target?.closest?.('input, textarea, select, [contenteditable]') || this.nearWindMachine() < 0) return false
            event.preventDefault()
            event.stopPropagation()
            this.requestWindPuzzle()
            return true
        }

        requestWindPuzzle() {
            const index = this.nearWindMachine()
            const owner = this.game.net.id
            if (index < 0 || this.puzzleLock) return
            if (this.guest) this.context.net.send('hornet/wind-puzzle', { action: 'open', index, owner })
            else {
                this.setWindPuzzle({ index, owner })
                this.publish()
            }
        }

        setWindPuzzle(lock) {
            if (lock?.index === this.puzzleLock?.index && lock?.owner === this.puzzleLock?.owner) return
            this.puzzleLock = lock
            this.puzzleWaiting = false
            this.puzzleSync = 0
            this.game.input.clear()
            this.game.jump = false
            if (this.game.pendingShots) this.game.pendingShots.length = 0
            this.game.pendingBladeEnemy = this.game.pendingBladeOrb = -1
            if (!lock) document.activeElement?.blur()
            const local = Boolean(lock && lock.owner === this.game.net.id)
            const machine = local ? this.windPuzzle(lock.index) : null
            this.puzzleBoard = local ? [...machine.initial] : null
            this.puzzlePanel.show(lock, local)
            if (local) this.puzzlePanel.paintBoard(machine, this.puzzleBoard)
            this.refreshWindPuzzles()
        }

        turnWindTile(index) {
            const board = this.puzzleBoard
            if (!board || this.puzzleWaiting) return
            const machine = this.windPuzzle(this.puzzleLock.index)
            if (index < 0 || index >= machine.solution.length) return
            if (machine.kind === 'frequency') {
                board[index] = (board[index] + 1) % frequencyRange
                this.puzzlePanel.description.textContent = machine.hint
                this.puzzlePanel.paintBoard(machine, board)
                return
            }
            if (machine.kind === 'wire') board[index] = rotatePipe(board[index])
            else if (machine.kind === 'lights') toggleWindLights(board, index)
            else if (!board.includes(index)) board.push(index)
            if (solvedWindPuzzle(machine, board)) return this.leaveWindPuzzle(true)
            if (machine.kind === 'order') {
                if (board.length === machine.solution.length) {
                    board.length = 0
                    this.puzzlePanel.description.textContent = `顺序有误，已重置。\n${machine.hint}`
                } else this.puzzlePanel.description.textContent = machine.hint
            }
            this.puzzlePanel.paintBoard(machine, board)
        }

        submitWindFrequency() {
            if (!this.puzzleBoard || this.puzzleWaiting) return
            const machine = this.windPuzzle(this.puzzleLock.index)
            if (machine.kind !== 'frequency') return
            if (solvedWindPuzzle(machine, this.puzzleBoard)) return this.leaveWindPuzzle(true)
            this.puzzlePanel.description.textContent = `校验失败，请重新核对四路关系。\n${machine.hint}`
        }

        leaveWindPuzzle(solved = false) {
            if (!this.puzzleBoard || this.puzzleWaiting) return
            const { index, owner } = this.puzzleLock
            if (this.guest) {
                this.puzzleWaiting = true
                this.context.net.send('hornet/wind-puzzle', { action: solved ? 'solve' : 'close', owner, index, board: this.puzzleBoard })
                return
            }
            this.finishWindPuzzle(solved)
        }

        finishWindPuzzle(solved) {
            if (!this.puzzleLock) return
            const { index } = this.puzzleLock
            if (solved) this.puzzleMask |= 1 << index
            this.setWindPuzzle(null)
            if (solved) {
                this.game.director.notice(this.windPuzzlesReady ? '四台设备已检修 · 前往汇线台' : `${windMachines[index].name} · 检修完成`, 2.7)
                this.game.audio.tone(82, .25, .05, 'triangle')
            }
            this.publish()
        }

        receiveWindPuzzle(payload) {
            if (!this.game.net.isHost || this.region !== 'approach' || this.game.mode !== 'playing' || !payload ||
                !Number.isInteger(payload.index) || !windMachines[payload.index] || payload.owner === this.game.net.id) return
            const owner = this.game.combatants().find(player => player.id === payload.owner && !player.dead)
            if (!owner) return
            if (payload.action === 'open') {
                if (!this.puzzleLock && this.nearWindMachine(owner) === payload.index) {
                    this.setWindPuzzle({ index: payload.index, owner: payload.owner })
                    this.publish()
                }
                return
            }
            if (this.puzzleLock?.index !== payload.index || this.puzzleLock?.owner !== payload.owner) return
            if (payload.action === 'close') this.finishWindPuzzle(false)
            if (payload.action === 'solve' && solvedWindPuzzle(this.windPuzzle(payload.index), payload.board)) this.finishWindPuzzle(true)
        }

        readUnlock() {
            try { return globalThis.localStorage?.getItem(unlockKey) === 'yes' } catch { return false }
        }

        rememberUnlock() {
            this.unlocked = true
            try { globalThis.localStorage?.setItem(unlockKey, 'yes') } catch { /* Keep it for this session. */ }
        }

        showEntry(mode) {
            const result = (mode === 'won' || mode === 'cleared') &&
                (this.hasFifth
                    ? this.game.levelIndex === 4 && this.game[fifthLink]?.logRead
                    : this.game.levelIndex === 3)
            if (result && !this.guest) this.rememberUnlock()
            this.button.hidden = Boolean(this.guest || (!result && !(mode === 'title' && (this.unlocked || this.readUnlock()))))
        }

        quickKey(event) {
            if (this.game.mode !== 'title' || this.hasFifth || this.guest || this.region || !this.game.mods.isActive(id) ||
                (event.code !== 'Tab' && event.key !== 'Tab') || event.defaultPrevented || event.repeat ||
                event.shiftKey || event.ctrlKey || event.altKey || event.metaKey ||
                this.app.modScreen?.open || this.app.keyScreen?.open || this.app.netScreen?.open ||
                event.target?.closest?.('input, textarea, select, [contenteditable]')) return
            event.preventDefault()
            event.stopPropagation()
            this.enter(true)
        }

        basePack() {
            const pack = [...this.game.mods.catalog.pack]
            const fifth = this.game[fifthLink]
            if (this.hasFifth && fifth && pack.length === 4) pack.push(fifth.level)
            return pack
        }

        mount(pack = this.basePack()) {
            if (this.packIndex !== null) return true
            // Release the fifth chapter's pack before installing the combined
            // pack, so turning the two mods on in either order works.
            if (this.hasFifth) this.game[fifthLink]?.releasePack()
            this.context.replaceLevels([...pack, ...maps])
            if (this.game.mods.levelFor(pack.length)?.[windRegion] !== 'approach') {
                this.context.replaceLevels(null)
                this.game.director.notice('当前关卡包无法接入岳麓听风台。', 4)
                return false
            }
            this.packIndex = pack.length
            return true
        }

        enter(fromTab = false) {
            const game = this.game
            if (this.guest || this.region || (!this.hasFifth && !globalThis.confirm(skipWarning))) return
            const fresh = game.mode === 'title'
            if (!this.mount()) return
            game.mods.lock()
            game.audio.init()
            if (fresh) {
                game.audio.stopTransport(true)
                game.revivesRemaining = game.maxRevives
                game.runReview = []
            }
            this.routed = false
            this.shieldCharged = false
            this.loot = dealWindLoot()
            this.lootTaken.clear()
            this.lootRequests.clear()
            this.linerCharges = this.heavyRounds = 0
            this.puzzleMask = 0
            this.puzzleVariants = dealWindPuzzles()
            this.relayBlockedNear = false
            this.saveLootCheckpoint()
            this.load(this.packIndex, fresh)
            if (!fromTab) this.rememberUnlock()
        }

        load(index, fresh = false) {
            const game = this.game
            game.director.stopFilm()
            game.director.stopVoice()
            game.loadLevel(index, fresh ? undefined : { elapsed: game.elapsed, kills: game.kills, score: game.score })
            this.openStory(this.region)
        }

        openStory(kind) {
            const { game } = this
            const view = game.view
            if (kind === 'approach') void preloadAtlases()
            this.story = { kind, time: 0, captionIndex: -1 }
            game.epilogue = kind === 'exit'
            game.director.changeMode('intro')
            view.film.hidden = true
            view.byId('intro').classList.toggle('film-playing', false)
            view.byId('intro').classList.toggle('epilogue', kind === 'exit')
            view.byId('story-chapter').textContent = '隐藏关 · 岳麓风洞'
            view.byId('story-title').textContent = windStories[kind].title
            view.byId('film-location').hidden = true
            const skip = view.byId('skip')
            if (skip.firstChild) skip.firstChild.nodeValue = '跳过剧情 '
            this.caption()
            skip.focus({ preventScroll: true })
        }

        caption() {
            const { kind, time } = this.story
            const script = windStories[kind]
            const index = script.beats ? script.beats.findLastIndex(at => time >= at) : Number(time >= 2.8)
            if (index === this.story.captionIndex) return
            this.story.captionIndex = index
            const line = index === 0 && script.withLog && this.hasFifth ? script.withLog : script.lines[index]
            const [speaker, text] = line.split('：')
            const view = this.game.view
            view.byId('story-dialogue').hidden = false
            view.byId('story-speaker').textContent = speaker
            view.byId('opening-caption').textContent = text
        }

        nearby(player, point) {
            return !player.dead && Math.abs(player.x - point.x) < 32 && Math.abs(player.y - point.y) < 30
        }

        approachCheckpoint() {
            const { game } = this
            const current = game.sections[game.sectionIndex]
            const players = game.combatants()
            const index = game.sections.findIndex(pad =>
                pad.band > current.band && players.some(player => this.nearby(player, { x: pad.spawn, y: pad.y })))
            if (index < 0) return
            const pad = game.sections[index]
            game.sectionIndex = index
            game.checkpoint = game.captureCheckpoint(index, Math.max(pad.ammo, game.player.ammo))
            this.saveLootCheckpoint()
            game.player.ammo = game.checkpoint.ammo
            game.player.hp = 4
            game.events.emit('checkpoint', index, pad.name)
            game.director.notice(`检查点已保存 · ${pad.name}`, 2.6)
        }

        placeAtCheckpoint() {
            const { game } = this
            const pad = game.sections[game.sectionIndex]
            const p = game.player
            p.x = p.safeX = pad.spawn
            p.y = pad.y
            p.velocity.y = 0
            p.grounded = true
            p.jumpGrace = p.jumpBuffer = 0
            p.ride = null
            this.stairFlight = null
            this.stairLanding = null
            this.dropStairTo = null
            game.camera.snap(p.x, game.width / 2)
            this.trackCamera()
        }

        get cameraTop() {
            return Math.round(this.game.player.y - 22 - screenHeight / 2)
        }

        trackCamera() {
            const aim = this.game.input.aim
            if (this.pointer && aim.source === 'canvas') {
                aim.x = this.pointer.x + this.game.camera.x
                aim.y = this.pointer.y + this.cameraTop
            }
        }

        solids() {
            return this.game.platforms
        }

        firstBlock(x, y, tx, ty, solids = this.solids(), stairs = true) {
            let first = Infinity
            for (const part of solids) first = Math.min(first, slabContact(x, y, tx, ty, part))
            if (!stairs) return first
            for (const route of windRoutes) {
                if (slabContact(x, y, tx, ty, route.bounds) >= first) continue
                for (const step of route.treads) first = Math.min(first, slabContact(x, y, tx, ty, step))
            }
            return first
        }

        stairFooting(x, player, direction, half, height, solids) {
            const active = this.stairFlight
            const landing = this.stairLanding
            const atTurn = point => Math.abs(player.x - point.x) <= turnLandingHalfWidth + 5 && Math.abs(player.y - point.y) <= 12
            // A switchback only changes flight when the player walks off its own landing.
            const leaving = landing && direction === landing.direction
            const preferred = leaving ? (active === landing.upper ? landing.lower : landing.upper) : active
            let current = null
            let fallback = null
            let entry = null
            for (const tread of stairTreads) {
                if (x < tread.x || x > tread.x + tread.w || Math.abs(player.y - tread.y) > 12) continue
                if (preferred && tread.flight === preferred) current = tread
                if ((!active || active.a.y === active.b.y) && tread.flight?.entry && tread.flight.direction === direction &&
                    atTurn(tread.flight.a)) entry = tread
                if (!fallback || Math.abs(player.y - tread.y) < Math.abs(player.y - fallback.y)) fallback = tread
            }
            const step = entry ?? current ?? fallback
            if (!step || solids.some(part =>
                overlaps(x - half + .01, x + half - .01, part.x, part.x + part.w) &&
                overlaps(step.y - height + .01, step.y - .01, part.y, part.y + part.h))) return null
            return step
        }

        moveApproachPlayer(delta) {
            const { game } = this
            const p = game.player
            const input = game.input
            const stick = input.moveStick
            const down = input.held('prone') || Boolean(stick.downward)
            const direction = Number(input.held('right') || stick.direction === 1) - Number(input.held('left') || stick.direction === -1)
            p.hit = Math.max(0, p.hit - delta)
            const fromX = p.x
            const solids = this.solids()
            const standingOn = part => Math.abs(p.y - part.y) <= .02 && p.x >= part.x && p.x <= part.x + part.w
            if (down && p.grounded && stairTreads.some(standingOn) && !solids.some(standingOn)) {
                this.dropStairTo = p.y + 12
                p.grounded = false
                p.velocity.y = Math.max(p.velocity.y, 145)
                p.jumpGrace = p.jumpBuffer = 0
            }
            if (this.dropStairTo !== null && p.y >= this.dropStairTo) this.dropStairTo = null
            const passStairs = down || this.dropStairTo !== null
            p.prone = Boolean(down && p.grounded || solids.some(part =>
                overlaps(p.x - 12, p.x + 12, part.x, part.x + part.w) && overlaps(p.y - 42, p.y - 17, part.y, part.y + part.h)))
            p.proneTime = p.prone ? p.proneTime + delta : 0
            p.moveDirection = direction
            if (direction) p.facing = direction
            const half = p.prone ? 19 : 12
            const height = p.prone ? 16 : 42
            const speed = p.prone ? 112 : 254
            let intendedX = Math.max(22, Math.min(game.level.end - 22, fromX + direction * speed * delta))
            const landing = this.stairLanding
            if (landing && p.grounded && !passStairs && !game.jump && direction === -landing.direction) {
                // The outer guard rail gives the player room to stop and turn around.
                intendedX = Math.max(landing.x + 3, Math.min(landing.x + landing.w - 3, intendedX))
            }
            let x = intendedX
            const walking = p.grounded && direction && !game.jump && !passStairs
            let walkingStep = walking ? this.stairFooting(x, p, direction, half, height, solids) : null
            const stepY = walkingStep?.y ?? p.y
            for (const part of solids) {
                if (!overlaps(stepY - height + .01, stepY - .01, part.y, part.y + part.h)) continue
                if (direction > 0 && fromX + half <= part.x + .01 && x + half > part.x) x = Math.min(x, part.x - half)
                if (direction < 0 && fromX - half >= part.x + part.w - .01 && x - half < part.x + part.w) {
                    x = Math.max(x, part.x + part.w + half)
                }
            }
            if (walking && x !== intendedX) walkingStep = this.stairFooting(x, p, direction, half, height, solids)
            p.x = x
            if (walkingStep) p.y = walkingStep.y
            p.jumpGrace = p.grounded ? .085 : Math.max(0, p.jumpGrace - delta)
            p.jumpBuffer = game.jump ? .10 : Math.max(0, p.jumpBuffer - delta)
            if (!passStairs && !p.prone && p.jumpBuffer > 0 && p.jumpGrace > 0) {
                p.velocity.y = -525
                p.jumpBuffer = p.jumpGrace = 0
                game.events.emit('player:jump', p.x, p.y)
            }
            p.velocity.y = Math.min(650, p.velocity.y + 1280 * delta)
            const targetY = p.y + p.velocity.y * delta
            game.jump = false
            const descending = targetY >= p.y
            let y = targetY
            let support = null
            let treadSupport = null
            for (const part of solids) {
                if (!overlaps(p.x - half + .01, p.x + half - .01, part.x, part.x + part.w)) continue
                if (descending && p.y <= part.y + .015 && y >= part.y) {
                    y = part.y
                    support = part
                } else if (!descending && p.y - height >= part.y + part.h - .015 && y - height < part.y + part.h) {
                    y = Math.max(y, part.y + part.h + height)
                }
            }
            if (descending && !passStairs) {
                for (const step of stairTreads) {
                    if (p.x < step.x || p.x > step.x + step.w || p.y > step.y + .015 || y < step.y) continue
                    if (treadSupport && y === step.y && step !== walkingStep &&
                        (!step.flight || treadSupport === walkingStep || treadSupport.flight === this.stairFlight)) continue
                    y = step.y
                    support = step
                    treadSupport = step
                }
            }
            p.y = y
            p.grounded = Boolean(support)
            if (support && !treadSupport) this.dropStairTo = null
            p.ride = support?.moving ? support : null
            this.stairFlight = treadSupport ? treadSupport.flight ?? this.stairFlight : null
            this.stairLanding = treadSupport?.landing ? treadSupport : null
            if (p.grounded || y !== targetY) p.velocity.y = 0
            if (p.y > groundY + 130) {
                const fallX = p.x
                this.placeAtCheckpoint()
                game.director.notice('跌落 · 已返回检查点', 2.4)
                p.damage('跌落后护盾耗尽。', '跌落', fallX)
            }
        }

        prepareWindEnemy(enemy) {
            const fire = enemy.fireAt
            const chapter = this
            const floor = enemy.type === 'walker' && this.game.platforms.find(part =>
                Math.abs(part.y - enemy.originY - 22) < 2 && enemy.origin > part.x && enemy.origin < part.x + part.w)
            if (floor) {
                const patrol = enemy.updatePatrol
                const canStand = x => x >= floor.x + 16 && x <= floor.x + floor.w - 16
                enemy.updatePatrol = function (delta, support = canStand) {
                    return patrol.call(this, delta, support)
                }
            }
            if (enemy.type === 'drone') {
                const patrol = enemy.updatePatrol
                const style = droneFlights[enemy.id % droneFlights.length]
                enemy.updatePatrol = function (delta, support) {
                    const home = this.originY
                    const altitude = home + Math.sin(this.clock * style.rhythm + this.origin * .17) * style.lift
                    const y = Number.isFinite(chapter.firstBlock(this.x, this.y, this.x, altitude)) ? this.y : altitude
                    // The stock patrol owns shooting and banking. Offset its bob so it fires from the new altitude.
                    this.originY = y - Math.sin(this.clock * 3.9 + this.origin) * 23
                    try {
                        return patrol.call(this, delta * style.pace, support)
                    } finally {
                        this.originY = home
                    }
                }
            }
            enemy.fireAt = function (spread, target = null) {
                const aim = target ?? this.aimTarget()
                if (!Number.isFinite(chapter.firstBlock(this.x, this.y, aim.x, aim.y))) {
                    fire.call(this, spread, target)
                }
            }
            enemy.canAimLow = function (range) {
                return this.game.combatants().some(player => !player.dead && player.proneTime >= this.game.level.threat.proneDelay
                    && this.distanceToPoint(player.x, player.y - 8) < range
                    && !Number.isFinite(chapter.firstBlock(this.x, this.y, player.x, player.y - 8)))
            }
            enemy.markLowAim = function (time) {
                const player = this.game.combatants().find(player => !player.dead && player.proneTime >= this.game.level.threat.proneDelay
                    && !Number.isFinite(chapter.firstBlock(this.x, this.y, player.x, player.y - 8)))
                if (!player) return
                this.lowAim = { x: player.x, y: player.y - 8, time }
                this.game.audio.tone(57, .13, .048, 'triangle')
            }
            if (enemy.type === smallHornet) {
                enemy.hitbox = () => ({ halfWidth: 17, halfHeight: 11 })
                enemy.cooldown = .95
                enemy.phase = 'hatch'
                enemy.update = delta => this.updateSmallHornet(enemy, delta)
            }
        }

        updateWindEggs(delta, solids) {
            const game = this.game
            const players = game.combatants().filter(p => !p.dead)
            let changed = false
            for (const [index, { x, y, eggs }] of windNests.entries()) {
                const nest = this.nests[index]
                if (nest.phase === 'open') continue
                if (nest.phase === 'sealed') {
                    const near = players.some(p => Math.abs(p.x - x) < 133 && p.y - 23 > y + 22 && p.y - 23 < y + 170 &&
                        !Number.isFinite(this.firstBlock(x, y + 24, p.x, p.y - 23, solids)))
                    if (!near) continue
                    nest.phase = 'hatching'
                    nest.time = .55
                    changed = true
                    game.audio.tone(61 + index, .19, .045, 'triangle')
                    continue
                }
                nest.time -= delta
                if (nest.time > 0) continue
                nest.phase = 'open'
                changed = true
                for (const egg of eggs) {
                    if (game.checkpoint.defeated.has(egg.id)) continue
                    const enemy = game.spawnEnemy(smallHornet, egg.x, egg.y + egg.neck + 18, 3)
                    enemy.id = egg.id
                    enemy.flight = hornetFlights[egg.flight]
                    enemy.flightPhase = egg.nestIndex * .61 + egg.flight * 1.19
                    enemy.cooldown += egg.flight * .2
                    game.spawnBurst(egg.x, egg.y + egg.neck + 18, '#dfbf77', 8)
                }
            }
            if (changed) this.publish()
        }

        updateSmallHornet(enemy, delta) {
            if (enemy.netRemote) return
            const game = this.game
            enemy.hit = Math.max(0, enemy.hit - delta)
            enemy.recoil = Math.max(0, enemy.recoil - delta)
            enemy.clock += delta
            enemy.cooldown -= delta
            const flight = enemy.flight ?? hornetFlights[0]
            const cycle = enemy.clock * flight.rhythm + (enemy.flightPhase ?? 0)
            const dx = enemy.origin + Math.sin(cycle) * flight.reach - enemy.x
            const dy = enemy.originY + Math.min(flight.drop, enemy.clock * 86) + Math.sin(cycle * flight.vertical) * flight.lift - enemy.y
            const nextX = enemy.x + Math.max(-flight.speed * delta, Math.min(flight.speed * delta, dx))
            const nextY = enemy.y + Math.max(-110 * delta, Math.min(110 * delta, dy))
            if (!Number.isFinite(this.firstBlock(enemy.x, enemy.y, nextX, nextY))) {
                enemy.direction = Math.sign(nextX - enemy.x) || enemy.direction
                enemy.x = nextX
                enemy.y = nextY
            }
            if (enemy.clock < .35) return
            const target = game.combatants().filter(p => !p.dead && Math.hypot(p.x - enemy.x, p.y - 23 - enemy.y) < 330)
                .sort((a, b) => Math.abs(a.x - enemy.x) - Math.abs(b.x - enemy.x))
                .find(p => !Number.isFinite(this.firstBlock(enemy.x, enemy.y, p.x, p.y - 23)))
            enemy.phase = target && enemy.cooldown <= .26 ? 'aim' : 'idle'
            if (!target || enemy.cooldown > 0) return
            this.firingStinger = true
            try {
                enemy.fireAt([0], { x: target.x, y: target.y - 23 })
                enemy.cooldown = flight.cooldown
            } finally {
                this.firingStinger = false
            }
        }

        updateApproachEnemies(delta) {
            const { game } = this
            const step = game.slowTime > 0 ? delta * .6 : delta
            const p = game.player
            const solids = this.solids()
            game.threatTime += step
            if (!this.guest) this.updateWindEggs(step, solids)
            for (const enemy of game.enemies) {
                if (enemy.destroyed) continue
                enemy.update(step)
                if (!p.dead && Math.abs(enemy.x - p.x) < 30 && Math.abs(enemy.y - (p.y - 23)) < 29
                    && !Number.isFinite(this.firstBlock(enemy.x, enemy.y, p.x, p.y - 23, solids))) {
                    p.damage('', enemy.type === smallHornet ? '小黄蜂碰撞' : '训练机碰撞')
                }
                if (game.mode !== 'playing') break
            }
        }

        cancelWindBullets(delta, solids) {
            const game = this.game
            const cancelable = shot => shot.life > 0 && !shot.rocket && !shot.wave && shot.weapon !== 'pulse'
            if (!game.shots.some(shot => shot.hostile && cancelable(shot))) return
            const enemyBullets = []
            const bullets = []
            for (const shot of game.shots) {
                if (!cancelable(shot)) continue
                const step = shot.hostile && game.slowTime > 0 ? delta * .6 : delta
                const dx = shot.velocity.x * step
                const dy = shot.velocity.y * step
                const stop = this.firstBlock(shot.x, shot.y, shot.x + dx, shot.y + dy, solids, false)
                const life = step > 0 ? Math.min(1, shot.life / step) : 1
                const track = { shot, dx, dy, end: Math.min(stop, life) }
                if (shot.hostile) enemyBullets.push(track)
                else bullets.push(track)
            }
            const hits = []
            const contact = { x: -6, y: -6, w: 12, h: 12 }
            for (const dart of enemyBullets) {
                for (const bullet of bullets) {
                    const x = dart.shot.x - bullet.shot.x
                    const y = dart.shot.y - bullet.shot.y
                    const at = slabContact(x, y, x + dart.dx - bullet.dx, y + dart.dy - bullet.dy, contact)
                    if (Number.isFinite(at) && at < Math.min(dart.end, bullet.end)) hits.push({ dart, bullet, at })
                }
            }
            hits.sort((a, b) => a.at - b.at)
            for (const { dart, bullet, at } of hits) {
                if (dart.shot.life <= 0 || bullet.shot.life <= 0) continue
                dart.shot.life = bullet.shot.life = 0
                const x = (dart.shot.x + at * dart.dx + bullet.shot.x + at * bullet.dx) / 2
                const y = (dart.shot.y + at * dart.dy + bullet.shot.y + at * bullet.dy) / 2
                game.spawnBurst(x, y, '#d0ff9f', 7)
            }
        }

        updateApproachShots(delta) {
            const { game } = this
            const p = game.player
            const solids = this.solids()
            if (!game[gateStep]?.(delta, (shot, dx, dy) =>
                this.firstBlock(shot.x, shot.y, shot.x + dx, shot.y + dy, solids, false))) {
                this.cancelWindBullets(delta, solids)
            }
            for (const shot of game.shots) {
                if (shot.life <= 0) continue
                const x = shot.x
                const y = shot.y
                shot.update(shot.hostile && game.slowTime > 0 ? delta * .6 : delta)
                const block = this.firstBlock(x, y, shot.x, shot.y, solids, false)
                if (Number.isFinite(block)) {
                    shot.life = 0
                    const impactX = x + (shot.x - x) * block
                    const impactY = y + (shot.y - y) * block
                    if (shot.rocket && !game.mirroring) game.detonate(impactX, impactY)
                    else game.spawnBurst(impactX, impactY, '#b9aa92', 3)
                    if (game.mode !== 'playing') break
                    continue
                }
                const outside = shot.x < 0 || shot.x > game.level.end || shot.y < windRoof - 30 || shot.y > groundY
                if (outside || shot.life <= 0) {
                    shot.life = 0
                    if (shot.rocket && !game.mirroring) game.detonate(shot.x, shot.y)
                    continue
                }
                if (shot.hostile) {
                    const half = (p.prone ? 22 : 15) + (shot.wave ? 12 : 0)
                    if (!p.dead && Math.abs(shot.x - p.x) < half && shot.y > p.y - (p.prone ? 15 : 43) && shot.y < p.y) {
                        shot.life = 0
                        if (game.guardTime > 0 && !shot.wave) game.playCombatCue('shieldBlock')
                        else p.damage('', shot.weapon === stinger ? '小黄蜂毒刺' : '风廊敌弹')
                    }
                } else if (game.mirroring) {
                    continue
                } else if (shot.contacts) {
                    for (const enemy of game.enemies) {
                        game.hitEnemy(shot, enemy)
                        if (shot.life <= 0) break
                    }
                } else if (game.enemies.some(enemy => game.hitEnemy(shot, enemy))) {
                    shot.life = 0
                }
                if (game.mode !== 'playing') break
            }
            game.shots = game.shots.filter(shot => shot.life > 0)
        }

        saveLootCheckpoint() {
            this.savedLoot = {
                taken: new Map(this.lootTaken), pulse: this.shieldCharged,
                lining: this.linerCharges, rounds: this.heavyRounds
            }
        }

        restoreLootCheckpoint() {
            if (this.game.net.inSession || !this.savedLoot) return
            const saved = this.savedLoot
            this.lootTaken = new Map(saved.taken)
            this.shieldCharged = saved.pulse
            this.linerCharges = saved.lining
            this.heavyRounds = saved.rounds
        }

        lootWithinReach(player, item, margin = 0) {
            return !player.dead && Math.abs(player.x - item.x) <= 24 + margin &&
                Math.abs(player.y - 22 - item.y) <= 27 + margin
        }

        canTakeLoot(kind) {
            if (kind === 'shield') return this.game.player.hp < 4
            if (kind === 'pulse') return !this.shieldCharged
            if (kind === 'liner') return this.linerCharges === 0
            if (kind === 'heavy') return this.heavyRounds === 0
            return true
        }

        applyWindLoot(item) {
            const { game } = this
            const { name, color, amount } = windLoot[item.kind]
            let detail
            if (item.kind === 'ammo') {
                game.player.ammo += amount
                detail = `弹药 +${amount}`
            } else if (item.kind === 'shield') {
                game.player.hp = Math.min(4, game.player.hp + amount)
                game.events.emit('player:heal', game.player.hp)
                detail = '恢复一格护盾'
            } else if (item.kind === 'pulse') {
                this.shieldCharged = true
                detail = '抵挡下一次伤害'
            } else if (item.kind === 'liner') {
                this.linerCharges = amount
                detail = `抵挡接下来 ${amount} 发敌弹`
            } else {
                this.heavyRounds = amount
                detail = `接下来 ${amount} 发步枪弹伤害 +1`
            }
            game.director.notice(`${name} · ${detail}`, 3)
            game.events.emit('pickup:collect', item.kind, amount)
            game.spawnBurst(item.x, item.y, color, 12)
            game.audio.tone(81, .22, .055, 'triangle')
        }

        takeWindLoot(item, owner) {
            if (this.lootTaken.has(item.id)) return
            this.lootTaken.set(item.id, owner)
            if (owner === this.game.net.id) this.applyWindLoot(item)
            else this.game.spawnBurst(item.x, item.y, windLoot[item.kind].color, 12)
            this.publish()
        }

        collectWindLoot() {
            const { game } = this
            const item = this.loot.find(drop => !this.lootTaken.has(drop.id) && this.canTakeLoot(drop.kind) &&
                this.lootWithinReach(game.player, drop))
            if (!item) return
            if (!this.guest) {
                this.takeWindLoot(item, game.net.id)
                return
            }
            if (game.levelRunTime < (this.lootRequests.get(item.id) ?? 0)) return
            this.lootRequests.set(item.id, game.levelRunTime + .24)
            this.context.net.send('hornet/wind-loot', { item: item.id, playerId: game.net.id })
        }

        spawnArenaAmmo(slot, id) {
            this.game.spawnPickup('ammo', arenaAmmoX[slot], groundY - 22, 18).id = id
        }

        refillArenaAmmo() {
            for (const [slot, x] of arenaAmmoX.entries()) {
                if (this.game.supplies.some(pack => pack.kind === 'ammo' && pack.x === x)) continue
                this.spawnArenaAmmo(slot, this.arenaAmmoId - slot)
            }
            this.arenaAmmoId -= arenaAmmoX.length
        }

        stepObjectives(delta) {
            const game = this.game
            if (!this.region || this.story || game.mode !== 'playing') return false
            if (this.region === 'approach') this.collectWindLoot()
            if (this.guest) return false
            if (this.region === 'arena' && !game.bossDone && game.levelRunTime + 1e-8 >= this.nextArenaAmmoAt) {
                this.refillArenaAmmo()
                this.nextArenaAmmoAt = game.levelRunTime + arenaAmmoInterval
            }
            this.syncTimer = (this.syncTimer ?? 0) - delta
            if (this.syncTimer <= 0) {
                this.syncTimer = .2
                this.publish()
            }
            const near = point => game.combatants().some(player => this.nearby(player, point))
            if (this.region === 'approach') {
                this.approachCheckpoint()
                const atRelay = !this.routed && near(lever)
                if (atRelay) {
                    if (this.windPuzzlesReady) {
                        this.routed = true
                        game.director.notice('汇线台已切换 · 管线已亮起，沿楼梯前往密门', 4)
                        this.publish()
                    } else if (!this.relayBlockedNear) {
                        game.director.notice('汇线台未就绪 · 请先解开四台设备的谜题', 3)
                    }
                }
                this.relayBlockedNear = atRelay && !this.windPuzzlesReady
                if (this.routed && near(door)) {
                    this.load(this.packIndex + 1)
                    this.publish()
                    return true
                }
            } else if (game.bossDone && near(cabinet)) {
                game.clearAwards = { seconds: game.levelRunTime, rounds: game.player.ammo, time: 0, ammo: 0 }
                game.runReview[game.levelIndex].rounds = game.player.ammo
                game.awardScore(game.level.clearBonus)
                game.events.emit('level:clear', game.levelIndex, game.score)
                this.openStory('exit')
                this.publish()
                return true
            }
            return false
        }

        publish() {
            if (this.game.net.isHost && this.context.net.connected) {
                this.context.net.send('hornet/wind-hall', {
                    region: this.region, routed: this.routed, exit: this.story?.kind === 'exit',
                    nests: this.nests.map(nest => nest.phase), drops: this.loot, taken: [...this.lootTaken],
                    puzzleMask: this.puzzleMask, puzzleLock: this.puzzleLock, puzzleVariants: this.puzzleVariants
                })
            }
        }

        adopt(original, snapshot) {
            if (!this.guest || snapshot.level < 4) return original.call(this.game, snapshot)
            const pack = this.packIndex === null ? this.basePack() : null
            const index = this.packIndex ?? pack.length
            if (snapshot.level !== index && snapshot.level !== index + 1) return original.call(this.game, snapshot)
            if (this.packIndex === null && !this.mount(pack)) return
            if (this.story && this.game.levelIndex === snapshot.level) return
            const before = this.region
            const result = original.call(this.game, snapshot)
            if (this.region && this.region !== before) {
                if (this.region === 'approach') this.placeAtCheckpoint()
                else this.game.player.x = this.game.player.safeX = this.game.sections[0].spawn
                this.openStory(this.region)
            }
            return result
        }

        block(ctx, color, x, y, w, h) {
            ctx.fillStyle = color
            ctx.fillRect(x, y, w, h)
        }

        label(ctx, text, x, y, color = '#d9efe9', size = 15) {
            ctx.fillStyle = color
            ctx.textAlign = 'center'
            ctx.font = `500 ${size}px sans-serif`
            ctx.fillText(text, x, y)
        }

        drawBackdrop(ctx, camera = 0) {
            const width = this.game.width
            const arena = this.region === 'arena'
            this.block(ctx, '#1c2932', 0, 0, width, 540)
            this.block(ctx, '#263947', 0, 46, width, 391)
            const stride = arena ? 200 : 154
            const parallax = Math.round(camera * .78)
            for (let x = -(parallax % stride); x < width; x += stride) {
                this.block(ctx, '#334753', x + 14, 83, stride - 31, 186)
                this.block(ctx, '#26313b', x + 20, 89, stride - 43, 171)
                this.block(ctx, '#58666b', x + 11, 41, 5, 394)
                this.block(ctx, arena ? '#af7669' : '#749d91', x + 34, 94, 36, 4)
                for (let fin = x + 35; fin < x + stride - 20; fin += 17) {
                    this.block(ctx, '#3e5058', fin, 135, 5, 106)
                }
            }
            this.block(ctx, '#121c25', 0, 432, width, 8)
        }

        marker(ctx, point, caption, color, labelHeight = 46) {
            const { x, y } = point
            this.block(ctx, '#182631', x - 14, y - 36, 28, 36)
            this.block(ctx, color, x - 10, y - 31, 20, 4)
            this.block(ctx, '#485d65', x - 7, y - 23, 14, 14)
            if (caption) this.label(ctx, caption, x, y - labelHeight, color, 13)
        }

        drawWindCheckpoint(ctx, pad, index, showLabel = true) {
            const { spawn: x, y } = pad
            const saved = index === this.game.sectionIndex
            const color = saved ? '#9ee9d2' : '#598088'
            this.block(ctx, '#223f46', x - 19, y - 7, 38, 6)
            this.block(ctx, color, x - 16, y - 8, 32, 3)
            this.block(ctx, '#39596c', x - 27, y - 35, 5, 27)
            this.block(ctx, color, x - 28, y - 36, 7, 5)
            const p = this.game.player
            if (showLabel && Math.abs(p.x - x) < 158 && Math.abs(p.y - y) < 110) {
                this.label(ctx, saved ? '检查点已保存' : pad.name, x, y - 43, saved ? '#9ee9d2' : '#eaf4ea', 13)
            }
        }

        pickupCaption(ctx, caption, x, y, color) {
            ctx.font = '500 13px sans-serif'
            const width = Math.ceil(ctx.measureText(caption).width) + 12
            this.block(ctx, '#13242deb', x - width / 2, y - 14, width, 18)
            this.label(ctx, caption, x, y, color, 13)
        }

        drawSupply(ctx, item, y) {
            const { x } = item
            this.block(ctx, '#253c42', x - 11, y - 10, 22, 20)
            if (item.kind === 'ammo') {
                this.block(ctx, '#f4c67f', x - 9, y - 8, 18, 3)
                for (const offset of [-6, -1, 4]) this.block(ctx, '#f4c67f', x + offset, y - 3, 3, 11)
            } else {
                this.block(ctx, '#a6ebcb', x - 9, y - 8, 18, 3)
                this.block(ctx, '#a6ebcb', x - 2, y - 5, 4, 11)
                this.block(ctx, '#a6ebcb', x - 6, y - 1, 12, 4)
            }
        }

        supplyCaption(ctx, item, y) {
            if (item.kind === 'ammo') this.pickupCaption(ctx, `弹药包 · ${item.amount} 发`, item.x, y - 17, '#f4c67f')
            else this.pickupCaption(ctx, '护盾补给', item.x, y - 17, '#a6ebcb')
        }

        drawStoryHero(ctx, x, y, distance, moving) {
            const { time } = this.story
            ctx.save()
            ctx.translate(x, y)
            ctx.scale(2.25, 2.25)
            this.game.renderer.actors.drawPlayer(0, 0, time, true, {
                yaw: 1, targetFace: 1, prone: 0, gait: Number(moving), cycle: distance * .052,
                air: 0, falling: 0, landing: 0, shield: 0
            })
            ctx.restore()
        }

        drawOpeningExterior(ctx, width, time, progress, reduced) {
            const walk = progress(.2, 2.75)
            const distance = width * .28 * walk
            const sky = ctx.createLinearGradient(0, 0, 0, 412)
            sky.addColorStop(0, '#111d2c')
            sky.addColorStop(.76, '#364e54')
            sky.addColorStop(1, '#435759')
            this.block(ctx, sky, 0, 0, width, 540)
            const ridge = (color, vertices) => this.windShape(ctx, color, vertices.map(([x, y]) => [x * width, y]))
            ridge('#364751', [[0, 271], [.085, 233], [.18, 249], [.31, 203], [.41, 242], [.55, 201],
            [.69, 239], [.8, 190], [.91, 232], [1, 222], [1, 387], [0, 389]])
            ridge('#2b3b44', [[0, 300], [.11, 252], [.19, 267], [.29, 246], [.38, 305], [.49, 322],
            [.61, 306], [.71, 259], [.79, 266], [.91, 236], [1, 276], [1, 419], [0, 419]])
            this.block(ctx, '#465f61', width * .07, 315, width * .43, 22)
            for (const [offset, length, drop] of [[.082, .19, 8], [.12, .21, 14], [.21, .19, 17], [.32, .12, 5]]) {
                this.block(ctx, '#66837e', width * offset, 315 + drop, width * length, 2)
            }
            const station = width * .814 - distance * .37
            this.windShape(ctx, '#1b2b36', [[station - 115, 334], [station - 115, 250], [station - 78, 229],
            [station + 108, 229], [station + 129, 252], [station + 129, 334]])
            this.block(ctx, '#3c565c', station - 94, 251, 209, 6)
            this.block(ctx, '#212e38', station + 34, 264, 67, 70)
            this.block(ctx, '#9bab8c', station + 48, 271, 35, 6)
            this.block(ctx, '#655b4a', station - 84, 267, 49, 25)
            for (const offset of [-79, -65, -51]) this.block(ctx, '#d3ad75', station + offset, 271, 8, 17)
            this.block(ctx, '#283b46', station - 9, 150, 5, 82)
            this.block(ctx, '#5b7776', station - 37, 172, 62, 4)
            this.block(ctx, '#5b7776', station - 20, 187, 30, 3)
            this.block(ctx, '#e2a574', station - 13, 146, 12, 5)
            ctx.lineWidth = 2
            for (let i = 0; i < 3; i++) {
                const size = 16 + (reduced ? i * 19 : (time * 25 + i * 22) % 72)
                ctx.strokeStyle = i === 0 ? '#e7a775ab' : '#c98e657c'
                ctx.beginPath()
                ctx.arc(station - 7, 151, size, 3.36, 5.94)
                ctx.stroke()
            }
            ridge('#202e36', [[0, 365], [.13, 337], [.24, 346], [.36, 366], [.55, 368], [.64, 342],
            [.8, 334], [1, 346], [1, 540], [0, 540]])
            this.block(ctx, '#3b494a', 0, 377, width, 7)
            for (const [offset, y, h] of [[.03, 354, 45], [.085, 344, 60], [.56, 360, 36], [.94, 348, 63], [1.18, 355, 47]]) {
                const x = offset * width - distance * .78
                this.windShape(ctx, '#213338', [[x - h * .34, y], [x - h * .17, y - h * .31], [x - h * .25, y - h * .28],
                [x, y - h], [x + h * .24, y - h * .26], [x + h * .14, y - h * .29], [x + h * .32, y]])
                this.block(ctx, '#26363a', x - 2, y - 2, 5, 14)
            }
            this.label(ctx, '岳麓山 · 旧风洞', station - 34, 214, '#dde1bf', 16)
            this.drawStoryHero(ctx, width / 2, 376, distance, !reduced && walk > 0 && walk < 1)
        }

        drawOpeningReceiver(ctx, width, time, progress, reduced) {
            const walk = progress(3.45, 1.62)
            const x = width / 2
            const travel = width * .075
            const distance = travel * walk
            const w = Math.min(295, width * .34)
            const left = x + 60 + travel - distance
            const panel = left + w / 2
            this.block(ctx, '#162630', 0, 0, width, 540)
            this.block(ctx, '#2e424c', 0, 126, width, 246)
            this.block(ctx, '#25353d', width * .06, 142, width * .27, 121)
            this.block(ctx, '#546b6b', width * .075, 151, width * .23, 103)
            this.windShape(ctx, '#304852', [[width * .075, 254], [width * .075, 211], [width * .136, 186],
            [width * .22, 215], [width * .305, 183], [width * .305, 254]])
            this.block(ctx, '#30454c', 0, 376, width, 164)
            this.block(ctx, '#80918b', 0, 375, width, 3)
            this.block(ctx, '#52646a', left - 18, 140, w + 36, 217)
            this.block(ctx, '#21353e', left - 9, 150, w + 18, 196)
            this.block(ctx, '#111f2a', left + 10, 188, w - 20, 107)
            this.label(ctx, '短波接收机', panel, 174, '#dbe9dd', 17)
            const rows = [[211, '#a2ddc4', false], [259, '#efb281', true]]
            for (const [row, color, burst] of rows) {
                for (let x = left + 22; x < left + w - 17; x += 20) this.block(ctx, '#29454d', x, row - 18, 1, 29)
                this.block(ctx, '#29454d', left + 19, row, w - 38, 1)
                ctx.beginPath()
                for (let x = 0; x <= w - 40; x += 4) {
                    const phase = (x + (reduced ? 0 : time * 42)) % 91
                    const height = burst && phase > 19 && phase < 50 ? 13 : 3
                    const sample = row + Math.sin(x * (burst ? .36 : .16) + (reduced ? 0 : time * 7)) * height
                    if (x === 0) ctx.moveTo(left + 20, sample)
                    else ctx.lineTo(left + 20 + x, sample)
                }
                ctx.strokeStyle = color
                ctx.lineWidth = 2
                ctx.stroke()
                this.label(ctx, burst ? '演练坐标 · 重复发送' : '停火广播 · 正常', panel, row + 21, color, 12)
            }
            for (const offset of [-90, -58, 58, 90]) this.block(ctx, offset < 0 ? '#82b7a7' : '#c58c70', panel + offset - 4, 324, 10, 5)
            const reach = progress(5.1, .52)
            this.drawStoryHero(ctx, x, 376, distance, !reduced && walk > 0 && walk < 1)
            if (reach > 0) {
                const shoulder = [x + 18, 308]
                const hand = [shoulder[0] + (left + 9 - shoulder[0]) * reach, 308 + 5 * reach]
                this.game.renderer.actors.pixelSegment(shoulder, hand, 12, '#688a9a')
                this.block(ctx, '#e4b48b', hand[0] - 4, hand[1] - 3, 9, 8)
                this.block(ctx, '#eeb079', left + 2, 309, 12, 7)
            }
        }

        drawOpeningGate(ctx, width, progress, reduced) {
            const wait = progress(7.12, 1.02)
            const enter = progress(9.44, 1.68)
            const x = width / 2
            const approach = width * .14
            const distance = approach * wait + 218 * enter
            const center = x + 161 + approach - distance
            this.block(ctx, '#18262f', 0, 0, width, 540)
            this.windShape(ctx, '#2d4148', [[0, 124], [width * .21, 116], [width * .36, 156], [width * .79, 106],
            [width, 143], [width, 381], [0, 381]])
            this.block(ctx, '#23333d', 0, 155, width, 11)
            this.block(ctx, '#6a7673', 0, 156, width, 3)
            for (const x of [center - 240, center + 196]) {
                this.block(ctx, '#22333c', x, 165, 43, 187)
                this.block(ctx, '#556c70', x + 8, 177, 25, 51)
                for (let i = 0; i < 6; i++) this.block(ctx, '#314c53', x + 12, 181 + i * 7, 17, 3)
                this.block(ctx, '#7f8876', x + 9, 347, 26, 5)
            }
            this.windShape(ctx, '#657775', [[center - 138, 374], [center - 138, 205], [center - 108, 174],
            [center + 108, 174], [center + 138, 205], [center + 138, 374]])
            this.block(ctx, '#15232d', center - 108, 201, 216, 174)
            this.block(ctx, '#29434d', center - 101, 237, 202, 9)
            this.block(ctx, '#5b857d', center - 101, 238, 202, 2)
            const open = progress(8.45, 1.00)
            const gap = open * 104
            if (open < 1) {
                for (const side of [-1, 1]) {
                    const panelX = side < 0 ? center - 107 : center + gap
                    this.block(ctx, '#495b60', panelX, 210, 107 - gap, 164)
                    this.block(ctx, '#82938b', side < 0 ? center - gap - 5 : panelX, 210, 5, 164)
                }
            }
            this.block(ctx, '#23343b', 0, 376, width, 164)
            this.block(ctx, '#77918a', 0, 375, width, 4)
            this.block(ctx, open > .4 ? '#ace3be' : '#e4a383', center - 15, 187, 30, 5)
            const switchX = center - 132
            const reach = progress(8.13, .27) * (1 - progress(8.68, .28))
            this.block(ctx, '#243843', switchX - 11, 292, 23, 41)
            this.block(ctx, reach > .8 || open > 0 ? '#ace3be' : '#bf896c', switchX - 6, 302, 13, 7)
            this.label(ctx, '旧风洞 · 检修入口', center, 151, '#e3ddba', 16)
            this.drawStoryHero(ctx, x, 376, distance, !reduced && (wait > 0 && wait < 1 || enter > 0 && enter < 1))
            if (reach > 0) {
                const shoulder = [x + 15, 309]
                const hand = [shoulder[0] + (switchX - shoulder[0]) * reach, 309 - 5 * reach]
                this.game.renderer.actors.pixelSegment(shoulder, hand, 12, '#658390')
                this.block(ctx, '#dfb58a', hand[0] - 4, hand[1] - 3, 9, 7)
            }
        }

        drawWindOpening(ctx, width, time, progress, reduced) {
            const floor = time < 3.45 ? '#202e36' : time < 7.12 ? '#30454c' : '#23343b'
            this.block(ctx, floor, 0, 0, width, screenHeight)
            ctx.save()
            ctx.translate(0, screenHeight / 2 + 49 - 376)
            if (time < 3.45) this.drawOpeningExterior(ctx, width, time, progress, reduced)
            else if (time < 7.12) this.drawOpeningReceiver(ctx, width, time, progress, reduced)
            else this.drawOpeningGate(ctx, width, progress, reduced)
            ctx.restore()
            const cuts = [3.45, 7.12, 11.4]
            const nearest = Math.min(...cuts.map(at => Math.abs(at - time)))
            if (!reduced && nearest < .18) {
                this.block(ctx, '#0a141e' + Math.round((1 - nearest / .18) * 190).toString(16).padStart(2, '0'), 0, 0, width, 540)
            }
        }

        drawWindStory(ctx) {
            const { kind, time } = this.story
            const { game } = this
            const width = game.width
            const center = width / 2
            const reduced = game.view.reduceMotion.matches
            const progress = (start, duration) => reduced ? Number(time >= start + duration)
                : Math.max(0, Math.min(1, (time - start) / duration))
            ctx.save()
            if (kind === 'approach') {
                this.drawWindOpening(ctx, width, time, progress, reduced)
            } else if (kind === 'arena') {
                this.block(ctx, '#211d2a', 0, 0, width, 540)
                this.block(ctx, '#38303e', center - 235, 102, 470, 321)
                this.block(ctx, '#1b2e3a', center - 205, 126, 410, 288)
                this.block(ctx, '#53676c', center - 205, 375, 410, 4)
                const open = progress(.8, 2.65)
                const slide = 151 * open
                this.block(ctx, '#786a68', center - 155 - slide, 139, 155, 252)
                this.block(ctx, '#786a68', center + slide, 139, 155, 252)
                this.block(ctx, '#cf8c68', center - slide - 10, 139, 9, 252)
                this.block(ctx, '#cf8c68', center + slide + 1, 139, 9, 252)
                this.block(ctx, '#392d33', 0, 376, width, 164)
                this.block(ctx, open >= 1 ? '#9ee9d2' : '#f69e79', center - 18, 107, 36, 6)
                const walk = progress(2.15, 2.85)
                const distance = width * .36 * walk
                this.drawStoryHero(ctx, width * .23 + distance, 376, distance, !reduced && walk > 0 && walk < 1)
            } else {
                const panel = center + width * .16
                const leverX = panel - 112
                const down = progress(1.9, .75)
                const live = down < 1
                const leverY = 287 + down * 29
                this.block(ctx, '#111c26', 0, 0, width, 540)
                this.block(ctx, '#263641', 0, 376, width, 164)
                this.block(ctx, '#4a5b60', panel - 191, 113, 382, 263)
                this.block(ctx, '#1b303b', panel - 174, 131, 348, 230)
                this.block(ctx, '#0c1a22', panel - 149, 154, 298, 114)
                ctx.beginPath()
                for (let x = 0; x < 266; x += 4) {
                    const offset = Math.sin(x * .19 + (reduced ? 0 : time * 13)) * 21 * (1 - down)
                    if (!x) ctx.moveTo(panel - 132, 205 + offset)
                    else ctx.lineTo(panel - 132 + x, 205 + offset)
                }
                ctx.lineWidth = 3
                ctx.strokeStyle = live ? '#efb377' : '#9ee9d2'
                ctx.stroke()
                this.label(ctx, live ? '测试坐标发送中' : '坐标发送已停止', panel, 246, live ? '#f7c896' : '#9ee9d2')
                this.block(ctx, '#41555f', leverX - 12, 281, 24, 55)
                this.block(ctx, '#e69c73', leverX - 18, leverY, 36, 11)
                this.label(ctx, '发射柜停机柄', leverX + 72, leverY + 10, '#d2e6db', 13)

                const walk = progress(.12, 1.42)
                const distance = width * .18 * walk
                const heroX = leverX - 76 - width * .18 + distance
                this.drawStoryHero(ctx, heroX, 376, distance, !reduced && walk > 0 && walk < 1)
                const reach = progress(1.54, .27) * (1 - progress(2.93, .34))
                if (reach > 0) {
                    const shoulder = [heroX + 14, 309]
                    const elbow = [shoulder[0] + 22 * reach, shoulder[1] + 13 * reach]
                    const hand = [shoulder[0] + (leverX - 11 - shoulder[0]) * reach, 309 + (leverY + 6 - 309) * reach]
                    const actors = game.renderer.actors
                    actors.pixelSegment(shoulder, elbow, 15, '#234253')
                    actors.pixelSegment(elbow, hand, 12, '#638d9c')
                    this.block(ctx, '#efbb92', hand[0] - 5, hand[1] - 4, 11, 8)
                }
            }
            ctx.restore()
        }

        windShape(ctx, color, points) {
            ctx.beginPath()
            ctx.moveTo(...points[0])
            for (const point of points.slice(1)) ctx.lineTo(...point)
            ctx.closePath()
            ctx.fillStyle = color
            ctx.fill()
        }

        drawWindStair(ctx, route) {
            const { segments, color, treads } = route
            for (const { a, b } of segments) {
                this.windShape(ctx, '#293b43', [[a.x, a.y + 9], [b.x, b.y + 9], [b.x, b.y + 22], [a.x, a.y + 22]])
            }
            for (const part of treads) {
                this.block(ctx, part.landing ? '#65787b' : '#5e7079', part.x, part.y, part.w + 1, part.h)
                this.block(ctx, part.landing ? '#b8c7bc' : '#a0b1ae', part.x, part.y, part.w + 1, 3)
            }
            ctx.beginPath()
            for (const { a, b } of segments) {
                ctx.moveTo(a.x, a.y - 31)
                ctx.lineTo(b.x, b.y - 31)
            }
            for (const part of treads) {
                if (!part.landing) continue
                ctx.moveTo(part.x, part.y - 31)
                ctx.lineTo(part.x + part.w, part.y - 31)
            }
            for (const [index, part] of treads.entries()) {
                if (index % 3 !== 0) continue
                const x = part.x + part.w / 2
                ctx.moveTo(x, part.y)
                ctx.lineTo(x, part.y - 29)
            }
            ctx.strokeStyle = color
            ctx.lineWidth = 3
            ctx.stroke()
            for (const { x, y, direction } of route.turns) {
                this.windShape(ctx, color, [[x + 11 * direction, y - 43], [x - 5 * direction, y - 53],
                [x - 5 * direction, y - 33]])
            }
        }

        drawGateConduit(ctx) {
            const color = this.routed ? '#a2ead4' : '#8d7463'
            const trace = () => {
                ctx.beginPath()
                ctx.moveTo(lever.x, lever.y - 18)
                ctx.lineTo(gateStair.start.x, gateStair.start.y - 18)
                for (const point of gateStair.points.slice(1)) ctx.lineTo(point.x, point.y - 18)
                ctx.lineTo(door.x, door.y - 18)
                ctx.stroke()
            }
            ctx.strokeStyle = '#293e44'
            ctx.lineWidth = 8
            trace()
            ctx.strokeStyle = color
            ctx.lineWidth = 3
            trace()
            for (const point of [gateStair.start, ...gateStair.turns, gateStair.end]) {
                this.block(ctx, '#41565b', point.x - 5, point.y - 23, 10, 10)
                this.block(ctx, color, point.x - 2, point.y - 20, 4, 4)
            }
        }

        drawWindCave(ctx) {
            const shape = (color, points) => this.windShape(ctx, color, points.map(([x, y]) => [windX(x), windY(y)]))
            shape('#1b2833', [[-310, 38], [42, 77], [30, 347], [65, 599], [-13, 814], [-310, 814]])
            shape('#1b2630', [[1466, 74], [1812, 39], [1812, 827], [1485, 823], [1457, 617], [1493, 307]])
            shape('#202d39', [[0, 60], [365, 60], [442, 192], [237, 263], [285, 427], [140, 552], [280, 770], [0, 800]])
            shape('#2a3944', [[0, 180], [160, 176], [238, 245], [175, 363], [202, 413], [67, 493], [0, 535]])
            shape('#25323d', [[1502, 72], [1150, 72], [1087, 191], [1284, 268], [1212, 383], [1347, 497], [1314, 658], [1142, 780], [1502, 800]])
            shape('#303a43', [[1502, 154], [1312, 185], [1240, 260], [1315, 328], [1393, 474], [1502, 504]])
            shape('#222e34', [[0, 647], [166, 617], [245, 669], [292, 754], [0, 790]])
            shape('#2d3239', [[1502, 621], [1368, 593], [1317, 686], [1190, 737], [1502, 793]])
            shape('#1b2630', [[51, 166], [191, 143], [286, 199], [234, 239], [162, 208], [83, 226]])
            shape('#364651', [[28, 259], [104, 237], [170, 261], [146, 302], [64, 328], [0, 311]])
            shape('#343e48', [[1493, 192], [1361, 162], [1280, 219], [1352, 226], [1408, 268], [1502, 274]])
            shape('#38414c', [[1502, 365], [1411, 323], [1378, 349], [1420, 433], [1502, 452]])
            shape('#293944', [[16, 526], [104, 476], [152, 537], [112, 578], [42, 586]])
            shape('#363b40', [[1464, 560], [1402, 551], [1382, 589], [1425, 632], [1502, 632]])
            ctx.strokeStyle = '#3e536069'
            ctx.lineWidth = 3
            for (const vein of [[41, 255, 164, 285, 125, 385], [63, 667, 127, 651, 196, 692],
            [1462, 216, 1333, 253, 1360, 328], [1462, 649, 1388, 636, 1341, 708]]) {
                ctx.beginPath()
                ctx.moveTo(windX(vein[0]), windY(vein[1]))
                ctx.lineTo(windX(vein[2]), windY(vein[3]))
                ctx.lineTo(windX(vein[4]), windY(vein[5]))
                ctx.stroke()
            }
        }

        drawVent(ctx, x, floor, radius, time, rotation) {
            const y = floor - radius - 18
            const circle = (fill, r) => {
                ctx.fillStyle = fill
                ctx.beginPath()
                ctx.arc(x, y, r, 0, Math.PI * 2)
                ctx.fill()
            }
            circle('#14212c', radius + 10)
            circle('#536a72', radius + 5)
            circle('#263841', radius)
            circle('#0e1c26', radius - 8)
            ctx.save()
            ctx.translate(x, y)
            for (let i = 0; i < 5; i++) {
                ctx.save()
                ctx.rotate(rotation + time * 2.3 + i * Math.PI * .4)
                this.windShape(ctx, '#51676e', [[6, -4], [radius - 10, -13], [radius - 8, -2], [radius - 17, 9], [5, 5]])
                ctx.restore()
            }
            ctx.restore()
            circle('#8da1a0', 9)
            circle('#344d55', 5)
            for (let i = 0; i < 8; i++) {
                const angle = i * Math.PI / 4
                this.block(ctx, '#a4ada3', x + Math.cos(angle) * (radius + 2) - 2, y + Math.sin(angle) * (radius + 2) - 2, 4, 4)
            }
        }

        drawOldTunnel(ctx, left, right, y, time, floorName) {
            const center = (left + right) / 2
            const width = right - left
            const high = floorName === 'westHigh' || floorName === 'westFoot'
            const top = y - (high ? 151 : 111)
            this.windShape(ctx, '#2a414b', [[left + 21, y], [left + 21, top + 36], [left + 74, top],
            [right - 65, top], [right - 20, top + 35], [right - 20, y]])
            this.block(ctx, '#182d38', left + 31, top + 31, width - 62, y - top - 31)
            const vents = floorName === 'westHigh' ? [[-126, 48], [38, 40]]
                : floorName === 'westFoot' ? [[-75, 55]] : floorName === 'westShelf' ? [[-114, 30]] : [[-137, 24]]
            for (const [offset, radius] of vents) this.drawVent(ctx, center + offset, y - 5, radius, time, offset / 100)
            for (let x = left + 48; x < right - 35; x += 67) {
                this.block(ctx, '#42636c', x, top + 7, 16, 5)
                this.block(ctx, '#718783', x + 2, top + 8, 7, 2)
            }
            this.block(ctx, '#476474', left + 26, y - 15, width - 52, 8)
            for (let x = left + 69; x < right - 27; x += 74) this.block(ctx, '#28434e', x, y - 17, 5, 13)
            if (floorName === 'westShelf') {
                for (const x of [center + 20, center + 78, center + 136]) {
                    this.block(ctx, '#6a7776', x, y - 83, 46, 61)
                    for (let row = 0; row < 6; row++) this.block(ctx, '#30474e', x + 4, y - 76 + row * 8, 38, 4)
                    this.block(ctx, '#a69b6f', x + 33, y - 79, 7, 5)
                }
            } else if (floorName === 'westSteps') {
                this.block(ctx, '#6b6960', center + 17, y - 61, 148, 13)
                this.block(ctx, '#6b6960', center + 154, y - 95, 11, 44)
                for (const x of [center + 52, center + 114]) {
                    ctx.beginPath()
                    ctx.arc(x, y - 65, 13, 0, Math.PI * 2)
                    ctx.strokeStyle = '#b48969'
                    ctx.lineWidth = 3
                    ctx.stroke()
                    this.block(ctx, '#b48969', x - 9, y - 67, 18, 4)
                }
                this.block(ctx, '#46636a', center - 81, y - 101, 47, 44)
                this.block(ctx, '#23343b', center - 76, y - 96, 37, 26)
                this.block(ctx, '#a2b483', center - 70, y - 81, 25, 4)
            } else if (floorName === 'westFoot') {
                const x = center + 43
                this.windShape(ctx, '#536168', [[x, y - 102], [x + 79, y - 94], [x + 139, y - 65],
                [x + 139, y - 34], [x, y - 34]])
                this.block(ctx, '#2a3e45', x + 12, y - 86, 48, 42)
                for (let blade = 0; blade < 7; blade++) this.block(ctx, '#79877e', x + 14, y - 82 + blade * 5, 44, 2)
                this.block(ctx, '#84aead', x + 74, y - 75, 61, 5)
            } else {
                const x = right - 181
                this.block(ctx, '#526974', x, y - 107, 109, 71)
                this.block(ctx, '#202f37', x + 9, y - 99, 91, 54)
                for (let blade = 0; blade < 5; blade++) this.block(ctx, '#52696b', x + 15, y - 94 + blade * 9, 79, 3)
                this.block(ctx, '#8ca98a', x + 79, y - 105, 15, 4)
            }
        }

        drawObservation(ctx, left, right, y, time, floorName) {
            const center = (left + right) / 2
            const tall = floorName === 'eastHigh'
            const height = tall ? 132 : 103
            this.block(ctx, '#323642', left + 20, y - height, right - left - 40, height)
            this.block(ctx, '#5c5960', left + 20, y - height, right - left - 40, 5)
            this.block(ctx, '#977b68', left + 26, y - 18, right - left - 52, 5)
            const consoleOffsets = floorName === 'eastFoot' ? [56] : floorName === 'eastShelf' ? [-156]
                : floorName === 'eastSteps' ? [-169, -20] : [10, 157]
            if (tall) {
                const x = center - 263
                this.block(ctx, '#5d6870', x, y - 113, 244, 89)
                this.block(ctx, '#203138', x + 7, y - 107, 230, 75)
                for (const divider of [62, 123, 184]) this.block(ctx, '#48595d', x + divider, y - 107, 5, 76)
                for (let line = 0; line < 3; line++) {
                    this.windShape(ctx, '#91b1ae55', [[x + 19 + line * 63, y - 40], [x + 72 + line * 63, y - 99],
                    [x + 82 + line * 63, y - 99], [x + 33 + line * 63, y - 40]])
                }
            } else if (floorName === 'eastFoot') {
                const x = center - 206
                this.block(ctx, '#685b53', x, y - 87, 167, 77)
                this.block(ctx, '#302c31', x + 8, y - 80, 151, 61)
                for (let slot = 0; slot < 7; slot++) this.block(ctx, '#887566', x + 15, y - 75 + slot * 7, 137, 3)
                this.block(ctx, '#bc9368', x + 12, y - 19, 139, 5)
            } else if (floorName === 'eastShelf') {
                this.block(ctx, '#625856', center + 6, y - 85, 145, 74)
                for (let drawer = 0; drawer < 4; drawer++) {
                    this.block(ctx, '#353b40', center + 13, y - 80 + drawer * 16, 131, 13)
                    this.block(ctx, '#a69177', center + 66, y - 76 + drawer * 16, 25, 2)
                }
            }
            for (const [index, offset] of consoleOffsets.entries()) {
                const x = center + offset
                this.block(ctx, '#5b5151', x, y - 83, 132, 72)
                this.block(ctx, '#171f29', x + 11, y - 75, 108, 37)
                for (let line = 0; line < 4; line++) {
                    this.block(ctx, '#34434a', x + 13, y - 70 + line * 8, 104, 1)
                }
                ctx.beginPath()
                for (let point = 0; point <= 100; point += 4) {
                    const h = y - 56 + Math.sin(point * .16 + time * 5 + index * 1.1) * (4 + index * 5)
                    if (point === 0) ctx.moveTo(x + 14, h)
                    else ctx.lineTo(x + 14 + point, h)
                }
                ctx.lineWidth = 2
                ctx.strokeStyle = index ? '#92d6c4' : '#edba84'
                ctx.stroke()
                for (let light = 0; light < 6; light++) {
                    const color = (light + Math.floor(time * 2) + index) % 4 === 0 ? '#f1c57e' : '#806b62'
                    this.block(ctx, color, x + 17 + light * 16, y - 26, 8, 5)
                }
            }
            for (const x of [left + 38, right - 47]) {
                this.block(ctx, '#7b6a60', x, y - height, 9, height)
                this.block(ctx, '#d0a977', x + 2, y - height + 14, 5, 22)
            }
            for (const x of [center - 30, center + 22]) {
                this.block(ctx, '#526974', x, y - height + 10, 9, height - 18)
                this.block(ctx, '#8aabb0', x - 8, y - height + 18, 25, 4)
                this.block(ctx, '#8aabb0', x - 5, y - height + 32, 20, 3)
            }
            const rig = right - 115
            if (floorName === 'eastShelf') {
                for (let slot = 0; slot < 3; slot++) {
                    this.block(ctx, '#947f6b', rig - slot * 23, y - 50, 15, 30)
                    this.block(ctx, '#d0ac83', rig + 2 - slot * 23, y - 44, 11, 5)
                }
                this.block(ctx, '#484a4b', rig - 56, y - 21, 79, 6)
            } else if (floorName === 'eastSteps' || tall) {
                this.block(ctx, '#687f87', rig - 3, y - 109, 6, 89)
                ctx.save()
                ctx.translate(rig, y - 102)
                ctx.rotate(time * (tall ? 3.3 : 2.5))
                for (let blade = 0; blade < 3; blade++) {
                    this.block(ctx, '#718f97', 0, -2, 25, 4)
                    this.block(ctx, '#bdab8e', 19, -7, 9, 13)
                    ctx.rotate(Math.PI * 2 / 3)
                }
                ctx.restore()
            }
        }

        drawWindInfrastructure(ctx, left, right, y, name) {
            const center = (left + right) / 2
            if (name === 'bridge') {
                ctx.strokeStyle = '#60798387'
                ctx.lineWidth = 6
                for (let x = left + 64; x < right - 80; x += 135) {
                    ctx.beginPath()
                    ctx.moveTo(x - 18, y + 4)
                    ctx.lineTo(x - 18, y - 57)
                    ctx.lineTo(x + 100, y - 57)
                    ctx.lineTo(x + 100, y + 4)
                    ctx.lineTo(x - 18, y - 57)
                    ctx.stroke()
                }
                for (let x = left + 37; x < right - 38; x += 91) {
                    this.block(ctx, '#ac905c', x, y - 10, 21, 7)
                    this.block(ctx, '#363237', x + 6, y - 10, 4, 7)
                }
            } else if (name === 'hub') {
                this.block(ctx, '#344b54', center - 178, y - 131, 356, 131)
                this.block(ctx, '#1b303a', center - 166, y - 120, 332, 84)
                for (const offset of [-110, -54, 2, 58, 114]) {
                    const x = center + offset
                    this.block(ctx, '#4f686d', x - 14, y - 107, 28, 56)
                    this.block(ctx, this.routed ? '#addec0' : '#de986d', x - 8, y - 99, 16, 7)
                    this.block(ctx, '#25373f', x - 4, y - 75, 8, 10)
                    ctx.strokeStyle = offset < 0 ? '#567b8e' : '#96715b'
                    ctx.lineWidth = 4
                    ctx.beginPath()
                    ctx.moveTo(x, y - 73)
                    ctx.lineTo(x, y - 43)
                    ctx.lineTo(center + offset * .32, y - 21)
                    ctx.stroke()
                }
            } else {
                const gate = name === 'gate'
                const middle = gate ? door.x : center
                const frame = gate ? '#6f6462' : '#52676b'
                const span = gate ? 137 : 176
                this.windShape(ctx, frame, [[middle - span, y], [middle - span, y - 107], [middle - span + 43, y - 155],
                [middle + span - 43, y - 155], [middle + span, y - 107], [middle + span, y]])
                this.block(ctx, '#1e2b35', middle - span + 24, y - 110, span * 2 - 48, 110)
                this.block(ctx, '#343f46', middle - span + 34, y - 103, span * 2 - 68, 100)
                this.block(ctx, '#1a2833', middle - 4, y - 105, 8, 105)
                this.block(ctx, gate && !this.routed ? '#df9476' : '#a9dcbc', middle - 24, y - 131, 48, 8)
                for (const side of [-1, 1]) {
                    const x = middle + side * (span + 47)
                    this.block(ctx, '#304651', x - 20, y - 82, 40, 82)
                    for (let row = 0; row < 5; row++) this.block(ctx, '#577078', x - 15, y - 73 + row * 11, 30, 3)
                }
                this.block(ctx, '#695e4c', middle - 74, y - 8, 148, 8)
                for (let x = middle - 66; x < middle + 66; x += 16) this.block(ctx, '#b19a68', x, y - 8, 7, 7)
            }
        }

        drawWindLocations(ctx, time, visible) {
            const motionTime = this.game.view.reduceMotion.matches ? 0 : time
            for (const [name, floor] of Object.entries(windFloors)) {
                const left = windX(floor.left)
                const right = windX(floor.right)
                const y = windY(floor.top)
                if (!visible(left, y - 75, right - left, 105)) continue
                if (name.startsWith('west')) this.drawOldTunnel(ctx, left, right, y, motionTime, name)
                else if (name.startsWith('east')) this.drawObservation(ctx, left, right, y, motionTime, name)
                else this.drawWindInfrastructure(ctx, left, right, y, name)
            }
        }

        drawWindNest(ctx, { x, y, eggs }, phase, time) {
            const hatching = phase === 'hatching'
            const open = phase === 'open'
            this.windShape(ctx, '#39362e', [[x - 43, y], [x - 32, y - 3], [x - 9, y], [x + 18, y - 4],
            [x + 43, y], [x + 35, y + 8], [x + 12, y + 12], [x - 14, y + 11], [x - 37, y + 7]])
            this.windShape(ctx, '#877255', [[x - 39, y + 1], [x - 17, y + 1], [x - 4, y + 5],
            [x + 14, y + 1], [x + 36, y + 2], [x + 27, y + 6], [x + 4, y + 9], [x - 27, y + 6]])
            for (const [index, egg] of eggs.entries()) {
                const sway = hatching && !this.game.view.reduceMotion.matches ? Math.sin(time * 29 + index * .65) * 2 : 0
                const center = egg.x + sway
                const crown = egg.y + egg.neck
                ctx.beginPath()
                ctx.moveTo(egg.x - 11, egg.y + 4)
                ctx.lineTo(center - 6, crown + 5)
                ctx.moveTo(egg.x + 8, egg.y + 2)
                ctx.lineTo(center + 6, crown + 4)
                ctx.moveTo(egg.x, egg.y + 4)
                ctx.lineTo(center + sway, crown + 6)
                ctx.strokeStyle = '#bba27b'
                ctx.lineWidth = 2
                ctx.stroke()
                if (open) {
                    this.windShape(ctx, '#a7895d', [[egg.x - 10, crown - 2], [egg.x + 10, crown - 2],
                    [egg.x + 12, crown + 11], [egg.x + 5, crown + 8], [egg.x + 1, crown + 13],
                    [egg.x - 4, crown + 6], [egg.x - 12, crown + 12]])
                    continue
                }
                const centerY = crown + egg.radius - 1
                ctx.beginPath()
                ctx.ellipse(center, centerY, egg.radius * .75, egg.radius, 0, 0, Math.PI * 2)
                const glaze = ctx.createLinearGradient(center - egg.radius, crown, center + egg.radius, centerY + egg.radius)
                glaze.addColorStop(0, hatching ? '#fae7a8' : '#d9c08b')
                glaze.addColorStop(.53, '#aa854f')
                glaze.addColorStop(1, '#554a3c')
                ctx.fillStyle = glaze
                ctx.fill()
                ctx.strokeStyle = hatching ? '#e3ad63' : '#7c674b'
                ctx.lineWidth = 2
                ctx.stroke()
                this.block(ctx, '#efda9c', center - 5, crown + 5, 3, 7)
                this.block(ctx, '#b79763', center + 5, centerY + 3, 3, 5)
                this.windShape(ctx, '#53463a', [[center - 1, centerY - 6], [center + 5, centerY - 1],
                [center + 2, centerY + 5], [center - 2, centerY + 3], [center + 1, centerY - 1]])
            }
        }

        drawWindLoot(ctx, item, y) {
            const { x, kind } = item
            const { name, color, amount } = windLoot[kind]
            if (kind === 'ammo' || kind === 'shield') {
                this.drawSupply(ctx, item, y)
                this.pickupCaption(ctx, kind === 'ammo' ? `弹药包 · ${amount} 发` : name, x, y - 17, color)
                return
            }
            this.block(ctx, '#24383f', x - 13, y - 11, 26, 22)
            if (kind === 'pulse') {
                ctx.beginPath()
                ctx.ellipse(x, y, 11, 12, 0, 0, Math.PI * 2)
                ctx.strokeStyle = color
                ctx.lineWidth = 2
                ctx.stroke()
                this.block(ctx, '#b4ebff', x - 3, y - 6, 6, 12)
            } else if (kind === 'liner') {
                this.windShape(ctx, color, [[x - 9, y - 7], [x - 4, y - 7], [x - 2, y - 4],
                [x + 2, y - 4], [x + 4, y - 7], [x + 9, y - 7], [x + 7, y + 7], [x - 7, y + 7]])
                this.block(ctx, '#607551', x - 4, y - 1, 8, 2)
            } else {
                this.block(ctx, color, x - 8, y - 8, 16, 16)
                for (const dx of [-5, 0, 5]) this.block(ctx, '#5b4542', x + dx - 1, y - 6, 3, 11)
                this.block(ctx, '#f8d1a4', x - 9, y - 10, 18, 3)
            }
            this.pickupCaption(ctx, name, x, y - 19, color)
        }

        drawSmallHornet(ctx, enemy, time) {
            const flutter = this.game.view.reduceMotion.matches ? 4 : 5 + Math.sin(time * 55 + enemy.id) * 4
            ctx.save()
            ctx.translate(enemy.x, enemy.y)
            const face = enemy.direction || 1
            ctx.scale(face, 1)
            for (const [offset, width] of [[-5, 23], [3, 17]]) {
                this.windShape(ctx, '#abdedea1', [[offset, -2], [offset - width, -7 - flutter],
                [offset - width / 2, -16 - flutter], [offset + 4, -7]])
            }
            this.windShape(ctx, enemy.hit > 0 ? '#f8e6ad' : '#c79545', [[-19, 0], [-9, -7], [6, -7], [12, -3],
            [13, 5], [6, 8], [-9, 7]])
            this.block(ctx, '#544333', -12, -4, 5, 10)
            this.block(ctx, '#544333', -3, -6, 4, 12)
            this.block(ctx, '#5d4a36', 9, -6, 9, 12)
            this.block(ctx, enemy.phase === 'aim' ? '#eeffad' : '#add294', 13, -4, 4, 3)
            this.block(ctx, '#406357', -21, -1, 5, 3)
            if (enemy.phase === 'aim') this.block(ctx, '#c8ed9e', 17, 0, 6, 2)
            ctx.restore()
        }

        drawWindMachines(ctx, visible) {
            for (const [index, machine] of windMachines.entries()) {
                const { x, y, color, name } = machine
                if (!visible(x - 26, y, 52)) continue
                const done = this.windPuzzleDone(index)
                this.block(ctx, '#293f49', x - 21, y - 41, 42, 37)
                this.block(ctx, '#132630', x - 15, y - 36, 30, 20)
                this.block(ctx, done ? '#9de8b2' : color, x - 10, y - 31, 20, 4)
                this.block(ctx, '#547887', x - 9, y - 25, 11, 5)
                this.block(ctx, '#0e1b24', x - 26, y - 6, 52, 6)
                this.label(ctx, name, x, y - 48, done ? '#b5e9c9' : color, 13)
            }
        }

        windTaskLabel(ctx, text, x, y, color, size = 15, align = 'center') {
            ctx.fillStyle = color
            ctx.font = `bold ${size}px "Microsoft YaHei", sans-serif`
            ctx.textAlign = align
            ctx.fillText(text, Math.round(x), Math.round(y))
        }

        drawWindPuzzleTasks(ctx) {
            const bar = { x: this.game.width - 24, y: 82, w: 11, h: 166 }
            const progress = Math.max(0, Math.min(1, (groundY - this.game.player.y) / (groundY - lever.y)))
            const filled = Math.round(bar.h * progress)
            this.block(ctx, '#222923', bar.x, bar.y, bar.w, bar.h)
            if (filled > 0) this.block(ctx, '#f5bf73', bar.x, bar.y + bar.h - filled, bar.w, filled)

            const width = 166
            const x = bar.x - width - 8
            const objective = this.windNextObjective
            const rows = objective ? [{ name: objective.task, done: false }]
                : windMachines.map((machine, index) => ({ name: machine.name, done: this.windPuzzleDone(index) }))
            const height = 31 + rows.length * 21
            const complete = windMachines.filter((_, index) => this.windPuzzleDone(index)).length
            ctx.save()
            ctx.globalAlpha = .25
            this.block(ctx, '#0d1a23', x, bar.y, width, height)
            this.block(ctx, '#708f99', x, bar.y, width, 1)
            ctx.restore()
            this.windTaskLabel(ctx, objective ? '当前任务' : `检修 ${complete}/${windMachines.length}`, x + 11, bar.y + 19, '#b6d0d7', 12, 'left')
            for (const [index, { name, done }] of rows.entries()) {
                const baseline = bar.y + 39 + index * 21
                const color = done ? '#9ee9d2' : '#fff1d5'
                this.windTaskLabel(ctx, done ? '✓' : '□', x + 16, baseline, color, 13)
                this.windTaskLabel(ctx, name, x + 28, baseline, color, 13, 'left')
            }
            return { x, bottom: Math.max(bar.y + height, bar.y + bar.h) }
        }

        drawWindPuzzleArrow(ctx, hud, target, caption, placed, left, topOffset) {
            const width = this.game.width
            const clamp = (n, low, high) => Math.max(low, Math.min(high, n))
            const targetX = target.x - left
            const targetY = target.y - topOffset
            const arrowY = targetY - 46
            const free = bounds => placed.every(item => !overlaps(bounds.left, bounds.right, item.left, item.right)
                || !overlaps(bounds.top, bounds.bottom, item.top, item.bottom))
            const nearbyBounds = { left: targetX - 14, right: targetX + 14, top: arrowY - 14, bottom: arrowY + 14 }
            const behindOverlay = targetX > hud.x - 14 && arrowY < hud.bottom + 13
            const aboveTarget = !behindOverlay && free(nearbyBounds) && targetX > 20 && targetX < width - 20
                && targetY >= 169 && targetY < screenHeight - 12
            let x = targetX
            let y = arrowY
            if (aboveTarget) {
                placed.push(nearbyBounds)
            } else {
                const top = 139
                const bottom = screenHeight - 42
                const centerX = width / 2
                const centerY = screenHeight / 2
                const dx = targetX - centerX
                const dy = targetY - centerY
                const horizontal = dx ? (centerX - 36) / Math.abs(dx) : Infinity
                const vertical = dy ? ((dy < 0 ? centerY - top : bottom - centerY) / Math.abs(dy)) : Infinity
                const reach = Math.min(horizontal, vertical, Math.max(width, screenHeight))
                const anchorX = centerX + dx * reach
                const anchorY = centerY + dy * reach
                const halfCaption = (caption.length * 11 + 13) / 2
                const captionMargin = halfCaption + 8
                // Spread neighboring directions along the edge and keep the task panel clear.
                const alongHorizontal = vertical <= horizontal
                let captionY
                for (const offset of [0, 48, -48, 96, -96, 144, -144, 192, -192]) {
                    y = clamp(anchorY + (alongHorizontal ? 0 : offset), top, bottom)
                    const right = (y < hud.bottom + 35 ? hud.x : width) - captionMargin
                    x = clamp(anchorX + (alongHorizontal ? offset * 1.8 : 0), captionMargin, right)
                    const textY = y < 172 ? y + 29 : y - 19
                    const bounds = {
                        left: x - halfCaption - 2, right: x + halfCaption + 2,
                        top: Math.min(y - 13, textY - 13), bottom: Math.max(y + 13, textY + 4)
                    }
                    if (free(bounds)) {
                        placed.push(bounds)
                        captionY = textY
                        break
                    }
                }
                if (captionY === undefined) return
                this.block(ctx, '#182830', x - halfCaption, captionY - 13, halfCaption * 2, 17)
                this.windTaskLabel(ctx, caption, x, captionY, '#9ee9d2', 12)
            }

            ctx.save()
            ctx.translate(Math.round(x), Math.round(y))
            ctx.rotate(aboveTarget ? Math.PI / 2 : Math.atan2(targetY - y, targetX - x))
            ctx.beginPath()
            ctx.moveTo(11, 0)
            ctx.lineTo(-2, 8)
            ctx.lineTo(-2, 3)
            ctx.lineTo(-10, 3)
            ctx.lineTo(-10, -3)
            ctx.lineTo(-2, -3)
            ctx.lineTo(-2, -8)
            ctx.closePath()
            ctx.lineWidth = 3
            ctx.lineJoin = 'round'
            ctx.strokeStyle = '#17202a'
            ctx.stroke()
            ctx.fillStyle = '#9ee9d2'
            ctx.fill()
            ctx.restore()
        }

        drawWindPuzzleArrows(ctx, left, top, hud) {
            if (this.puzzleLock || this.game.player.dead) return
            const placed = []
            const p = this.game.player
            const distance = target => Math.hypot(target.x - p.x, target.y - p.y)
            const objective = this.windNextObjective
            if (objective) {
                this.drawWindPuzzleArrow(ctx, hud, objective, objective.name, placed, left, top)
                return
            }
            const remaining = windMachines.filter((_, index) => !this.windPuzzleDone(index)).sort((a, b) => distance(a) - distance(b))
            for (const machine of remaining) this.drawWindPuzzleArrow(ctx, hud, machine, machine.name, placed, left, top)
        }

        drawApproach(time) {
            this.trackCamera()
            const { game, cameraTop } = this
            const { ctx } = game.view
            const renderer = game.renderer
            const left = Math.round(game.camera.x)
            const top = Math.round(cameraTop)
            const visible = (x, y, width = 0, margin = 65) =>
                x + width >= left - margin && x <= left + game.width + margin &&
                y >= top - margin && y <= top + screenHeight + margin
            ctx.save()
            this.block(ctx, '#16232f', 0, 0, game.width, screenHeight)
            ctx.translate(-left, -top)
            this.drawWindCave(ctx)
            this.drawWindLocations(ctx, time, visible)
            ctx.save()
            ctx.globalAlpha *= .85
            for (const route of windRoutes) {
                const { x, y, w, h } = route.bounds
                if (visible(x, y + h / 2, w, h / 2 + 55)) {
                    this.drawWindStair(ctx, route)
                }
            }
            ctx.restore()
            const conduitWidth = gateStair.bounds.x + gateStair.bounds.w - lever.x
            if (visible(lever.x, gateStair.bounds.y + gateStair.bounds.h / 2, conduitWidth, gateStair.bounds.h / 2 + 22)) {
                this.drawGateConduit(ctx)
            }
            for (const platform of game.platforms) {
                if (!visible(platform.x, platform.y, platform.w)) continue
                const source = Object.values(windFloors).find(floor => windY(floor.top) === platform.y)
                this.block(ctx, '#455965', platform.x, platform.y, platform.w, platform.h)
                this.block(ctx, source?.color ?? colors.neutral, platform.x, platform.y, platform.w, 5)
                this.block(ctx, '#303f49', platform.x, platform.y + platform.h - 9, platform.w, 9)
                for (let x = platform.x + 12; x < platform.x + platform.w - 8; x += 26) {
                    this.block(ctx, '#233742', x, platform.y + 15, 9, 3)
                }
            }
            this.drawWindMachines(ctx, visible)
            for (const [index, nest] of windNests.entries()) {
                if (visible(nest.x - 43, nest.y, 86)) this.drawWindNest(ctx, nest, this.nests[index]?.phase, time)
            }
            const bob = game.view.reduceMotion.matches ? 0 : Math.sin(time * 4) * 4
            for (const item of game.supplies) {
                if (!visible(item.x, item.y)) continue
                this.drawSupply(ctx, item, item.y + bob)
                this.supplyCaption(ctx, item, item.y + bob)
            }
            for (const item of this.loot) {
                if (!this.lootTaken.has(item.id) && visible(item.x, item.y)) this.drawWindLoot(ctx, item, item.y + bob)
            }
            for (const enemy of game.enemies) {
                if (enemy.hp <= 0 || !visible(enemy.x, enemy.y)) continue
                if (enemy.type === smallHornet) this.drawSmallHornet(ctx, enemy, time)
                else renderer.actors.drawEnemy(enemy, enemy.x, time)
            }
            for (const shot of game.shots) {
                if (shot.life <= 0 || !visible(shot.x, shot.y)) continue
                ctx.save()
                ctx.translate(shot.x, shot.y)
                ctx.rotate(Math.atan2(shot.velocity.y, shot.velocity.x))
                if (shot.weapon === stinger) {
                    this.windShape(ctx, '#ccebaa', [[-13, -2], [3, -2], [10, 0], [3, 2], [-9, 2]])
                    this.block(ctx, '#efffc6', 0, -1, 5, 2)
                } else this.block(ctx, shot.hostile ? '#ffad8c' : '#b6ffeb', -8, -2, 13, 4)
                ctx.restore()
            }
            for (const spark of game.sparks) {
                if (visible(spark.x, spark.y)) this.block(ctx, spark.color, spark.x, spark.y, 3, 3)
            }
            const p = game.player
            if (p.dead) renderer.drawDown(p.x, p.y)
            else renderer.actors.drawPlayer(p.x, p.y, time)
            renderer.drawPeers(time)
            game.mods.paint('world', { ctx, width: game.width, height: screenHeight, cameraLeft: left, cameraTop: top, time })
            ctx.restore()
            renderer.drawDeathPrompt()
            if (game.mode === 'playing' || game.mode === 'paused') {
                const hud = this.drawWindPuzzleTasks(ctx)
                this.drawWindPuzzleArrows(ctx, left, top, hud)
            }
            const aim = game.input.aim
            if (!this.puzzleLock && aim.visible && !p.dead && game.mode === 'playing') {
                const x = (aim.source === 'stick' ? p.x + Math.cos(p.angle) * 130 : aim.x) - left
                const y = (aim.source === 'stick' ? p.muzzleY() + Math.sin(p.angle) * 130 : aim.y) - top
                this.block(ctx, '#dffff1', x - 7, y, 14, 2)
                this.block(ctx, '#dffff1', x, y - 7, 2, 14)
            }
        }

        drawWorld({ ctx, cameraLeft }) {
            if (!this.region) return
            ctx.save()
            if (this.region === 'approach') {
                this.label(ctx, '旧站入口', windX(768), windY(714) - 63, '#d0e2ec')
                this.label(ctx, '旧风洞', windX(369), windY(365) - 43, '#c2e3dd')
                this.label(ctx, '测风回廊', windX(1178), windY(347) - 43, '#f5cbab')
                this.label(ctx, '检修横梁', windX(768), windY(488) - 43, '#ccdfdd')
                this.marker(ctx, lever, this.routed ? '汇线已切换' : this.windPuzzlesReady ? '汇线台' : '汇线台 · 未就绪',
                    this.windPuzzlesReady ? '#9ee9d2' : '#a7a5ab', 72)
                this.marker(ctx, door, this.routed ? '听风台密门 · 已通电' : '听风台密门', this.routed ? '#a5e6e0' : '#b1adb7', 72)
                for (const [index, pad] of this.game.sections.entries()) {
                    if (index === 0 || pad.spawn < cameraLeft - 65 || pad.spawn > cameraLeft + this.game.width + 65) continue
                    this.drawWindCheckpoint(ctx, pad, index)
                }
            } else {
                const visible = x => x >= cameraLeft - 45 && x <= cameraLeft + this.game.width + 45
                const checkpoint = this.game.sections[0]
                if (visible(checkpoint.spawn)) this.drawWindCheckpoint(ctx, { ...checkpoint, y: groundY }, 0, false)
                if (visible(cabinet.x)) this.marker(ctx, cabinet, null, this.game.bossDone ? '#9ee9d2' : '#ffcc91')
                const boss = state.api?.runtime.boss
                if (boss && !visible(boss.x)) {
                    const left = boss.x < cameraLeft
                    const x = left ? cameraLeft + 19 : cameraLeft + this.game.width - 19
                    const y = Math.max(99, Math.min(410, boss.y - boss.h))
                    ctx.beginPath()
                    ctx.moveTo(x + (left ? -9 : 9), y)
                    ctx.lineTo(x + (left ? 5 : -5), y - 8)
                    ctx.lineTo(x + (left ? 5 : -5), y + 8)
                    ctx.closePath()
                    ctx.fillStyle = '#e26a55'
                    ctx.fill()
                }
            }
            if (this.shieldCharged && !this.game.player.dead) {
                const p = this.game.player
                ctx.strokeStyle = '#75c5ff'
                ctx.lineWidth = 2
                ctx.beginPath()
                ctx.ellipse(p.x, p.y - 22, 24, 26, 0, 0, Math.PI * 2)
                ctx.stroke()
            }
            ctx.restore()
        }

        wrap(owner, name, handler) {
            const prior = owner[name]
            const chapter = this
            function wrapped(...args) {
                if (chapter.closed) return prior.apply(this, args)
                return handler.call(chapter, prior.bind(this), ...args)
            }
            owner[name] = wrapped
            this.detach.push(() => { if (owner[name] === wrapped) owner[name] = prior })
        }

        install() {
            const { game } = this
            const camera = game.camera
            const nativeX = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(camera), 'x').get
            const explorationX = () => this.region === 'approach' && game.player
                ? Math.round(game.player.x - game.width / 2) : nativeX.call(camera)
            Object.defineProperty(camera, 'x', { configurable: true, get: explorationX })
            this.detach.push(() => {
                if (Object.getOwnPropertyDescriptor(camera, 'x')?.get === explorationX) delete camera.x
            })
            this.wrap(camera, 'snap', function (original, targetX, lead) {
                return original(targetX, this.region === 'arena' ? game.width / 2 : lead)
            })
            this.wrap(camera, 'follow', function (original, targetX, width, delta) {
                if (this.region === 'arena') targetX -= width / 2 - Math.round(width * .344)
                return original(targetX, width, delta)
            })
            this.context.addLayer({
                id: id + '-wind-world', stage: 'world', order: 4,
                draw: api => this.drawWorld(api)
            })
            this.context.on('mode:change', (_, mode) => {
                if (mode !== 'playing') this.setWindPuzzle(null)
                if (mode === 'title' && this.packIndex !== null) {
                    this.context.replaceLevels(null)
                    this.packIndex = null
                    this.story = null
                    this.routed = this.shieldCharged = false
                    this.loot = []
                    this.lootTaken.clear()
                    this.lootRequests.clear()
                    this.savedLoot = null
                    this.linerCharges = this.heavyRounds = 0
                    this.puzzleMask = 0
                    this.puzzleVariants = null
                    this.pointer = null
                    this.takenArenaAmmo.fill(0)
                }
                this.refreshWindPuzzles()
                this.showEntry(mode)
            })
            this.context.on('enemy:killed', (_, type) => {
                if (this.region === 'arena' && type === 'boss' && !this.guest) {
                    game.bossDone = true
                    game.director.notice('大黄蜂已被击破 · 前往发射柜停机', 4)
                }
            })
            this.context.on('net:open', () => this.publish())
            this.context.on('pickup:taken', (_, kind, id) => {
                if (this.region !== 'arena' || !this.guest || kind !== 'supply') return
                const slot = arenaAmmoSlot(id)
                if (slot >= 0) this.takenArenaAmmo[slot] = Math.min(this.takenArenaAmmo[slot], id)
            })
            this.context.on('net:message', (_, channel, payload) => {
                if (channel === 'hornet/wind-puzzle') return this.receiveWindPuzzle(payload)
                if (channel === 'hornet/wind-loot') {
                    if (!game.net.isHost || this.region !== 'approach' || game.mode !== 'playing' || this.story) return
                    const item = this.loot.find(drop => drop.id === payload?.item)
                    const owner = game.combatants().find(p => p.id === payload?.playerId && p.id !== game.net.id)
                    if (item && owner && this.lootWithinReach(owner, item, 14)) this.takeWindLoot(item, owner.id)
                    return
                }
                if (channel !== 'hornet/wind-hall' || !this.guest || payload?.region !== this.region) return
                this.routed = Boolean(payload.routed)
                if (Number.isInteger(payload.puzzleMask)) this.puzzleMask = payload.puzzleMask & allWindPuzzles
                const variants = payload.puzzleVariants
                if (Array.isArray(variants) && variants.length === windMachines.length &&
                    windMachines.every(({ kind }, index) => Number.isInteger(variants[index]) && Boolean(windPuzzleBanks[kind][variants[index]])) &&
                    variants.some((value, index) => value !== this.puzzleVariants?.[index])) {
                    this.setWindPuzzle(null)
                    this.puzzleVariants = [...variants]
                }
                if (this.region === 'approach' && game.mode === 'playing' && this.puzzleVariants) {
                    const lock = payload.puzzleLock
                    this.setWindPuzzle(lock && Number.isInteger(lock.index) && windMachines[lock.index] && typeof lock.owner === 'string' ? lock : null)
                    this.refreshWindPuzzles()
                }
                if (Array.isArray(payload.nests)) {
                    for (const [index, nest] of this.nests.entries()) {
                        const phase = payload.nests[index]
                        if (phase === 'sealed' || phase === 'hatching' || phase === 'open') nest.phase = phase
                    }
                }
                if (Array.isArray(payload.drops) && Array.isArray(payload.taken)) {
                    this.loot = payload.drops
                    const taken = new Map(payload.taken)
                    for (const item of this.loot) {
                        if (taken.has(item.id)) this.lootRequests.delete(item.id)
                        if (taken.get(item.id) === game.net.id && !this.lootTaken.has(item.id)) this.applyWindLoot(item)
                    }
                    this.lootTaken = taken
                }
                if (payload.exit && game.mode !== 'won' && this.story?.kind !== 'exit') this.openStory('exit')
            })
            this.wrap(game, 'applyNetWorld', this.adopt)
            this.wrap(game, 'updatePlaying', function (original, delta) {
                if (this.region === 'approach' && this.puzzleLock) {
                    game.net.update(delta)
                    if (game.net.isHost && this.puzzleLock) {
                        if (this.puzzleLock.owner !== game.net.id && !game.net.remotes.some(player => player.id === this.puzzleLock.owner)) {
                            this.finishWindPuzzle(false)
                        } else if ((this.puzzleSync += delta) >= .25) {
                            this.puzzleSync = 0
                            this.publish()
                        }
                    }
                    return
                }
                if (!this.stepObjectives(delta)) original(delta)
                this.refreshWindPuzzles()
            })
            this.wrap(game.director, 'togglePause', function (original) {
                if (!this.puzzleLock) return original()
            })
            this.wrap(game, 'updateShots', function (original, delta) {
                if (this.region === 'approach') this.updateApproachShots(delta)
                else {
                    if (this.region === 'arena') game[gateStep]?.(delta, (shot, _dx, dy) =>
                        dy > 0 ? Math.max(0, (groundY - shot.y) / dy) : Infinity)
                    original(delta)
                }
            })
            this.wrap(game, 'updateEnemies', function (original, delta) {
                if (this.region === 'approach') this.updateApproachEnemies(delta)
                else original(delta)
            })
            this.wrap(game, 'fireShot', function (original, shot) {
                if (this.region === 'approach' && !shot.mirror) {
                    const speed = Math.hypot(shot.velocity.x, shot.velocity.y)
                    if (speed > 0) {
                        const x = shot.x - 18 * shot.velocity.x / speed
                        const y = shot.y - 18 * shot.velocity.y / speed
                        if (Number.isFinite(this.firstBlock(x, y, shot.x, shot.y, this.solids(), false))) return
                        if (shot.hostile && this.firingStinger) {
                            shot.weapon = stinger
                            shot.velocity.x *= 245 / speed
                            shot.velocity.y *= 245 / speed
                            shot.life = 1.5
                        }
                    }
                }
                if (this.region && this.heavyRounds > 0 && !shot.mirror && !shot.hostile && !shot.rocket && !shot.wave && !shot.weapon && !shot.contacts) {
                    this.heavyRounds--
                    shot.power++
                }
                return original(shot)
            })
            this.wrap(game, 'saveCheckpoint', function (original, ...args) {
                if (this.region !== 'approach') return original(...args)
            })
            this.wrap(game, 'reachedExit', function (original, ...args) {
                return this.region ? false : original(...args)
            })
            this.wrap(game, 'applyNetPickups', function (original, supplies, gear, rocket) {
                original(supplies, gear, rocket)
                if (this.region !== 'arena' || !this.guest) return
                for (const id of supplies) {
                    const slot = arenaAmmoSlot(id)
                    if (slot < 0 || id >= this.takenArenaAmmo[slot] || game.supplies.some(pack => pack.id === id)) continue
                    this.spawnArenaAmmo(slot, id)
                }
            })
            this.wrap(game, 'resetWorld', function (original, index) {
                const result = original(index)
                if (this.region === 'approach') {
                    for (const platform of game.platforms) platform.size.y = 40
                    this.nests = windNests.map(({ eggs }) => ({
                        phase: eggs.every(egg => game.checkpoint.defeated.has(egg.id)) ? 'open' : 'sealed', time: 0
                    }))
                    this.restoreLootCheckpoint()
                    this.placeAtCheckpoint()
                    for (const enemy of game.enemies) this.prepareWindEnemy(enemy)
                }
                if (this.region === 'arena') {
                    if (!this.guest) {
                        this.refillArenaAmmo()
                        this.nextArenaAmmoAt = game.levelRunTime + arenaAmmoInterval
                    }
                    const player = game.player
                    const move = player.update
                    player.update = function (delta) {
                        if (this.ride && (game.input.held('prone') || game.input.moveStick.downward)) {
                            this.y = this.ride.y + 1
                            this.ride = null
                            this.grounded = false
                            this.jumpGrace = this.jumpBuffer = 0
                        }
                        return move.call(this, delta)
                    }
                    state.api?.enterLevel(game.levelIndex)
                }
                return result
            })
            this.wrap(game, 'reviveAtCheckpoint', function (original, ...args) {
                const result = original(...args)
                if (this.region === 'approach') this.placeAtCheckpoint()
                return result
            })
            this.wrap(game, 'spawnEnemy', function (original, ...args) {
                const enemy = original(...args)
                if (this.region === 'approach') this.prepareWindEnemy(enemy)
                return enemy
            })
            this.wrap(Object.getPrototypeOf(game.player), 'update', function (original, delta) {
                if (this.region !== 'approach' || game.mode !== 'playing' || game.player.dead) return original(delta)
                this.moveApproachPlayer(delta)
                this.trackCamera()
            })
            this.wrap(game.input, 'aimAt', function (original, event) {
                original(event)
                if (this.region !== 'approach') return
                const aim = game.input.aim
                this.pointer = { x: aim.x - game.camera.x, y: aim.y }
                this.trackCamera()
            })
            this.wrap(Object.getPrototypeOf(game.player), 'damage', function (original, cause, source, impact) {
                const p = game.player
                if (!this.region || p.dead || game.mode !== 'playing' || (!cause && p.invincible > 0)) {
                    return original(cause, source, impact)
                }
                if (this.linerCharges > 0 && (source === '小黄蜂毒刺' || source === '风廊敌弹')) {
                    this.linerCharges--
                    game.director.notice(`防弹衬片挡下敌弹 · 剩余 ${this.linerCharges} 次`, 2)
                    game.playCombatCue('shieldBlock')
                    return
                }
                if (!this.shieldCharged) return original(cause, source, impact)
                this.shieldCharged = false
                game.director.notice('蓝脉护罩挡下一次伤害', 2)
                game.playCombatCue('shieldBlock')
            })
            this.wrap(game.director, 'enterWorld', function (original, ...args) {
                if (!this.story) return original(...args)
            })
            this.wrap(game.director, 'updateCaption', function (original, ...args) {
                if (this.story && this.region) this.caption()
                else return original(...args)
            })
            this.wrap(game.director, 'finishStory', function (original) {
                if (!this.story || !this.region) return original()
                const { kind } = this.story
                this.story = null
                if (kind === 'exit') {
                    original()
                    game.view.byId('heading').textContent = '听风台已停机'
                } else {
                    game.director.changeMode('playing')
                    document.activeElement?.blur()
                }
            })
            this.wrap(this.app, 'updateIntro', function (original, delta) {
                if (!this.story || !this.region) return original(delta)
                const before = this.story.time
                this.story.time += delta
                if (this.story.kind === 'approach') {
                    for (const [time, pitch] of [[3.6, 72], [8.45, 49]]) {
                        if (before < time && this.story.time >= time) game.audio.tone(pitch, .18, .047, 'triangle')
                    }
                }
                this.caption()
                if (this.story.time >= (windStories[this.story.kind].duration ?? 5.6)) game.director.finishStory()
            })
            this.wrap(game.renderer, 'renderStory', function (original, ...args) {
                if (!this.story || !this.region) return original(...args)
                this.drawWindStory(game.view.ctx)
            })
            this.wrap(game.renderer, 'render', function (original, time) {
                if (this.region === 'approach' && game.mode !== 'intro' && game.mode !== 'title') {
                    if (!this.puzzleLock) this.paintTime = time
                    this.drawApproach(this.paintTime)
                }
                else original(time)
            })
            this.wrap(game.renderer.scenery, 'ridgeBackground', function (original, camera, ...args) {
                if (this.region) this.drawBackdrop(game.view.ctx, camera)
                else original(camera, ...args)
            })
            this.wrap(game.renderer.scenery, 'drawCampusPlate', function (original, ...args) {
                if (!this.region) return original(...args)
            })
            this.wrap(game.renderer.terrain, 'drawServiceExit', function (original, ...args) {
                if (!this.region) return original(...args)
            })
            this.wrap(game.hud, 'update', function (original, ...args) {
                original(...args)
                game.view.byId('level-count').hidden = this.region === 'arena'
                game.view.byId('stage').hidden = this.region === 'arena'
                if (!this.region) return
                if (this.region === 'approach') {
                    game.view.byId('level-count').textContent = windTitle
                    const progress = (groundY - game.player.y) / (groundY - lever.y) * 100
                    game.view.byId('progress').value = Math.max(0, Math.min(100, progress))
                }
            })
            this.wrap(game.mods, 'unload', function (original, entryId) {
                const result = original(entryId)
                if (entryId === id && result) this.close()
                return result
            })
        }

        close() {
            this.closed = true
            this.button.remove()
            this.puzzlePanel.remove()
            for (const detach of this.detach.reverse()) detach()
        }
    }

    const mod = {
        id,
        name,
        version,
        hooks: {
            update(context, delta) {
                if (state.api) state.api.update(context, delta)
            },
            levelStart(context, levelIndex) {
                if (state.api) state.api.enterLevel(levelIndex)
                else state.pendingLevel = levelIndex
            },
            levelClear(_context, levelIndex) {
                if (state.api) state.api.enterLevel(-1)
                else state.pendingLevel = -1
            }
        }
    }

    function setup(context) {
        bindLib(context)
        state.context = context
        // The runtime is built here, after the library is bound: it reads every
        // ported symbol, so it can no longer run at script load.
        installApi()
        state.chapter = new WindHallChapter(context)
        state.chapter.showEntry(context.game.game.mode)
        context.on('net:message', (ctx, channel, data) => {
            if (state.api) state.api.receive(channel, data)
        })
        context.addLayer({
            id: `${id}-world`,
            stage: 'world',
            order: 6,
            draw(api) {
                if (state.api) state.api.render(api.ctx, api.time)
            }
        })
        // The mod screen can be used on an already running level.
        if (state.api) state.api.attach(context)
        const game = globalThis.yuelu && globalThis.yuelu.game
        if (game && (game.mode === 'playing' || game.mode === 'paused' || game.mode === 'intro')) {
            if (state.api) state.api.enterLevel(game.levelIndex)
            else state.pendingLevel = game.levelIndex
        }
    }

    const module = { setup, default: mod }
    if (globalThis.yueluMods) globalThis.yueluMods.register(id, module)
    else (globalThis.yueluModQueue ??= []).push({ id, module })

    // Classes and runtime. The project pieces are bound from `context.lib`.
    function buildApi() {

        // Project event seams, reused by the ported exlib code.
        const counter = new Orderclock()
        const bus = new EventForwarder()
        const server = new EventServer(bus, counter)
        const worldState = {
            playerCenter: new Vector2D(0, GROUND - 60),
            platforms: []
        }
        server.push('player-center', () => worldState.playerCenter)
        server.push('platforms', () => worldState.platforms)

        let currentRuntime = null
        bus.on('register', object => {
            if (currentRuntime) currentRuntime.register(object)
        })

        // Sound: lib/utils/sound.ts caches decoded buffers. Variant counts come
        // from the embedded config (enemy_hurt_1..3, enemy_jump_1..3, ...).
        let soundContext = null
        try {
            soundContext = new SoundContext()
        } catch (error) {
            console.warn('[hornet] Web Audio unavailable', error)
        }

        function soundUrl(soundName) {
            const count = $('src.sound.' + soundName) || 1
            const actual = count > 1 ? `${soundName}_${Random.pint(count)}` : soundName
            return assetUrl(`assets/audio/${actual}.mp3`)
        }

        const soundLastPlay = new Map()
        let soundMuted = () => false
        const HornetSound = {
            play(soundName) {
                if (!soundContext || soundMuted()) return
                // `enemy_run` is requested every frame; throttle the loader so a
                // cold SoundContext does not start dozens of identical fetches.
                const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
                if (now - (soundLastPlay.get(soundName) || 0) < 80) return
                soundLastPlay.set(soundName, now)
                const url = soundUrl(soundName)
                try {
                    soundContext.resume()
                        .catch(() => undefined)
                        .then(() => soundContext.play(url))
                        .catch(() => undefined)
                } catch { /* ignore */ }
            },
            pause(soundName) {
                if (!soundContext) return
                const count = $('src.sound.' + soundName) || 1
                if (count > 1) {
                    for (let index = 1; index <= count; index++) {
                        soundContext.pause(assetUrl(`assets/audio/${soundName}_${index}.mp3`))
                    }
                } else {
                    soundContext.pause(assetUrl(`assets/audio/${soundName}.mp3`))
                }
            }
        }

        // Collision helpers. Entity position is the project's anchor: x is
        // the centre and y is the bottom (feet), matching Player and Enemy.
        function overlaps(a, b) {
            return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
        }

        function pointInBox(x, y, box) {
            return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
        }

        function bossBodyBox(boss) {
            return {
                left: boss.x - boss.w / 2,
                right: boss.x + boss.w / 2,
                top: boss.y - boss.h,
                bottom: boss.y
            }
        }

        function attackBox(attack) {
            return {
                left: attack.x - attack.w / 2,
                right: attack.x + attack.w / 2,
                top: attack.y - attack.h / 2,
                bottom: attack.y + attack.h / 2
            }
        }

        /** Same body box the game uses for bullets in Game.updateShots. */
        function playerBox(player) {
            const height = player.prone ? 15 : 43
            const halfWidth = player.prone ? 22 : 15
            return {
                left: player.x - halfWidth,
                right: player.x + halfWidth,
                top: player.y - height,
                bottom: player.y
            }
        }

        function drawBottom(ctx, image, x, y, facing, flash) {
            ctx.save()
            if (flash) ctx.filter = 'brightness(0) invert(1)'
            ctx.translate(Math.round(x), Math.round(y))
            ctx.scale((facing === -1 ? 1 : -1) * MODEL_SCALE, MODEL_SCALE)
            ctx.drawImage(image, -image.width / 2, -image.height)
            ctx.restore()
        }

        function drawCentered(ctx, image, x, y, flip) {
            ctx.save()
            ctx.translate(Math.round(x), Math.round(y))
            ctx.scale(flip ? -MODEL_SCALE : MODEL_SCALE, MODEL_SCALE)
            ctx.drawImage(image, -image.width / 2, -image.height / 2)
            ctx.restore()
        }

        function drawHealthBar(ctx, boss) {
            if (boss.hp <= 0) return
            const width = Math.max(56, Math.round(boss.w * 2.6))
            const top = boss.y - boss.h - 22
            const ratio = Math.max(0, Math.min(1, boss.hp / boss.maxHp))
            ctx.save()
            ctx.fillStyle = 'rgba(8, 10, 14, .72)'
            ctx.fillRect(boss.x - width / 2 - 2, top - 2, width + 4, 8)
            ctx.fillStyle = '#e26a55'
            ctx.fillRect(boss.x - width / 2, top, width * ratio, 4)
            ctx.restore()
        }

        // Base scene object: Entity gives velocity, hp, hurt and hit flash;
        // the lifecycle fields follow lib/game2d/base.ts.
        class HornetObject extends Entity {
            constructor(x, y, width, height, hp = 1) {
                super(x, y, width, height, hp)
                this.state = GameObjectState.born
                this.collidable = true
                this.id = ''
                this.netId = 0
                this.isAttack = false
                this.isEffect = false
                this.onEvent = null
            }

            mount() { }

            ondestroyed() { }

            emitEvent(event) {
                if (this.onEvent) this.onEvent(event)
            }

            destroy() {
                this.state = GameObjectState.dead
            }
        }

        // Particle systems, ported from draft/exlib/particle.ts.
        //
        // The project ObjectPool and Vector2D are reused. Rendering goes
        // through the game ctx (y-down) instead of CanvasPen2D (y-up), and
        // the exlib per-frame factors become delta exponentials.
        class Particle {
            constructor() { this.dead = false }
            update(_delta) { }
            render(_ctx) { }
        }

        class ParticleSystem extends HornetObject {
            constructor() {
                super(0, 0, 0, 0, 1)
                this.isEffect = true
                this.collidable = false
                this.particles = []
            }

            update(delta) {
                for (const particle of this.particles) {
                    if (!particle.dead) particle.update(delta)
                }
            }

            render(ctx) {
                for (const particle of this.particles) {
                    if (!particle.dead) particle.render(ctx)
                }
            }
        }

        class DiffusingParticle extends Particle {
            construct(x, y, radius, color, ca, sa, v) {
                this.dead = false
                this.position = new Vector2D(x, y)
                this.radius = radius
                this.color = color
                this.ca = ca
                this.sa = sa
                this.v = v
            }

            update(delta) {
                const step = delta * FPS
                this.position.x += this.v * this.ca * step
                this.position.y += this.v * this.sa * step
                this.v *= Math.pow(0.98, step)
                this.radius *= Math.pow(0.98, step)
                if (this.radius < 0.1) this.dead = true
            }

            render(ctx) {
                const radius = this.radius
                if (radius <= 0) return
                ctx.save()
                ctx.fillStyle = this.color
                ctx.globalAlpha = 0.07
                ctx.beginPath()
                ctx.arc(this.position.x, this.position.y, radius * 3, 0, Math.PI * 2)
                ctx.fill()
                ctx.globalAlpha = 1
                ctx.beginPath()
                ctx.arc(this.position.x, this.position.y, radius, 0, Math.PI * 2)
                ctx.fill()
                ctx.restore()
            }
        }

        class DiffusingParticleSystem extends ParticleSystem {
            constructor({ center, number, duration, angle, amplitude, r, v, d, color }) {
                super()
                this.particles = new Array(number)
                for (let index = 0; index < number; index++) {
                    const direction = Random.uniform(angle, amplitude)
                    const ca = Math.cos(direction)
                    const sa = Math.sin(direction)
                    this.particles[index] = DiffusingParticleSystem.pool.allocate(
                        center.x + ca * d,
                        center.y + sa * d,
                        r * Random.uniform(1, 0.1),
                        color,
                        ca,
                        sa,
                        v * Random.uniform(1, 0.2)
                    )
                }
                this.life = framesToMs(duration)
            }

            update(delta) {
                super.update(delta)
                this.life -= delta * 1000
                if (this.life <= 0) this.state = GameObjectState.dead
            }

            ondestroyed() {
                DiffusingParticleSystem.pool.recycle(this.particles)
            }
        }
        DiffusingParticleSystem.pool = new ObjectPool(DiffusingParticle, 5, 500, 100)

        class ShrinkingParticle extends Particle {
            construct(x, y, radius, rate, color) {
                this.dead = false
                this.position = new Vector2D(x, y)
                this.radius = radius
                this.color = color
                this.rate = rate
            }

            update(delta) {
                const step = delta * FPS
                this.position.set(this.position.add(new Vector2D(Random.uniform(0, Math.PI)).mul(step)))
                this.radius *= Math.pow(this.rate, step)
                if (this.radius < 0.1) this.dead = true
            }

            render(ctx) {
                const radius = this.radius
                if (radius <= 0) return
                const fade = Math.min(1, radius)
                ctx.save()
                ctx.fillStyle = this.color
                for (let layer = 0; layer < 4; layer++) {
                    const spread = (layer + 1) / 4
                    ctx.globalAlpha = 0.2 * (1 - spread) ** 2 * fade
                    ctx.beginPath()
                    ctx.arc(this.position.x, this.position.y, radius * (1 + spread * 2), 0, Math.PI * 2)
                    ctx.fill()
                }
                ctx.globalAlpha = 0.6 * fade
                ctx.beginPath()
                ctx.arc(this.position.x, this.position.y, radius, 0, Math.PI * 2)
                ctx.fill()
                ctx.globalAlpha = 0.5 * fade
                ctx.beginPath()
                ctx.arc(this.position.x, this.position.y, radius * 0.55, 0, Math.PI * 2)
                ctx.fill()
                ctx.fillStyle = '#ffffff'
                ctx.globalAlpha = 0.3 * fade
                ctx.beginPath()
                ctx.arc(this.position.x, this.position.y, radius * 0.28, 0, Math.PI * 2)
                ctx.fill()
                ctx.restore()
            }
        }

        class ShrinkingPathParticleSystem extends ParticleSystem {
            constructor({ from, to, width, r, color, density, rate }) {
                super()
                this.particles = []
                const offset = from.sub(to)
                const distance = offset.mag
                const normal = distance > 0 ? offset.lateral().unit().mul(width) : new Vector2D()
                this.s = 0
                for (let index = 0; index < distance; index++) {
                    if (Math.random() >= density) continue
                    const center = Vector2D.lerp(from, to, index / distance)
                    const point = center.add(normal.mul(Random.wave()))
                    this.particles.push(ShrinkingPathParticleSystem.pool.allocate(
                        point.x, point.y, Math.random() * r, rate || 0.95, color
                    ))
                    this.s++
                }
                const angle = Math.atan2(normal.y, normal.x)
                const ca = Math.cos(angle)
                const sa = Math.sin(angle)
                for (let index = 0; index < distance; index++) {
                    if (Math.random() >= density) continue
                    const center = Vector2D.lerp(from, to, index / distance)
                    const factor = Random.wave()
                    const sign = Math.sign(factor)
                    const point = center.add(normal.mul(factor))
                    this.particles.push(DiffusingParticleSystem.pool.allocate(
                        point.x, point.y, r / 5, color, sign * ca, sign * sa, r * Random.uniform(1, 0.5)
                    ))
                }
            }

            update(delta) {
                super.update(delta)
                if (this.particles.reduce((previous, current) => previous && current.dead, true)) {
                    this.state = GameObjectState.dead
                }
            }

            ondestroyed() {
                DiffusingParticleSystem.pool.recycle(this.particles.slice(this.s))
                ShrinkingPathParticleSystem.pool.recycle(this.particles.slice(0, this.s))
            }
        }
        ShrinkingPathParticleSystem.pool = new ObjectPool(ShrinkingParticle, 1, 100, 100)

        // Character base: facing, gravity and sprite animation.
        class HornetCharacter extends HornetObject {
            constructor(type, x, y, width, height, hp) {
                super(x, y, width, height, hp)
                this.type = type
                this.facing = -1
                this.gravity = true
                this.animation = null
                this.mirror = false
                this.mirrorState = 'idle'
                this.mirrorX = x
                this.mirrorY = y
                this.lastMirrorState = ''
            }

            get bodyCenter() {
                return new Vector2D(this.x, this.y - this.h / 2)
            }

            get onground() {
                return Boolean(this.ride) || this.y >= GROUND - 0.5
            }

            /** Level platforms (one-way top surfaces), refreshed by the runtime. */
            get platforms() {
                return server.pull('platforms') || []
            }

            setAnimation(animationState, delay, loop = true) {
                const count = $('src.' + this.type)[animationState]
                if (!count) return null
                this.animation = new Animation(count, delay == null ? TUNING.animationDelay : delay, loop)
                this.animation.play()
                return this.animation
            }

            renderImage(ctx, atlas, frame) {
                const image = atlas && atlas.ready ? atlas.image(frame) : null
                if (!image) return
                drawBottom(ctx, image, this.x, this.y, this.facing, this.hit > 0)
            }
        }

        // Hornet action state machine. The project's StateMachine calls the
        // checks with `this` bound to the owner, so the exlib `api` object is
        // replaced by boss getters.
        const HornetStates = new StateMachineFactory()
        HornetStates.define({
            aim: {
                dash_in_air: {
                    check() { return this.animation ? this.animation.paused : true }
                }
            },
            dash_in_air: {
                idle: {
                    check() { return this.onground || this.onedge }
                }
            },
            dash_on_floor: {
                idle: {
                    check() { return this.onedge }
                }
            },
            fall: {
                aim: {
                    check() { return this.nextaction === 'dash_in_air' },
                    switch() { if (this.nextaction === 'dash_in_air') return this.control.actions.pop() }
                },
                idle: {
                    check() { return this.onground }
                }
            },
            idle: {
                fall: {
                    check() { return !this.onground && this.velocity.y > 0 }
                },
                jump: {
                    check() { return this.control.jump === 'ready' && this.onground }
                },
                run: {
                    check() { return (this.control.move && this.onground) || this.nextaction === 'dash_in_air' },
                    switch() { if (this.nextaction === 'dash_in_air') return this.control.actions.pop() }
                },
                squat: {
                    check() { return this.onground && this.nextaction === 'dash_on_floor' },
                    switch() { if (this.nextaction === 'dash_on_floor') return this.control.actions.pop() }
                },
                throw_sword: {
                    check() { return this.nextaction === 'throw_sword' },
                    switch() { if (this.nextaction === 'throw_sword') return this.control.actions.pop() }
                },
                throw_silk: {
                    check() { return this.nextaction === 'throw_silk' },
                    switch() { if (this.nextaction === 'throw_silk') return this.control.actions.pop() }
                },
                throw_barb: {
                    check() { return this.nextaction === 'throw_barb' },
                    switch() { if (this.nextaction === 'throw_barb') return this.control.actions.pop() }
                },
                flash: {
                    check() { return this.nextaction === 'flash' },
                    switch() { if (this.nextaction === 'flash') return this.control.actions.pop() }
                }
            },
            jump: {
                aim: {
                    check() { return this.nextaction === 'dash_in_air' },
                    switch() { if (this.nextaction === 'dash_in_air') return this.control.actions.pop() }
                },
                fall: {
                    check() { return !this.onground && this.velocity.y > 0 }
                },
                throw_silk: {
                    check() { return this.nextaction === 'throw_silk' },
                    switch() { if (this.nextaction === 'throw_silk') return this.control.actions.pop() }
                }
            },
            run: {
                jump: {
                    check() { return this.control.jump === 'ready' && this.onground }
                },
                idle: {
                    check() { return !this.control.move }
                },
                squat: {
                    check() { return this.onground && this.nextaction === 'dash_on_floor' },
                    switch() { if (this.nextaction === 'dash_on_floor') return this.control.actions.pop() }
                },
                throw_silk: {
                    check() { return this.nextaction === 'throw_silk' },
                    switch() { if (this.nextaction === 'throw_silk') return this.control.actions.pop() }
                }
            },
            squat: {
                dash_on_floor: {
                    check() { return this.animation ? this.animation.paused : true }
                }
            },
            throw_barb: {
                idle: {
                    check() { return this.animation ? this.animation.paused : true }
                }
            },
            throw_silk: {
                idle: {
                    check() { return this.animation ? this.animation.paused : true }
                }
            },
            throw_sword: {
                idle: {
                    check() { return this.animation ? this.animation.paused : true }
                }
            }
        })

        // Hornet
        class Hornet extends HornetCharacter {
            constructor(x, y) {
                const init = Hornet.INIT
                super('enemy', x, y, init.size.width, init.size.height, init.hp)
                this.id = 'Hornet'
                this.facing = -1
                this.gravity = true
                this.actionstate = HornetStates.create('idle', this)
                this.control = {
                    cooldown: {
                        sword: counter.createTimer(Hornet.COOLDOWN.sword),
                        barb: counter.createTimer(Hornet.COOLDOWN.barb),
                        silk: counter.createTimer(Hornet.COOLDOWN.silk)
                    },
                    actions: [],
                    move: false,
                    jump: 'waiting'
                }
                this.actionlock = null
                this.nextphase = false
                this.arena = { left: 0, right: 1000 }
                this.view = null
                // Players already struck by the current dash, and the exlib
                // "dash hit -> run -> silk" follow-up guard.
                this.dashHits = new Set()
                this.dashCombo = false
                // One-way platform ride: landing only while descending.
                this.ride = null
                this.rideX = null
                this.onDeath = null
                this.bindStates()
                this.setAnimation('idle')
            }

            bindStates() {
                this.actionstate.on('statein', stateName => this.selectAnimation(stateName))
                this.actionstate.on('statein', stateName => {
                    // A transition can land on a microtask after a killing hit.
                    if (this.hp <= 0) return
                    switch (stateName) {
                        case 'throw_sword':
                            this.facePlayer()
                            if (this.animation) {
                                this.animation.onupdate = (_index, value) => {
                                    if (value === HornetSword.THROW_FRAME) this.throwSword()
                                }
                            }
                            break
                        case 'throw_barb':
                            if (this.animation) this.animation.play().then(() => this.throwBarbs())
                            break
                        case 'throw_silk':
                            this.throwSilk()
                            break
                        case 'squat':
                            this.facePlayer()
                            if (this.animation) this.animation.play().then(() => this.dash('on_floor'))
                            break
                        case 'aim':
                            this.facePlayer()
                            if (this.animation) this.animation.play().then(() => this.dash('in_air'))
                            break
                        case 'jump':
                            this.jump()
                            break
                        case 'flash':
                            this.flash()
                            break
                    }
                    switch (stateName) {
                        case 'throw_sword':
                        case 'throw_barb':
                        case 'throw_silk':
                        case 'aim':
                        case 'squat':
                            if (this.actionlock) this.actionlock.release()
                            this.actionlock = new EventLock()
                            break
                    }
                    switch (stateName) {
                        case 'aim':
                        case 'squat':
                            this.gravity = false
                            this.velocity.y = 0
                            this.actionlock.wait().then(() => { this.gravity = true })
                            break
                    }
                })
                this.actionstate.on('stateout', stateName => {
                    switch (stateName) {
                        case 'throw_sword':
                        case 'throw_barb':
                        case 'throw_silk':
                        case 'dash_in_air':
                        case 'dash_on_floor':
                            if (this.actionlock) this.actionlock.release()
                            this.actionlock = null
                            break
                    }
                })
            }

            selectAnimation(stateName) {
                switch (stateName) {
                    case 'aim':
                    case 'squat':
                    case 'throw_sword':
                        this.setAnimation(stateName, TUNING.shortAnimationDelay, false)
                        break
                    case 'throw_barb':
                        this.setAnimation(stateName, null, false)
                        break
                    case 'flash':
                        this.animation = null
                        break
                    default:
                        this.setAnimation(stateName)
                        break
                }
            }

            get renderState() {
                return this.mirror ? this.mirrorState : this.actionstate.current
            }

            get center() { return this.bodyCenter }
            get dashing() { return this.actionstate.current.includes('dash') }
            get nextaction() {
                return this.control.actions.length ? this.control.actions[this.control.actions.length - 1] : null
            }
            get dying() { return this.hp <= Hornet.DYING }
            get dead() { return this.hp <= 0 }
            get playerCenter() { return server.pull('player-center') }
            get onedge() {
                const half = this.w / 2
                return this.x - half <= this.arena.left + 0.5 || this.x + half >= this.arena.right - 0.5
            }

            face(facingLeft) {
                this.facing = facingLeft ? -1 : 1
            }

            /**
             * Face a world x without flipping on tiny offsets. The controller
             * runs every frame; a bare `center.x > target.x` comparison made
             * Hornet's sprite vibrate when the player stood on her centre.
             */
            faceTowards(x) {
                const diff = this.bodyCenter.x - x
                if (Math.abs(diff) < 10) return
                this.facing = diff > 0 ? -1 : 1
            }

            facePlayer(targetX) {
                const px = targetX == null ? this.playerCenter.x : targetX
                this.faceTowards(px)
            }

            update(delta) {
                if (this.hp <= 0) return
                super.update(delta)
                if (this.animation) this.animation.update(delta * 1000)
                this.actionstate.update()
                this.move(delta)
            }

            move(delta) {
                switch (this.actionstate.current) {
                    case 'aim':
                    case 'squat':
                    case 'flash':
                    case 'throw_barb':
                    case 'throw_sword':
                    case 'throw_silk':
                        return
                }

                if (this.gravity) this.velocity.y += TUNING.gravity * delta

                if (this.dashing) {
                    const onFloor = this.actionstate.current.includes('floor')
                    if (onFloor) {
                        this.velocity.x = this.facing * Hornet.SPEED_DASH
                        const passed = (this.bodyCenter.x - this.playerCenter.x) * this.facing
                        if (passed > 10 * Hornet.INIT.size.width) this.actionstate.switch('idle')
                    } else {
                        // Project y grows downward: exlib's
                        // `v.y = -SPEED_DASH / sqrt(2)` was a dive toward the
                        // ground, so here it must be positive.
                        this.velocity.y = Hornet.SPEED_DASH / Math.SQRT2
                        this.velocity.x = this.facing * (Hornet.SPEED_DASH / Math.SQRT2)
                    }
                } else if (this.control.move) {
                    this.velocity.x = this.facing * Hornet.SPEED_RUN
                } else {
                    this.velocity.x = 0
                }

                const oldY = this.y
                this.x += this.velocity.x * delta
                this.y += this.velocity.y * delta
                this.resolvePlatform(oldY)

                if (this.actionstate.current === 'run') HornetSound.play('enemy_run')
                else HornetSound.pause('enemy_run')

                this.insidePage()
            }

            /**
             * One-way platform tops, matching Player: only land while falling
             * and only if the previous feet position was above the surface.
             * Rising jumps and dashes pass straight through from below.
             */
            resolvePlatform(oldY) {
                const half = this.w / 2
                let landing = null
                if (this.velocity.y >= 0) {
                    for (const platform of this.platforms) {
                        if (this.x < platform.x - half || this.x > platform.x + platform.w + half) continue
                        const top = Math.max(platform.previousY == null ? platform.y : platform.previousY, platform.y)
                        if (oldY > top + 0.01) continue
                        if (this.y < platform.y) continue
                        if (!landing || platform.y < landing.y) landing = platform
                    }
                }
                if (!landing) {
                    this.ride = null
                    this.rideX = null
                    return
                }
                if (this.ride === landing && this.rideX != null) {
                    // Carry the rider with a horizontally moving platform.
                    this.x += landing.x - this.rideX
                }
                this.y = landing.y
                this.velocity.y = 0
                this.ride = landing
                this.rideX = landing.x
            }

            insidePage() {
                const half = this.w / 2
                if (this.x - half < this.arena.left) {
                    this.x = this.arena.left + half
                    this.velocity.x = 0
                    this.facing = !this.facing
                } else if (this.x + half > this.arena.right) {
                    this.x = this.arena.right - half
                    this.velocity.x = 0
                    this.facing = !this.facing
                }
                if (this.y > GROUND) {
                    this.y = GROUND
                    this.velocity.y = 0
                }
                if (this.y < 0) {
                    this.y = 0
                    this.velocity.y = 0
                }
            }

            jump() {
                this.velocity.y = -Hornet.SPEED_JUMP
                this.ride = null
                this.rideX = null
                this.control.jump = 'triggered'
                this.emitEvent({ k: 'sound', name: 'enemy_jump' })
            }

            spawnPoint(center, offset) {
                return new Vector2D(center.x + offset.x * this.facing, center.y - offset.y)
            }

            throwSword() {
                const spawn = this.spawnPoint(this.bodyCenter, TUNING.throwOffset.sword)
                // The project player is only 43 px tall, while exlib's player
                // was 80 px. Chest height would fly over the local body, so the
                // sword travels at standing-shoulder height instead: it hits a
                // standing player and still misses a prone one.
                spawn.y = (this.ride?.y ?? GROUND) - 28
                const sword = new HornetSword(spawn, this.facing)
                sword.arena = this.arena
                this.emitEvent({ k: 'sound', name: 'enemy_sword_thrown' })
                this.emitEvent({ k: 'sound', name: 'enemy_sho' })
                bus.emit('register', sword)
            }

            throwBarb(target) {
                const barb = new HornetBarb(this.spawnPoint(this.bodyCenter, TUNING.throwOffset.barb), target)
                barb.arena = this.arena
                bus.emit('register', barb)
            }

            throwBarbs() {
                const number = (this.nextphase ? 2 : 1) * Hornet.BARB_NUMBER
                // The barbs are authored as a spread across the visible area,
                // like exlib's canvas; the boss itself may be anywhere in the
                // level, so the level-wide arena is not the right span here.
                const view = this.view || this.arena
                const interval = (view.right - view.left) / number
                for (let index = 0; index < number; index++) {
                    const x = view.left + (index + 0.5) * interval
                    const height = Hornet.BARB_HEIGHT_C + Hornet.BARB_HEIGHT_AMP * (2 * Math.random() ** 2 - 1)
                    const y = bound(GROUND - height, 30, GROUND - 20)
                    this.throwBarb(new Vector2D(x, y))
                }
                this.emitEvent({ k: 'sound', name: 'enemy_barbs_thrown' })
            }

            throwSilk() {
                this.velocity.zero()
                const silk = new HornetSilk(this.bodyCenter)
                silk.then(() => {
                    if (this.animation) this.animation.pause()
                })
                bus.emit('register', silk)
                this.emitEvent({ k: 'sound', name: 'enemy_throw_silk' })
                this.emitEvent({ k: 'sound', name: 'enemy_silk_thrown' })
            }

            flash() {
                const from = this.bodyCenter
                this.y = GROUND
                this.ride = null
                this.rideX = null
                this.velocity.zero()
                const pcx = this.playerCenter.x
                const sign = Math.sign(from.x - pcx) || 1
                this.x = pcx + sign * this.w * 3
                this.insidePage()
                const to = this.bodyCenter
                this.emitEvent({
                    k: 'particles',
                    kind: 'path',
                    config: {
                        from: { x: from.x, y: from.y },
                        to: { x: to.x, y: to.y },
                        width: px(15),
                        r: px(5),
                        density: 0.05,
                        color: '#ffffff'
                    }
                })
                this.actionstate.switch('throw_sword')
            }

            dash(type) {
                this.dashHits = new Set()
                this.dashCombo = false
                this.emitEvent({
                    k: 'vfx',
                    type,
                    x: this.bodyCenter.x,
                    y: type === 'on_floor' ? this.y : this.bodyCenter.y,
                    facing: this.facing
                })
                this.emitEvent({ k: 'sound', name: 'enemy_dash' })
                this.emitEvent({ k: 'sound', name: 'enemy_sho' })
            }

            /**
             * exlib's Hornet.oncollided: a dash that lands on the player
             * recovers into a run, faces them, and follows with a silk throw
             * after DASH_POST_DURATION. The damage itself is applied by the
             * runtime through the project's Player.damage model.
             */
            dashCollide(player) {
                if (this.dashCombo || this.hp <= 0) return
                this.dashCombo = true
                this.control.move = true
                counter.create(1).wait().then(async () => {
                    if (this.hp <= 0 || this.state === GameObjectState.dead) return
                    this.actionstate.switch('run')
                    const postDashLock = new EventLock()
                    this.actionlock = postDashLock
                    this.facePlayer(player.x)
                    await counter.create(Hornet.DASH_POST_DURATION).wait()
                    if (this.actionlock !== postDashLock) return
                    postDashLock.release()
                    this.actionlock = null
                    if (this.hp <= 0 || this.state === GameObjectState.dead || !this.control.cooldown.silk.ready) return
                    this.control.actions.push('throw_silk')
                    this.control.cooldown.silk.set()
                })
            }

            hurtBoss(amount, x, y, feedback = true) {
                if (this.hp <= 0 || !this.collidable) return false
                const killed = this.hurt(amount)
                // The project's enemies do not gain post-hit invulnerability,
                // and its rifle (0.113 s cadence) would otherwise lose most of
                // its damage to exlib's 15-frame window. Keep only `hurt`'s
                // short hit flash, like Enemy.applyHit does.
                if (feedback) {
                    this.emitEvent({ k: 'sound', name: 'enemy_hurt' })
                    this.emitEvent({ k: 'hit', x, y })
                    this.emitEvent({ k: 'shake' })
                }
                if (!this.nextphase && this.dying) {
                    this.nextphase = true
                    this.control.cooldown.sword.default /= 2
                }
                if (killed || this.hp <= 0) this.die()
                return true
            }

            die() {
                if (this.hp > 0) this.hp = 0
                HornetSound.pause('enemy_run')
                this.emitEvent({ k: 'sound', name: 'enemy_hurt' })
                this.emitEvent({
                    k: 'burst',
                    x: this.bodyCenter.x,
                    y: this.bodyCenter.y,
                    color: '#ffd9d0',
                    amount: 36
                })
                if (this.onDeath) this.onDeath(this)
                this.destroy()
            }

            emitEvent(event) {
                if (this.onEvent) this.onEvent(event)
            }

            render(ctx) {
                const stateName = this.renderState
                // `flash` has no atlas; its statein replaces it with throw_sword
                // on a microtask, so the one frame in between must not load it.
                if (!stateName || stateName === 'flash' || !this.animation) return
                this.renderImage(ctx, getAtlas(stateName), this.animation.value)
                drawHealthBar(ctx, this)
            }

            applyMirror(mirror, arena) {
                this.mirrorState = mirror.state
                this.mirrorX = mirror.x
                this.mirrorY = mirror.y
                this.velocity.set(new Vector2D(mirror.vx || 0, mirror.vy || 0))
                this.facing = mirror.facing === 1 ? 1 : -1
                this.hp = mirror.hp
                this.maxHp = mirror.maxHp
                if (mirror.hit) this.hit = 0.11
                if (arena) this.arena = arena
                if (this.lastMirrorState !== this.mirrorState) {
                    this.lastMirrorState = this.mirrorState
                    this.selectAnimation(this.mirrorState)
                }
                if (this.animation) this.animation.index = Math.max(0, (mirror.anim || 1) - 1)
            }

            mirrorUpdate(delta) {
                this.hit = Math.max(0, this.hit - delta)
                if (this.animation) this.animation.update(delta * 1000)
                const k = Math.min(1, delta * 12)
                this.x += (this.mirrorX - this.x) * k
                this.y += (this.mirrorY - this.y) * k
                if (this.mirrorState === 'run') HornetSound.play('enemy_run')
                else HornetSound.pause('enemy_run')
            }
        }

        // Projectiles
        class HornetThrow extends HornetObject {
            constructor(item, center, size) {
                super(center.x, center.y, size.width, size.height, 1)
                this.item = item
                this.isAttack = true
                this.collidable = true
                this.atlas = getAtlas(item)
                this.animation = null
                this.hitIds = new Set()
                this.arena = { left: 0, right: 1000 }
            }

            mount() {
                this.atlas = getAtlas(this.item)
            }

            setAnimation(loop = true) {
                const count = $('src.enemy')[this.item]
                if (!count) return null
                this.animation = new Animation(count, TUNING.animationDelay, loop)
                this.animation.play()
                return this.animation
            }

            update(delta) {
                super.update(delta)
                if (this.animation) this.animation.update(delta * 1000)
            }

            get reverse() { return false }

            render(ctx) {
                const image = this.atlas && this.atlas.ready
                    ? this.atlas.image(this.animation ? this.animation.value : 1)
                    : null
                if (!image) return
                drawCentered(ctx, image, this.x, this.y, this.reverse)
            }
        }

        class HornetSword extends HornetThrow {
            constructor(center, facing) {
                super('sword', center, HornetSword.SIZE)
                this.kind = 'sword'
                this.id = 'Hornet-sword'
                this.facing = facing
                this.slow = counter.createTimer(HornetSword.SLOW_DURATION)
                this.setAnimation(true)
            }

            update(delta) {
                super.update(delta)
                const speed = this.slow.ready ? 1 : HornetSword.SLOW_RATE
                this.x += this.facing * HornetSword.SPEED * speed * delta
                if (this.x < this.arena.left - 220 || this.x > this.arena.right + 220) this.destroy()
            }

            get reverse() { return this.facing === 1 }

            netState() {
                const speed = this.slow.ready ? 1 : HornetSword.SLOW_RATE
                return {
                    id: this.netId,
                    kind: 'sword',
                    x: Math.round(this.x),
                    y: Math.round(this.y),
                    facing: this.facing,
                    vx: this.facing * HornetSword.SPEED * speed
                }
            }

            /** Shoot the flying sword down: burst of white shards, then vanish. */
            shatter() {
                if (this.state === GameObjectState.dead) return
                this.collidable = false
                this.emitEvent({
                    k: 'particles',
                    kind: 'diffuse',
                    config: {
                        center: { x: this.x, y: this.y },
                        number: 14,
                        duration: 45,
                        angle: 0,
                        amplitude: Math.PI,
                        r: px(1.6),
                        v: 7,
                        d: px(12),
                        color: '#dff4ff'
                    }
                })
                this.emitEvent({ k: 'hit', x: this.x, y: this.y })
                this.destroy()
            }
        }

        const HornetBarbState = Object.freeze({
            thrown: 'thrown',
            idle: 'idle',
            aim: 'aim',
            dash: 'dash',
            break: 'break'
        })

        class HornetBarb extends HornetThrow {
            constructor(center, target) {
                super('barb_loose', center, HornetBarb.SIZE)
                this.kind = 'barb'
                this.id = 'Hornet-barb'
                this.start = center.clone()
                const offset = target.sub(center)
                this.toward = offset.mag > 0 ? offset.unit() : new Vector2D(0, -1)
                this.dist = offset.mag
                this.progress = 0
                this.stage = HornetBarbState.thrown
                this.done = false
                this.waiter = null
                this.setAnimation(true)
            }

            waitFor(duration, advance) {
                const waiter = counter.create(duration)
                this.waiter = waiter
                void waiter.wait().then(stopped => {
                    if (stopped || this.waiter !== waiter) return
                    this.waiter = null
                    if (this.state === GameObjectState.mounted) advance()
                })
            }

            cancelWait() {
                if (!this.waiter) return
                this.waiter.stop()
                this.waiter.finish()
                this.waiter = null
            }

            destroy() {
                this.cancelWait()
                super.destroy()
            }

            thrown(delta) {
                if (this.done) return
                const step = HornetBarb.SPEED * delta
                if (this.progress + step >= this.dist) {
                    this.x = this.start.x + this.toward.x * this.dist
                    this.y = this.start.y + this.toward.y * this.dist
                    this.start = new Vector2D(this.x, this.y)
                    this.progress = 0
                    this.done = true
                    this.waitFor(HornetBarb.PRE_IDLE_DURATION, () => {
                        this.done = false
                        this.stage = HornetBarbState.idle
                        const duration = Math.floor(HornetBarb.IDLE_DURATION_C + HornetBarb.IDLE_DURATION_AMP * Random.wave())
                        this.waitFor(Math.max(1, duration), () => {
                            this.done = true
                        })
                    })
                } else {
                    this.progress += step
                    const process = this.progress / this.dist
                    const distance = this.dist * process * process
                    this.x = this.start.x + this.toward.x * distance
                    this.y = this.start.y + this.toward.y * distance
                }
            }

            idle(delta) {
                if (this.done) {
                    this.y = this.start.y
                    this.stage = HornetBarbState.aim
                    this.done = false
                    this.waitFor(HornetBarb.AIM_DURATION, () => {
                        this.done = true
                    })
                    return
                }
                this.progress += delta * 1000
                this.y = this.start.y + HornetBarb.AMPLITUDE.y *
                    Math.sin((this.progress / HornetBarb.AMPLITUDE_PERIOD) * Math.PI * 2)
            }

            aim() {
                if (this.done) {
                    this.x = this.start.x
                    this.stage = HornetBarbState.dash
                    const target = server.pull('player-center')
                    const offset = target.sub(this.start)
                    this.toward = offset.mag > 0 ? offset.unit() : new Vector2D(0, 1)
                    this.progress = Math.E
                    return
                }
                this.x = this.start.x + HornetBarb.AMPLITUDE.x * Random.wave()
            }

            dash(delta) {
                const speed = HornetBarb.SPEED * Math.log(this.progress)
                this.x += this.toward.x * speed * delta
                this.y += this.toward.y * speed * delta
                if (this.x + this.w / 2 < this.arena.left || this.x - this.w / 2 > this.arena.right
                    || this.y + this.h / 2 < 0 || this.y - this.h / 2 > H) {
                    this.destroy()
                }
                this.progress += 6 * delta
            }

            blockAtPlatform(fromX, fromY) {
                if (!this.collidable || this.state !== GameObjectState.mounted ||
                    (fromX === this.x && fromY === this.y)) return
                const dx = this.w / 2
                const dy = this.h / 2
                let contact = Infinity
                for (const platform of worldState.platforms) {
                    contact = Math.min(contact, slabContact(fromX, fromY, this.x, this.y, {
                        x: platform.x - dx, y: platform.y - dy,
                        w: platform.w + this.w, h: platform.h + this.h
                    }))
                }
                if (!Number.isFinite(contact)) return
                this.x = fromX + (this.x - fromX) * contact
                this.y = fromY + (this.y - fromY) * contact
                void this.break()
            }

            async break() {
                this.cancelWait()
                this.stage = HornetBarbState.break
                this.item = 'barb_break'
                this.id = 'barb-break'
                this.collidable = false
                this.emitEvent({ k: 'sound', name: 'barb_break' })
                this.emitEvent({
                    k: 'particles',
                    kind: 'diffuse',
                    config: {
                        center: { x: this.x, y: this.y },
                        number: 10,
                        duration: 60,
                        angle: 0,
                        amplitude: Math.PI,
                        r: px(1),
                        v: 5,
                        d: px(10),
                        color: '#ffffff'
                    }
                })
                this.atlas = getAtlas('barb_break')
                this.setAnimation(false)
                if (this.animation) await this.animation.play()
                this.destroy()
            }

            update(delta) {
                super.update(delta)
                const canHitPlatform = this.stage !== HornetBarbState.break
                const fromX = this.x
                const fromY = this.y
                switch (this.stage) {
                    case HornetBarbState.thrown: this.thrown(delta); break
                    case HornetBarbState.idle: this.idle(delta); break
                    case HornetBarbState.aim: this.aim(); break
                    case HornetBarbState.dash: this.dash(delta); break
                }
                if (canHitPlatform) this.blockAtPlatform(fromX, fromY)
            }

            netState() {
                return {
                    id: this.netId,
                    kind: 'barb',
                    x: Math.round(this.x),
                    y: Math.round(this.y),
                    stage: this.stage
                }
            }
        }

        class HornetSilk extends HornetThrow {
            constructor(center) {
                super('silk', center, HornetSilk.SIZE)
                this.kind = 'silk'
                this.id = 'Hornet-silk'
                this._then = null
                this.setAnimation(true)
                counter.create(HornetSilk.DURATION).wait().then(() => this.destroy())
            }

            then(fn) { this._then = fn }

            ondestroyed() {
                if (this._then) {
                    const fn = this._then
                    this._then = null
                    fn()
                }
            }

            netState() {
                return {
                    id: this.netId,
                    kind: 'silk',
                    x: Math.round(this.x),
                    y: Math.round(this.y)
                }
            }
        }

        class HornetDashVFX extends HornetObject {
            constructor(type, center, facing) {
                super(center.x, center.y, 10, 10, 1)
                this.isEffect = true
                this.collidable = false
                this.type = type
                this.center = center.clone()
                this.facing = facing
                const count = $('src.enemy')['vfx_dash_' + type] || 1
                this.animation = new Animation(count, TUNING.shortAnimationDelay, false)
                this.animation.play()
            }

            update(delta) {
                super.update(delta)
                if (this.animation) this.animation.update(delta * 1000)
                if (!this.animation || this.animation.paused) this.destroy()
            }

            render(ctx) {
                const atlas = getAtlas('vfx_dash_' + this.type)
                const image = atlas && atlas.ready && this.animation ? atlas.image(this.animation.value) : null
                if (!image) return
                if (this.type === 'on_floor') drawBottom(ctx, image, this.center.x, this.center.y, this.facing, false)
                else drawCentered(ctx, image, this.center.x, this.center.y, this.facing === 1)
            }
        }

        // Hornet AI, ported from control.ts. `controlZero` is intentionally
        // dropped: the project's Player and InputController own the player.
        // Probabilities written per 60 fps frame are rescaled per delta.
        const TARGET_WIDTH = 30
        /** Pause (ms) spent walking after each committed attack. */
        const ATTACK_PAUSE = framesToMs(15)
        /** Floor dash / jump cooldowns; exlib had neither, so it spammed both. */
        const DASH_COOLDOWN = framesToMs(100)
        const JUMP_COOLDOWN = framesToMs(110)

        class HornetController {
            constructor() {
                this.delta = 0
                this.holding = { move: { last: false, frame: 0 }, jump: 0 }
                this.airdash = counter.createTimer(framesToMs(240))
                this.flashing = counter.createTimer(framesToMs(600))
                this.dashtimer = counter.createTimer(DASH_COOLDOWN)
                this.jumptimer = counter.createTimer(JUMP_COOLDOWN)
                this.retreatlock = 0
                this.pacelock = 0
                this.paceToward = true
                this.paceFacing = false
            }

            /** Scale a per-60fps-frame probability to this delta. */
            chance(p) {
                return 1 - Math.pow(1 - p, this.delta * FPS)
            }

            roll(action, p) {
                return Random.run(action, this.chance(p))
            }

            update(delta, target, boss) {
                this.delta = delta
                const dtMs = delta * 1000
                this.holding.jump += dtMs
                this.holding.move.frame += dtMs

                if (boss.dead || target.dead) {
                    boss.control.move = false
                    return
                }

                if (boss.onground && this.holding.jump > framesToMs(120)) boss.control.jump = 'waiting'

                if (boss.control.actions.length) {
                    boss.control.move = false
                    return
                }

                if (boss.actionlock) return

                if (this.retreatlock > 0) {
                    this.retreatlock -= dtMs
                    boss.control.move = true
                    return
                }

                const dx = Math.abs(boss.center.x - target.center.x)
                const dy = Math.abs(boss.center.y - target.center.y)
                const distance = Math.sqrt(dx * dx + dy * dy)
                const dying = boss.dying
                const silkline = HornetSilk.SIZE.width / 2
                const comboline = HornetSilk.SIZE.width
                const combo = []

                // Facing is only decided when an action starts, never every
                // frame. The old code recomputed it each tick, which made the
                // sprite flip constantly whenever the player crossed her.
                const pause = () => {
                    this.pacelock = ATTACK_PAUSE
                    this.paceToward = dx > 150
                    this.paceFacing = false
                }

                const tryJump = () => {
                    if (!this.jumptimer.ready) return
                    if (boss.control.jump === 'waiting') {
                        this.jumptimer.set()
                        boss.control.jump = 'ready'
                        this.holding.jump = 0
                        pause()
                    }
                }
                const step = toward => { boss.control.move = toward }

                if (boss.onground && target.onground && target.center.y < boss.center.y - 45 &&
                    dx < 225 && this.jumptimer.ready && boss.control.jump === 'waiting') {
                    boss.faceTowards(target.center.x)
                    step(dx > 30)
                    tryJump()
                    return
                }

                const walk = () => {
                    // Stop short of the player instead of pacing through her;
                    // crossing the centre line is what made the facing flip.
                    if (boss.onground && dx < 20) {
                        boss.control.move = false
                        this.holding.move.last = false
                        this.holding.move.frame = 0
                        return
                    }
                    if (this.holding.move.last !== boss.control.move) this.holding.move.frame = 0
                    if (this.roll(() => { boss.control.move = false }, 0.1)) {
                        this.holding.move.last = boss.control.move
                        this.holding.move.frame = 0
                    } else if (this.holding.move.frame > framesToMs(10)
                        && this.roll(() => {
                            boss.faceTowards(target.center.x)
                            boss.control.move = true
                        }, 0.4)) {
                        this.holding.move.last = boss.control.move
                        this.holding.move.frame = 0
                    }
                }

                const sword = () => {
                    if (!boss.control.cooldown.sword.ready) return false
                    combo.push('throw_sword')
                    boss.control.cooldown.sword.set()
                    pause()
                    step(false)
                    return true
                }

                const barb = () => {
                    if (!boss.control.cooldown.barb.ready) return false
                    combo.push('throw_barb')
                    boss.control.cooldown.barb.set()
                    boss.faceTowards(target.center.x)
                    pause()
                    step(false)
                    return true
                }

                const silk = p => {
                    if (distance > silkline) return false
                    if (!boss.control.cooldown.silk.ready) return false
                    if (!this.roll(() => {
                        combo.push('throw_silk')
                        boss.control.cooldown.silk.set()
                        pause()
                    }, p)) return false
                    step(false)
                    return true
                }

                const dive = () => {
                    if (!this.airdash.ready) return false
                    const offset = target.center.sub(boss.center)
                    // Project y grows downward: the target must be below.
                    if (offset.y <= 0) return false
                    const side = offset.x > 0 ? 1 : -1
                    const along = (offset.x * side + offset.y) / Math.SQRT2
                    const aside = Math.abs(-offset.y * side + offset.x) / Math.SQRT2
                    if (along <= 0 || along > HornetSilk.SIZE.width * 2) return false
                    if (aside > (boss.w + TARGET_WIDTH) / 2) return false
                    combo.push('dash_in_air')
                    this.airdash.set()
                    boss.faceTowards(target.center.x)
                    pause()
                    step(false)
                    return true
                }

                const dash = p => {
                    if (!boss.onground || !this.dashtimer.ready) return false
                    if (!this.roll(() => {
                        combo.push('dash_on_floor')
                        this.dashtimer.set()
                        boss.faceTowards(target.center.x)
                        pause()
                    }, p)) return false
                    step(false)
                    return true
                }

                const flash = p => {
                    if (!boss.onground || !target.onground) return false
                    if (!this.flashing.ready) return false
                    if (dx < comboline) return false
                    if (!this.roll(() => {
                        combo.push('flash')
                        this.flashing.set()
                        pause()
                    }, p)) return false
                    step(false)
                    return true
                }

                const retreat = p => {
                    const away = boss.center.x < target.center.x
                    const edge = away
                        ? boss.center.x - boss.w / 2 < boss.arena.left + 10
                        : boss.center.x + boss.w / 2 - boss.arena.right > -10
                    if (edge) return false
                    if (!this.roll(() => { this.retreatlock = framesToMs(30) }, p)) return false
                    boss.face(away)
                    boss.control.move = true
                    return true
                }

                const melee = () => {
                    if (retreat(0.05)) return
                    if (dash(dying ? 0.3 : 0.2)) return
                    if (sword()) return
                    if (this.roll(tryJump, dying ? 0.15 : 0.09)) return
                    if (barb()) return
                    if (silk(dying ? 0.1 : 0.06)) return
                    walk()
                }

                const mid = () => {
                    if (sword()) return
                    if (this.roll(tryJump, 0.08)) return
                    if (dash(dying ? 0.4 : 0.2)) return
                    if (flash(0.2)) return
                    if (barb()) return
                    if (dying && dash(0.45)) return
                    walk()
                }

                const far = () => {
                    if (flash(dying ? 0.3 : 0.1)) return
                    if (this.roll(tryJump, 0.08)) return
                    if (barb()) return
                    walk()
                }

                const air = () => {
                    if (dive()) return
                    if (silk(dying ? 0.09 : 0.055)) return
                    step(dx > silkline)
                }

                // After any attack, visibly walk instead of immediately
                // rolling the next one, so the boss spends more time moving.
                if (this.pacelock > 0) {
                    this.pacelock -= dtMs
                    if (boss.onground) {
                        // Turn once at the start of the walk phase, then hold
                        // that facing for the whole pause. The direction was
                        // chosen when the attack landed.
                        if (!this.paceFacing) {
                            this.paceFacing = true
                            if (this.paceToward) boss.faceTowards(target.center.x)
                            else boss.faceTowards(boss.center.x * 2 - target.center.x)
                        }
                        boss.control.move = this.paceToward ? dx > 60 : true
                    } else {
                        step(dx > silkline)
                    }
                    return
                }

                if (!boss.onground) air()
                else if (dx < silkline) melee()
                else if (dx < comboline) mid()
                else far()

                boss.control.actions = combo.reverse()
            }
        }

        // Guest-side visual mirror. Guests never simulate damage or AI.
        class MirrorAttack {
            constructor(kind) {
                this.kind = kind
                this.id = 0
                this.x = 0
                this.y = 0
                this.targetX = 0
                this.targetY = 0
                this.facing = -1
                this.vx = 0
                this.item = ''
                this.animation = null
                this.atlas = null
                this.stage = ''
                this.fresh = true
            }

            setItem(item) {
                if (this.item === item) return
                this.item = item
                this.atlas = getAtlas(item)
                const count = $('src.enemy')[item]
                if (!count) return
                this.animation = new Animation(count, TUNING.animationDelay, item !== 'barb_break')
                this.animation.play()
            }

            apply(data) {
                this.id = data.id
                this.targetX = data.x
                this.targetY = data.y
                if (data.facing) this.facing = data.facing
                this.vx = data.vx || 0
                if (this.kind === 'sword') this.setItem('sword')
                else if (this.kind === 'barb') {
                    this.stage = data.stage || ''
                    this.setItem(this.stage === 'break' ? 'barb_break' : 'barb_loose')
                } else this.setItem('silk')
                if (this.fresh) {
                    this.x = this.targetX
                    this.y = this.targetY
                    this.fresh = false
                }
            }

            update(delta) {
                if (this.kind === 'sword') this.x += this.vx * delta
                const k = Math.min(1, delta * 10)
                this.x += (this.targetX - this.x) * k
                this.y += (this.targetY - this.y) * k
                if (this.animation) this.animation.update(delta * 1000)
            }

            render(ctx) {
                const image = this.atlas && this.atlas.ready && this.animation
                    ? this.atlas.image(this.animation.value)
                    : null
                if (!image) return
                drawCentered(ctx, image, this.x, this.y, this.kind === 'sword' && this.facing === 1)
            }
        }

        // Runtime: level lifecycle, host simulation and guest mirroring.
        class HornetRuntime {
            constructor(context) {
                this.context = context
                this.game = null
                this.attached = false
                this.warnedNoGame = false
                this.counter = counter
                this.boss = null
                this.controller = null
                this.attacks = []
                this.effects = []
                this.mirrorAttacks = []
                this.targetId = null
                this.targetTimer = 0
                this.attackSeq = 0
                this.netTimer = 0
                this.pendingSpawn = false
                this.deathHandled = false
                currentRuntime = this
                this.ensureGame()
            }

            ensureGame(context = this.context) {
                if (context) this.context = context
                if (this.game) return this.game
                this.game = resolveGame(this.context)
                if (this.game && !this.attached) {
                    this.attached = true
                    const game = this.game
                    soundMuted = () => Boolean(game.muted || (game.audio && game.audio.isMuted))
                    worldState.platforms = game.platforms || []
                }
                if (!this.game && !this.warnedNoGame) {
                    this.warnedNoGame = true
                    console.warn('[hornet] 等待游戏实例，稍后重试')
                }
                return this.game
            }

            get connected() {
                return Boolean(this.context && this.context.net && this.context.net.connected)
            }

            get isHost() {
                return this.connected && this.context.net.role === 'host'
            }

            get isGuest() {
                return this.connected && this.context.net.role === 'guest'
            }

            enterLevel(levelIndex) {
                this.ensureGame()
                this.clearWorld()
                // Only a solo client or the host owns the boss. A guest waits
                // for the first snapshot instead of spawning a second copy.
                const maySimulate = !this.connected || this.context.net.role === 'host'
                this.pendingSpawn = levelIndex >= 0 && this.game?.level?.[windRegion] === 'arena' && maySimulate
                if (this.isHost) this.publish(0, true)
            }

            clearWorld() {
                HornetSound.pause('enemy_run')
                // Recycle particle pools and let silk callbacks settle before
                // the boss reference goes away.
                for (const attack of this.attacks) {
                    try { attack.destroy(); GameObject.filter(attack) } catch { /* ignore */ }
                }
                for (const effect of this.effects) {
                    try { effect.destroy(); GameObject.filter(effect) } catch { /* ignore */ }
                }
                if (this.boss) {
                    try { this.boss.destroy() } catch { /* ignore */ }
                }
                this.boss = null
                this.controller = null
                this.attacks = []
                this.effects = []
                this.mirrorAttacks = []
                this.targetId = null
                this.targetTimer = 0
                this.attackSeq = 0
                this.netTimer = 0
                this.deathHandled = false
                this.pendingSpawn = false
            }

            despawn() {
                this.clearWorld()
                if (this.isHost) this.publish(0, true)
            }

            spawn() {
                this.ensureGame()
                if (!this.game || this.isGuest || this.boss) return
                if (this.connected && this.context.net.role !== 'host') return
                if (this.game.level?.[windRegion] !== 'arena') return
                // Start loading the atlases but do not block the boss on them:
                // render skips an atlas until it is ready, so a slow local file
                // cannot keep the fight from starting.
                preloadAtlases()

                const game = this.game
                const levelEnd = game.level ? game.level.end : (game.camera ? game.camera.x : 0) + game.width
                // Hornet may roam the whole level, not just the starting
                // screen. `view` below still tracks the camera for attacks
                // that are authored as a spread across the visible area.
                const arena = { left: 0, right: levelEnd }
                const spawnFrom = this.game.sections[0].spawn
                let x = bound(spawnFrom + (TUNING.init.position.x - 520), arena.left + 80, arena.right - 80)
                for (let index = 0; index < 24 && !game.isFloor(x, 44); index++) x -= 24
                x = bound(x, arena.left + 60, arena.right - 60)

                const boss = new Hornet(x, GROUND)
                game.scaleCoopBossHealth?.(boss)
                boss.arena = arena
                boss.view = this.viewBounds()
                boss.face(true)
                boss.onEvent = event => this.emitEvent(event)
                boss.onDeath = dead => this.onBossDeath(dead)
                boss.mount()
                boss.state = GameObjectState.mounted
                this.boss = boss
                this.controller = new HornetController()
                this.deathHandled = false
                worldState.playerCenter = boss.bodyCenter
                if (this.isHost) this.publish(0, true)
            }

            update(context, delta) {
                if (context) this.context = context
                this.counter.update(delta * 1000)
                this.ensureGame(context)
                if (!this.game) return
                // Section switching rebuilds the level arrays; keep the seam
                // pointing at the current platform list.
                worldState.platforms = this.game.platforms || []

                if (this.pendingSpawn && !this.isGuest) {
                    this.pendingSpawn = false
                    void this.spawn()
                }

                if (this.isGuest) {
                    // A guest never owns the boss, even if it was attached
                    // before the room role settled.
                    this.pendingSpawn = false
                    if (!this.connected) {
                        this.clearMirror()
                        return
                    }
                    this.updateGuest(delta)
                    this.updateEffects(delta)
                    this.cleanupWorld()
                    return
                }

                // A guest whose host vanished must not run the mirror as AI.
                // Drop it but keep the local effects alive so they can finish.
                if (this.boss && this.boss.mirror) this.clearMirror()

                this.updateHost(delta)
                this.updateEffects(delta)
                this.cleanupWorld()
                this.publish(delta)
            }

            /** The camera window, used as the spread span for barb volleys. */
            viewBounds() {
                const game = this.game
                if (!game) return null
                const left = Math.max(0, game.camera ? game.camera.x : 0)
                const levelEnd = game.level ? game.level.end : left + game.width
                return { left, right: Math.min(levelEnd, left + game.width) }
            }

            /**
             * Host-only combatant lock. Keeps the current target while it is
             * alive, then rotates to another nearby player so a co-op guest is
             * not ignored (or permanently focused) for the whole fight.
             */
            selectTarget(delta) {
                const boss = this.boss
                const all = this.game.combatants()
                const standing = all.filter(player => !player.dead)
                const pool = standing.length ? standing : all
                this.targetTimer -= delta
                let raw = pool.find(player => player.id === this.targetId) || null
                if (!raw || this.targetTimer <= 0) {
                    raw = this.pickLockTarget(pool)
                    this.targetId = raw ? raw.id : null
                    this.targetTimer = TARGET_LOCK
                }
                return raw
            }

            pickLockTarget(pool) {
                if (!pool.length) return null
                const boss = this.boss
                const near = pool.filter(player => Math.abs(player.x - boss.x) <= TARGET_RANGE)
                const candidates = near.length ? near : pool
                // Rotate to a different player when one is available.
                const others = candidates.filter(player => player.id !== this.targetId)
                const pick = others.length ? others : candidates
                return pick[Math.floor(Math.random() * pick.length)]
            }

            updateHost(delta) {
                if (!this.boss) return
                this.game.scaleCoopBossHealth?.(this.boss)
                if (this.boss.hp <= 0) {
                    this.onBossDeath(this.boss)
                    return
                }

                const game = this.game
                const raw = this.selectTarget(delta)
                const target = raw
                    ? {
                        dead: raw.dead,
                        onground: raw.y >= GROUND - 40 || worldState.platforms.some(platform =>
                            Math.abs(raw.y - platform.y) < 2 && raw.x >= platform.x - 8 && raw.x <= platform.x + platform.w + 8),
                        center: new Vector2D(raw.x, raw.y - (raw.prone ? 8 : 23))
                    }
                    : {
                        dead: false,
                        onground: true,
                        center: this.boss.bodyCenter
                    }
                worldState.playerCenter = target.center
                this.boss.view = this.viewBounds()

                if (this.controller) this.controller.update(delta, target, this.boss)
                this.boss.update(delta)
                this.handleBossContact()
                this.updateAttacks(delta)
                this.handleBossHits()
                this.handleSwordHits()
                this.handleBarbHits()
                this.handleAttackHits()
            }

            /**
             * Hornet's body hurts a player it dashes into, matching the
             * project's contact damage (`Player.damage('', '首领碰撞')`).
             * Once per player per dash; the exlib follow-up combo also fires.
             */
            handleBossContact() {
                const boss = this.boss
                if (!boss || boss.hp <= 0 || !boss.dashing) return
                const box = bossBodyBox(boss)
                for (const player of this.game.combatants()) {
                    if (player.dead || boss.dashHits.has(player.id)) continue
                    if (!overlaps(box, playerBox(player))) continue
                    boss.dashHits.add(player.id)
                    this.damagePlayer(player, '大黄蜂·冲刺')
                    this.emitEvent({ k: 'hit', x: player.x, y: player.y - 23 })
                    boss.dashCollide(player)
                }
            }

            updateAttacks(delta) {
                for (const attack of this.attacks) {
                    if (attack.state === GameObjectState.mounted) attack.update(delta)
                }
            }

            updateEffects(delta) {
                for (const effect of this.effects) {
                    if (effect.state === GameObjectState.mounted) effect.update(delta)
                }
            }

            /** Player projectiles against the boss. Host only. */
            handleBossHits() {
                const boss = this.boss
                if (!boss || !boss.collidable || boss.hp <= 0) return
                const box = bossBodyBox(boss)
                let feedback = true
                for (const shot of this.game.shots) {
                    if (shot.hostile || shot.mirror || shot.life <= 0) continue
                    if (!pointInBox(shot.x, shot.y, box)) continue
                    shot.life = 0
                    boss.hurtBoss(shot.rocket ? 8 : shot.power, shot.x, shot.y, feedback)
                    feedback = false
                    if (boss.hp <= 0 || !boss.collidable) break
                }
            }

            /** Player shots can shoot a flying sword down. Host only. */
            handleSwordHits() {
                for (const attack of this.attacks) {
                    if (attack.kind !== 'sword' || !attack.collidable) continue
                    if (attack.state !== GameObjectState.mounted) continue
                    const box = attackBox(attack)
                    for (const shot of this.game.shots) {
                        if (shot.hostile || shot.mirror || shot.life <= 0) continue
                        if (!pointInBox(shot.x, shot.y, box)) continue
                        shot.life = 0
                        attack.shatter()
                        break
                    }
                }
            }

            /**
             * Player projectiles can break a landed barb, matching exlib's
             * HornetBarb.oncollided: barbs still flying to their target are
             * immune, and the break animation itself cannot be re-hit.
             */
            handleBarbHits() {
                for (const attack of this.attacks) {
                    if (attack.kind !== 'barb') continue
                    if (attack.stage === 'thrown' || attack.stage === 'break' || !attack.collidable) continue
                    const box = attackBox(attack)
                    for (const shot of this.game.shots) {
                        if (shot.hostile || shot.mirror || shot.life <= 0) continue
                        if (!pointInBox(shot.x, shot.y, box)) continue
                        shot.life = 0
                        attack.collidable = false
                        void attack.break()
                        this.emitEvent({ k: 'hit', x: attack.x, y: attack.y })
                        break
                    }
                }
            }

            /** Boss projectiles against every standing player. Host only. */
            handleAttackHits() {
                const combatants = this.game.combatants()
                for (const attack of [...this.attacks]) {
                    if (!attack.collidable || attack.state !== GameObjectState.mounted) continue
                    if (attack.kind === 'silk') continue
                    const box = attackBox(attack)
                    for (const player of combatants) {
                        if (player.dead || attack.hitIds.has(player.id)) continue
                        if (!overlaps(box, playerBox(player))) continue
                        attack.hitIds.add(player.id)
                        this.damagePlayer(player, attack.kind === 'sword' ? '大黄蜂·飞剑' : '大黄蜂·棘刺')
                        this.emitEvent({ k: 'hit', x: attack.x, y: attack.y })
                        if (attack.kind === 'sword' && attack.slow) attack.slow.set()
                        if (attack.kind === 'barb') {
                            attack.collidable = false
                            void attack.break()
                            break
                        }
                    }
                }
            }

            damagePlayer(player, source) {
                const game = this.game
                if (player.id === game.net.id) {
                    // Empty cause keeps Player's own i-frame rule: one shield
                    // segment per 1.2 s, exactly like enemy bullets and contact
                    // damage in the project. Passing a cause would bypass it.
                    game.player.damage('', source)
                    return
                }
                // The stock `sendDamage` addresses a peer by player id, which is
                // not the PeerJS connection id. Broadcast on the mod channel and
                // let the target guest apply it to its own body instead.
                if (game.net.isHost && this.context) {
                    this.context.net.send(CH_DAMAGE, { target: player.id, source })
                }
            }

            register(object) {
                if (!object) return
                if (object.state === GameObjectState.born) {
                    object.state = GameObjectState.mounted
                    const mounted = object.mount()
                    if (mounted && mounted.catch) mounted.catch(() => undefined)
                }
                if (object.isEffect || object.isAttack) {
                    object.onEvent = event => this.emitEvent(event)
                }
                if (object.isAttack) {
                    if (!object.netId) object.netId = ++this.attackSeq
                    this.attacks.push(object)
                } else if (object.isEffect) {
                    this.effects.push(object)
                }
            }

            cleanupWorld() {
                for (const object of [...this.attacks, ...this.effects]) {
                    if (object.state === GameObjectState.dead) GameObject.filter(object)
                }
                this.attacks = this.attacks.filter(object =>
                    object.state !== GameObjectState.destroyed && object.state !== GameObjectState.freed)
                this.effects = this.effects.filter(object =>
                    object.state !== GameObjectState.destroyed && object.state !== GameObjectState.freed)
            }

            burst(x, y, color, amount) {
                if (this.context && this.context.spawnBurst) this.context.spawnBurst(x, y, color, amount)
                else if (this.game && this.game.spawnBurst) this.game.spawnBurst(x, y, color, amount)
            }

            onBossDeath(boss) {
                if (this.deathHandled) return
                this.deathHandled = true
                if (this.context && this.context.addScore) this.context.addScore(1000)
                else if (this.game.awardScore) this.game.awardScore(1000)
                this.game.kills++
                this.game.events.emit('enemy:killed', 'boss', boss.x, boss.y)
                this.emitEvent({ k: 'notice', text: '大黄蜂已被击破', seconds: 3 })
                HornetSound.pause('enemy_run')
                this.boss = null
                this.attacks = []
                if (this.isHost) this.publish(0, true)
            }

            publish(delta = 0, force = false) {
                if (!this.context || !this.context.net.connected || !this.isHost) return
                if (!force) {
                    this.netTimer += delta
                    if (this.netTimer < NET_RATE) return
                }
                this.netTimer = 0
                this.context.net.send(CH_STATE, this.snapshot())
            }

            snapshot() {
                const boss = this.boss
                return {
                    level: this.game.levelIndex,
                    alive: Boolean(boss) && boss.hp > 0 && boss.state !== GameObjectState.dead,
                    arena: boss ? boss.arena : null,
                    boss: boss
                        ? {
                            x: Math.round(boss.x),
                            y: Math.round(boss.y),
                            vx: boss.velocity.x,
                            vy: boss.velocity.y,
                            hp: boss.hp,
                            maxHp: boss.maxHp,
                            state: boss.actionstate.current,
                            facing: boss.facing,
                            anim: boss.animation ? boss.animation.value : 1,
                            hit: boss.hit > 0
                        }
                        : null,
                    attacks: boss && boss.hp > 0
                        ? this.attacks.map(attack => attack.netState()).filter(Boolean)
                        : []
                }
            }

            receive(channel, data) {
                if (!this.isGuest) return
                if (!data || typeof data !== 'object') return
                if (channel === CH_STATE) this.applyState(data)
                else if (channel === CH_EVENT) this.playEvent(data)
                else if (channel === CH_DAMAGE) this.applyDamage(data)
            }

            applyDamage(data) {
                if (!this.game || data.target !== this.game.net.id) return
                // Same rule as the host side: no cause, so the guest's own
                // 1.2 s shield invincibility is not bypassed.
                if (!this.game.player.dead) this.game.player.damage('', data.source || '大黄蜂')
            }

            applyState(data) {
                if (!this.game || data.level !== this.game.levelIndex) return
                if (!data.alive || !data.boss) {
                    this.clearMirror()
                    return
                }
                if (!this.boss || !this.boss.mirror) this.createMirrorBoss(data)
                this.boss.applyMirror(data.boss, data.arena)
                this.applyMirrorAttacks(data.attacks)
            }

            createMirrorBoss(data) {
                const boss = new Hornet(data.boss.x, data.boss.y)
                boss.mirror = true
                boss.arena = data.arena || { left: 0, right: this.game.width }
                boss.mount()
                boss.state = GameObjectState.mounted
                this.boss = boss
                this.controller = null
                this.deathHandled = false
            }

            applyMirrorAttacks(list) {
                const seen = new Set()
                for (const data of list || []) {
                    if (!data || data.id == null) continue
                    seen.add(data.id)
                    let attack = this.mirrorAttacks.find(item => item.id === data.id)
                    if (!attack) {
                        attack = new MirrorAttack(data.kind)
                        this.mirrorAttacks.push(attack)
                    }
                    attack.apply(data)
                }
                this.mirrorAttacks = this.mirrorAttacks.filter(attack => seen.has(attack.id))
            }

            clearMirror() {
                HornetSound.pause('enemy_run')
                this.boss = null
                this.mirrorAttacks = []
                this.controller = null
            }

            updateGuest(delta) {
                if (this.boss) this.boss.mirrorUpdate(delta)
                for (const attack of this.mirrorAttacks) attack.update(delta)
            }

            emitEvent(event) {
                this.playEvent(event)
                if (this.isHost) this.context.net.send(CH_EVENT, event)
            }

            playEvent(event) {
                if (!event || !this.game) return
                const game = this.game
                switch (event.k) {
                    case 'sound':
                        HornetSound.play(event.name)
                        break
                    case 'vfx':
                        this.register(new HornetDashVFX(
                            event.type,
                            new Vector2D(event.x, event.y),
                            event.facing
                        ))
                        break
                    case 'burst':
                        this.burst(event.x, event.y, event.color || '#ffffff', event.amount || 8)
                        break
                    case 'particles': {
                        const config = event.config || {}
                        let system = null
                        if (event.kind === 'diffuse' && config.center) {
                            system = new DiffusingParticleSystem({
                                ...config,
                                center: new Vector2D(config.center.x, config.center.y)
                            })
                        } else if (event.kind === 'path' && config.from && config.to) {
                            system = new ShrinkingPathParticleSystem({
                                ...config,
                                from: new Vector2D(config.from.x, config.from.y),
                                to: new Vector2D(config.to.x, config.to.y)
                            })
                        }
                        if (system) this.register(system)
                        break
                    }
                    case 'trail':
                        for (let index = 0; index <= 6; index++) {
                            const process = index / 6
                            this.burst(
                                event.from.x + (event.to.x - event.from.x) * process,
                                event.from.y + (event.to.y - event.from.y) * process,
                                event.color || '#ffffff',
                                3
                            )
                        }
                        break
                    case 'hit':
                        this.burst(event.x, event.y, '#ffffff', 10)
                        break
                    case 'shake':
                        if (game.camera && game.camera.shake) {
                            game.camera.shake(event.magnitude || 4, event.duration || 0.16, event.interval || 0.035)
                        }
                        break
                    case 'notice':
                        if (game.director) game.director.notice(event.text, event.seconds || 2)
                        break
                }
            }

            render(ctx) {
                const view = this.viewBounds()
                if (!view) return
                const { left, right } = view
                const visible = object => {
                    const margin = Math.max(96, object.w || 0)
                    return object.x + margin >= left && object.x - margin <= right
                }
                for (const effect of this.effects) {
                    if (effect.state === GameObjectState.mounted) effect.render(ctx)
                }
                if (!this.boss) return
                if (this.boss.mirror) {
                    for (const attack of this.mirrorAttacks) {
                        if (visible(attack)) attack.render(ctx)
                    }
                } else {
                    for (const attack of this.attacks) {
                        if (attack.state === GameObjectState.mounted && visible(attack)) attack.render(ctx)
                    }
                }
                if (visible(this.boss)) this.boss.render(ctx)
            }
        }

        function resolveGame(context) {
            const app = globalThis.yuelu
            const game = (app && app.game) || (context && context.game && context.game.game) || null
            if (!game) return null
            if (!game.player || !game.camera || !game.events || !game.net) return null
            return game
        }

        // Static tuning (mirrors the exlib @config fields)
        Hornet.INIT = TUNING.init
        Hornet.DYING = TUNING.dying
        Hornet.BARB_NUMBER = TUNING.barb.number
        Hornet.BARB_HEIGHT_C = TUNING.barb.initHeightC
        Hornet.BARB_HEIGHT_AMP = TUNING.barb.initHeightAmp
        Hornet.COOLDOWN = TUNING.cooldown
        Hornet.SPEED_RUN = TUNING.speed.run
        Hornet.SPEED_JUMP = TUNING.speed.jump
        Hornet.SPEED_DASH = TUNING.speed.dash
        Hornet.DASH_POST_DURATION = TUNING.dashPost

        HornetSword.SIZE = TUNING.sword.size
        HornetSword.SPEED = TUNING.sword.speed
        HornetSword.THROW_FRAME = TUNING.sword.throwFrame
        HornetSword.SLOW_DURATION = TUNING.sword.slowDuration
        HornetSword.SLOW_RATE = TUNING.sword.slowRate

        HornetBarb.SIZE = TUNING.barb.size
        HornetBarb.SPEED = TUNING.barb.speed
        HornetBarb.PRE_IDLE_DURATION = TUNING.barb.preIdle
        HornetBarb.IDLE_DURATION_C = TUNING.barb.idleC
        HornetBarb.IDLE_DURATION_AMP = TUNING.barb.idleAmp
        HornetBarb.AIM_DURATION = TUNING.barb.aim
        HornetBarb.AMPLITUDE = TUNING.barb.amplitude
        HornetBarb.AMPLITUDE_PERIOD = TUNING.barb.period

        HornetSilk.SIZE = TUNING.silk.size
        HornetSilk.DURATION = TUNING.silk.duration

        const runtime = new HornetRuntime(state.context)

        const api = {
            id,
            name,
            version,
            classes: {
                Animation,
                Hornet,
                HornetSword,
                HornetBarb,
                HornetSilk,
                HornetDashVFX,
                HornetController,
                HornetRuntime,
                MirrorAttack
            },
            config: CONFIG,
            tuning: TUNING,
            get runtime() { return runtime },
            get ready() { return state.ready },
            attach(context) { runtime.context = context; runtime.ensureGame(context) },
            update(context, delta) { runtime.update(context, delta) },
            render(ctx) { runtime.render(ctx) },
            receive(channel, data) { runtime.receive(channel, data) },
            enterLevel(levelIndex) { runtime.enterLevel(levelIndex) },
            spawn() { return runtime.spawn() },
            despawn() { runtime.despawn() }
        }

        return api
    }

    /** Build the runtime once, after `bindLib` filled in the project symbols. */
    function installApi() {
        if (state.api || state.error) return state.api
        try {
            const api = buildApi()
            state.api = api
            state.ready = Promise.resolve(api)
            globalThis.HornetMod = api
            if (state.pendingLevel !== null) {
                const level = state.pendingLevel
                state.pendingLevel = null
                api.enterLevel(level)
            }
            return api
        } catch (error) {
            state.error = error
            console.error('[hornet] 初始化失败', error)
            if (state.context) {
                try { state.context.notice('大黄蜂 MOD 初始化失败', 5) } catch { /* ignore */ }
            }
            state.ready = Promise.resolve(null)
            return null
        }
    }
})()
