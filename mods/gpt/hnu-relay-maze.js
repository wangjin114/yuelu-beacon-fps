; (function () {
    'use strict'

    const id = 'hnu-relay-maze'
    const name = '湖大旧信号站'
    const version = '5.4.6'
    const fifth = 4
    /** How often the host republishes the station state, in seconds. */
    const snapshotRate = 1 / 15
    /** Seconds a downed body waits in a room before it gets back up. */
    const respawnDelay = 2.4
    /** Shield cells per player, matching the shipped HUD. */
    const shieldCells = 4
    /** Custom channels on the shared mod link; the prefix keeps them unique. */
    const CH_STATE = 'hnu-relay-maze/state'
    const CH_CMD = 'hnu-relay-maze/cmd'
    const CH_EVT = 'hnu-relay-maze/evt'
    /** Modes in which the stock client rebuilds the world from a snapshot. */
    const waitingModes = new Set(['title', 'intro', 'paused', 'lost', 'failed'])
    const mazeLevel = Symbol('hnu-relay-maze level')
    const windHallLink = Symbol.for('yuelu.wind-hall.fifth')
    const gateMap = Symbol.for('yuelu.arithmetic-gates.map')
    const gateStep = Symbol.for('yuelu.arithmetic-gates.step')
    const screenHeight = 540
    const groundRobotRise = 22
    const mazeWidth = 2460
    const mazeHeight = 2770
    const arena = { x: mazeWidth + 420, y: 70, w: 924, h: 452 }
    const arenaFloor = arena.y + arena.h - 20
    const arenaAmmoX = [arena.x + 85, arena.x + arena.w - 85]
    const arenaAmmoInterval = 10
    // Stock supply IDs start at zero, and loose pickups default to -1.
    const firstArenaAmmoId = -2
    const supportDroneRate = .75
    const bossHealth = 74
    const maxBasicSkills = 7
    const bladeTurnTime = .20
    const bladeOutboundY = arenaFloor - 20
    const bladeReturnY = arenaFloor - 48
    const flightOrigin = { x: arena.x + 704, y: arena.y + 175 }
    const flightLimits = { left: arena.x + 130, right: arena.x + arena.w - 112 }
    const arenaSpawn = { x: arena.x + arena.w / 2, y: arena.y + arena.h / 2 + 22 }
    const mint = '#9ee9d2'
    const amber = '#ffcb89'
    const violet = '#c5b4ff'

    const clamp = (n, low, high) => Math.max(low, Math.min(high, n))

    const bossSkills = [
        {
            name: '三发点射', weight: 22, warning: .76, hint: '离开瞄线', attacks: [
                { at: 0, kind: 'fan', spread: [-.065, 0, .065], speed: 1.16 }
            ]
        },
        {
            name: '全幅扇射', weight: 20, warning: .99, hint: '躲进弹缝', attacks: [
                { at: 0, kind: 'fan', spread: [-.42, -.28, -.14, 0, .14, .28, .42], speed: 1.21 }
            ]
        },
        {
            name: '回旋刃', weight: 18, warning: .90, hint: '先跳过飞刃，再趴下躲折返', attacks: [
                { at: 0, kind: 'blade', radius: 12, speed: 540, color: '#ffd28a' }
            ]
        },
        {
            name: '落点锁击', weight: 15, warning: 1.06, hint: '躲进紫色激光之间', attacks: [
                { at: 0, kind: 'laser', offsets: [-120, 0, 120], width: 34, duration: .34, color: violet }
            ]
        },
        {
            name: '上下双扫', weight: 13, warning: 1.13, hint: '先趴下，再跳跃', attacks: [
                { at: 0, kind: 'high', speed: 475 }, { at: .56, kind: 'low', speed: 415 }
            ]
        },
        {
            name: '过载封锁', weight: 12, warning: 1.30, hint: '先避激光，再躲低射和扇弹', attacks: [
                { at: 0, kind: 'laser', offsets: [-174, -58, 58, 174], width: 34, duration: .34, color: violet },
                { at: .56, kind: 'low', speed: 445 },
                { at: 1.04, kind: 'fan', spread: [-.30, -.15, 0, .15, .30], speed: 1.28 }
            ]
        }
    ]
    const flightSkills = [
        {
            name: '掠空连射', weight: 22, warning: .83, hint: '离开斜向瞄线', attacks: [
                { at: 0, kind: 'fan', spread: [-.06, .06], speed: 1.18 },
                { at: .34, kind: 'fan', spread: [0], speed: 1.22 }
            ]
        },
        {
            name: '双翼散射', weight: 20, warning: .94, hint: '从翼弹之间穿过', attacks: [
                { at: 0, kind: 'wings', speed: 453 }
            ]
        },
        {
            name: '空中支援', weight: 18, warning: 1.10, hint: '四架无人机来袭', attacks: [
                { at: 0, kind: 'support' }
            ]
        },
        {
            name: '斜光封路', weight: 15, warning: 1.09, hint: '避开两轮斜向激光', attacks: [
                { at: 0, kind: 'laser', offsets: [-132, 0, 132], drift: 68, width: 29, duration: .30, color: '#82dcff' },
                { at: .56, kind: 'laser', offsets: [-174, -58, 58, 174], drift: -68, width: 29, duration: .30, color: '#82dcff' }
            ]
        },
        {
            name: '回环弹幕', weight: 13, warning: 1.17, hint: '看准两轮环弹间隙', attacks: [
                { at: 0, kind: 'ring', count: 8, angle: 0, speed: 372 },
                { at: .54, kind: 'ring', count: 10, angle: .31, speed: 407 }
            ]
        },
        {
            name: '天幕过载', weight: 12, warning: 1.31, hint: '先避环弹，跃过电爆，再避翼弹', attacks: [
                { at: 0, kind: 'ring', count: 12, angle: .13, speed: 410 },
                { at: .49, kind: 'groundBurst', offsets: [-132, 0, 132], radius: 54, duration: .34, color: '#ffc481' },
                { at: 1.02, kind: 'wings', speed: 510 }
            ]
        }
    ]
    const supportOrigins = [
        { x: arena.x + 113, y: arena.y + 96 },
        { x: arena.x + 303, y: arena.y + 138 },
        { x: arena.x + 533, y: arena.y + 112 },
        { x: arena.x + 787, y: arena.y + 143 }
    ]

    function rollBossSkill(random, skills = bossSkills) {
        let roll = random * skills.reduce((total, skill) => total + skill.weight, 0)
        for (const skill of skills) {
            if (roll < skill.weight) return skill
            roll -= skill.weight
        }
        return skills.at(-1)
    }

    function hazardColumns(attack, target) {
        const center = clamp(target.x, arena.x + 50 - attack.offsets[0], arena.x + arena.w - 50 - attack.offsets.at(-1))
        return attack.offsets.map(offset => center + offset)
    }

    function bossHazard(attack, target, enemy) {
        if (attack.kind === 'blade') {
            const originX = enemy.x
            const direction = target.x < originX ? -1 : 1
            const reach = Math.max(180, Math.abs(target.x - originX) + 135)
            const turnX = clamp(originX + direction * reach, arena.x + 35, arena.x + arena.w - 35)
            const travelTime = Math.max(.45, Math.abs(turnX - originX) / attack.speed)
            return { ...attack, originX, turnX, travelTime, duration: travelTime * 2 + bladeTurnTime }
        }
        const columns = hazardColumns(attack, target)
        if (attack.kind === 'groundBurst') {
            return { ...attack, centers: columns.map(x => ({ x, y: arenaFloor })) }
        }
        const halfDrift = (attack.drift ?? 0) / 2
        return {
            ...attack, lanes: columns.map(x => ({
                origin: { x: x - halfDrift, y: arena.y + 23 },
                end: { x: x + halfDrift, y: arenaFloor }
            }))
        }
    }

    function bladePosition(hazard, life = hazard.life) {
        const { originX, turnX, travelTime, duration } = hazard
        const elapsed = clamp(duration - life, 0, duration)
        if (elapsed <= travelTime) {
            return { x: originX + (turnX - originX) * elapsed / travelTime, y: bladeOutboundY }
        }
        const turnElapsed = elapsed - travelTime
        if (turnElapsed <= bladeTurnTime) {
            return { x: turnX, y: bladeOutboundY + (bladeReturnY - bladeOutboundY) * turnElapsed / bladeTurnTime }
        }
        return { x: turnX + (originX - turnX) * (turnElapsed - bladeTurnTime) / travelTime, y: bladeReturnY }
    }

    function ray(origin, angle, length) {
        return { x: origin.x + Math.cos(angle) * length, y: origin.y + Math.sin(angle) * length }
    }

    function wingLanes(enemy, target) {
        return [-.24, -.08, .08, .24].map((offset, index) => {
            const origin = { x: enemy.x + (index < 2 ? -49 : 49), y: enemy.y + 8 }
            const angle = Math.atan2(target.y - origin.y, target.x - origin.x) + offset
            return { origin, end: ray(origin, angle, 310) }
        })
    }

    const sweepY = kind => arenaFloor - (kind === 'high' ? 34 : 12)

    // Each ledge has independent world coordinates. Shafts and gaps connect them.
    const decks = {
        reservoir: { left: 14, right: 2446, y: 2740, depth: 30 },
        pumpIntake: { left: 60, right: 530, y: 2640, depth: 24 },
        returnPipe: { left: 820, right: 1520, y: 2610, depth: 20 },
        settling: { left: 305, right: 999, y: 2503, depth: 26 },
        bypassRamp: { left: 1240, right: 2120, y: 2450, depth: 23 },
        drain: { left: 14, right: 1886, y: 2300, depth: 30 },
        eastService: { left: 1894, right: 2446, y: 2275, depth: 27 },
        intake: { left: 14, right: 438, y: 2200, depth: 34 },
        trench: { left: 506, right: 1048, y: 2262, depth: 19 },
        pumps: { left: 1190, right: 1886, y: 2150, depth: 32 },
        eastPump: { left: 2010, right: 2446, y: 2085, depth: 25 },
        service: { left: 191, right: 775, y: 2000, depth: 26 },
        eastLinkLow: { left: 1720, right: 2180, y: 1997, depth: 20 },
        flyover: { left: 670, right: 1250, y: 1888, depth: 15 },
        eastValve: { left: 1370, right: 1878, y: 1916, depth: 33 },
        ductRoom: { left: 2140, right: 2446, y: 1880, depth: 19 },
        sump: { left: 14, right: 425, y: 1760, depth: 36 },
        beam: { left: 428, right: 535, y: 1707, depth: 16 },
        batteryWalk: { left: 1935, right: 2280, y: 1725, depth: 23 },
        junction: { left: 470, right: 1080, y: 1640, depth: 24 },
        switchgear: { left: 1120, right: 1570, y: 1705, depth: 28 },
        eastRelay: { left: 1428, right: 1886, y: 1510, depth: 32 },
        eastBay: { left: 2050, right: 2446, y: 1490, depth: 21 },
        overflow: { left: 14, right: 460, y: 1508, depth: 21 },
        transformer: { left: 355, right: 780, y: 1405, depth: 30 },
        gallery: { left: 725, right: 1330, y: 1285, depth: 24 },
        relayRoof: { left: 2100, right: 2446, y: 1325, depth: 22 },
        store: { left: 1380, right: 1886, y: 1210, depth: 23 },
        conduit: { left: 475, right: 820, y: 1115, depth: 17 },
        eastBridge: { left: 1745, right: 2255, y: 1110, depth: 24 },
        serviceLanding: { left: 1430, right: 1638, y: 1096, depth: 18, catwalk: true },
        archive: { left: 14, right: 548, y: 1000, depth: 31 },
        hoistReturn: { left: 1310, right: 1668, y: 971, depth: 20, catwalk: true },
        crossbeam: { left: 637, right: 1132, y: 963, depth: 21 },
        antennaHall: { left: 1870, right: 2446, y: 890, depth: 25 },
        hoist: { left: 1055, right: 1605, y: 850, depth: 21 },
        westRelay: { left: 14, right: 385, y: 793, depth: 37 },
        eastRoof: { left: 1480, right: 1886, y: 708, depth: 31 },
        signalSpine: { left: 1975, right: 2446, y: 682, depth: 20 },
        crane: { left: 1000, right: 1360, y: 622, depth: 15 },
        skybridge: { left: 1680, right: 2150, y: 566, depth: 19 },
        antenna: { left: 520, right: 1050, y: 522, depth: 23 },
        loft: { left: 14, right: 460, y: 452, depth: 32 },
        crown: { left: 1270, right: 1690, y: 379, depth: 31 },
        westBridge: { left: 355, right: 920, y: 366, depth: 21 },
        signalDeck: { left: 800, right: 1708, y: 280, depth: 18 },
        roofCross: { left: 1530, right: 2110, y: 217, depth: 21 },
        roofGate: { left: 1980, right: 2310, y: 105, depth: 28 }
    }

    const shafts = [
        ['reservoir', 'pumpIntake', 140], ['reservoir', 'returnPipe', 1170],
        ['pumpIntake', 'settling', 420], ['returnPipe', 'settling', 875],
        ['returnPipe', 'bypassRamp', 1370], ['reservoir', 'bypassRamp', 1960],
        ['settling', 'drain', 490], ['bypassRamp', 'drain', 1510],
        ['bypassRamp', 'eastService', 2020], ['eastService', 'eastPump', 2220],
        ['drain', 'intake', 95], ['drain', 'pumps', 1800],
        ['intake', 'service', 331], ['trench', 'service', 585], ['trench', 'flyover', 874],
        ['service', 'flyover', 730], ['service', 'sump', 410], ['pumps', 'eastValve', 1580],
        ['flyover', 'junction', 989], ['flyover', 'switchgear', 1180], ['eastValve', 'switchgear', 1450],
        ['switchgear', 'eastRelay', 1530], ['sump', 'overflow', 232],
        ['junction', 'transformer', 616], ['overflow', 'transformer', 402],
        ['transformer', 'gallery', 754], ['eastRelay', 'store', 1730],
        ['gallery', 'conduit', 817], ['gallery', 'crossbeam', 952], ['gallery', 'hoist', 1207],
        ['conduit', 'archive', 518], ['overflow', 'archive', 299],
        ['archive', 'westRelay', 177], ['crossbeam', 'hoist', 1090], ['crossbeam', 'antenna', 792],
        ['store', 'serviceLanding', 1520], ['serviceLanding', 'hoistReturn', 1618], ['hoistReturn', 'hoist', 1432],
        ['hoist', 'eastRoof', 1540], ['hoist', 'crane', 1276],
        ['crane', 'antenna', 1022], ['eastRoof', 'crown', 1610], ['crane', 'crown', 1342],
        ['eastPump', 'eastLinkLow', 2070], ['eastLinkLow', 'eastValve', 1760],
        ['eastPump', 'ductRoom', 2320], ['ductRoom', 'batteryWalk', 2195],
        ['batteryWalk', 'eastBay', 2080], ['eastBay', 'relayRoof', 2290],
        ['relayRoof', 'eastBridge', 2160], ['store', 'eastBridge', 1808],
        ['eastBridge', 'antennaHall', 2040], ['antennaHall', 'signalSpine', 2275],
        ['eastRoof', 'skybridge', 1780], ['signalSpine', 'skybridge', 2070],
        ['westRelay', 'loft', 298], ['loft', 'westBridge', 420], ['antenna', 'westBridge', 678],
        ['westBridge', 'signalDeck', 855], ['crown', 'signalDeck', 1415],
        ['signalDeck', 'roofCross', 1660], ['skybridge', 'roofCross', 1935], ['roofCross', 'roofGate', 2030]
    ]

    function at(deck, x, rise = 0) {
        return { x, y: decks[deck].y - rise }
    }

    const relaysPerGroup = 2
    const relayGroups = [
        {
            name: '水路联锁', nodes: [
                { ...at('settling', 752, 22), name: '沉砂池中继' },
                { ...at('eastPump', 2360, 22), name: '回水泵房中继' }
            ]
        },
        {
            name: '电台联锁', nodes: [
                { ...at('eastRelay', 1819, 22), name: '东翼中继' },
                { ...at('relayRoof', 2390, 22), name: '备用电台中继' }
            ]
        },
        {
            name: '测向联锁', nodes: [
                { ...at('westRelay', 95, 22), name: '旧实验室中继' },
                { ...at('roofCross', 1820, 22), name: '测向台中继' }
            ]
        }
    ]
    const relays = relayGroups.flatMap(({ nodes }, group) => nodes.map(node => ({ ...node, group, color: mint })))
    const allRelays = (1 << relays.length) - 1
    const portal = at('roofGate', 2210)
    const portalMarker = { x: portal.x, y: portal.y - 43, color: violet }
    const windLog = at('roofCross', 1574, 22)
    const sections = [
        { ...at('pumpIntake', 255), name: '湖大旧站 · 下层进线机廊', ammo: 72, hint: '先接通沉砂池和回水泵房中继。W/S 攀梯，边缘起跳可跨过断口。' },
        { ...at('settling', 542), name: '沉砂池检修台', ammo: 54, hint: '已保存沉砂池。可沿北梯上集水沟，或从右梯绕去回水泵房。' },
        { ...at('junction', 560), name: '冷凝管岔口', ammo: 58, hint: '已保存冷凝管岔口。沿断梁可回到西侧排水房。' },
        { ...at('gallery', 1072), name: '回线检修台', ammo: 62, hint: '已保存回线检修台。西侧档案室与东侧吊机有不同入口。' },
        { ...at('relayRoof', 2190), name: '备用电台检修台', ammo: 62, hint: '已保存备用电台。往上攀过连桥，可到山顶测向台。' },
        { ...at('hoist', 1362), name: '吊机检修台', ammo: 66, hint: '已保存吊机检修台。折返栈道下通备件仓，吊机臂和东侧外廊继续向上。' },
        { ...arenaSpawn, name: '山顶回授舱', ammo: 84, hint: '首领检查点已保存。听预警，躲过齐射，等青色核心打开。', arena: true }
    ].map(item => ({ ...item, spawn: item.x, x: 0 }))
    const arenaSection = sections.length - 1

    // Irregular bulkheads stop long falls and close off the ends of side rooms.
    const bulkheads = [
        [0, 222, 14, mazeHeight - 222], [mazeWidth - 14, 135, 14, mazeHeight - 135],
        [14, 2068, 55, 95], [28, 1848, 42, 104], [14, 1553, 63, 105],
        [14, 1110, 64, 135], [14, 567, 61, 118], [14, 300, 34, 152],
        [1825, 2008, 61, 59], [1844, 1272, 42, 128], [1825, 586, 61, 34],
        [395, 758, 32, 195], [552, 883, 34, 138], [864, 641, 35, 167],
        [1450, 425, 32, 143], [1710, 298, 32, 160],
        [66, 1449, 114, 33], [1060, 2402, 25, 109], [1830, 2318, 25, 77],
        [1910, 1530, 22, 117], [2385, 1033, 30, 159]
    ]

    const cannons = [
        [936, 2422, -1], [2374, 2186, -1], [2422, 1411, -1], [1900, 477, 1],
        [392, 2110, -1], [744, 1924, -1], [1243, 2074, 1], [1807, 1837, -1],
        [77, 1695, 1], [1015, 1576, -1], [1546, 1618, -1], [1810, 1418, -1],
        [376, 1333, 1], [1244, 1214, -1], [619, 1033, 1], [1950, 1040, -1],
        [89, 939, 1], [368, 735, -1], [1800, 633, -1], [1320, 327, 1]
    ]

    function buildMaze() {
        const ladders = shafts.map(([lower, upper, x]) => ({ lower, upper, x, top: decks[upper].y - 32, bottom: decks[lower].y }))
        const solid = bulkheads.map(([x, y, w, h]) => ({ x, y, w, h, wall: true }))
        for (const [name, { left, right, y, depth, catwalk = false }] of Object.entries(decks)) {
            const openings = ladders.filter(rail => rail.upper === name).map(rail => rail.x).sort((a, b) => a - b)
            let x = left
            for (const opening of [...openings, right + 50]) {
                const edge = Math.min(right, opening - 50)
                if (edge > x) solid.push({ x, y, w: edge - x, h: depth, ledge: true, catwalk })
                x = Math.max(x, opening + 50)
            }
        }
        for (const [x, y, direction] of cannons) {
            solid.push({ x: x - direction * 21 - 6, y: y - 42, w: 12, h: 66, wall: true })
        }
        return { solid, ladders }
    }

    const maze = buildMaze()
    const arenaSolid = [
        { x: arena.x, y: arena.y, w: arena.w, h: 14, roof: true },
        { x: arena.x, y: arena.y, w: 16, h: arena.h, wall: true },
        { x: arena.x + arena.w - 16, y: arena.y, w: 16, h: arena.h, wall: true },
        { x: arena.x, y: arenaFloor, w: arena.w, h: 20, ledge: true },
        { x: arenaSpawn.x - 162, y: arenaFloor - 86, w: 100, h: 12, ledge: true },
        { x: arenaSpawn.x + 62, y: arenaFloor - 86, w: 100, h: 12, ledge: true }
    ]

    const groundRobots = {
        settling: ['crawler', 666, 3], bypassRamp: ['walker', 1700, 3],
        eastPump: ['crawler', 2288, 3], batteryWalk: ['crawler', 2030, 4],
        eastBay: ['walker', 2330, 3], antennaHall: ['crawler', 2180, 4],
        westBridge: ['crawler', 790, 4], roofCross: ['crawler', 1840, 4],
        intake: ['crawler', 307, 3], trench: ['walker', 712, 3],
        service: ['crawler', 468, 3], pumps: ['walker', 1505, 3],
        flyover: ['crawler', 1050, 3], eastValve: ['crawler', 1490, 3],
        sump: ['crawler', 180, 3], switchgear: ['walker', 1260, 4],
        junction: ['crawler', 663, 3], eastRelay: ['crawler', 1684, 4],
        overflow: ['walker', 321, 4], transformer: ['crawler', 518, 4],
        gallery: ['crawler', 1057, 4], store: ['crawler', 1807, 4],
        archive: ['walker', 397, 4], crossbeam: ['crawler', 782, 4],
        hoist: ['crawler', 1293, 4], westRelay: ['crawler', 270, 4],
        eastRoof: ['walker', 1732, 4], crane: ['crawler', 1075, 4],
        antenna: ['crawler', 677, 4], crown: ['crawler', 1510, 4]
    }
    const robots = [
        ...cannons.map(([x, y, direction]) => ({ type: 'turret', x, y, hp: 2, direction })),
        ...Object.entries(groundRobots).map(([deck, [type, x, hp]]) => ({ type, ...at(deck, x, groundRobotRise), hp, direction: -1 })),
        { type: 'drone', ...at('junction', 711, 128), hp: 3, direction: 1, patrol: [506, 1038] },
        { type: 'drone', ...at('eastRoof', 1710, 132), hp: 4, direction: -1, patrol: [1538, 1812] },
        { type: 'drone', ...at('flyover', 1095, 128), hp: 3, direction: 1, patrol: [1000, 1225] },
        { type: 'drone', ...at('archive', 284, 117), hp: 4, direction: -1, patrol: [198, 363] },
        { type: 'drone', ...at('bypassRamp', 1600, 100), hp: 3, direction: 1, patrol: [1560, 1800] },
        { type: 'drone', ...at('antennaHall', 2230, 90), hp: 4, direction: -1, patrol: [2130, 2360] },
        { type: 'boss', x: flightOrigin.x, y: arenaFloor - 38, hp: bossHealth, direction: -1, arena: true }
    ].map(spec => ({ arena: false, ...spec }))

    function arenaAmmoSlot(id) {
        return Number.isSafeInteger(id) && id <= firstArenaAmmoId
            ? (firstArenaAmmoId - id) % arenaAmmoX.length
            : -1
    }
    const explorationGear = {
        ammo: { name: '弹药包', color: '#f4c67f', amount: 16 },
        shield: { name: '护盾补给', color: '#a6ebcb', amount: 1 },
        pulse: { name: '蓝脉护罩', color: '#81dcff', amount: 1 },
        flash: { name: '闪步线圈', color: '#ffe08a', amount: 8 },
        echo: { name: '回声弹匣', color: '#f9a8cc', amount: 5 },
        weapon: { name: '特殊弹药', color: '#b5eaf6', amount: 9 },
        guard: { name: '中南校徽盾牌', color: '#b6f1e8', amount: 1 },
        slow: { name: '缓速模块', color: '#d4b5ff', amount: 12 }
    }
    const flashMovementMultiplier = 1.3
    const echoRifleCooldown = .075
    // Each district deals all eight items from its quota to distinct platforms.
    const supplyDistricts = [
        {
            quota: { ammo: 4, shield: 1, pulse: 1, flash: 1, guard: 1 }, spots: [
                ['pumpIntake', 365], ['returnPipe', 1400], ['settling', 650], ['bypassRamp', 1750], ['intake', 225],
                ['trench', 850], ['pumps', 1640], ['eastService', 2315], ['eastPump', 2120], ['service', 500]
            ]
        },
        {
            quota: { ammo: 3, shield: 1, pulse: 1, flash: 1, echo: 1, weapon: 1 }, spots: [
                ['flyover', 1048], ['eastLinkLow', 1900], ['sump', 162], ['junction', 650], ['switchgear', 1320],
                ['batteryWalk', 1980], ['eastRelay', 1770], ['overflow', 315], ['transformer', 533], ['eastBay', 2348]
            ]
        },
        {
            quota: { ammo: 3, shield: 1, pulse: 1, flash: 1, echo: 1, slow: 1 }, spots: [
                ['store', 1630], ['relayRoof', 2138], ['archive', 370], ['crossbeam', 731], ['hoist', 1320],
                ['antennaHall', 2200], ['westRelay', 280], ['antenna', 598], ['signalSpine', 2165],
                ['signalDeck', 1150], ['roofCross', 1840]
            ]
        }
    ]

    function shuffled(values, random) {
        const order = [...values]
        for (let i = order.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1))
                ;[order[i], order[j]] = [order[j], order[i]]
        }
        return order
    }

    function dealExplorationPickups(random = Math.random) {
        return supplyDistricts.flatMap(({ quota, spots }) => {
            const kinds = Object.entries(quota).flatMap(([kind, count]) => Array(count).fill(kind))
            const types = shuffled(kinds, random)
            return shuffled(spots, random).slice(0, types.length).map(([deck, x], i) => ({
                ...at(deck, x, 22), id: `cache-${deck}`, kind: types[i]
            }))
        })
    }
    const chambers = [
        { x: 14, y: 2290, w: 1000, h: 445, color: '#414649', beam: '#605b55', inner: '#30363f', lights: [166, 514, 779] },
        { x: 1020, y: 2301, w: 1426, h: 434, color: '#424650', beam: '#596573', inner: '#303743', lights: [170, 580, 955, 1270] },
        { x: 1890, y: 1795, w: 556, h: 490, color: '#444247', beam: '#746557', inner: '#352f36', lights: [115, 338, 504] },
        { x: 1910, y: 1130, w: 536, h: 711, color: '#3a4a51', beam: '#596b72', inner: '#293741', lights: [95, 300, 438] },
        { x: 1890, y: 490, w: 556, h: 646, color: '#384552', beam: '#546775', inner: '#27333d', lights: [100, 268, 446] },
        { x: 350, y: 188, w: 1385, h: 232, color: '#3b424d', beam: '#575d74', inner: '#303440', lights: [104, 420, 758, 1230] },
        { x: 1530, y: 20, w: 784, h: 505, color: '#35434d', beam: '#546773', inner: '#263340', lights: [156, 440, 664] },
        { x: 14, y: 1918, w: 445, h: 370, color: '#4e4145', beam: '#604c4e', inner: '#362f37', lights: [90, 292] },
        { x: 395, y: 1832, w: 719, h: 465, color: '#3c3944', beam: '#584348', inner: '#312e38', lights: [125, 420] },
        { x: 1153, y: 1660, w: 733, h: 619, color: '#4a383d', beam: '#765247', inner: '#392f36', lights: [102, 347, 614] },
        { x: 14, y: 1328, w: 484, h: 639, color: '#3d4847', beam: '#59737b', inner: '#28383d', lights: [91, 315] },
        { x: 373, y: 1260, w: 896, h: 528, color: '#4a3c46', beam: '#694f54', inner: '#363342', lights: [67, 405, 668] },
        { x: 1375, y: 1058, w: 511, h: 623, color: '#4e4145', beam: '#805b49', inner: '#392f36', lights: [134, 349] },
        { x: 14, y: 671, w: 585, h: 634, color: '#364748', beam: '#567075', inner: '#26383d', lights: [90, 340] },
        { x: 536, y: 540, w: 788, h: 725, color: '#384554', beam: '#4c6175', inner: '#293547', lights: [121, 473, 686] },
        { x: 1240, y: 276, w: 644, h: 817, color: '#364450', beam: '#566d7a', inner: '#293745', lights: [165, 375, 567] },
        { x: 14, y: 285, w: 475, h: 330, color: '#3b3b49', beam: '#55576a', inner: '#2a2f3e', lights: [105, 306] }
    ]
    const landmarks = [
        { ...at('pumpIntake', 264, 103), name: '湖大旧站 · 下层进线机廊' },
        { ...at('settling', 690, 112), name: '沉砂池 · 北梯通集水沟' },
        { ...at('returnPipe', 1264, 104), name: '回水管道 · 东侧支路' },
        { ...at('eastPump', 2260, 109), name: '回水泵房 · 上接电池走廊' },
        { ...at('relayRoof', 2338, 108), name: '备用电台' },
        { ...at('skybridge', 1985, 102), name: '外廊 · 通往测向台' },
        { ...at('roofCross', 1770, 94), name: '湖大山顶 · 测向台' },
        { ...at('intake', 148, 112), name: '湖大旧站 · 进线机廊' },
        { ...at('drain', 263, 44), name: '集水沟 · 左侧梯回机廊' },
        { ...at('sump', 160, 116), name: '冷凝池 · 右侧断梁' },
        { ...at('eastRelay', 1745, 109), name: '东翼继电室' },
        { ...at('store', 1738, 108), name: '东翼备件仓' },
        { ...at('overflow', 117, 112), name: '溢流管 · 左端储物槽' },
        { ...at('westRelay', 158, 101), name: '旧实验室' },
        { ...at('hoist', 1325, 114), name: '天线吊机' },
        { ...at('loft', 190, 107), name: '西侧盲端' },
        { ...at('store', 1520, 60), name: '吊机检修栈道 ↑' },
        { ...at('serviceLanding', 1607, 56), name: '折返栈道 · 右梯' },
        { ...at('hoistReturn', 1496, 56), name: '折返栈道 · 左梯' }
    ]
    const gateAnchors = [
        ['reservoir', 1230, '+', 42, 24],
        ['pumpIntake', 278, '+'],
        ['returnPipe', 1268, '×'],
        ['settling', 653, '−'],
        ['bypassRamp', 1680, '+'],
        ['drain', 1110, '÷'],
        ['eastService', 2162, '×'],
        ['intake', 226, '−'],
        ['trench', 778, '+'],
        ['pumps', 1522, '÷'],
        ['eastPump', 2290, '÷', 50, 8],
        ['service', 483, '−'],
        ['eastLinkLow', 1948, '+'],
        ['flyover', 1050, '÷'],
        ['eastValve', 1670, '×', 50, 30],
        ['ductRoom', 2240, '−', 50, 18],
        ['sump', 174, '+'],
        ['beam', 485, '÷', 22, 5, 15],
        ['batteryWalk', 2019, '×'],
        ['junction', 758, '×'],
        ['switchgear', 1344, '+'],
        ['eastRelay', 1656, '÷'],
        ['eastBay', 2230, '×'],
        ['overflow', 350, '−', 50, 24],
        ['transformer', 519, '+'],
        ['gallery', 1029, '÷'],
        ['relayRoof', 2212, '+', 50, 18],
        ['store', 1632, '−', 34, 18],
        ['conduit', 667, '+'],
        ['eastBridge', 1905, '÷'],
        ['serviceLanding', 1450, '×', 50, 8],
        ['archive', 130, '−', 50, 24],
        ['hoistReturn', 1490, '+', 34, 18],
        ['crossbeam', 853, '÷'],
        ['antennaHall', 2158, '×'],
        ['hoist', 1335, '−'],
        ['westRelay', 338, '×', 50, 18],
        ['eastRoof', 1684, '÷'],
        ['signalSpine', 2179, '×', 38, 20],
        ['crane', 1180, '−'],
        ['skybridge', 1984, '−', 50, 24],
        ['antenna', 888, '÷'],
        ['loft', 202, '×'],
        ['crown', 1478, '−', 34, 18],
        ['westBridge', 579, '+'],
        ['signalDeck', 1252, '÷'],
        ['roofCross', 1746, '+', 50, 24],
        ['roofGate', 2128, '−', 50, 30]
    ].map(([deck, x, operator, rise = 50, radius, halfHeight]) =>
        ({ ...at(deck, x, rise), floorY: decks[deck].y, operator, radius, halfHeight }))
    const arenaGates = [
        [202, 48, '+'], [350, 158, '+'], [arena.w / 2, 142, '×'], [572, 158, '×'], [696, 48, '+']
    ].map(([x, height, operator]) => ({ x: arena.x + x, y: arenaFloor - height, floorY: arenaFloor, operator }))

    const level = {
        [mazeLevel]: true,
        [gateMap]: [...gateAnchors, ...arenaGates],
        name: '湖大 · 旧信号站', clearBonus: 2400, end: arena.x + arena.w + 12, goal: arena.x + arena.w - 38,
        barrier: arena.x + arena.w, sections, platforms: [], gaps: [],
        encounter: robots.map(({ type, x, y, hp }) => [type, x, y, hp]),
        supplies: [[arena.x + 124, arenaFloor - 22, 'shield']],
        rocket: at('loft', 376, 22),
        boss: { score: 1450 },
        threat: { speed: .95, walkerRange: 300, droneRange: 320, rate: .9, proneDelay: 1.05, walkerSpread: [0], droneSpread: [-.08, .08] }
    }

    const stories = {
        entry: {
            title: '湖大旧信号站', chapter: '第 5 关 · 湘江之后', duration: 11.5, lines: [
                [0, '湖大值班员', '停火广播两岸都收到了。前锋，湖大山顶旧站还在用备用信号重复旧指令。'],
                [3.4, '前锋', '我进机廊。旧站的控制回路怎么走？'],
                [6.5, '湖大值班员', '中继按水路、电台、测向三组联锁。每组接通两处才会给下一组送电。']
            ]
        },
        transfer: {
            title: '山顶回授舱', chapter: '中继接通 · 正在传送', duration: 3.35, lines: [
                [0, '旧站终端', '六处中继已联锁。启动独立舱转接。'],
                [1.55, '湖大值班员', '回授机还在运行。等它开核心，再打。']
            ]
        },
        transform: {
            title: '飞行核心升空', chapter: '岳麓回授机 · 第二阶段', duration: 3.9, lines: [
                [.42, '旧站终端', '已补给 50 发步枪弹。地面机体正在释放飞行核心。'],
                [2.1, '湖大值班员', '外壳脱落了。瞄准升空的核心，等它打开。']
            ]
        },
        exit: {
            title: '一路安静', chapter: '第五关完结 · 湖大旧站', duration: 10, lines: [
                [0, '旧站终端', '旧指令已注销。山顶回线切换至停火广播。'],
                [3, '湖大值班员', '这回没有回声了。明早一起从湘江桥走吧。'],
                [6.4, '前锋', '好。你也别值夜班了。']
            ]
        }
    }

    function overlap(a0, a1, b0, b1) { return a1 > b0 && a0 < b1 }

    function segmentBox(x, y, dx, dy, box) {
        let entry = 0
        let exit = 1
        for (const [from, motion, low, high] of [[x, dx, box.x, box.x + box.w], [y, dy, box.y, box.y + box.h]]) {
            if (!motion) {
                if (from < low || from > high) return null
                continue
            }
            const first = (low - from) / motion
            const second = (high - from) / motion
            entry = Math.max(entry, Math.min(first, second))
            exit = Math.min(exit, Math.max(first, second))
            if (entry > exit) return null
        }
        return entry
    }

    /**
     * One run of the relay station, from the first cutscene to the last.
     *
     * The session owns both halves of the chapter: the solo/host simulation
     * (robots, hazards, pickups, checkpoints) and the mirror a co-op guest
     * runs, which only simulates its own body and adopts everything else from
     * `RelayLink`. Every rule that used to live inside `setup` is a method here
     * so both roles share one readable state machine.
     */
    class MazeSession {
        constructor(context) {
            const game = context.game.game
            const app = globalThis.yuelu
            if (!app || app.game !== game || typeof game.resetWorld !== 'function'
                || typeof game.renderer?.render !== 'function' || typeof game.mods?.levelFor !== 'function') {
                throw new Error('当前游戏版本缺少第五关接入接口')
            }
            this.context = context
            this.game = game
            this.app = app

            level.special = game.mods.levelFor(2).special
            const riverLevel = game.mods.levelFor(3)
            this.supportDroneHp = riverLevel.encounter.find(([type]) => type === 'drone')[3]

            /** Overrides installed on the live game objects; null while unmounted. */
            this.undo = null
            this.story = null
            this.cameraX = 0
            this.cameraY = 0
            this.pointer = null
            this.inArena = false
            this.relayMask = 0
            this.windLogRead = false
            this.nextRelayRequestAt = 0
            this.portalWarned = false
            this.bossAnnounced = false
            this.victoryDelay = -1
            this.supportEndsAt = null
            this.nextArenaAmmoAt = 0
            this.arenaAmmoCycle = 0
            this.takenArenaAmmo = new Set()
            this.bossHazards = []
            this.hazardSeq = 0
            this.taken = new Map()
            this.visitedPads = new Set()
            this.explorationPickups = []
            this.shieldCharged = false
            this.flashTime = 0
            this.echoRounds = 0
            this.pickupCheckpoint = null
            this.horizontalProgressStyle = null
            /** Guest only: pickups requested but not yet confirmed by the host. */
            this.pendingTakes = new Map()
            /** Guest only: checkpoint index the local body was placed at. */
            this.syncSection = -1
            /** True once the level pack is installed; cleared when leaving. */
            this.mounted = false

            this.link = new RelayLink(this)
            this.bindNet()
            this.bindKey()
            this.bindWorld()
        }

        /**
         * Only the side that owns the world may swap the level pack, so a guest
         * follows the host into the station instead of loading it itself.
         */
        canEnterFifth() {
            if (this.isGuest) return false
            if (!this.game.mods.levelsReplaced) return true
            return Boolean(this.game.mods.levelFor(fifth)?.[mazeLevel])
        }

        active() {
            return Boolean(this.undo) && this.game.level?.[mazeLevel] === true
        }

        solids() {
            return this.inArena ? arenaSolid : maze.solid
        }

        get relaysReady() {
            return this.relayMask === allRelays
        }

        get relayCount() {
            return relays.filter((_, index) => this.relayMask & (1 << index)).length
        }

        get relayGroup() {
            return Math.floor(this.relayCount / relaysPerGroup)
        }

        relayAvailable(index, group = this.relayGroup) {
            return relays[index]?.group === group && !(this.relayMask & (1 << index))
        }

        touchedRelay() {
            const p = this.game.player
            const group = this.relayGroup
            return relays.findIndex((node, index) => this.relayAvailable(index, group)
                && Math.abs(p.x - node.x) <= 40 && Math.abs(p.y - node.y - 22) <= 28)
        }

        progress() {
            return this.inArena ? 100 : clamp((sections[0].y - this.game.player.y) / (sections[0].y - portal.y) * 100, 0, 100)
        }

        clipHorizontalProgress(element, clipped) {
            if (clipped === Boolean(this.horizontalProgressStyle)) return
            const { style } = element
            if (clipped) {
                this.horizontalProgressStyle = { position: style.position, clipPath: style.clipPath }
                style.position = 'absolute'
                style.clipPath = 'inset(50%)'
            } else {
                Object.assign(style, this.horizontalProgressStyle)
                this.horizontalProgressStyle = null
            }
        }

        focusCamera(delta, snap = false) {
            const { x, y } = this.game.player
            const left = this.inArena ? arena.x : 0
            const width = this.inArena ? arena.w : mazeWidth
            const desiredX = clamp(x - this.game.width * .49, left, Math.max(left, left + width - this.game.width))
            const desiredY = this.inArena ? arena.y - 42 : clamp(y - screenHeight * .61, 0, mazeHeight - screenHeight)
            const blend = snap ? 1 : Math.min(1, delta * 8.2)
            this.cameraX += (desiredX - this.cameraX) * blend
            this.cameraY += (desiredY - this.cameraY) * blend
            if (this.game.camera.position) this.game.camera.position.x = this.cameraX + this.game.width / 2
        }

        spawnArenaAmmo(x, id) {
            this.game.spawnPickup('ammo', x, arenaFloor - 22, 18).id = id
        }

        refreshArenaAmmo() {
            const firstId = firstArenaAmmoId - this.arenaAmmoCycle++ * arenaAmmoX.length
            for (const [slot, x] of arenaAmmoX.entries()) {
                if (this.game.supplies.some(item => item.kind === 'ammo' && item.x === x && item.y === arenaFloor - 22)) continue
                this.spawnArenaAmmo(x, firstId - slot)
            }
        }

        syncArenaAmmo(supplies) {
            for (const id of supplies) {
                const slot = arenaAmmoSlot(id)
                if (slot < 0 || this.takenArenaAmmo.has(id) || this.game.supplies.some(item => item.id === id)) continue
                this.spawnArenaAmmo(arenaAmmoX[slot], id)
            }
        }

        setBody(index) {
            const spot = sections[index]
            this.inArena = Boolean(spot.arena)
            const p = this.game.player
            p.x = spot.spawn
            p.y = spot.y
            p.safeX = p.x
            p.climbing = false
            p.velocity.x = 0
            p.velocity.y = 0
            p.grounded = !this.inArena
            if (this.inArena) p.invincible = Math.max(p.invincible, 1.5)
            if (this.inArena && !this.isGuest && !this.game.bossDone) {
                this.refreshArenaAmmo()
                this.nextArenaAmmoAt = this.game.levelRunTime + arenaAmmoInterval
            }
            this.bossAnnounced = this.game.bossDone
            this.victoryDelay = -1
            this.supportEndsAt = null
            this.bossHazards = []
            for (const enemy of this.game.enemies) this.configureEnemy(enemy)
            this.focusCamera(0, true)
        }

        moveX(p, dx, width, height, solid) {
            const from = p.x
            let to = from + dx
            for (const part of solid) {
                if (!overlap(p.y - height + .01, p.y - .01, part.y, part.y + part.h)) continue
                if (dx > 0 && from + width <= part.x + .01 && to + width > part.x) to = Math.min(to, part.x - width)
                if (dx < 0 && from - width >= part.x + part.w - .01 && to - width < part.x + part.w) {
                    to = Math.max(to, part.x + part.w + width)
                }
            }
            p.x = to
            const left = this.inArena ? arena.x : 0
            const right = this.inArena ? arena.x + arena.w : mazeWidth
            p.x = clamp(p.x, left + width + 14, right - width - 14)
        }

        moveY(p, dy, width, height, solid) {
            const from = p.y
            let to = from + dy
            p.grounded = false
            for (const part of solid) {
                if (!overlap(p.x - width + .01, p.x + width - .01, part.x, part.x + part.w)) continue
                if (dy >= 0 && from <= part.y + .015 && to >= part.y) {
                    to = Math.min(to, part.y)
                    p.grounded = true
                } else if (dy < 0 && from - height >= part.y + part.h - .015 && to - height < part.y + part.h) {
                    to = Math.max(to, part.y + part.h + height)
                }
            }
            if (Math.abs(to - (from + dy)) > .001 || p.grounded) p.velocity.y = 0
            p.y = to
        }

        stepHero(delta, solid) {
            const p = this.game.player
            const keys = this.game.input
            const stick = keys.moveStick
            const up = keys.held('jump') || Boolean(stick.upward)
            const down = keys.held('prone') || Boolean(stick.downward)
            const horizontal = Number(keys.held('right') || stick.direction === 1) - Number(keys.held('left') || stick.direction === -1)
            const wasGrounded = p.grounded
            const oldX = p.x
            const nearLadder = () => {
                if (this.inArena) return null
                const touchesRail = rail => Math.abs(p.x - rail.x) < 30 && p.y >= rail.top - 2 && p.y <= rail.bottom + 2
                // Stacked shafts overlap at landings. Prefer the shaft in the direction of travel.
                return up && !down ? maze.ladders.findLast(touchesRail) : maze.ladders.find(touchesRail)
            }
            const rail = nearLadder()
            const climb = Boolean(rail && (up || down || p.climbing))
            p.prone = !climb && down && p.grounded
            if (!p.prone && solid.some(part => overlap(p.x - 12, p.x + 12, part.x, part.x + part.w)
                && overlap(p.y - 42, p.y - 17, part.y, part.y + part.h))) p.prone = true
            p.proneTime = p.prone ? p.proneTime + delta : 0
            p.moveDirection = horizontal
            if (horizontal) p.facing = horizontal
            const width = p.prone ? 19 : 12
            const height = p.prone ? 16 : 42
            const boost = this.flashTime > 0 ? flashMovementMultiplier : 1
            const speed = p.prone ? 112 : (climb ? 182 : 254) * boost
            this.moveX(p, horizontal * delta * speed, width, height, solid)

            if (climb && nearLadder()) {
                const climbDirection = Number(down) - Number(up)
                const to = clamp(p.y + climbDirection * 214 * boost * delta, rail.top, rail.bottom)
                if (!horizontal) p.x += (rail.x - p.x) * Math.min(1, delta * 13)
                p.velocity.y = 0
                p.climbing = to < rail.bottom || up
                p.jumpBuffer = 0
                p.jumpGrace = 0
                this.moveY(p, to - p.y, width, height, solid)
            } else {
                p.climbing = false
                p.jumpGrace = wasGrounded ? .09 : Math.max(0, p.jumpGrace - delta)
                p.jumpBuffer = this.game.jump ? .11 : Math.max(0, p.jumpBuffer - delta)
                if (!p.prone && p.jumpBuffer > 0 && p.jumpGrace > 0) {
                    p.velocity.y = -525
                    p.jumpBuffer = 0
                    p.jumpGrace = 0
                    this.game.events.emit('player:jump', p.x, p.y)
                }
                p.velocity.y = Math.min(650, p.velocity.y + 1280 * delta)
                this.moveY(p, p.velocity.y * delta, width, height, solid)
            }
            this.game.jump = false
            if (this.pointer && keys.aim.visible && keys.aim.source === 'canvas') {
                keys.aim.x = this.cameraX + this.pointer.x
                keys.aim.y = this.cameraY + this.pointer.y
            }
            p.angle = p.aimAngle()
            if (keys.aim.held && p.cooldown <= 0) p.attack()
            p.animate(delta, Math.abs(oldX - p.x) > .01, wasGrounded)
        }

        robotBox(enemy) {
            if (enemy.type === 'turret') return { x: enemy.x - 18, y: enemy.y - 18, w: 36, h: 36 }
            if (enemy.type === 'boss') {
                if (enemy.maze.form === 2) return { x: enemy.x - 56, y: enemy.y - 23, w: 112, h: 47 }
                return { x: enemy.x - 50, y: enemy.y - 32, w: 100, h: 68 }
            }
            const { halfWidth, halfHeight } = enemy.hitbox()
            return { x: enemy.x - halfWidth, y: enemy.y - halfHeight, w: halfWidth * 2, h: halfHeight * 2 }
        }

        supportAt(x, feet) {
            return maze.solid.find(part => part.ledge && Math.abs(part.y - feet) < 1 && x >= part.x + 13 && x <= part.x + part.w - 13)
        }

        lineClear(x, y, tx, ty) {
            return !this.solids().some(block => segmentBox(x, y, tx - x, ty - y, block) !== null)
        }

        fireRobot(enemy, target, spread, scale = 1) {
            const index = this.game.shots.length
            enemy.fireAt(spread, target)
            const bullets = this.game.shots.slice(index)
            for (const shot of bullets) {
                shot.mazeSource = enemy.type
                shot.velocity.x *= scale
                shot.velocity.y *= scale
            }
            return bullets
        }

        placeBossBullet(shot, origin, target, speed, life) {
            const angle = Math.atan2(target.y - origin.y, target.x - origin.x)
            shot.x = origin.x
            shot.y = origin.y
            shot.velocity.x = Math.cos(angle) * speed
            shot.velocity.y = Math.sin(angle) * speed
            shot.life = life
        }

        clearSupportDrones() {
            if (this.supportEndsAt === null) return
            this.game.enemies = this.game.enemies.filter(enemy => {
                if (!enemy.maze?.spec.support) return true
                // The current enemy-update loop may still hold the old list.
                enemy.hp = 0
                return false
            })
            this.supportEndsAt = null
        }

        callAirSupport() {
            this.clearSupportDrones()
            for (const { x, y } of supportOrigins) {
                const drone = this.game.spawnEnemy('drone', x, y, this.supportDroneHp)
                this.configureEnemy(drone, { arena: true, support: true })
                this.context.spawnBurst(x, y, '#a5eee7', 9)
            }
            this.supportEndsAt = this.game.levelRunTime + 8
            this.announce('空中支援 · 4 架无人机入场', 2.2)
        }

        fireBossAttack(enemy, attack) {
            const { target, skill } = enemy.maze
            if (attack.kind === 'support') {
                this.callAirSupport()
                return
            }
            if (attack.kind === 'laser' || attack.kind === 'groundBurst' || attack.kind === 'blade') {
                const hazard = bossHazard(attack, target, enemy)
                this.bossHazards.push({
                    ...hazard,
                    id: this.hazardSeq++,
                    name: skill.name,
                    life: hazard.duration,
                    hit: false
                })
                this.game.audio.tone(attack.kind === 'laser' ? 152 : 78, .22, .06, 'triangle')
                return
            }
            let bullets
            if (attack.kind === 'fan') {
                bullets = this.fireRobot(enemy, target, attack.spread, attack.speed)
            } else if (attack.kind === 'wings') {
                const lanes = wingLanes(enemy, target)
                bullets = this.fireRobot(enemy, target, lanes.map(() => 0))
                bullets.forEach((shot, index) => {
                    const { origin, end } = lanes[index]
                    this.placeBossBullet(shot, origin, end, attack.speed, 2.05)
                })
            } else if (attack.kind === 'ring') {
                bullets = this.fireRobot(enemy, target, Array(attack.count).fill(0))
                bullets.forEach((shot, index) => {
                    const angle = attack.angle + index * Math.PI * 2 / attack.count
                    const origin = ray(enemy, angle, 33)
                    this.placeBossBullet(shot, origin, ray(enemy, angle, 150), attack.speed, 1.65)
                })
            } else {
                const x = enemy.direction > 0 ? arena.x + 24 : arena.x + arena.w - 24
                const y = sweepY(attack.kind)
                bullets = this.fireRobot(enemy, target, [0])
                for (const shot of bullets) this.placeBossBullet(shot, { x, y }, { x: x + enemy.direction, y }, attack.speed, 2.4)
            }
            for (const shot of bullets) shot.mazeAttack = skill.name
        }

        stepBoss(enemy, delta) {
            const state = enemy.maze
            const fast = enemy.hp <= enemy.maxHp / 2
            const airborne = state.form === 2
            const skills = airborne ? flightSkills : bossSkills
            if (airborne) {
                state.flightTime += delta
                const nextX = enemy.x + state.flightDirection * (fast ? 134 : 114) * delta
                enemy.x = clamp(nextX, flightLimits.left, flightLimits.right)
                if (enemy.x !== nextX) state.flightDirection *= -1
                enemy.y = flightOrigin.y + Math.sin(state.flightTime * 1.55) * 20
            }
            if (!enemy.engaged && this.anyPlayerNear(enemy.x, enemy.y, 550, Infinity)) {
                enemy.engaged = true
                enemy.clock = .28
            }
            if (!enemy.engaged) return
            enemy.clock += delta
            const rest = (fast ? .44 : .63) - (airborne ? .08 : 0)
            if (enemy.phase === 'idle' && enemy.clock >= rest) {
                enemy.phase = 'warning'
                enemy.clock = 0
                // Volleys pick among the players in range, so a group cannot
                // hide behind the host and let the core sit unpunished.
                const target = this.game.pickTarget(enemy.x, 680)
                enemy.direction = target.x < enemy.x ? -1 : 1
                state.target = { x: target.x, y: target.y - 22 }
                const pool = state.basicSkillStreak >= maxBasicSkills ? skills.slice(-2) : skills
                state.skill = rollBossSkill(Math.random(), pool)
                state.nextAttack = 0
                this.game.audio.tone(51, .21, .06, 'square')
            } else if (enemy.phase === 'warning' && enemy.clock >= state.skill.warning - (fast ? .14 : 0)) {
                enemy.phase = 'volley'
                enemy.clock = 0
                const highTier = skills.indexOf(state.skill) >= skills.length - 2
                state.basicSkillStreak = highTier ? 0 : state.basicSkillStreak + 1
            } else if (enemy.phase === 'exposed' && enemy.clock >= (fast ? 2.65 : 3.05)) {
                enemy.phase = 'idle'
                enemy.clock = 0
            }

            if (enemy.phase !== 'volley') return
            const { attacks } = state.skill
            while (state.nextAttack < attacks.length && enemy.clock >= attacks[state.nextAttack].at) {
                this.fireBossAttack(enemy, attacks[state.nextAttack++])
            }
            if (enemy.clock >= attacks.at(-1).at + .64 && !this.bossHazards.some(hazard => hazard.kind === 'blade')) {
                enemy.phase = 'exposed'
                enemy.clock = 0
                this.game.playCombatCue('coreReady')
            }
        }

        stepCrawler(enemy, delta) {
            const { spec, platform } = enemy.maze
            const x = enemy.x + enemy.direction * (58 + spec.hp * 5) * delta
            if (!platform || Math.abs(x - enemy.origin) > 63 || x < platform.x + 13 || x > platform.x + platform.w - 13) {
                enemy.direction *= -1
            } else {
                enemy.gait = (enemy.gait + Math.abs(x - enemy.x) * .135) % (Math.PI * 2)
                enemy.x = x
            }

            const { walkerRange, walkerSpread, rate } = this.game.level.threat
            const p = this.nearestPlayer(enemy.x, enemy.y)
            const target = { x: p.x, y: p.y - 23 }
            const canSee = aim => this.lineClear(enemy.x, enemy.y, aim.x, aim.y)
            const tracking = Math.abs(target.x - enemy.x) < walkerRange && canSee(target)
            enemy.cooldown -= delta

            if (enemy.lowAim) {
                enemy.lowAim.time -= delta
                if (enemy.lowAim.time <= 0) {
                    if (canSee(enemy.lowAim)) this.fireRobot(enemy, enemy.lowAim, [0])
                    enemy.lowAim = null
                    enemy.cooldown = 1.7 / rate
                }
            } else if (enemy.cooldown <= 0) {
                if (enemy.canAimLow(walkerRange + 55) && canSee({ x: p.x, y: p.y - 8 })) {
                    enemy.markLowAim(.48)
                } else if (tracking) {
                    this.fireRobot(enemy, target, walkerSpread)
                    enemy.cooldown = 1.7 / rate
                }
            }

            const aim = enemy.lowAim ?? (tracking ? target : null)
            const desired = aim ? Math.atan2(aim.y - enemy.y, aim.x - enemy.x) : enemy.direction > 0 ? 0 : Math.PI
            const angleDelta = Math.atan2(Math.sin(desired - enemy.aimAngle), Math.cos(desired - enemy.aimAngle))
            enemy.aimAngle += clamp(angleDelta, -delta * 10, delta * 10)
            const ready = Number(Boolean(enemy.lowAim) || (tracking && enemy.cooldown < .23))
            enemy.alert += clamp(ready - enemy.alert, -delta * 8, delta * 9)
        }

        stepRobot(enemy, delta) {
            const { spec } = enemy.maze
            if (spec.arena !== this.inArena) return
            enemy.hit = Math.max(0, enemy.hit - delta)
            enemy.recoil = Math.max(0, enemy.recoil - delta)
            if (enemy.type === 'boss') {
                this.stepBoss(enemy, delta)
                return
            }
            if (!this.anyPlayerNear(enemy.x, enemy.y, 440)) return
            if (enemy.type === 'crawler') {
                this.stepCrawler(enemy, delta)
                return
            }
            if (enemy.type === 'walker') {
                enemy.updatePatrol(delta, x => this.supportAt(x, enemy.y + groundRobotRise) && this.lineClear(enemy.x, enemy.y, x + enemy.direction * 22, enemy.y))
                return
            }
            if (enemy.type === 'drone') {
                enemy.clock += delta
                enemy.updatePatrol(delta)
                const [left, right] = spec.patrol
                if (enemy.x < left || enemy.x > right) {
                    enemy.x = clamp(enemy.x, left, right)
                    enemy.direction = enemy.x === left ? 1 : -1
                }
                return
            }
            const state = enemy.maze
            const aim = this.nearestPlayer(enemy.x, enemy.y, 147)
            const ahead = (aim.x - enemy.x) * enemy.direction > 0
            if (state.warm > 0) {
                state.warm -= delta
                if (state.warm <= 0 && this.lineClear(enemy.x, enemy.y, state.target.x, state.target.y)) {
                    this.fireRobot(enemy, state.target, [0], 1.14)
                }
                return
            }
            enemy.cooldown -= delta
            const aimY = aim.y - 22
            if (enemy.cooldown <= 0 && ahead && Math.abs(aim.y - enemy.y) < 147 && this.lineClear(enemy.x, enemy.y, aim.x, aimY)) {
                state.target = { x: aim.x, y: aimY }
                state.warm = .53
                enemy.cooldown = 2.0
            }
        }

        firstWallContact(x, y, dx, dy, solid) {
            let wall = Infinity
            for (const part of solid) {
                const t = segmentBox(x, y, dx, dy, part)
                if (t !== null) wall = Math.min(t, wall)
            }
            return wall
        }

        playerShotBox(player, wave) {
            const half = (player.prone ? 20 : 13) + (wave ? 8 : 0)
            const height = player.prone ? 17 : 42
            return { x: player.x - half, y: player.y - height, w: half * 2, h: height }
        }

        hazardHitsPlayer(hazard, body, delta) {
            if (hazard.kind === 'groundBurst') {
                return hazard.centers.some(({ x, y }) => {
                    const dx = x - clamp(x, body.x, body.x + body.w)
                    const dy = y - clamp(y, body.y, body.y + body.h)
                    return dx * dx + dy * dy <= hazard.radius ** 2
                })
            }
            const width = hazard.width ?? hazard.radius * 2
            const radius = width / 2
            const hitbox = { x: body.x - radius, y: body.y - radius, w: body.w + width, h: body.h + width }
            if (hazard.kind === 'blade') {
                const from = bladePosition(hazard)
                const to = bladePosition(hazard, hazard.life - delta)
                return segmentBox(from.x, from.y, to.x - from.x, to.y - from.y, hitbox) !== null
            }
            return hazard.lanes.some(({ origin, end }) =>
                segmentBox(origin.x, origin.y, end.x - origin.x, end.y - origin.y, hitbox) !== null)
        }

        updateBossHazards(delta) {
            const p = this.game.player
            const body = this.playerShotBox(p)
            for (const hazard of this.bossHazards) {
                if (!hazard.hit && !p.dead && p.invincible <= 0 && this.hazardHitsPlayer(hazard, body, delta)) {
                    hazard.hit = true
                    p.damage('', hazard.name)
                }
                hazard.life -= delta
            }
            this.bossHazards = this.bossHazards.filter(hazard => hazard.life > 0)
        }

        roundLimit(shot, dx, dy, solid, opponents) {
            const { x, y } = shot
            const p = this.game.player
            let end = this.firstWallContact(x, y, dx, dy, solid)
            if (shot.hostile) {
                if (!p.dead) end = Math.min(end, segmentBox(x, y, dx, dy, this.playerShotBox(p, shot.wave)) ?? Infinity)
            } else {
                for (const enemy of opponents) {
                    if (shot.contacts?.has(enemy.id)) continue
                    end = Math.min(end, segmentBox(x, y, dx, dy, this.robotBox(enemy)) ?? Infinity)
                }
            }
            return end
        }

        cancelOrdinaryRounds(delta, solid) {
            if (delta <= 0) return
            const ordinary = this.game.shots.filter(shot => shot.life > 0 && !shot.mirror
                && !shot.rocket && !shot.wave && !shot.weapon && !shot.towerLane && !shot.contacts)
            if (!ordinary.some(shot => shot.hostile) || !ordinary.some(shot => !shot.hostile)) return

            const opponents = this.game.enemies.filter(enemy => !enemy.destroyed && enemy.maze?.spec.arena === this.inArena)
            const friendly = []
            const hostile = []
            for (const shot of ordinary) {
                const { x, y } = shot
                const step = shot.hostile && this.game.slowTime > 0 ? delta * .6 : delta
                const dx = shot.velocity.x * step
                const dy = shot.velocity.y * step
                const end = Math.min(1, shot.life / step, this.roundLimit(shot, dx, dy, solid, opponents))
                const side = shot.hostile ? hostile : friendly
                side.push({ shot, x, y, dx, dy, end })
            }

            const collisions = []
            for (const playerRound of friendly) {
                for (const enemyRound of hostile) {
                    const at = segmentBox(playerRound.x - enemyRound.x, playerRound.y - enemyRound.y,
                        playerRound.dx - enemyRound.dx, playerRound.dy - enemyRound.dy, { x: -7, y: -7, w: 14, h: 14 })
                    if (at !== null && at < playerRound.end && at < enemyRound.end) collisions.push({ at, playerRound, enemyRound })
                }
            }
            collisions.sort((a, b) => a.at - b.at)
            for (const { at, playerRound, enemyRound } of collisions) {
                if (playerRound.shot.life <= 0 || enemyRound.shot.life <= 0) continue
                playerRound.shot.life = 0
                enemyRound.shot.life = 0
                this.context.spawnBurst((playerRound.x + enemyRound.x + (playerRound.dx + enemyRound.dx) * at) / 2,
                    (playerRound.y + enemyRound.y + (playerRound.dy + enemyRound.dy) * at) / 2, '#d6fff4', 6)
            }
        }

        moveShots(delta, solid) {
            const p = this.game.player
            const left = this.inArena ? arena.x : 0
            const right = this.inArena ? arena.x + arena.w : mazeWidth
            const gatePhysics = this.game[gateStep]
            const opponents = gatePhysics ? this.game.enemies.filter(enemy => !enemy.destroyed && enemy.maze?.spec.arena === this.inArena) : []
            if (!gatePhysics?.(delta, (shot, dx, dy) => this.roundLimit(shot, dx, dy, solid, opponents))) {
                this.cancelOrdinaryRounds(delta, solid)
            }
            for (const shot of this.game.shots) {
                if (this.game.mode !== 'playing') break
                if (shot.life <= 0) continue
                const fromX = shot.x
                const fromY = shot.y
                shot.update(shot.hostile && this.game.slowTime > 0 ? delta * .6 : delta)
                const dx = shot.x - fromX
                const dy = shot.y - fromY
                let wall = this.firstWallContact(fromX, fromY, dx, dy, solid)
                const outside = shot.x < left || shot.x > right || shot.y < 0 || shot.y > mazeHeight
                if (shot.rocket) {
                    for (const enemy of this.game.enemies) {
                        if (enemy.destroyed || enemy.maze?.spec.arena !== this.inArena) continue
                        const t = segmentBox(fromX, fromY, dx, dy, this.robotBox(enemy))
                        if (t !== null) wall = Math.min(t, wall)
                    }
                    if (wall !== Infinity || outside || shot.life <= 0) {
                        shot.life = 0
                        const t = Math.min(1, wall)
                        this.game.detonate(fromX + dx * t, fromY + dy * t)
                    }
                    continue
                }
                if (shot.hostile) {
                    const t = segmentBox(fromX, fromY, dx, dy, this.playerShotBox(p, shot.wave))
                    if (t !== null && t < wall && !p.dead) {
                        shot.life = 0
                        if (this.game.guardTime > 0 && !shot.wave) this.game.playCombatCue('shieldBlock')
                        else {
                            const cause = shot.mazeAttack ?? (shot.wave ? '回授机贴地波' : shot.mazeSource === 'crawler' ? '旧站爬行机' : '旧站机炮')
                            p.damage('', cause)
                        }
                    }
                    if (outside || wall !== Infinity) shot.life = 0
                    if (this.game.mode !== 'playing') break
                    continue
                }

                const hits = []
                for (const enemy of this.game.enemies) {
                    if (enemy.destroyed || enemy.maze?.spec.arena !== this.inArena || shot.contacts?.has(enemy.id)) continue
                    const t = segmentBox(fromX, fromY, dx, dy, this.robotBox(enemy))
                    if (t !== null && t < wall) hits.push({ t, enemy })
                }
                hits.sort((a, b) => a.t - b.t)
                for (const { t, enemy } of hits) {
                    const inside = Math.min(1, t + .0001)
                    shot.x = fromX + inside * dx
                    shot.y = fromY + inside * dy
                    if (this.game.hitEnemy(shot, enemy) && (this.game.mode !== 'playing' || !shot.contacts || shot.life <= 0)) {
                        shot.life = 0
                        break
                    }
                }
                shot.x = fromX + dx
                shot.y = fromY + dy
                if (outside || wall !== Infinity) shot.life = 0
            }
            this.game.shots = this.game.shots.filter(shot => shot.life > 0)
        }

        capturePickupCheckpoint() {
            this.pickupCheckpoint = {
                taken: new Map(this.taken), shield: this.shieldCharged, flash: this.flashTime, echo: this.echoRounds
            }
        }

        restorePickupCheckpoint() {
            const saved = this.pickupCheckpoint
            if (this.online || !saved) return
            this.taken = new Map(saved.taken)
            this.shieldCharged = saved.shield
            this.flashTime = saved.flash
            this.echoRounds = saved.echo
        }

        savePad(index) {
            if (this.isGuest) return
            const pad = sections[index]
            this.visitedPads.add(index)
            this.game.sectionIndex = index
            this.game.checkpoint = this.game.captureCheckpoint(index, Math.max(this.game.player.ammo, pad.ammo))
            this.capturePickupCheckpoint()
            this.game.player.ammo = this.game.checkpoint.ammo
            this.game.player.hp = 4
            this.game.events.emit('checkpoint', index, pad.name)
            this.announce(pad.hint, 3.2)
            this.game.audio.tone(76, .28, .065, 'triangle')
        }

        startPortal() {
            if (this.isGuest || this.inArena || !this.relaysReady) return
            this.savePad(arenaSection)
            this.game.shots = []
            this.game.sparks = []
            this.setBody(arenaSection)
            this.openStory('transfer')
        }

        /** Host: walk the objectives, then hand the room the same world. */
        interactiveMap() {
            if (this.inArena) return
            const p = this.game.player
            this.activateRelay(this.touchedRelay())
            if (!this.windLogRead && this.game.combatants().some(player => !player.dead
                && Math.abs(player.x - windLog.x) <= 25 && Math.abs(player.y - 22 - windLog.y) <= 25)) {
                this.windLogRead = true
                this.announce('风廊值班记录 · 测向台复电后，旧风洞可能继续发送演练坐标。停机柄在听风台内。', 6)
            }
            for (let i = 1; i < arenaSection; i++) {
                const pad = sections[i]
                if (!this.visitedPads.has(i) && Math.abs(p.x - pad.spawn) < 41 && Math.abs(p.y - pad.y) < 27) this.savePad(i)
            }
            this.collectExplorationPickup()
            const nearPortal = Math.abs(p.x - portal.x) < 37 && Math.abs(p.y - portal.y) < 44
            if (nearPortal && this.relaysReady) this.startPortal()
            else if (nearPortal && !this.portalWarned) {
                this.portalWarned = true
                this.game.director.notice(`还需接通 ${relays.length - this.relayCount} 处中继。`, 2.8)
            }
            if (!nearPortal) this.portalWarned = false
        }

        awardClear() {
            if (this.isGuest) return
            const seconds = this.game.levelRunTime
            const rounds = this.game.player.ammo
            const time = Math.round(60 * clamp((225 - seconds) / 140, 0, 1))
            const ammo = Math.min(rounds, 35)
            this.game.clearAwards = { seconds, rounds, time, ammo }
            this.game.runReview[fifth].rounds = rounds
            this.game.awardScore(level.clearBonus + time + ammo)
            this.game.events.emit('level:clear', fifth, this.game.score)
            this.openStory('exit')
        }

        stepWorld(delta) {
            const p = this.game.player
            this.link.tick(delta)
            this.game.events.emit('frame:update', delta)
            this.game.elapsed += delta
            this.game.levelRunTime += delta
            this.game.levelTime += delta
            this.flashTime = Math.max(0, this.flashTime - delta)
            if (this.supportEndsAt !== null && this.game.levelRunTime >= this.supportEndsAt) this.clearSupportDrones()
            if (this.inArena && !this.isGuest && !this.game.bossDone && this.game.levelRunTime >= this.nextArenaAmmoAt) {
                this.refreshArenaAmmo()
                this.nextArenaAmmoAt += arenaAmmoInterval
            }
            this.game.slowTime = Math.max(0, this.game.slowTime - delta)
            this.game.guardTime = Math.max(0, this.game.guardTime - delta)
            this.game.timer -= delta
            if (this.game.timer <= 0) this.game.view.byId('banner').hidden = true
            p.invincible = Math.max(0, p.invincible - delta)
            p.recoil = Math.max(0, p.recoil - delta)
            p.slash = Math.max(0, p.slash - delta)
            p.cooldown -= delta

            if (p.dead) {
                this.stepDown(delta)
                return
            }

            const solid = this.solids()
            this.stepHero(delta, solid)
            if (this.isGuest) this.guestInteract()
            else this.interactiveMap()
            if (this.game.mode !== 'playing') return
            this.focusCamera(delta)
            // Supplies are per-player: everyone collects for their own body,
            // while robots stay on the host and are mirrored everywhere else.
            this.game.collectPickups()
            if (!this.isGuest) this.game.updateEnemies(delta)
            if (this.game.mode !== 'playing') return
            if (this.bossHazards.length) this.updateBossHazards(delta)
            if (this.game.mode !== 'playing') return
            if (this.isGuest) this.stepGuestShots(delta, solid)
            else this.moveShots(delta, solid)
            if (this.game.mode !== 'playing') return
            this.game.updateSparks(delta)
            this.game.audio.updateBattleMix(delta)
            this.game.hud.update()

            if (this.isGuest) return
            if (this.inArena && this.game.bossDone && !this.bossAnnounced) {
                this.bossAnnounced = true
                this.victoryDelay = 1.4
                this.clearSupportDrones()
                this.bossHazards = []
                this.game.shots = []
                p.invincible = Math.max(p.invincible, 2)
                this.announce('岳麓回授机停机 · 旧指令已切断', 2.4)
            }
            if (this.victoryDelay >= 0) {
                this.victoryDelay -= delta
                if (this.victoryDelay <= 0) this.awardClear()
            }
        }

        setCaption() {
            const chapter = stories[this.story.kind]
            const line = chapter.lines.findLast(([at]) => at <= this.story.time)
            const view = this.game.view
            view.byId('story-dialogue').hidden = !line
            view.byId('story-title').hidden = this.story.time > (this.story.kind === 'transfer' ? 2.9 : 4.2)
            if (!line || line === this.story.line) return
            this.story.line = line
            view.byId('story-speaker').textContent = line[1]
            view.byId('opening-caption').textContent = line[2]
        }

        openStory(kind, transformation = null) {
            const chapter = stories[kind]
            const view = this.game.view
            this.story = { kind, time: 0, line: null, transformation }
            this.game.epilogue = kind === 'exit'
            this.game.director.changeMode('intro')
            view.film.hidden = true
            const intro = view.byId('intro')
            intro.style.setProperty('--shot-accent', kind === 'transfer' || kind === 'transform' ? violet : mint)
            intro.classList.toggle('film-playing', false)
            intro.classList.toggle('epilogue', kind === 'exit')
            view.byId('story-chapter').textContent = chapter.chapter
            view.byId('story-title').textContent = chapter.title
            view.byId('film-location').hidden = true
            const skip = view.byId('skip')
            if (skip.firstChild) skip.firstChild.nodeValue = kind === 'transfer' ? '跳过传送 ' : '跳过剧情 '
            skip.focus({ preventScroll: true })
            this.setCaption()
        }

        closeStory(original) {
            const { kind: chapter, transformation } = this.story
            this.story = null
            if (chapter === 'exit') {
                original.call(this.game.director)
                this.game.view.byId('heading').textContent = '旧站信号已归档'
                return
            }
            if (transformation) this.completeTransformation(transformation.enemy)
            this.enterPlay(chapter)
        }

        enterPlay(chapter) {
            this.game.epilogue = false
            this.game.director.changeMode('playing')
            const hint = chapter === 'transform' ? '步枪弹 +50 · 等飞行核心打开再射击'
                : chapter === 'transfer' ? sections[arenaSection].hint : sections[0].hint
            this.game.director.notice(hint, 4)
            document.activeElement?.blur()
        }

        startTransformation(enemy) {
            enemy.hp = 0
            enemy.phase = 'transforming'
            this.context.addAmmo(50)
            this.bossHazards = []
            this.game.shots = []
            this.game.sparks = []
            this.openStory('transform', { enemy, x: enemy.x, y: enemy.y })
        }

        completeTransformation(enemy) {
            if (!enemy || enemy.phase !== 'transforming' || !this.game.enemies.includes(enemy)) return
            enemy.maze.form = 2
            enemy.maze.skill = null
            enemy.maze.nextAttack = 0
            enemy.maxHp = Math.round(enemy.maxHp * 1.5)
            enemy.hp = enemy.maxHp
            enemy.x = flightOrigin.x
            enemy.y = flightOrigin.y
            enemy.phase = 'idle'
            enemy.clock = 0
            enemy.engaged = true
        }

        startFifth(totals) {
            this.mount()
            this.relayMask = 0
            this.windLogRead = false
            this.nextRelayRequestAt = 0
            this.portalWarned = false
            this.taken.clear()
            this.visitedPads.clear()
            this.explorationPickups = dealExplorationPickups()
            this.shieldCharged = false
            this.flashTime = 0
            this.echoRounds = 0
            this.capturePickupCheckpoint()
            this.pendingTakes.clear()
            this.syncSection = -1
            this.story = null
            if (this.game.filmState !== 'none' || this.game.filmUrl) this.game.director.stopFilm()
            this.game.director.stopVoice()
            this.game.loadLevel(fifth, totals)
            this.openStory('entry')
        }

        quickKey(event) {
            if ((event.code !== 'Tab' && event.key !== 'Tab') || event.repeat || event.defaultPrevented
                || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
            if (this.game.mode !== 'title' || !this.game.mods.isActive(id) || !this.canEnterFifth() || this.game.levelIndex >= fifth) return
            if (this.app.modScreen?.open || this.app.keyScreen?.open || this.app.netScreen?.open
                || event.target?.closest?.('input, textarea, select, [contenteditable]')) return

            event.preventDefault()
            event.stopPropagation()
            const { game } = this
            game.mods.lock()
            game.audio.init()
            game.audio.stopTransport(true)
            game.revivesRemaining = game.maxRevives
            game.runReview = []
            if (game.view.soundtrack.readyState) game.view.soundtrack.currentTime = 0
            this.startFifth()
        }

        box(ctx, color, x, y, w, h) {
            ctx.fillStyle = color
            ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
        }

        label(ctx, text, x, y, color, size = 15, align = 'center') {
            ctx.fillStyle = color
            ctx.font = `bold ${size}px "Microsoft YaHei", sans-serif`
            ctx.textAlign = align
            ctx.fillText(text, Math.round(x), Math.round(y))
        }

        line(ctx, x, y, tx, ty, color, width = 2) {
            ctx.strokeStyle = color
            ctx.lineWidth = width
            ctx.beginPath()
            ctx.moveTo(x, y)
            ctx.lineTo(tx, ty)
            ctx.stroke()
        }

        visible(x, y, w = 0, h = 0) {
            return x + w >= this.cameraX - 88 && x <= this.cameraX + this.game.width + 88
                && y + h >= this.cameraY - 80 && y <= this.cameraY + screenHeight + 80
        }

        drawDeck(ctx, part) {
            this.box(ctx, '#42586d', part.x, part.y, part.w, Math.min(13, part.h))
            this.box(ctx, '#a6cfdd', part.x, part.y, part.w, 3)
            for (let x = part.x + 7; x < part.x + part.w - 4; x += 16) {
                this.box(ctx, '#27313d', x, part.y + 6, 5, 3)
            }
        }

        drawStructure(ctx, part) {
            if (!this.visible(part.x, part.y, part.w, part.h)) return
            if (part.ledge) {
                this.box(ctx, '#303037', part.x, part.y, part.w, part.h)
                this.drawDeck(ctx, part)
                if (part.catwalk) {
                    const { x, y, w } = part
                    this.box(ctx, '#a97a53', x + 4, y - 25, w - 8, 3)
                    this.box(ctx, '#5e5350', x + 4, y - 13, w - 8, 2)
                    for (let post = x + 5; post <= x + w - 8; post += 34) {
                        this.box(ctx, '#715d53', post, y - 25, 3, 25)
                    }
                }
                return
            }
            this.box(ctx, '#262a32', part.x, part.y, part.w, part.h)
            if (!part.wall) return
            this.box(ctx, '#604c4e', part.x + 2, part.y, 3, part.h)
            for (let y = part.y + 17; y < part.y + part.h - 5; y += 35) this.box(ctx, '#8b5b4e', part.x + 7, y, 3, 3)
        }

        drawPad(ctx, pad, index) {
            const x = pad.spawn
            const y = pad.y
            if (index === 0 || !this.visible(x, y) || Boolean(pad.arena) !== this.inArena) return
            const saved = index === this.game.sectionIndex
            this.box(ctx, '#223f46', x - 19, y - 7, 38, 6)
            this.box(ctx, saved ? mint : '#598088', x - 16, y - 8, 32, 3)
            this.box(ctx, '#39596c', x - 27, y - 35, 5, 27)
            this.box(ctx, saved ? mint : '#598088', x - 28, y - 36, 7, 5)
            if (Math.abs(this.game.player.x - x) < 158 && Math.abs(this.game.player.y - y) < 110) {
                this.label(ctx, saved ? '检查点已保存' : pad.name, x, y - 43, saved ? mint : '#eaf4ea', 13)
            }
        }

        drawMazeObjects(ctx, time) {
            for (const rail of maze.ladders) {
                if (!this.visible(rail.x, rail.top, 0, rail.bottom - rail.top)) continue
                this.box(ctx, '#49373b', rail.x - 15, rail.top, 4, rail.bottom - rail.top)
                this.box(ctx, '#49373b', rail.x + 11, rail.top, 4, rail.bottom - rail.top)
                for (let y = rail.top + 9; y < rail.bottom; y += 15) this.box(ctx, '#a18272', rail.x - 12, y, 24, 3)
            }
            const group = this.relayGroup
            for (let i = 0; i < relays.length; i++) {
                const node = relays[i]
                if (!this.visible(node.x, node.y)) continue
                const on = Boolean(this.relayMask & (1 << i))
                const locked = node.group > group
                this.box(ctx, '#142432', node.x - 20, node.y - 19, 40, 40)
                this.box(ctx, '#435d6a', node.x - 16, node.y - 17, 32, 34)
                this.box(ctx, on ? mint : locked ? '#536171' : amber, node.x - 10, node.y - 10, 20, 10)
                this.box(ctx, '#182734', node.x - 9, node.y + 5, 18, 7)
                const caption = on ? `${node.name}已接通` : locked ? `${node.name}未解锁` : node.name
                this.label(ctx, caption, node.x, node.y - 29, on ? mint : locked ? '#9eacb7' : amber, 14)
            }
            if (this.visible(windLog.x, windLog.y)) {
                this.box(ctx, '#243540', windLog.x - 15, windLog.y - 10, 30, 26)
                this.box(ctx, '#e3bf89', windLog.x - 8, windLog.y - 8, 16, 11)
                this.box(ctx, '#8e6a55', windLog.x - 5, windLog.y - 4, 10, 2)
                this.label(ctx, this.windLogRead ? '记录已读' : '风廊值班记录', windLog.x, windLog.y - 20,
                    this.windLogRead ? mint : amber, 13)
            }
            if (!this.visible(portal.x, portal.y - 96, 0, 96)) return
            const ready = this.relaysReady
            const color = ready ? violet : '#697285'
            ctx.save()
            ctx.beginPath()
            ctx.ellipse(portalMarker.x, portalMarker.y, 29, 43, 0, 0, Math.PI * 2)
            ctx.fillStyle = ready ? '#30295a' : '#192832'
            ctx.fill()
            ctx.strokeStyle = color
            ctx.lineWidth = 4
            ctx.stroke()
            if (ready) {
                ctx.globalAlpha = .58 + Math.sin(time * 4) * .12
                ctx.beginPath()
                ctx.ellipse(portalMarker.x, portalMarker.y, 19, 30, 0, 0, Math.PI * 2)
                ctx.strokeStyle = mint
                ctx.lineWidth = 2
                ctx.stroke()
            }
            ctx.restore()
            this.label(ctx, ready ? '山顶回授舱' : '传送门待接通', portal.x, portal.y - 103, color, 15)
        }

        drawBossHazard(ctx, hazard, live) {
            ctx.save()
            if (hazard.kind === 'blade') {
                const { originX, turnX, color, radius } = hazard
                if (live) {
                    const { x, y } = bladePosition(hazard)
                    const trail = bladePosition(hazard, hazard.life + .10)
                    this.line(ctx, trail.x, trail.y, x, y, color + '80', 8)
                    ctx.translate(x, y)
                    ctx.rotate((hazard.duration - hazard.life) * 14)
                    ctx.beginPath()
                    ctx.arc(0, 0, radius, -.85 * Math.PI, .65 * Math.PI)
                    ctx.strokeStyle = color
                    ctx.lineWidth = 5
                    ctx.stroke()
                    this.line(ctx, -radius + 2, 0, radius - 2, 0, '#fff6da', 3)
                } else {
                    this.line(ctx, originX, bladeOutboundY, turnX, bladeOutboundY, color, 5)
                    this.line(ctx, turnX, bladeReturnY, originX, bladeReturnY, '#fff1c5', 3)
                    this.line(ctx, turnX, bladeOutboundY, turnX, bladeReturnY, color, 4)
                }
            } else if (hazard.kind === 'groundBurst') {
                const { radius, color } = hazard
                for (const { x, y } of hazard.centers) {
                    ctx.beginPath()
                    ctx.arc(x, y, radius, Math.PI, 2 * Math.PI)
                    ctx.lineTo(x - radius, y)
                    ctx.fillStyle = color + (live ? '94' : '48')
                    ctx.fill()
                    ctx.strokeStyle = color
                    ctx.lineWidth = live ? 3 : 2
                    ctx.stroke()
                    if (live) this.line(ctx, x - radius + 8, y - 4, x + radius - 8, y - 4, '#fff2d4', 4)
                }
            } else {
                for (const { origin, end } of hazard.lanes) {
                    this.line(ctx, origin.x, origin.y, end.x, end.y, hazard.color + (live ? 'af' : '60'), hazard.width)
                    this.line(ctx, origin.x, origin.y, end.x, end.y, live ? '#fff5ff' : hazard.color, live ? 7 : 2)
                }
            }
            ctx.restore()
        }

        drawBossWarning(ctx, enemy, time) {
            const { skill, target, nextAttack } = enemy.maze
            if (!skill || (enemy.phase !== 'warning' && enemy.phase !== 'volley')) return
            ctx.save()
            ctx.globalAlpha = this.game.view.reduceMotion.matches ? .44 : .31 + .17 * Math.sin(time * 11) ** 2
            for (const attack of skill.attacks.slice(nextAttack)) {
                if (attack.kind === 'support') {
                    for (const { x, y } of supportOrigins) {
                        this.box(ctx, '#70e5d731', x - 24, y - 20, 48, 40)
                        this.box(ctx, '#a5eee7', x - 18, y - 20, 36, 3)
                        this.box(ctx, '#a5eee7', x - 18, y + 17, 36, 3)
                    }
                } else if (attack.kind === 'laser' || attack.kind === 'groundBurst' || attack.kind === 'blade') {
                    this.drawBossHazard(ctx, bossHazard(attack, target, enemy), false)
                } else if (attack.kind === 'wings') {
                    for (const { origin, end } of wingLanes(enemy, target)) {
                        this.line(ctx, origin.x, origin.y, end.x, end.y, '#ffad8c', 2)
                    }
                } else if (attack.kind === 'ring') {
                    for (let i = 0; i < attack.count; i++) {
                        const angle = attack.angle + i * Math.PI * 2 / attack.count
                        const from = ray(enemy, angle, 37)
                        const to = ray(enemy, angle, 83)
                        this.line(ctx, from.x, from.y, to.x, to.y, '#a5eee7', 3)
                    }
                } else if (attack.kind === 'fan') {
                    const angle = Math.atan2(target.y - enemy.y, target.x - enemy.x)
                    for (const spread of [attack.spread[0], 0, attack.spread.at(-1)]) {
                        this.line(ctx, enemy.x, enemy.y, enemy.x + Math.cos(angle + spread) * 340,
                            enemy.y + Math.sin(angle + spread) * 340, amber, spread ? 1 : 3)
                    }
                } else {
                    const y = sweepY(attack.kind)
                    this.line(ctx, arena.x + 18, y, arena.x + arena.w - 18, y, attack.kind === 'high' ? '#ff8d9d' : amber, 4)
                }
            }
            ctx.restore()
        }

        drawGroundBoss(ctx, x, y, hit, exposed, warning, fast) {
            this.box(ctx, '#232a33', x - 62, y + 15, 124, 14)
            this.box(ctx, '#592b37', x - 54, y - 32, 108, 57)
            this.box(ctx, hit ? '#ffdbcb' : '#cc5b54', x - 46, y - 29, 92, 8)
            this.box(ctx, '#132433', x - 22, y - 17, 44, 40)
            this.box(ctx, exposed ? mint : warning ? amber : '#514963', x - 13, y - 8, 26, 22)
            if (exposed) this.box(ctx, '#e9ffdd', x - 5, y - 3, 10, 13)
            for (const side of [-1, 1]) {
                this.box(ctx, '#193043', x + side * 42 - 12, y - 19, 24, 27)
                this.box(ctx, fast ? '#ffc381' : '#89adc0', x + side * 42 - 6, y - 14, 12, 5)
                this.box(ctx, '#627783', x + side * 47 - 12, y + 27, 24, 7)
            }
        }

        drawFlyingBoss(ctx, x, y, time, hit, exposed, warning, wings = 1) {
            const scenery = this.game.renderer.scenery
            const wing = 35 + 23 * wings
            const thrust = this.game.view.reduceMotion.matches ? 8 : 8 + Math.sin(time * 25) * 3
            for (const side of [-1, 1]) {
                const rotor = x + side * wing
                scenery.polygon('#39454e', [[x, y - 13], [rotor, y - 18], [rotor + side * 8, y - 2],
                [rotor, y + 8], [x, y + 16]])
                this.box(ctx, '#8f4d53', rotor - 13, y - 13, 26, 15)
                this.box(ctx, '#c98d78', rotor - 16, y - 14, 32, 4)
                this.box(ctx, '#263e57', rotor - 10, y + 7, 20, 10)
                this.box(ctx, '#68b6e7a6', rotor - 6, y + 16, 12, thrust)
                this.box(ctx, '#cef4ff', rotor - 3, y + 16, 6, thrust - 3)
            }
            scenery.polygon('#56343e', [[x - 32, y - 13], [x - 18, y - 24], [x + 22, y - 24],
            [x + 33, y - 8], [x + 22, y + 19], [x - 23, y + 19]])
            this.box(ctx, hit ? '#ffdbcb' : '#bf6662', x - 18, y - 21, 39, 5)
            this.box(ctx, '#192b3d', x - 17, y - 10, 34, 22)
            this.box(ctx, exposed ? mint : warning ? amber : violet, x - 12, y - 6, 24, 14)
            if (exposed) this.box(ctx, '#e9ffdd', x - 5, y - 3, 10, 8)
            this.game.renderer.actors.badge(this.game.view.robotBadge, x - 7, y + 12, 14, '#a72d39')
        }

        drawRobot(ctx, enemy, time) {
            const { x, y, type } = enemy
            if (enemy.destroyed || !this.inZone(x) || !this.visible(x, y)) return
            // A mirrored robot never ran `configureEnemy`, so it grows the few
            // fields the painter needs and the host fills them from the link.
            const state = enemy.maze ?? (enemy.maze = { spec: { arena: x >= arena.x }, warm: 0, target: null, skill: null, form: 1 })
            if (state.warm > 0 && state.target) {
                ctx.save()
                ctx.globalAlpha = .31
                this.line(ctx, x, y, state.target.x, state.target.y, '#f7ab7d', 1)
                ctx.restore()
            }
            if (type === 'turret') {
                const ready = state.warm > 0
                const kick = enemy.recoil / .14 * 4
                const bracket = x - enemy.direction * 16
                this.box(ctx, '#242b37', bracket - 5, y - 19, 10, 38)
                this.box(ctx, '#566270', bracket - 3, y - 16, 6, 32)
                for (const offset of [-13, 10]) this.box(ctx, '#a18272', bracket - 2, y + offset, 4, 3)
                this.box(ctx, '#492934', x - 14, y - 14, 28, 28)
                this.box(ctx, '#733741', x - 11, y - 10, 22, 20)
                this.box(ctx, enemy.hit > 0 ? '#ffe7d1' : '#bf574e', x - 11, y - 12, 22, 4)
                ctx.save()
                ctx.translate(x, y)
                const target = ready ? state.target : null
                ctx.rotate(kick > 0 ? enemy.shotAngle ?? enemy.aimAngle :
                    target ? Math.atan2(target.y - y, target.x - x) : enemy.aimAngle)
                this.box(ctx, '#222632', 4 - kick, -4, 22, 8)
                this.box(ctx, ready ? '#ffc891' : '#9a7777', 11 - kick, -3, 10, 3)
                if (kick > 1.4) {
                    this.box(ctx, '#ffb87c', 25 - kick, -3, 8, 6)
                    this.box(ctx, '#fff4cc', 25 - kick, -1, 13, 2)
                }
                ctx.restore()
                this.game.renderer.actors.badge(this.game.view.robotBadge, x - 6 - enemy.direction * 4, y - 6, 12, '#a72d39')
                for (let i = 0; i < 2; i++) this.box(ctx, i < enemy.hp ? '#ef9890' : '#342b39', x - 9 + i * 10, y - 24, 8, 2)
                return
            }
            if (type !== 'boss') {
                this.game.renderer.actors.drawEnemy(enemy, x, time)
                return
            }

            const exposed = enemy.phase === 'exposed'
            const warning = enemy.phase === 'warning'
            const fast = enemy.hp <= enemy.maxHp / 2
            this.drawBossWarning(ctx, enemy, time)
            const airborne = state.form === 2
            if (airborne) this.drawFlyingBoss(ctx, x, y, time, enemy.hit > 0, exposed, warning)
            else this.drawGroundBoss(ctx, x, y, enemy.hit > 0, exposed, warning, fast)
            const accent = airborne ? violet : amber
            this.box(ctx, '#121c29', x - 66, y - 69, 132, 9)
            this.box(ctx, exposed ? mint : accent, x - 64, y - 67, 128 * enemy.hp / enemy.maxHp, 5)
            const name = airborne ? '岳麓回授机 · 飞行核心' : '岳麓回授机 · 地面机体'
            const status = exposed ? '核心打开' : warning && state.skill ? `${state.skill.name} · ${state.skill.hint}` : name
            this.label(ctx, status, x, y - 77, exposed ? mint : accent)
        }

        pickupCaption(ctx, text, x, y, color) {
            const width = text.length * 11 + 13
            this.box(ctx, '#182830', x - width / 2, y - 13, width, 17)
            this.label(ctx, text, x, y, color, 12)
        }

        drawSupply(ctx, item, time) {
            const x = item.x
            const y = item.y + Math.sin(time * 4) * 4
            this.box(ctx, '#253c42', x - 11, y - 10, 22, 20)
            if (item.kind === 'ammo') {
                this.box(ctx, '#f4c67f', x - 9, y - 8, 18, 3)
                for (const offset of [-6, -1, 4]) this.box(ctx, '#f4c67f', x + offset, y - 3, 3, 11)
            } else {
                this.box(ctx, '#a6ebcb', x - 9, y - 8, 18, 3)
                this.box(ctx, '#a6ebcb', x - 2, y - 5, 4, 11)
                this.box(ctx, '#a6ebcb', x - 6, y - 1, 12, 4)
            }
        }

        drawGear(ctx, item, time) {
            const x = item.x
            const y = item.y + (this.game.view.reduceMotion.matches ? 0 : Math.sin(time * 5) * 4)
            if (item.kind === 'guard') {
                this.game.renderer.actors.drawCrestShield(x, y, .79)
                this.box(ctx, '#182830', x - 42, y - 35, 84, 17)
                this.label(ctx, '中南校徽盾牌', x, y - 22, 12, '#b6f1e8')
                return
            }
            const color = item.kind === 'weapon' ? this.game.level.special.color : '#d4b5ff'
            const caption = item.kind === 'weapon' ? this.game.level.special.label : '缓速模块'
            this.box(ctx, '#11222b', x - 18, y - 12, 36, 24)
            this.box(ctx, color, x - 18, y - 12, 36, 3)
            if (item.kind === 'weapon') {
                this.box(ctx, color, x - 12, y - 4, 25, 4)
                this.box(ctx, color, x - 8, y, 6, 7)
            } else {
                this.box(ctx, color, x - 7, y - 5, 14, 12)
                this.box(ctx, '#223846', x - 3, y - 2, 6, 6)
            }
            this.box(ctx, '#182830', x - 39, y - 33, 78, 17)
            this.label(ctx, caption, x, y - 20, 12, color)
        }

        drawPickups(ctx, time) {
            const renderer = this.game.renderer
            const visibleHere = item => this.visible(item.x, item.y) && (item.x >= arena.x) === this.inArena
            for (const item of this.game.supplies) {
                if (!visibleHere(item)) continue
                this.drawSupply(ctx, item, time)
                const y = item.y + Math.sin(time * 4) * 4 - 18
                if (item.kind === 'ammo') this.pickupCaption(ctx, `弹药包 ×${item.amount}`, item.x, y, '#f4c67f')
                else this.pickupCaption(ctx, '护盾补给', item.x, y, '#a6ebcb')
            }
            for (const item of this.game.gearPickups) {
                if (visibleHere(item)) this.drawGear(ctx, item, time)
            }
            const rocket = this.game.rocketPickup
            if (rocket && visibleHere(rocket)) renderer.actors.drawRocketPickup(rocket.x, rocket.y, time)
            if (this.inArena) return
            for (const item of this.explorationPickups) {
                if (this.taken.has(item.id) || !visibleHere(item)) continue
                const { kind, x } = item
                const { name, color, amount } = explorationGear[kind]
                if (kind === 'ammo' || kind === 'shield') {
                    this.drawSupply(ctx, item, time)
                    const y = item.y + Math.sin(time * 4) * 4 - 18
                    this.pickupCaption(ctx, kind === 'ammo' ? `${name} ×${amount}` : name, x, y, color)
                    continue
                }
                if (kind === 'weapon' || kind === 'guard' || kind === 'slow') {
                    this.drawGear(ctx, item, time)
                    continue
                }
                const y = item.y + (this.game.view.reduceMotion.matches ? 0 : Math.sin(time * 5) * 4)
                this.box(ctx, '#11222b', x - 17, y - 12, 34, 24)
                this.box(ctx, color, x - 17, y - 12, 34, 3)
                if (kind === 'pulse') {
                    renderer.scenery.polygon('#318bc2', [[x - 9, y - 7], [x + 9, y - 7],
                    [x + 7, y + 3], [x, y + 9], [x - 7, y + 3]])
                    this.box(ctx, color, x - 4, y - 4, 8, 5)
                } else if (kind === 'flash') {
                    renderer.scenery.polygon(color, [[x - 2, y - 8], [x + 6, y - 8], [x + 2, y - 1],
                    [x + 8, y - 1], [x - 3, y + 10], [x - 1, y + 3], [x - 7, y + 3]])
                } else {
                    for (const offset of [-7, 1]) {
                        this.box(ctx, color, x + offset, y - 6, 5, 13)
                        this.box(ctx, '#5c3448', x + offset + 1, y + 2, 3, 3)
                    }
                }
                this.pickupCaption(ctx, name, x, y - 20, color)
            }
        }

        drawExplorationEffects(ctx) {
            const effects = []
            if (this.flashTime > 0) effects.push(['flash', `${Math.ceil(this.flashTime)} 秒`])
            if (this.echoRounds > 0) effects.push(['echo', `${this.echoRounds} 发`])
            for (const [index, [kind, status]] of effects.entries()) {
                const { name, color } = explorationGear[kind]
                const x = 16 + index * 132
                this.box(ctx, '#14232cd9', x, screenHeight - 31, 125, 21)
                this.label(ctx, `${name} · ${status}`, x + 8, screenHeight - 16, color, 12, 'left')
            }
        }

        drawShot(ctx, shot) {
            const angle = Math.atan2(shot.velocity.y, shot.velocity.x)
            ctx.save()
            ctx.translate(Math.round(shot.x), Math.round(shot.y))
            ctx.rotate(angle)
            if (shot.rocket) {
                this.box(ctx, '#fbb67b73', -24, -2, 16, 4)
                this.box(ctx, '#ffd382', -14, -3, 13, 6)
                this.game.renderer.actors.polygon('#fae9ac', [[-2, -4], [4, -4], [9, 0], [4, 4], [-2, 4]])
            } else if (shot.wave) {
                ctx.beginPath()
                ctx.moveTo(-33, 9)
                ctx.lineTo(-12, -9)
                ctx.lineTo(5, -10)
                ctx.lineTo(27, 8)
                ctx.fillStyle = '#402032'
                ctx.fill()
                ctx.beginPath()
                ctx.moveTo(-26, 7)
                ctx.lineTo(-9, -6)
                ctx.lineTo(5, -8)
                ctx.lineTo(18, 7)
                ctx.fillStyle = this.game.highContrast ? '#fff175' : '#ffc36f'
                ctx.fill()
                this.box(ctx, '#fff5d6', -8, 4, 23, 3)
            } else if (shot.weapon) {
                const pulse = shot.weapon === 'pulse'
                this.box(ctx, pulse ? '#b0d9ff' : '#ffc880', pulse ? -26 : -8, -2, pulse ? 28 : 11, 4)
                this.box(ctx, '#fff5d9', pulse ? -13 : -4, -1, pulse ? 16 : 6, 2)
            } else if (shot.hostile) {
                this.box(ctx, '#2a1826', -14, -4, 19, 8)
                this.box(ctx, this.game.highContrast ? '#ffda6b' : '#ff9276', -11, -2, 15, 4)
                this.box(ctx, '#fff0ba', -3, -1, 7, 2)
            } else {
                this.box(ctx, '#9af6dc', -11, -2, 13, 4)
                this.box(ctx, '#e4ffee', -4, -1, 7, 2)
            }
            ctx.restore()
        }

        drawWorldActors(ctx, time) {
            this.drawPickups(ctx, time)
            for (const enemy of this.game.enemies) this.drawRobot(ctx, enemy, time)
            const p = this.game.player
            if (p.dead) this.game.renderer.drawDown(p.x, p.y)
            else {
                this.game.renderer.actors.drawPlayer(p.x, p.y, time)
                if (this.shieldCharged) this.drawPulseShield(ctx, p)
            }
            this.drawPeers(ctx, time)
            for (const shot of this.game.shots) {
                if (this.visible(shot.x, shot.y)) this.drawShot(ctx, shot)
            }
            for (const spark of this.game.sparks) this.box(ctx, spark.color, spark.x, spark.y, 3, 3)
            for (const blast of this.game.blasts) this.game.renderer.actors.drawRocketBurst(blast)

            const aim = this.game.input.aim
            if (aim.visible && !p.dead && this.game.mode === 'playing') {
                const stick = aim.source === 'stick'
                const x = stick ? p.x + Math.cos(p.angle) * 120 : aim.x
                const y = stick ? p.muzzleY() + Math.sin(p.angle) * 120 : aim.y
                this.line(ctx, x - 7, y, x + 7, y, '#e4fff0', 1)
                this.line(ctx, x, y - 7, x, y + 7, '#e4fff0', 1)
            }
        }

        /** Mirrored players: body, name and shield cells, like a co-op run. */
        drawPeers(ctx, time) {
            const actors = this.game.renderer.actors
            for (const remote of this.game.net.remotes) {
                const state = remote.state
                if (!this.inZone(state.x)) continue
                if (state.dead) {
                    this.game.renderer.drawDown(state.x, state.y)
                    this.label(ctx, `${remote.name} · 阵亡`, state.x, state.y - 26, '#ff9c85', 12)
                    continue
                }
                ctx.save()
                ctx.globalAlpha *= .82
                actors.drawPlayer(state.x, state.y, time, false, state.pose)
                ctx.restore()
                this.drawPeerShields(ctx, state.x, state.y - 60, state.hp)
                this.label(ctx, remote.name, state.x, state.y - 67, '#d8d8d8', 12)
            }
        }

        /** Four cells above a peer, matching the HUD shield bar. */
        drawPeerShields(ctx, x, y, hp) {
            const width = 10
            const gap = 2
            const left = x - (shieldCells * width + (shieldCells - 1) * gap) / 2
            for (let index = 0; index < shieldCells; index++) {
                const sx = left + index * (width + gap)
                const filled = index < hp
                this.box(ctx, filled ? '#a8f4df' : '#72958f', sx, y, width, 4)
                this.box(ctx, filled ? '#8de8ce' : '#182e33', sx + 1, y + 1, width - 2, 2)
            }
        }

        drawVerticalProgress(ctx) {
            const w = 11
            const h = 166
            const x = this.game.width - w - 13
            const y = 82
            const filled = Math.round(h * this.progress() / 100)
            this.box(ctx, '#222923', x, y, w, h)
            if (filled > 0) this.box(ctx, '#f5bf73', x, y + h - filled, w, filled)
            return { x, y, w, h }
        }

        drawTaskPanel(ctx, bar) {
            const group = this.relayGroup
            let rows
            let title = `中继 ${this.relayCount}/${relays.length}`
            if (this.inArena) {
                rows = [{ title: '击败岳麓回授机', done: this.game.bossDone }]
                title = '当前任务'
            } else if (this.relaysReady) {
                rows = [{ title: '前往天线舱传送门' }]
            } else {
                const current = relayGroups[group]
                title += ` · ${current.name}`
                rows = current.nodes.map(({ name }, offset) => ({
                    title: `接通${name}`,
                    done: Boolean(this.relayMask & (1 << (group * relaysPerGroup + offset)))
                }))
            }

            const w = 166
            const h = 31 + rows.length * 21
            const x = bar.x - w - 8
            const y = bar.y
            ctx.save()
            ctx.globalAlpha = .25
            this.box(ctx, '#0d1a23', x, y, w, h)
            this.box(ctx, '#708f99', x, y, w, 1)
            ctx.restore()
            this.label(ctx, title, x + 11, y + 19, '#b6d0d7', 12, 'left')
            for (const [index, task] of rows.entries()) {
                const baseline = y + 39 + index * 21
                const color = task.done ? mint : '#fff1d5'
                this.label(ctx, task.done ? '✓' : '□', x + 16, baseline, color, 13)
                this.label(ctx, task.title, x + 28, baseline, color, 13, 'left')
            }
            return { x, y, w, h }
        }

        drawObjectiveArrow(ctx, hud, target, caption, placed) {
            const width = this.game.width
            const targetX = target.x - Math.round(this.cameraX)
            const targetY = target.y - Math.round(this.cameraY)
            const arrowY = targetY - 46
            const free = bounds => placed.every(item => !overlap(bounds.left, bounds.right, item.left, item.right)
                || !overlap(bounds.top, bounds.bottom, item.top, item.bottom))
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
                this.pickupCaption(ctx, caption, x, captionY, target.color)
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
            ctx.fillStyle = target.color
            ctx.fill()
            ctx.restore()
        }

        drawObjectiveArrows(ctx, hud) {
            if (this.inArena) return
            const placed = []
            if (!this.relaysReady) {
                const p = this.game.player
                const distance = relay => Math.hypot(relay.x - p.x, relay.y - p.y)
                const group = this.relayGroup
                const remaining = relays.filter((_, index) => this.relayAvailable(index, group))
                    .sort((a, b) => distance(a) - distance(b))
                for (const relay of remaining) this.drawObjectiveArrow(ctx, hud, relay, relay.name, placed)
                return
            }
            this.drawObjectiveArrow(ctx, hud, portalMarker, '天线舱传送门', placed)
        }

        drawPulseShield(ctx, player) {
            const prone = player.animation.prone
            ctx.save()
            ctx.beginPath()
            ctx.ellipse(player.x, player.y - 25 + prone * 11, 25 + prone * 14, 30 - prone * 12, 0, 0, Math.PI * 2)
            ctx.fillStyle = '#349cff35'
            ctx.fill()
            ctx.strokeStyle = explorationGear.pulse.color
            ctx.lineWidth = 2
            ctx.stroke()
            ctx.restore()
        }

        drawStationRooms(ctx, time) {
            const scenery = this.game.renderer.scenery
            for (const { x, y, w, h, color, beam, inner, lights } of chambers) {
                if (!this.visible(x, y, w, h)) continue
                const base = y + h
                scenery.polygon(color, [[x, y + 58], [x + 71, y], [x + w - 100, y + 26],
                [x + w, y + 104], [x + w, base - 72], [x + w - 94, base], [x, base - 24]])
                scenery.polygon(inner, [[x + 26, y + 82], [x + 83, y + 31], [x + w - 106, y + 58],
                [x + w - 23, y + 136], [x + w - 23, base - 93], [x + w - 106, base - 27], [x + 26, base - 49]])
                this.line(ctx, x + 74, y + 31, x + w - 101, y + 55, beam, 6)
                for (const offset of lights) {
                    const px = x + offset
                    const lamp = y + 100 + (offset % 107)
                    this.box(ctx, '#242932', px - 9, lamp, 18, h - 184)
                    this.box(ctx, beam, px - 4, lamp, 5, h - 187)
                    this.box(ctx, '#303037', px - 23, lamp - 8, 46, 10)
                    this.box(ctx, '#c98958', px - 17, lamp + 2, 34, 4)
                    scenery.polygon('#e9a16f19', [[px - 17, lamp + 6], [px + 17, lamp + 6],
                    [px + 66, lamp + 180], [px - 66, lamp + 180]])
                    if (!this.game.view.reduceMotion.matches) {
                        const drift = (time * 9 + offset) % 67
                        this.box(ctx, '#f4be7964', px - 31 + drift, lamp + 97, 3, 2)
                    }
                }
            }
            for (const sign of landmarks) {
                if (!this.visible(sign.x, sign.y)) continue
                const width = sign.name.length * 14 + 22
                this.box(ctx, '#1b2c39', sign.x - width / 2, sign.y - 17, width, 24)
                this.box(ctx, '#d09060', sign.x - width / 2, sign.y - 17, width, 2)
                this.label(ctx, sign.name, sign.x, sign.y, '#eaf4ea', 13)
            }
        }

        drawArenaRoom(ctx) {
            this.box(ctx, '#34485d', arena.x + 15, arena.y + 14, arena.w - 29, arena.h - 31)
            const scenery = this.game.renderer.scenery
            this.box(ctx, '#28333e', arena.x + 16, arena.y + 38, arena.w - 32, 131)
            for (let x = arena.x + 67; x < arena.x + arena.w - 44; x += 157) {
                scenery.relayMast(x, arenaFloor - 15, 150, '#6d889d', '#82c4c7')
                this.box(ctx, '#1b2c39', x - 39, arena.y + 71, 79, 41)
                this.box(ctx, '#82c4c7', x - 33, arena.y + 77, 67, 3)
            }
            this.game.renderer.actors.badge(this.game.view.robotBadge, arenaSpawn.x - 16, arena.y + 119, 32, '#a72d39')
        }

        drawIntroHero(x, y, walkingTime, gait) {
            this.game.renderer.actors.drawPlayer(x, y, walkingTime, true, {
                yaw: 1, targetFace: 1, prone: 0,
                gait: this.game.view.reduceMotion.matches ? 0 : gait,
                cycle: walkingTime * 9, air: 0, falling: 0, landing: 0, shield: 0
            })
        }

        drawRiverScene(ctx, time, width) {
            this.game.renderer.scenery.drawRiverBackground(time * 6, time)
            this.box(ctx, '#1f2938', 0, 351, width, 41)
            this.box(ctx, '#59636b', 0, 347, width, 5)
            this.box(ctx, '#647678', 0, 324, width, 3)
            for (let x = 14; x < width; x += 58) {
                this.box(ctx, '#566570', x, 323, 4, 28)
                this.box(ctx, '#91826d', x - 1, 321, 6, 4)
            }
            const mast = width * .72
            this.box(ctx, '#23303e', mast - 3, 207, 6, 143)
            this.box(ctx, mint, mast - 4, 205, 8, 4)
            const ripple = 12 + time % 1.8 * 39
            this.line(ctx, mast - ripple, 209 - ripple * .46, mast + ripple, 209 - ripple * .46, '#6daba48c', 2)
            this.drawIntroHero(width * (.16 + time * .073), 348, time, .78)
        }

        drawStationScene(ctx, time, width) {
            const doorway = width * .62
            const ground = 363
            const walk = clamp((time - .65) / 5.15, 0, 1)
            const door = clamp((time - 1.22) / 1.65, 0, 1)
            const left = width * .22
            const right = width * .86
            this.game.renderer.scenery.factoryBackground(time * 4, time)
            this.box(ctx, '#42363a', 0, ground, width, screenHeight - ground)
            this.box(ctx, '#4e4145', left, 144, right - left, ground - 144)
            this.box(ctx, '#604c4e', left - 13, 140, right - left + 26, 13)
            this.box(ctx, '#d09060', left - 16, 139, right - left + 32, 3)
            for (let x = left + 30; x < doorway - 98; x += 76) {
                this.box(ctx, '#172735', x, 205, 49, 78)
                this.box(ctx, '#506e73', x + 4, 209, 41, 4)
            }
            this.box(ctx, '#342c38', doorway - 54, 178, 108, 36)
            this.game.renderer.actors.badge(this.game.view.robotBadge, doorway - 43, 185, 21, '#a72d39')
            this.label(ctx, '湖大旧站', doorway + 11, 202, '#fff0d1', 15)
            this.box(ctx, '#6d5156', doorway - 57, 234, 114, ground - 234)
            this.box(ctx, '#101d29', doorway - 49, 242, 98, ground - 242)
            this.box(ctx, '#798872', doorway - 45, 248, 90, 5)
            this.box(ctx, '#d2ba83', doorway - 25, 249, 50, 3)
            const shutterBottom = ground - door * (ground - 248)
            this.box(ctx, '#48535c', doorway - 46, 244, 92, shutterBottom - 244)
            for (let y = 257; y < shutterBottom - 1; y += 12) {
                this.box(ctx, '#596671', doorway - 45, y, 90, 2)
            }
            this.box(ctx, '#718684', 0, ground, width, 3)
            this.box(ctx, amber, doorway + 63, 236, 8, 5)
            ctx.save()
            ctx.globalAlpha = 1 - clamp((walk - .84) / .16, 0, 1)
            this.drawIntroHero(width * .28 + (doorway - width * .28) * walk, ground, time, walk > 0 && walk < 1 ? .75 : 0)
            ctx.restore()
        }

        drawEntryCutscene(ctx, time) {
            const cut = 4.55
            const width = this.game.width
            if (time < cut) this.drawRiverScene(ctx, time, width)
            else this.drawStationScene(ctx, time - cut, width)
            const fade = Math.max(1 - time / .48, 1 - Math.abs(time - cut) / .44,
                1 - (stories.entry.duration - time) / .60, 0)
            if (fade > 0) this.box(ctx, `rgba(10,17,27,${fade})`, 0, 0, width, screenHeight)
        }

        drawTransformation(ctx) {
            const { x, y } = this.story.transformation
            const t = this.story.time
            const progress = clamp(t / stories.transform.duration, 0, 1)
            const split = clamp((progress - .18) / .32, 0, 1)
            const lift = clamp((progress - .38) / .52, 0, 1)
            const easing = lift * lift * (3 - 2 * lift)
            const flightX = x + (flightOrigin.x - x) * easing
            const flightY = y + (flightOrigin.y - y) * easing
            ctx.save()
            ctx.globalAlpha = 1 - clamp((progress - .30) / .48, 0, 1)
            this.drawGroundBoss(ctx, x, y, false, false, progress > .15, true)
            ctx.restore()

            if (split > 0 && split < 1) {
                ctx.save()
                ctx.globalAlpha = 1 - split
                for (const side of [-1, 1]) {
                    this.box(ctx, '#bf6652', x + side * (37 + split * 48) - 9, y - 16 + split * 35, 18, 9)
                    this.box(ctx, '#eeb495', x + side * (37 + split * 62) - 3, y - 24 + split * 17, 6, 4)
                }
                ctx.restore()
            }

            if (split > 0) {
                ctx.save()
                ctx.globalAlpha = split
                if (lift > 0 && lift < 1 && !this.game.view.reduceMotion.matches) {
                    for (const side of [-1, 1]) {
                        const trail = x + side * (33 + split * 24)
                        this.box(ctx, '#86d5ff62', trail - 3, flightY + 20, 6, Math.max(0, y - flightY - 10))
                    }
                }
                this.drawFlyingBoss(ctx, flightX, flightY, t, false, false, false, split)
                ctx.restore()
            }
        }

        drawCutscene(ctx) {
            if (this.story?.kind === 'transform') {
                this.box(ctx, '#101421e5', 0, 0, this.game.width, 49)
                this.box(ctx, '#101421d9', 0, screenHeight - 42, this.game.width, 42)
                return
            }
            if (this.story?.kind !== 'transfer') return
            const progress = clamp(this.story.time / stories.transfer.duration, 0, 1)
            const veil = Math.max(0, Math.sin(Math.PI * progress))
            this.box(ctx, `rgba(24,22,53,${.58 * veil})`, 0, 0, this.game.width, screenHeight)
            for (let i = 0; i < 12; i++) {
                const y = (i * 63 + progress * 430) % screenHeight
                const length = (30 + (i % 4) * 65) * veil
                this.box(ctx, i % 2 ? '#a8efe37a' : '#c6bdff8c', this.game.width / 2 - length / 2, y, length, 2)
            }
        }

        render(time) {
            const ctx = this.game.view.ctx
            if (this.game.mode === 'intro' && this.story?.kind === 'entry') {
                this.drawEntryCutscene(ctx, this.story.time)
                return
            }
            this.box(ctx, this.inArena ? '#1b2634' : '#262a32', 0, 0, this.game.width, screenHeight)
            ctx.save()
            ctx.translate(-Math.round(this.cameraX), -Math.round(this.cameraY))
            if (this.inArena) this.drawArenaRoom(ctx)
            else this.drawStationRooms(ctx, time)
            for (const part of this.solids()) this.drawStructure(ctx, part)
            if (!this.inArena) this.drawMazeObjects(ctx, time)
            for (const [index, pad] of sections.entries()) this.drawPad(ctx, pad, index)
            this.drawWorldActors(ctx, time)
            for (const hazard of this.bossHazards) this.drawBossHazard(ctx, hazard, true)
            if (this.story?.kind === 'transform') this.drawTransformation(ctx)
            this.game.mods.paint('world', { ctx, width: this.game.width, height: screenHeight, cameraLeft: this.cameraX, cameraTop: this.cameraY, time })
            ctx.restore()
            if (this.game.mode === 'playing' || this.game.mode === 'paused') {
                const bar = this.drawVerticalProgress(ctx)
                const tasks = this.drawTaskPanel(ctx, bar)
                this.drawObjectiveArrows(ctx, { x: tasks.x, bottom: Math.max(tasks.y + tasks.h, bar.y + bar.h) })
                this.drawExplorationEffects(ctx)
            }
            this.drawCutscene(ctx)
        }

        // ---------------------------------------------------------------
        // Robots: the maze replaces the stock AI with its own per-type step
        // ---------------------------------------------------------------

        configureEnemy(enemy, spec = robots[enemy.id]) {
            if (!spec) return
            const nativeFire = enemy.maze?.nativeFire ?? enemy.fireAt
            enemy.maze = { spec, warm: 0, target: null, skill: null, nextAttack: 0, nativeFire }
            if (spec.support) {
                enemy.cooldown /= supportDroneRate
                const updatePatrol = enemy.updatePatrol
                enemy.updatePatrol = function (delta, canStand) {
                    const tickingCooldown = this.cooldown - delta
                    updatePatrol.call(this, delta, canStand)
                    // The native patrol resets the timer after firing.
                    if (this.cooldown > tickingCooldown) this.cooldown /= supportDroneRate
                }
                return
            }
            if (enemy.type === 'boss') {
                enemy.maze.form = 1
                enemy.maze.basicSkillStreak = 0
                enemy.maze.flightTime = 0
                enemy.maze.flightDirection = -1
            }
            if (enemy.type === 'crawler') enemy.maze.platform = this.supportAt(spec.x, spec.y + groundRobotRise)
            enemy.direction = spec.direction
            enemy.aimAngle = enemy.direction > 0 ? 0 : Math.PI
            const session = this
            if (enemy.type === 'drone' || enemy.type === 'walker') {
                // `this` is the robot inside these two overrides, so the session
                // is captured once instead of leaning on the caller's receiver.
                enemy.fireAt = function (spread, target = null) {
                    const aim = target ?? this.aimTarget()
                    if (!session.lineClear(this.x, this.y, aim.x, aim.y)) return
                    const start = session.game.shots.length
                    nativeFire.call(this, spread, target)
                    for (const shot of session.game.shots.slice(start)) shot.mazeSource = this.type
                }
            } else if (enemy.type === 'turret' || enemy.type === 'boss') {
                enemy.touches = function (shot) {
                    return !this.destroyed && segmentBox(shot.x, shot.y, 0, 0, session.robotBox(this)) !== null
                }
            }
            if (!this.isGuest) enemy.update = delta => this.stepRobot(enemy, delta)
        }

        // ---------------------------------------------------------------
        // Co-op roles
        // ---------------------------------------------------------------

        /** The host, or a player who has not opened a room, owns the world. */
        get isHost() {
            return this.link.isHost
        }

        /** A connected guest mirrors the host and only drives its own body. */
        get isGuest() {
            return this.link.isGuest
        }

        /** True in a room, whichever side this client is on. */
        get online() {
            return this.link.online
        }

        /** Arena robots and maze robots never share a screen. */
        inZone(x) {
            return (x >= arena.x) === this.inArena
        }

        /**
         * True when any standing player is close enough to keep a robot awake.
         * In a room the host is not the only body on the map, so wake-ups must
         * consider every mirrored peer as well.
         */
        anyPlayerNear(x, y, range, reach = 217) {
            return this.game.combatants().some(player => !player.dead
                && Math.abs(player.x - x) <= range && Math.abs(player.y - y) <= reach)
        }

        /** Closest standing player inside a vertical band, local or mirrored. */
        nearestPlayer(x, y, reach = 217) {
            const standing = this.game.combatants().filter(player => !player.dead)
            const band = standing.filter(player => Math.abs(player.y - y) <= reach)
            const list = band.length ? band : standing
            if (!list.length) return { x: this.game.player.x, y: this.game.player.y }
            return list.reduce((best, player) => Math.abs(player.x - x) < Math.abs(best.x - x) ? player : best)
        }

        // ---------------------------------------------------------------
        // Mounting: solo, host and guest all end up in the same session
        // ---------------------------------------------------------------

        mount() {
            if (!this.undo) this.install()
            this.installLevels()
            this.mounted = true
        }

        /** Append the station to whichever pack is currently active. */
        installLevels() {
            if (this.game.mods.levelFor(fifth)?.[mazeLevel]) return
            const base = Array.from({ length: this.game.mods.levelCount }, (_, index) => this.game.mods.levelFor(index))
            this.context.replaceLevels([...base, level])
        }

        /** A guest walked into a room whose host is already on the station. */
        attachGuest() {
            if (this.mounted) return
            this.mount()
            this.link.reset()
        }

        /** Put the local body on a checkpoint pad without reloading the world. */
        enterSection(index) {
            const spot = sections[index]
            if (!spot) return
            this.game.sectionIndex = index
            this.game.checkpoint.index = index
            this.syncSection = index
            this.inArena = Boolean(spot.arena)
            this.setBody(index)
        }

        /** Shared respawn: back up at the checkpoint the room is currently on. */
        resumeAtCheckpoint() {
            const index = Math.min(this.game.sectionIndex, sections.length - 1)
            const spot = sections[index]
            this.game.reviveAtCheckpoint()
            this.inArena = Boolean(spot.arena)
            const p = this.game.player
            p.x = spot.spawn
            p.y = spot.y
            p.safeX = p.x
            p.grounded = !this.inArena
            this.focusCamera(0, true)
        }

        /** A downed body still exports its avatar; only the clock keeps moving. */
        stepDown(delta) {
            const p = this.game.player
            p.deathTime += delta
            if (this.online && p.deathTime >= respawnDelay) this.resumeAtCheckpoint()
            this.game.updateSparks(delta)
            this.game.audio.updateBattleMix(delta)
            this.game.hud.update()
        }

        // ---------------------------------------------------------------
        // Objectives: relays, the maintenance pass and the portal
        // ---------------------------------------------------------------

        activateRelay(index) {
            const group = this.relayGroup
            if (this.inArena || !this.relayAvailable(index, group)) return
            const node = relays[index]
            this.relayMask |= 1 << index
            this.context.spawnBurst(node.x, node.y, mint, 23)
            this.game.audio.tone(83, .33, .062, 'triangle')
            if (this.relaysReady) {
                this.announce('六处中继已接通 · 顶层传送门解锁', 3.2)
            } else if (group !== this.relayGroup) {
                this.announce(`${relayGroups[group].name}完成 · ${relayGroups[this.relayGroup].name}已通电`, 3.2)
            } else {
                this.announce(`${node.name}已接通 · ${this.relayCount}/${relays.length}`, 3.2)
            }
        }

        canCollectExploration(kind) {
            if (kind === 'shield') return this.game.player.hp < shieldCells
            if (kind === 'pulse') return !this.shieldCharged
            if (kind === 'flash') return this.flashTime === 0
            if (kind === 'echo') return this.echoRounds === 0
            if (kind === 'guard') return !this.game.guard
            return true
        }

        collectExplorationPickup() {
            const p = this.game.player
            const item = this.explorationPickups.find(pickup => !this.taken.has(pickup.id)
                && Math.abs(p.x - pickup.x) <= 24 && Math.abs(p.y - 22 - pickup.y) <= 27
                && this.canCollectExploration(pickup.kind))
            if (!item) return
            const playerId = this.game.net.id
            if (!this.isGuest) {
                this.hostTake(item.id, playerId)
                return
            }
            if (this.game.levelRunTime < (this.pendingTakes.get(item.id)?.retryAt ?? 0)) return
            this.pendingTakes.set(item.id, { item, retryAt: this.game.levelRunTime + .24 })
            this.link.request({ op: 'take', id: item.id, playerId })
        }

        hostTake(id, playerId) {
            if (this.inArena || typeof playerId !== 'string' || !playerId) return
            const item = this.explorationPickups.find(entry => entry.id === id)
            if (!item || this.taken.has(id)) return
            this.taken.set(id, playerId)
            if (playerId === this.game.net.id) this.applyExplorationPickup(item)
            else this.context.spawnBurst(item.x, item.y, explorationGear[item.kind].color, 18)
        }

        applyExplorationPickup(item) {
            const { kind, x, y } = item
            const { name, color, amount } = explorationGear[kind]
            let notice = name
            switch (kind) {
                case 'ammo':
                    this.context.addAmmo(amount)
                    notice += ` ×${amount}`
                    break
                case 'shield':
                    this.context.addShield(amount)
                    notice += ' · 恢复一格护盾'
                    break
                case 'pulse':
                    this.shieldCharged = true
                    notice += ' · 抵挡下一次伤害'
                    break
                case 'flash':
                    this.flashTime = amount
                    notice += ` · ${amount} 秒内跑动和攀爬提速 30%`
                    break
                case 'echo':
                    this.echoRounds = amount
                    if (this.game.player.ammo === 0) this.context.addAmmo(1)
                    notice += ` · ${amount} 次步枪射击提速并返还弹药`
                    break
                case 'weapon':
                    this.context.addSpecialAmmo(amount)
                    notice = `${this.game.level.special?.label ?? name} · ${amount} 发`
                    break
                case 'guard':
                    this.game.guard = true
                    notice += ' · 可举盾挡敌弹'
                    break
                case 'slow':
                    this.context.slowTime(amount)
                    notice += ` · 敌弹减速 ${amount} 秒`
                    break
            }
            this.context.spawnBurst(x, y, color, 18)
            this.game.audio.tone(85, .24, .07, 'triangle')
            this.game.director.notice(notice, 3)
            this.game.events.emit('pickup:collect', kind, amount)
        }

        /** Banner the whole room should read. */
        announce(text, seconds = 2) {
            this.game.director.notice(text, seconds)
            this.link.toast(text, seconds)
        }

        /** Guest: touch anything worth touching and ask the host for it. */
        guestInteract() {
            const p = this.game.player
            if (p.dead || this.inArena) return
            if (this.game.levelRunTime >= this.nextRelayRequestAt) {
                const index = this.touchedRelay()
                if (index >= 0) {
                    this.nextRelayRequestAt = this.game.levelRunTime + .2
                    this.link.request({ op: 'relay', i: index })
                }
            }
            this.collectExplorationPickup()
            const nearPortal = Math.abs(p.x - portal.x) < 37 && Math.abs(p.y - portal.y) < 44
            if (nearPortal && this.relaysReady) this.link.request({ op: 'portal' })
            else if (nearPortal && !this.portalWarned) {
                this.portalWarned = true
                this.game.director.notice(`还需接通 ${relays.length - this.relayCount} 处中继。`, 2.8)
            }
            if (!nearPortal) this.portalWarned = false
        }

        /** Guest projectiles come from the host; they only need a local hit test. */
        stepGuestShots(delta, solid) {
            const p = this.game.player
            const left = this.inArena ? arena.x : 0
            const right = this.inArena ? arena.x + arena.w : mazeWidth
            for (const shot of this.game.shots) {
                if (shot.life <= 0) continue
                const fromX = shot.x
                const fromY = shot.y
                shot.update(shot.hostile && this.game.slowTime > 0 ? delta * .6 : delta)
                const dx = shot.x - fromX
                const dy = shot.y - fromY
                const wall = this.firstWallContact(fromX, fromY, dx, dy, solid)
                const outside = shot.x < left || shot.x > right || shot.y < 0 || shot.y > mazeHeight
                if (shot.hostile && !p.dead) {
                    const hit = segmentBox(fromX, fromY, dx, dy, this.playerShotBox(p, shot.wave))
                    if (hit !== null && hit < wall) {
                        shot.life = 0
                        if (this.game.guardTime > 0 && !shot.wave) this.game.playCombatCue('shieldBlock')
                        else p.damage('', shot.wave ? '回授机贴地波' : '旧站炮弹')
                    }
                }
                if (outside || wall !== Infinity) shot.life = 0
            }
            this.game.shots = this.game.shots.filter(shot => shot.life > 0)
        }

        // ---------------------------------------------------------------
        // Replication payloads
        // ---------------------------------------------------------------

        /** Robot details the shared snapshot cannot carry: aims, forms, skills. */
        botExtras() {
            const list = []
            for (const enemy of this.game.enemies) {
                const state = enemy.maze
                if (enemy.destroyed || !state?.spec) continue
                if (enemy.type === 'boss') {
                    const { skill } = state
                    list.push({
                        i: enemy.id,
                        w: Number((state.warm ?? 0).toFixed(2)),
                        f: state.form ?? 1,
                        n: state.nextAttack ?? 0,
                        tx: state.target ? Math.round(state.target.x) : null,
                        ty: state.target ? Math.round(state.target.y) : null,
                        k: skill ? { name: skill.name, hint: skill.hint, warning: skill.warning, attacks: skill.attacks } : null
                    })
                } else if (state.warm > 0 && state.target) {
                    list.push({
                        i: enemy.id,
                        w: Number(state.warm.toFixed(2)),
                        tx: Math.round(state.target.x),
                        ty: Math.round(state.target.y)
                    })
                }
            }
            return list
        }

        /** Host hazards are geometry plus a lifetime; hit flags stay local. */
        hazardState() {
            return this.bossHazards.map(hazard => ({
                id: hazard.id,
                kind: hazard.kind,
                lanes: hazard.lanes,
                centers: hazard.centers,
                originX: hazard.originX,
                turnX: hazard.turnX,
                travelTime: hazard.travelTime,
                duration: hazard.duration,
                width: hazard.width,
                radius: hazard.radius,
                color: hazard.color,
                name: hazard.name,
                life: Number(hazard.life.toFixed(2))
            }))
        }

        netState(seq) {
            const transformation = this.story?.transformation
            return {
                v: 1,
                seq,
                level: this.game.levelIndex,
                section: this.game.sectionIndex,
                arena: this.inArena,
                relays: this.relayMask,
                windLogRead: this.windLogRead,
                taken: [...this.taken],
                pickups: this.explorationPickups
                    .filter(item => !this.taken.has(item.id))
                    .map(({ id, kind, x, y }) => ({ id, kind, x, y })),
                hazards: this.hazardState(),
                bots: this.botExtras(),
                awards: this.game.clearAwards ? { ...this.game.clearAwards } : null,
                story: this.story && this.story.kind !== 'entry'
                    ? {
                        k: this.story.kind,
                        t: Number(this.story.time.toFixed(2)),
                        e: transformation?.enemy?.id ?? -1,
                        x: Math.round(transformation?.x ?? 0),
                        y: Math.round(transformation?.y ?? 0)
                    }
                    : null
            }
        }

        applyState(state) {
            if (!this.active() || state.level !== fifth) return
            if ((state.relays & allRelays) !== this.relayMask) this.nextRelayRequestAt = 0
            this.relayMask = state.relays & allRelays
            this.windLogRead = Boolean(state.windLogRead)
            const taken = new Map(state.taken ?? [])
            for (const [id, { item }] of this.pendingTakes) {
                if (!taken.has(id)) continue
                this.pendingTakes.delete(id)
                if (taken.get(id) === this.game.net.id) this.applyExplorationPickup(item)
            }
            this.taken = taken
            this.explorationPickups = (state.pickups ?? []).map(item => ({ ...item }))
            this.syncHazards(state.hazards)
            this.syncBots(state.bots)
            if (state.awards) this.game.clearAwards = { ...state.awards }
            const section = sections[state.section]
            if (section && state.section !== this.syncSection) {
                if (this.syncSection < 0 || Boolean(section.arena) !== this.inArena) {
                    this.enterSection(state.section)
                } else {
                    this.syncSection = state.section
                    this.game.sectionIndex = state.section
                    this.game.checkpoint.index = state.section
                }
            }
            this.syncStory(state.story)
        }

        /** Keep the local hit flags: the host's hit must not shield a guest. */
        syncHazards(list) {
            const known = new Map(this.bossHazards.map(hazard => [hazard.id, hazard]))
            this.bossHazards = (list ?? []).map(raw => ({ ...raw, hit: known.get(raw.id)?.hit ?? false }))
        }

        syncBots(list) {
            for (const extra of list ?? []) {
                const enemy = this.game.enemies.find(item => item.id === extra.i)
                if (!enemy) continue
                if (!enemy.maze) {
                    enemy.maze = { spec: { arena: enemy.x >= arena.x }, warm: 0, target: null, skill: null, nextAttack: 0 }
                }
                const state = enemy.maze
                state.warm = extra.w ?? 0
                state.target = extra.tx === null || extra.tx === undefined ? null : { x: extra.tx, y: extra.ty }
                if (typeof extra.f === 'number') state.form = extra.f
                if (typeof extra.n === 'number') state.nextAttack = extra.n
                if (extra.k) state.skill = extra.k
            }
        }

        /** Guest: mirror the host's chapter timeline without re-running its rules. */
        syncStory(state) {
            const story = state ?? null
            if (!story) {
                if (!this.story) return
                if (this.game.mode === 'intro') this.game.director.finishStory()
                else this.story = null
                return
            }
            if (story.k === 'entry' || this.story?.kind === story.k) return
            const transformation = story.k === 'transform'
                ? { enemy: this.game.enemies.find(item => item.id === story.e) ?? null, x: story.x, y: story.y }
                : null
            this.openStory(story.k, transformation)
            if (!this.story) return
            this.story.time = Math.max(0, story.t ?? 0)
            if (story.k === 'transform') this.context.addAmmo(50)
        }

        /** Host: apply an action a guest asked for. */
        applyCommand(command) {
            if (!this.active() || !this.isHost) return
            if (command.op === 'relay') this.activateRelay(command.i)
            else if (command.op === 'take' && command.playerId !== this.game.net.id) {
                this.hostTake(command.id, command.playerId)
            }
            else if (command.op === 'portal') this.startPortal()
        }

        // ---------------------------------------------------------------
        // Overrides installed on the live game objects
        // ---------------------------------------------------------------

        install() {
            if (this.undo) return
            this.undo = []
            const game = this.game
            const app = this.app
            const session = this

            // The handler runs with the patched object as `this`, exactly like
            // the original method, so wrapped calls keep their own receiver.
            const wrap = (owner, key, handler) => {
                const token = Symbol.for(`yuelu.hnu-relay-maze.${key}`)
                let hook = owner[token]
                if (!hook) {
                    const original = owner[key]
                    hook = {
                        original,
                        active: null,
                        wrapper(...args) {
                            return hook.active ? hook.active.call(this, original, ...args) : original.apply(this, args)
                        }
                    }
                    owner[token] = hook
                    owner[key] = hook.wrapper
                }
                hook.active = handler
                this.undo.push(() => {
                    if (hook.active !== handler) return
                    hook.active = null
                    if (owner[key] === hook.wrapper) {
                        owner[key] = hook.original
                        delete owner[token]
                    }
                })
            }

            wrap(game.director, 'beginStory', function (original, finale = false) {
                if (!finale || game.levelIndex !== fifth - 1 || game.mode !== 'ending' || !session.canEnterFifth()) {
                    return original.call(this, finale)
                }
                session.startFifth({ elapsed: game.elapsed, kills: game.kills, score: game.score })
            })
            wrap(game.director, 'finishStory', function (original) {
                if (session.active() && session.story) return session.closeStory(original)
                return original.call(this)
            })
            wrap(game.director, 'enterWorld', function (original) {
                // A late joiner must not cut a cutscene the room is watching.
                if (session.active() && session.story) return
                return original.call(this)
            })
            wrap(app, 'updateIntro', function (original, delta) {
                if (!session.active() || !session.story) return original.call(this, delta)
                session.story.time += delta
                session.setCaption()
                session.link.publish(delta)
                if (session.story.time >= stories[session.story.kind].duration) game.director.finishStory()
            })
            wrap(game, 'resetWorld', function (original, index = 0) {
                const result = original.call(this, index)
                if (session.active()) {
                    session.restorePickupCheckpoint()
                    session.setBody(index)
                }
                return result
            })
            wrap(game, 'applyNetPickups', function (original, supplies, gear, rocket) {
                original.call(this, supplies, gear, rocket)
                if (session.active() && session.isGuest) session.syncArenaAmmo(supplies)
            })
            wrap(game, 'updatePlaying', function (original, delta) {
                if (!session.active()) return original.call(this, delta)
                return session.stepWorld(delta)
            })
            wrap(game, 'recordDown', function (original, ...args) {
                const result = original.apply(this, args)
                const last = session.active() ? game.runReview[fifth]?.downs.at(-1) : null
                if (last) last.progress = Math.round(session.progress())
                return result
            })
            wrap(game, 'damageEnemy', function (original, enemy, x, y, damage, blade = false) {
                if (!session.active() || session.isGuest) return original.call(this, enemy, x, y, damage, blade)
                if (session.inArena && enemy.type === 'boss') {
                    if (game.mode !== 'playing' || enemy.destroyed) return
                    if (enemy.maze?.form === 1 && damage >= enemy.hp) {
                        session.startTransformation(enemy)
                        return
                    }
                }
                const wasAlive = !enemy.destroyed
                const points = enemy.type === 'turret' && !blade ? Math.min(damage, 1) : damage
                const result = original.call(this, enemy, x, y, points, blade)
                if (wasAlive && enemy.destroyed && enemy.type === 'turret') game.awardScore(90)
                if (wasAlive && enemy.destroyed && enemy.type === 'crawler') game.awardScore(100)
                return result
            })
            wrap(Object.getPrototypeOf(game.player), 'damage', function (original, cause, source, impactX) {
                if (!session.active() || this !== game.player || !session.shieldCharged || this.dead
                    || (!cause && this.invincible > 0) || game.mode !== 'playing') {
                    return original.call(this, cause, source, impactX)
                }
                session.shieldCharged = false
                session.context.spawnBurst(this.x, this.y - (this.prone ? 13 : 24), explorationGear.pulse.color, 18)
                game.playCombatCue('shieldBlock')
                game.director.notice('蓝脉护罩已挡下一次伤害', 1.5)
            })
            wrap(game.renderer, 'render', function (original, time) {
                if (!session.active()) return original.call(this, time)
                return session.render(time)
            })
            wrap(game.input, 'aimAt', function (original, event) {
                if (!session.active()) return original.call(this, event)
                const rect = game.view.canvas.getBoundingClientRect()
                session.pointer = {
                    x: clamp((event.clientX - rect.left) * game.width / rect.width, 0, game.width),
                    y: clamp((event.clientY - rect.top) * screenHeight / rect.height, 0, screenHeight)
                }
                this.aim.x = session.cameraX + session.pointer.x
                this.aim.y = session.cameraY + session.pointer.y
                this.aim.visible = true
            })
            wrap(game.hud, 'update', function (original) {
                original.call(this)
                const horizontal = game.view.byId('progress')
                const inMazeLevel = session.active()
                session.clipHorizontalProgress(horizontal, inMazeLevel)
                if (inMazeLevel) horizontal.value = session.progress()
            })
        }

        /**
         * Always on, unlike the gameplay overrides: a guest can join a room
         * from the title screen, so the snapshot seam must exist before the
         * station is ever mounted.
         */
        bindWorld() {
            const game = this.game
            const token = Symbol.for('yuelu.hnu-relay-maze.applyNetWorld')
            const seam = game[token]
            if (seam) {
                // Reloading the mod only re-points the seam at the new session.
                seam.session = this
                return
            }
            const record = { original: game.applyNetWorld, session: this }
            game[token] = record
            game.applyNetWorld = function (snapshot) {
                return record.session.link.adopt(record.original, snapshot)
            }
        }

        /** Leave the station: drop every override and restore the shipped pack. */
        unmount() {
            if (!this.undo) return
            if (this.game.mods.levelFor(fifth)?.[mazeLevel]) this.context.replaceLevels(null)
            this.clipHorizontalProgress(this.game.view.byId('progress'), false)
            for (const detach of this.undo.reverse()) detach()
            this.undo = null
            this.story = null
            this.pointer = null
            this.syncSection = -1
            this.nextRelayRequestAt = 0
            this.mounted = false
            this.bossHazards = []
            this.takenArenaAmmo.clear()
            this.taken.clear()
            this.pendingTakes.clear()
            this.explorationPickups = []
            this.shieldCharged = false
            this.flashTime = 0
            this.echoRounds = 0
            this.pickupCheckpoint = null
        }

        whenMode(mode) {
            if (mode === 'title') this.unmount()
        }

        bindNet() {
            this.context.on('net:message', (_, channel, data) => this.link.receive(channel, data))
            this.context.on('player:fire', (_, kind) => {
                if (kind !== 'rifle' || !this.active() || this.game.mode !== 'playing' || this.echoRounds === 0) return
                this.echoRounds--
                this.context.addAmmo(1)
                const p = this.game.player
                p.cooldown = Math.min(p.cooldown, echoRifleCooldown)
            })
            this.context.on('pickup:taken', (_, kind, id) => {
                if (kind === 'supply' && arenaAmmoSlot(id) >= 0 && this.active() && this.isGuest) this.takenArenaAmmo.add(id)
            })
            this.context.on('net:open', () => {
                if (this.link.isHost && this.active()) this.link.publish(snapshotRate)
            })
            this.context.on('mode:change', (_, mode) => this.whenMode(mode))
        }

        bindKey() {
            const shortcut = Symbol.for('yuelu.hnu-relay-maze.quick-key')
            if (this.game[shortcut]) document.removeEventListener('keydown', this.game[shortcut], true)
            const handler = event => this.quickKey(event)
            this.game[shortcut] = handler
            document.addEventListener('keydown', handler, true)
        }

    }

    /**
     * The station's own channel on top of the game's data link.
     *
     * The host publishes the state the stock snapshot cannot describe — relays,
     * exploration pickups, boss hazards, skill previews and the cutscene clock.
     * Guests send the handful of actions that need world authority and adopt
     * whatever comes back, so every screen shows the same station.
     */
    class RelayLink {
        constructor(session) {
            this.session = session
            this.game = session.game
            this.context = session.context
            this.timer = 0
            this.seq = 0
        }

        get isHost() {
            return this.game.net.isHost
        }

        get isGuest() {
            return this.game.net.isClient
        }

        get online() {
            return this.isHost || this.isGuest
        }

        reset() {
            this.timer = 0
        }

        /** One frame: refresh the stock link, then publish the station state. */
        tick(delta) {
            this.game.net.update(delta)
            this.publish(delta)
        }

        publish(delta) {
            if (!this.isHost || !this.context.net.connected) return
            if (!this.session.active()) return
            this.timer += delta
            if (this.timer < snapshotRate) return
            this.timer = 0
            this.context.net.send(CH_STATE, this.session.netState(++this.seq))
        }

        request(payload) {
            if (!this.isGuest) return
            this.context.net.send(CH_CMD, payload)
        }

        toast(text, seconds = 2) {
            if (!this.isHost || !this.context.net.connected) return
            this.context.net.send(CH_EVT, { k: 'toast', text, secs: seconds })
        }

        /**
         * Wrap `Game.applyNetWorld`: a guest mounts the station before the stock
         * client tries to load its level, keeps its body in place while a
         * cutscene owns the screen, and lands on the host's checkpoint after a
         * late join reload.
         */
        adopt(original, snapshot) {
            const session = this.session
            if (snapshot.level === fifth && !session.mounted) session.attachGuest()
            if (!session.active()) {
                // First contact: the stock client loads the station, so the body
                // has to be moved onto its pad right after the reload.
                const result = original.call(this.game, snapshot)
                if (snapshot.level === fifth && session.active()) session.enterSection(snapshot.section)
                return result
            }
            // A cutscene owns the screen: the stock client would rebuild the
            // world under it, so the host's timeline drives the guest instead.
            if (this.game.mode === 'intro' && session.story) return
            const reload = snapshot.level !== this.game.levelIndex || waitingModes.has(this.game.mode)
            const result = original.call(this.game, snapshot)
            if (reload && session.isGuest) session.enterSection(snapshot.section)
            return result
        }

        receive(channel, data) {
            if (!data || typeof data !== 'object') return
            const session = this.session
            if (channel === CH_STATE) {
                if (this.isGuest) session.applyState(data)
                return
            }
            if (channel === CH_CMD) {
                if (this.isHost) session.applyCommand(data)
                return
            }
            if (channel === CH_EVT && this.isGuest && data.k === 'toast' && typeof data.text === 'string') {
                this.game.director.notice(data.text, Number(data.secs) || 2)
            }
        }
    }

    function setup(context) {
        const session = new MazeSession(context)
        session.game[windHallLink] = {
            level,
            get logRead() { return session.windLogRead },
            releasePack() { session.context.replaceLevels(null) }
        }
        return {
            levelStart(_, index) {
                if (index < fifth && session.canEnterFifth()) session.install()
            }
        }
    }

    const module = { setup, default: { id, name, version, hooks: {} } }
    if (globalThis.yueluMods) globalThis.yueluMods.register(id, module)
    else (globalThis.yueluModQueue ??= []).push({ id, module })
})()
