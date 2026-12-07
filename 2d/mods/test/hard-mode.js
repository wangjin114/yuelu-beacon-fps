; (function () {
    'use strict'

    const TUNING = {
        speed: 1.25,
        rate: 2,
        walkerRange: 520,
        droneRange: 610,
        proneDelay: .5,
        reinforceInterval: 9,
        walkerSpread: [-.13, 0, .13],
        droneSpread: [-.15, 0, .15],
        eliteDroneSpread: [-.24, -.12, 0, .12, .24]
    }

    const LEVEL_COUNT = 4

    let clock = 0
    let spawnIndex = 0

    function ownsWorld(context) {
        return context.net.role !== 'guest'
    }

    function clampX(context, x) {
        return Math.max(26, Math.min(context.game.levelEnd - 26, x))
    }

    function levelStart(context, levelIndex) {
        clock = 0
        spawnIndex = 0
        context.notice('硬核模式 · 敌人更快、更远、火力更密', 3.2)
        if (!ownsWorld(context)) return

        const playerX = context.game.playerX
        context.spawnEnemy('walker', clampX(context, playerX + 260), 421, 4)
        context.spawnEnemy('drone', clampX(context, playerX + 520), 300, 3)
        if (levelIndex >= 2) {
            context.spawnEnemy('walker', clampX(context, playerX + 640), 421, 5)
        }
    }

    function reinforce(context) {
        const drone = spawnIndex % 2 === 1
        const x = clampX(context, context.game.cameraRight + 36)
        const y = drone ? 300 : 421
        context.spawnEnemy(drone ? 'drone' : 'walker', x, y, drone ? 4 : 5)
        context.spawnBurst(x, y - 10, '#ff6b5e', 10)
        spawnIndex++
    }

    function update(context, delta) {
        if (!ownsWorld(context)) return
        clock += delta
        if (clock < TUNING.reinforceInterval) return
        clock = 0
        reinforce(context)
    }

    function setup(context) {
        for (let index = 0; index < LEVEL_COUNT; index++) {
            context.setThreat(index, {
                speed: TUNING.speed,
                rate: TUNING.rate,
                proneDelay: TUNING.proneDelay,
                walkerRange: TUNING.walkerRange,
                droneRange: TUNING.droneRange,
                walkerSpread: TUNING.walkerSpread,
                droneSpread: TUNING.droneSpread,
                eliteDroneSpread: TUNING.eliteDroneSpread
            })
        }

        context.patchLevel(0, {
            boss: { charge: 780, warning: .55, exposure: 1.2, spread: [-.12, 0, .12] }
        })
        context.log('硬核模式已装载')
    }

    const mod = {
        id: 'hard-mode',
        name: '硬核模式 · 极限难度',
        version: '1.0.0',
        hooks: {
            levelStart,
            update,
            levelClear() {
                clock = 0
            }
        }
    }

    const module = { setup, default: mod }
    const registry = globalThis.yueluMods
    if (registry) registry.register(mod.id, module)
    else (globalThis.yueluModQueue = globalThis.yueluModQueue || []).push({ id: mod.id, module })
})()
