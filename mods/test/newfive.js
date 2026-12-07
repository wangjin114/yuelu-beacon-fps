/**
 * Five-level armoury: five new levels replace the shipped four, four new
 * weapons join the fight, and every weapon stays in sync in co-op.
 *
 * Levels: indexes 0-4 hold five complete data tables. Every enemy and boss
 * reuses a native kind (target / walker / drone / boss / warden), so setup can
 * call context.replaceLevels to swap the whole pack. Level count, next-level
 * names, the final-level check, exit cinematics and boss cadence all follow
 * the data tables; no ModHost.levelFor or Director internals need patching.
 *
 * Co-op: the host is the only world authority. Both sides install the same
 * level data; the host decides weapon-node spawns and consumption, broadcasts
 * the result after a guest requests a pickup, and new bullets travel through
 * the native fire channel with the weapon kind in the weapon field. The host
 * rebuilds the bullets with their custom behaviour, and they sync with the
 * normal world snapshot afterwards.
 *
 * The current weapon and ammo of every player travel over the MOD data
 * channel, so each other player sees a weapon tag above their head.
 *
 * This file is a classic script: a <script> tag can load it from file:// too.
 */
; (function () {
    'use strict'

    const ID = 'new-five'
    const VERSION = '1.2.0'
    const GROUND = 443
    const RESPAWN_SECONDS = 12
    const CH_NODES = `${ID}/nodes`
    const CH_TAKE = `${ID}/take`
    const CH_TAKEN = `${ID}/taken`
    const CH_EQUIP = `${ID}/equip`
    const CUSTOM_TYPES = ['prism', 'rail', 'seeker', 'nova']
    // Levels: five complete data tables, indexed by level order. Every enemy
    // and boss reuses a native kind.

    function threat(speed, rate, proneDelay, walkerRange, droneRange, walkerSpread, droneSpread, elite) {
        const config = { speed, rate, proneDelay, walkerRange, droneRange, walkerSpread, droneSpread }
        if (elite) config.eliteDroneSpread = elite
        return config
    }

    function ending(duration, collapse, bursts) {
        const config = { duration, bursts }
        if (collapse) config.collapse = collapse
        return config
    }

    function cadence(name, range, warning, rounds, exposure, downtime) {
        return { name, range, warning, rounds, exposure, downtime }
    }

    // Exit demolition bursts per level: [time, x offset, height, radius, color].
    const ENDING_BURSTS = [
        [[.12, -74, 54, 59, '#ffb279'], [.50, 9, 76, 113, '#fb985c']],
        [[.16, 4, 156, 55, '#b6dfff'], [.48, 56, 98, 76, '#ffd68a']],
        [[.20, 4, 156, 55, '#b6dfff'], [.72, 85, 40, 53, '#f1a261']],
        [[.16, 0, 150, 63, '#a4f4e6'], [.62, 0, 93, 75, '#ffe19e']],
        [[.18, -46, 168, 72, '#b8e7ff'], [.52, 42, 120, 88, '#ffd27a'], [.88, 0, 74, 110, '#ff9b7a']]
    ]

    const CAMPAIGN = [
        {
            name: '校门突围', clearBonus: 650, goal: 4020, end: 4340, barrier: 3760, gaps: [],
            sections: [
                { x: 0, spawn: 115, ammo: 80, name: '校门哨线', hint: '踩上发光武器点拿新枪 · 高台上藏着无人机' },
                { x: 1320, spawn: 1355, ammo: 76, name: '林荫阶梯', hint: '先清掉高台无人机 · 检查点会补步枪弹' },
                { x: 2700, spawn: 2735, ammo: 78, name: '礼堂侧坪', hint: '首领冲撞前会亮红灯 · 核心变绿再打' }
            ],
            platforms: [
                [420, 382, 120], [700, 336, 140], [980, 292, 120], [1260, 344, 130],
                [1560, 304, 150], [1860, 264, 120], [2160, 322, 140], [2460, 280, 130],
                [2760, 352, 120], [3060, 314, 140], [3360, 368, 120]
            ],
            encounter: [
                ['target', 300, 413, 2], ['walker', 520, 421, 3], ['drone', 760, 300, 3],
                ['walker', 1000, 421, 3], ['drone', 1240, 270, 3], ['walker', 1480, 421, 4],
                ['drone', 1720, 260, 3], ['walker', 1960, 421, 4], ['drone', 2200, 300, 4],
                ['walker', 2440, 421, 4], ['drone', 2680, 268, 4], ['walker', 2920, 421, 5],
                ['drone', 3160, 290, 4], ['walker', 3400, 421, 5], ['boss', 3520, 389, 22]
            ],
            supplies: [
                [700, 419, 'ammo', 16], [1260, 419, 'ammo', 14], [1680, 370, 'shield'],
                [2140, 300, 'ammo', 18], [2520, 419, 'ammo', 15], [2840, 419, 'shield'],
                [3200, 419, 'ammo', 18], [3460, 419, 'shield']
            ],
            rocket: { x: 2360, y: 419 },
            special: { kind: 'scatter', label: '棱镜辅助枪', short: '棱镜', color: '#ffd27a' },
            boss: { score: 600, min: 3160, max: 3740, charge: 420, warning: 1.2, exposure: 2.9, spread: [0] },
            threat: threat(.94, .84, 1.5, 296, 362, [0], [0]),
            cadence: cadence('校门破门机', 390, 1.2, [0], 2.9, 1.4),
            exit: ending(1.9, .45, ENDING_BURSTS[0]),
            receipt: '校门封锁解除。四把试验枪的信号指向检修厂。'
        },
        {
            name: '检修厂回声', clearBonus: 900, goal: 4600, end: 4920, barrier: 4300,
            gaps: [[620, 790], [1900, 2070], [3180, 3350]],
            sections: [
                { x: 0, spawn: 115, ammo: 82, name: '传送带口', hint: '青色边缘前起跳 · 回声般重复出现的巡逻机别放跑' },
                { x: 1300, spawn: 1335, ammo: 78, name: '维修平台', hint: '横移台靠岸再上 · 火箭筒只有一发' },
                { x: 2900, spawn: 2935, ammo: 80, name: '总装车间', hint: '巨臂回收的间隙冲过去 · 武器点会补货' }
            ],
            platforms: [
                [460, 370, 130], [720, 332, 140], [980, 366, 150], [1230, 312, 130],
                [1510, 354, 120], [1790, 386, 150],
                [2010, 330, 130, { axis: 'x', range: 70, speed: .9, phase: -1.5 }],
                [2280, 360, 160], [2560, 318, 130], [2830, 374, 140], [3110, 382, 130],
                [3380, 326, 120, { axis: 'y', range: 40, speed: 1.1 }], [3660, 358, 140], [3960, 348, 130]
            ],
            encounter: [
                ['walker', 350, 421, 4], ['drone', 540, 320, 3], ['walker', 880, 421, 4],
                ['drone', 1060, 268, 4], ['walker', 1260, 421, 4], ['drone', 1500, 316, 4],
                ['walker', 1680, 421, 4], ['drone', 1820, 306, 4], ['walker', 2140, 421, 5],
                ['drone', 2320, 290, 4], ['walker', 2500, 421, 5], ['drone', 2660, 280, 4],
                ['walker', 2960, 421, 5], ['drone', 3140, 296, 5], ['walker', 3400, 421, 5],
                ['drone', 3600, 276, 5], ['walker', 3760, 421, 6], ['boss', 4020, 389, 30]
            ],
            supplies: [
                [540, 419, 'ammo', 16], [810, 350, 'shield'], [1140, 419, 'ammo', 15],
                [1560, 419, 'ammo', 14], [2120, 306, 'ammo', 18], [2420, 419, 'shield'],
                [2660, 419, 'ammo', 15], [3040, 419, 'ammo', 15], [3440, 419, 'shield'],
                [3700, 419, 'ammo', 20], [4140, 419, 'ammo', 14]
            ],
            rocket: { x: 1460, y: 419 },
            special: { kind: 'pulse', label: '回声脉冲枪', short: '脉冲', color: '#b0d9ff' },
            boss: { score: 800, min: 3700, max: 4280 },
            threat: threat(1.08, 1.12, 1.3, 306, 380, [-.05, .05], [-.06, .06]),
            cadence: cadence('检修厂回收臂', 390, 1.14, [.19, .90], 2.54, 1.42),
            exit: ending(2.35, .51, ENDING_BURSTS[1]),
            receipt: '总装线停机。回声记录里多出一道坐标：云顶索道。'
        },
        {
            name: '云顶索道', clearBonus: 1250, goal: 4980, end: 5300, barrier: 4680,
            gaps: [[520, 680], [1280, 1480], [2240, 2440], [3120, 3320], [3960, 4120]],
            sections: [
                { x: 0, spawn: 115, ammo: 84, name: '风口吊桥', hint: '索道缺口靠浮台过 · 追踪蜂群专打空中目标' },
                { x: 1100, spawn: 1135, ammo: 80, name: '云间缆车站', hint: '横移台靠岸再跳 · 掉下去会扣一格护盾' },
                { x: 2640, spawn: 2675, ammo: 82, name: '塔外巡检道', hint: '悬浮指挥机横扫时趴下 · 降落后打核心' }
            ],
            platforms: [
                [400, 378, 100], [620, 390, 80], [840, 352, 110], [1060, 306, 110], [1270, 372, 120],
                [1500, 384, 120, { axis: 'x', range: 76, speed: .95, phase: -1.57 }],
                [1740, 360, 120], [1960, 316, 110], [2180, 374, 100],
                [2420, 386, 110, { axis: 'y', range: 42, speed: 1.2 }],
                [2680, 366, 120], [2900, 352, 100], [3140, 380, 100], [3380, 342, 120],
                [3600, 294, 110], [3860, 366, 120], [4180, 358, 120]
            ],
            encounter: [
                ['walker', 320, 421, 5], ['drone', 480, 292, 4], ['walker', 760, 421, 5],
                ['drone', 920, 262, 5], ['walker', 1120, 421, 6], ['drone', 1220, 306, 5],
                ['walker', 1560, 421, 5], ['drone', 1680, 272, 5], ['walker', 1880, 421, 6],
                ['drone', 2020, 296, 5], ['walker', 2520, 421, 5], ['drone', 2620, 280, 5],
                ['walker', 2820, 421, 6], ['drone', 2980, 264, 5], ['walker', 3400, 421, 6],
                ['drone', 3520, 300, 6], ['walker', 3700, 421, 6], ['drone', 3820, 252, 5],
                ['walker', 4200, 421, 6], ['boss', 4380, 389, 42]
            ],
            supplies: [
                [420, 419, 'ammo', 15], [700, 366, 'shield'], [980, 419, 'ammo', 16],
                [1240, 419, 'shield'], [1780, 419, 'shield'], [1940, 419, 'ammo', 17],
                [2200, 292, 'ammo', 18], [2480, 419, 'shield'], [2840, 419, 'ammo', 16],
                [3080, 332, 'shield'], [3460, 419, 'shield'], [3660, 419, 'ammo', 19],
                [3900, 266, 'ammo', 16], [4520, 419, 'ammo', 14]
            ],
            rocket: { x: 1120, y: 419 },
            special: { kind: 'pulse', label: '索道脉冲枪', short: '脉冲', color: '#a5eee7' },
            boss: { score: 1000, min: 4080, max: 4660 },
            threat: threat(1.18, 1.26, 1.08, 320, 394, [-.07, .07], [-.08, .08]),
            cadence: cadence('云顶指挥机', 430, .97, [.12, .61, 1.13], 2.38, 1.55),
            exit: ending(2.68, .65, ENDING_BURSTS[2]),
            receipt: '索道信号接通。下一站是江防浮桥。'
        },
        {
            name: '江防浮桥', clearBonus: 1600, goal: 5280, end: 5600, barrier: 4980,
            gaps: [[800, 970], [1700, 1890], [2680, 2860], [3600, 3770]],
            sections: [
                { x: 0, spawn: 115, ammo: 86, name: '江雾浅滩', hint: '震荡榴弹延时爆炸 · 专治扎堆无人机' },
                { x: 1420, spawn: 1455, ammo: 82, name: '浮桥中段', hint: '巡卫会投能量球 · 射击或手刃清除' },
                { x: 2520, spawn: 2555, ammo: 80, name: '浮桥闸门', hint: '先解决巡卫，闸门才会放行' },
                { x: 3980, spawn: 4015, ammo: 86, name: '对岸阵地', hint: '压制阵地巡逻机 · 前方是决战检查点' }
            ],
            platforms: [
                [560, 386, 120], [820, 374, 80], [1040, 360, 130], [1260, 312, 110],
                [1480, 370, 120], [1760, 380, 140, { axis: 'x', range: 64, speed: .95, phase: -1.55 }],
                [2100, 362, 130], [2320, 320, 136], [2540, 368, 125],
                [2880, 380, 128, { axis: 'y', range: 43, speed: 1.1 }], [3160, 358, 125],
                [3380, 364, 110], [3580, 374, 76], [3820, 360, 124], [4840, 356, 125]
            ],
            encounter: [
                ['walker', 340, 421, 5], ['drone', 500, 306, 5], ['walker', 640, 421, 5],
                ['drone', 1020, 316, 5], ['walker', 1180, 421, 6], ['drone', 1340, 278, 5],
                ['walker', 1520, 421, 4], ['drone', 1980, 278, 5], ['walker', 2140, 421, 5],
                ['drone', 2280, 296, 5], ['walker', 2420, 421, 6], ['warden', 2620, 322, 32],
                ['walker', 2920, 421, 5], ['drone', 3080, 290, 6], ['walker', 3260, 421, 5],
                ['drone', 3420, 294, 5], ['walker', 3560, 421, 5], ['drone', 3840, 302, 5],
                ['walker', 4020, 421, 6], ['drone', 4200, 300, 6], ['walker', 4360, 421, 6],
                ['boss', 4620, 389, 54]
            ],
            supplies: [
                [620, 419, 'ammo', 15], [760, 350, 'shield'], [1080, 419, 'ammo', 17],
                [2120, 419, 'ammo', 19], [2380, 419, 'ammo', 10], [2440, 300, 'shield'],
                [2800, 419, 'ammo', 16], [3220, 419, 'shield'], [3480, 419, 'ammo', 18],
                [4040, 419, 'shield'], [4200, 419, 'ammo', 22], [4700, 419, 'ammo', 14]
            ],
            rocket: { x: 2320, y: 419 },
            special: { kind: 'scatter', label: '江防散射枪', short: '散射', color: '#ffc880' },
            boss: { score: 1250, min: 4320, max: 4960 },
            warden: { score: 600, barrier: 2500 },
            threat: threat(1.28, 1.42, .88, 334, 418, [-.09, .09], [-.08, .08], [-.12, 0, .12]),
            cadence: cadence('浮桥双塔守卫', 454, 1.02, [], 2.14, 1.3),
            exit: ending(2.35, undefined, ENDING_BURSTS[3]),
            receipt: '浮桥闸门打开。对岸的终塔正在倒计时。'
        },
        {
            name: '天穹终塔', clearBonus: 2200, goal: 5780, end: 6100, barrier: 5480,
            gaps: [[560, 720], [1400, 1600], [2300, 2500], [3200, 3400], [4100, 4280], [4800, 4960]],
            sections: [
                { x: 0, spawn: 115, ammo: 90, name: '终塔外廊', hint: '四把武器轮流刷新 · 换枪键随时切换' },
                { x: 1300, spawn: 1335, ammo: 86, name: '断电天桥', hint: '浮台上下移动 · 别在缺口边缘恋战' },
                { x: 2180, spawn: 2215, ammo: 84, name: '升降井口', hint: '轨道长矛能贯穿一整列敌人' },
                { x: 3080, spawn: 3115, ammo: 86, name: '塔身中段', hint: '先打掉浮桥巡卫 · 再上塔顶' },
                { x: 4380, spawn: 4415, ammo: 88, name: '塔顶平台', hint: '终塔首领就在前方 · 守住护盾' }
            ],
            platforms: [
                [440, 376, 124], [680, 330, 136], [880, 364, 150], [1080, 306, 138], [1280, 366, 112],
                [1500, 382, 124, { axis: 'x', range: 80, speed: 1.0, phase: -1.57 }],
                [1760, 360, 122], [1960, 308, 106], [2140, 372, 92],
                [2380, 384, 112, { axis: 'y', range: 44, speed: 1.25 }],
                [2620, 366, 122], [2820, 354, 98], [3040, 378, 94], [3280, 344, 124],
                [3480, 292, 108], [3740, 366, 122], [3980, 352, 128], [4220, 362, 118],
                [4520, 358, 126], [5340, 360, 125]
            ],
            encounter: [
                ['walker', 350, 421, 6], ['drone', 490, 292, 5], ['walker', 780, 421, 6],
                ['drone', 940, 264, 6], ['walker', 1160, 421, 6], ['drone', 1260, 306, 5],
                ['walker', 1660, 421, 6], ['drone', 1800, 272, 6], ['walker', 2000, 421, 7],
                ['drone', 2160, 294, 6], ['walker', 2580, 421, 6], ['warden', 2960, 322, 36],
                ['walker', 3060, 421, 7], ['drone', 3220, 286, 7], ['walker', 3460, 421, 7],
                ['drone', 3620, 252, 6], ['walker', 3820, 421, 7], ['drone', 3980, 304, 7],
                ['walker', 4340, 421, 7], ['drone', 4520, 302, 7], ['walker', 4680, 421, 7],
                ['boss', 5140, 389, 72]
            ],
            supplies: [
                [540, 419, 'ammo', 17], [700, 366, 'shield'], [960, 419, 'ammo', 18],
                [1320, 419, 'shield'], [1840, 419, 'shield'], [2040, 419, 'ammo', 19],
                [2280, 292, 'ammo', 20], [2540, 419, 'shield'], [2900, 419, 'ammo', 18],
                [3120, 332, 'shield'], [3560, 419, 'shield'], [3760, 419, 'ammo', 21],
                [4000, 266, 'ammo', 17], [4700, 419, 'ammo', 14], [5060, 419, 'shield']
            ],
            rocket: { x: 1160, y: 419 },
            special: { kind: 'pulse', label: '终塔脉冲枪', short: '脉冲', color: '#b8e7ff' },
            boss: { score: 1800, min: 4860, max: 5460 },
            warden: { score: 700, barrier: 2840 },
            threat: threat(1.34, 1.55, .78, 344, 428, [-.1, .1], [-.09, .09], [-.13, 0, .13]),
            cadence: cadence('终塔核心', 440, 1.0, [.14, .58, 1.02], 2.3, 1.4),
            exit: ending(2.7, .58, ENDING_BURSTS[4]),
            receipt: '天穹终塔停机。五个关卡的信号全部归于安静。'
        }
    ]
    // New weapons and respawn nodes.

    const WEAPONS = [
        { name: '棱镜散射', short: '棱镜', color: '#ffd27a', ammo: 20, cooldown: .30, type: 'prism' },
        { name: '轨道长矛', short: '长矛', color: '#9fe8ff', ammo: 10, cooldown: .52, type: 'rail' },
        { name: '追踪蜂群', short: '蜂群', color: '#d2b0ff', ammo: 16, cooldown: .34, type: 'seeker' },
        { name: '震荡榴弹', short: '榴弹', color: '#ff9b7a', ammo: 9, cooldown: .60, type: 'nova' }
    ]

    // Weapon nodes per level: [world x, world y, weapon index].
    const NODE_LAYOUTS = [
        [[540, 419, 0], [1760, 419, 1], [3060, 419, 2]],
        [[520, 419, 1], [2200, 419, 3], [3640, 419, 0]],
        [[480, 419, 2], [1960, 419, 0], [3500, 419, 1], [4240, 419, 3]],
        [[620, 419, 3], [2140, 419, 2], [3420, 419, 1], [4320, 419, 0]],
        [[480, 419, 0], [2020, 419, 1], [3560, 419, 2], [4680, 419, 3]]
    ]

    // Native PANELS / STORIES are hard coded for four levels; override the
    // interface copy here so the screen never falls back to old level names.
    const STORY_OVERRIDES = [
        {
            title: '前锋出动', accent: '#ffbd82',
            locations: [[0, '校门哨线'], [3, '林荫阶梯'], [8, '礼堂侧坪'], [11, '前锋背包 · 武器样本']],
            beats: [
                [.2, '指挥台', '校门的封锁换新了。先去拿到那几把试验枪。'],
                [3, '前锋', '路上全是巡逻机，正好试枪。'],
                [7.2, '指挥台', '礼堂那边有重型信号，打掉它再走。'],
                [11.5, '前锋', '这次的火力，够用了。']
            ]
        },
        {
            title: '夜班信号', accent: '#ffc383',
            locations: [[0, '传送带口'], [2, '维修平台'], [7, '总装车间'], [11, '车间外 · 信号回放']],
            beats: [
                [.2, '值班员', '厂里又在循环播放那句广播。'],
                [3.4, '前锋', '回声一样，一波接一波。'],
                [7.1, '指挥台', '总装线后面藏着发射器，拆掉它。'],
                [11.4, '前锋', '拿到记录了，去山上看。']
            ]
        },
        {
            title: '索道追踪', accent: '#a3d8ff',
            locations: [[0, '风口吊桥'], [3, '云间缆车站'], [8, '塔外巡检道'], [12, '信号追踪图']],
            beats: [
                [.2, '指挥台', '信号源在云顶索道尽头。'],
                [4.1, '前锋', '风太大了，浮台一晃我就踩空。'],
                [8, '指挥台', '前方的指挥机别硬拼，等它落地。'],
                [12.8, '前锋', '这份回执……和厂里那一份不一样。']
            ]
        },
        {
            title: '江防停火', accent: '#abe9e5',
            locations: [[0, '江雾浅滩'], [3, '浮桥中段'], [8, '对岸阵地'], [11, '江岸短波台']],
            beats: [
                [.2, '对岸值班员', '前锋，短波通了，你能听到吗？'],
                [4.1, '指挥台', '巡卫扣着浮桥，先把它打下来。'],
                [7.8, '前锋', '桥就快到头了，别断线。'],
                [11.5, '对岸值班员', '我在。等你过来。']
            ]
        },
        {
            title: '终塔决战', accent: '#ffd27a',
            locations: [[0, '终塔外廊'], [3, '断电天桥'], [8, '升降井口'], [12, '塔顶 · 最后一格信号']],
            beats: [
                [.2, '指挥台', '最后一格信号就在塔顶。'],
                [4.1, '前锋', '四把枪都带着，够打穿这座塔。'],
                [8, '对岸值班员', '岸上的人都听着呢。'],
                [12.5, '前锋', '那我把最后这一格送上去。']
            ]
        }
    ]
    const TITLE_TAG = '五关连续挑战'
    const TITLE_TEXT = '五个连续关卡，从校门突围打到天穹终塔。四把新武器与武器刷新点全程可用。'
    // Runtime state.

    let contextRef = null
    let game = null
    let director = null
    let installed = false
    let originals = null
    let nodes = []
    let unlocked = []
    let equipped = -1
    let ammo = 0
    let cycleKey = ''
    let cycleButton = null
    let keyHandler = null
    let BulletCtor = null
    let VectorCtor = null
    let nodeClock = 0
    const playerWeapons = new Map()

    function netConnected() {
        return Boolean(contextRef?.net?.connected)
    }

    function authoritative() {
        const net = contextRef?.net
        return !net || !net.connected || net.role === 'host'
    }

    function canPlay() {
        return Boolean(game && game.mode === 'playing' && game.player && !game.player.dead)
    }

    function resetNodes(index) {
        nodes = (NODE_LAYOUTS[index] ?? []).map(([x, y, weapon], id) => ({ x, y, weapon, id, ready: 0 }))
        unlocked = WEAPONS.map(() => false)
        equipped = -1
        ammo = 0
        playerWeapons.clear()
        if (game?.net?.id) playerWeapons.set(game.net.id, { weapon: -1, ammo: 0 })
        nodeClock = 0
    }
    // Flow takeover: five-level length, clear panel and final-level wrap-up.

    function calculateClearAwards(index, seconds, rounds) {
        if (index < 4) return originals.calculateClearAwards.call(game, index, seconds, rounds)
        // Native CLEAR_AWARD_RULES only has four entries; the fifth level uses
        // a wider set of thresholds.
        const rule = { timeCap: 50, fast: 95, slow: 230, ammoCap: 35 }
        const ratio = Math.min(1, Math.max(0, (rule.slow - seconds) / (rule.slow - rule.fast)))
        return {
            seconds, rounds,
            time: Math.round(rule.timeCap * ratio),
            ammo: Math.min(rule.ammoCap, Math.max(0, rounds))
        }
    }

    function changeMode(next, bonus = 0) {
        // Level count, next-level names and the final-level check come from the
        // level catalog; this override only replaces interface copy.
        originals.changeMode.call(director, next, bonus)
        if (next === 'title') {
            const tag = game.view.byId('tag')
            const description = game.view.byId('description')
            if (tag) tag.textContent = TITLE_TAG
            if (description) description.textContent = TITLE_TEXT
        } else if (next === 'won') {
            const tag = game.view.byId('tag')
            const heading = game.view.byId('heading')
            if (tag) tag.textContent = '五关通关'
            if (heading) heading.textContent = '信标之夜'
        }
    }

    function beginStory(finale = false) {
        originals.beginStory.call(director, finale)
        if (finale) return
        const story = STORY_OVERRIDES[game.levelIndex]
        if (!story) return
        const chapter = game.view.byId('story-chapter')
        const title = game.view.byId('story-title')
        if (chapter) chapter.textContent = `第 ${game.levelIndex + 1} 关 · 五关军械库`
        if (title) title.textContent = story.title
        game.view.byId('intro')?.style?.setProperty?.('--shot-accent', story.accent)
    }

    function updateCaption() {
        originals.updateCaption.call(director)
        if (game.mode !== 'intro') return
        const chapter = STORY_OVERRIDES[game.levelIndex]
        if (!chapter?.beats) return
        const time = game.introTime
        const location = chapter.locations.filter(([at]) => at <= time).pop()?.[1] ?? ''
        const locationTag = game.view.byId('film-location')
        if (locationTag) {
            locationTag.textContent = location
            locationTag.hidden = !location
        }
        const title = game.view.byId('story-title')
        if (title) title.hidden = time >= 3.55
        let index = -1
        chapter.beats.forEach(([at], beat) => { if (at <= time) index = beat })
        const dialogue = game.view.byId('story-dialogue')
        if (index < 0) {
            if (dialogue) dialogue.hidden = true
            return
        }
        const [, speaker, caption] = chapter.beats[index]
        const speakerTag = game.view.byId('story-speaker')
        const captionTag = game.view.byId('opening-caption')
        if (speakerTag) speakerTag.textContent = speaker
        if (captionTag) captionTag.textContent = caption
        if (dialogue) dialogue.hidden = false
    }

    function storyIndex() {
        // The fifth level reuses the river chapter cinematic so it never asks
        // for a story entry that does not exist.
        if (!game) return 0
        return game.levelIndex === 4 ? 3 : game.levelIndex
    }

    function updateEnding(delta) {
        const previous = game.endingTime
        game.endingTime += delta
        game.player.animation.shield = Math.max(0, game.player.animation.shield - delta * 10)
        game.camera.glide(game.GOAL - game.width * .55, delta)
        game.updateSparks(delta)

        const exit = game.level.exit ?? {}
        for (const [at, offset, rise, radius, color] of (exit.bursts ?? [])) {
            if (previous < at && game.endingTime >= at) {
                game.spawnBurst(game.GOAL + offset, GROUND - rise, color, radius > 100 ? 64 : 30)
                game.audio.tone(game.levelIndex === 4 ? 67 : radius > 100 ? 25 : 38, .34, .1, 'triangle')
            }
        }
        if (game.endingTime < (exit.duration ?? 2.2)) return

        if (game.mods.isFinalLevel(game.levelIndex)) {
            const bonus = game.revivesRemaining * 1000
            // The host owns the score. Guests only update their local screen,
            // so a snapshot write-back cannot award the bonus twice.
            if (!game.mirroring) game.score += bonus
            changeMode('won', bonus)
        } else {
            changeMode('cleared')
        }
        game.view.byId('primary')?.focus?.({ preventScroll: true })
    }
    // Networking: bullets use the native fire channel, weapon state uses the
    // MOD data channel.

    function tagCustom(shot) {
        if (!shot) return shot
        if (!VectorCtor && shot.velocity?.constructor) VectorCtor = shot.velocity.constructor
        if (typeof shot.weapon === 'string' && CUSTOM_TYPES.includes(shot.weapon)) {
            shot.modWeapon = { type: shot.weapon }
        }
        return shot
    }

    function captureConstructors(shot) {
        if (BulletCtor && VectorCtor) return
        if (shot?.constructor && shot.velocity?.constructor) {
            BulletCtor = shot.constructor
            VectorCtor = shot.velocity.constructor
        }
    }

    function makeShot(weapon, angle, speed, life, options) {
        if (!BulletCtor || !VectorCtor) return null
        const direction = new VectorCtor(angle)
        const bullet = new BulletCtor(
            game.player.x + direction.x * 18,
            game.player.muzzleY() + direction.y * 18,
            direction.mul(speed),
            life, false, options
        )
        bullet.modWeapon = { type: weapon }
        return bullet
    }

    function fireVolley(weapon, angle) {
        const specs = []
        if (weapon === 0) {
            for (const offset of [-.36, -.24, -.12, 0, .12, .24, .36]) {
                specs.push(['prism', angle + offset, 970, .32, { weapon: 'prism', power: 1.4 }])
            }
        } else if (weapon === 1) {
            specs.push(['rail', angle, 1560, .78, { weapon: 'rail', power: 9, contacts: new Set() }])
        } else if (weapon === 2) {
            for (const offset of [-.09, 0, .09]) {
                specs.push(['seeker', angle + offset, 560, 1.7, { weapon: 'seeker', power: 2.4, contacts: new Set() }])
            }
        } else {
            specs.push(['nova', angle, 720, .9, { weapon: 'nova', power: 2 }])
        }
        for (const [type, shotAngle, speed, life, options] of specs) {
            const bullet = makeShot(type, shotAngle, speed, life, options)
            // On the host the shot enters the world directly; a guest queues it
            // through the native fire channel and the host rebuilds it in
            // applyPeerFire.
            if (bullet) originals.fireShot.call(game, bullet)
        }
        game.audio.tone(weapon === 1 ? 61 : weapon === 3 ? 43 : 52, .12, .06, weapon === 1 ? 'sawtooth' : 'square')
    }

    function fireShot(shot) {
        if (!shot || shot.hostile || shot.rocket || shot.weapon || shot.modWeapon
            || equipped < 0 || ammo <= 0 || !canPlay()) {
            return originals.fireShot.call(game, shot)
        }
        captureConstructors(shot)
        // The rifle shot is rewritten into the new weapon, so refund the rifle
        // round that was already spent.
        game.player.ammo += 1
        ammo -= 1
        fireVolley(equipped, Math.atan2(shot.velocity.y, shot.velocity.x))
        game.player.cooldown = Math.max(game.player.cooldown, WEAPONS[equipped].cooldown)
        if (ammo <= 0) {
            setEquip(-1)
            director.notice('武器弹药耗尽 · 已切回步枪', 2)
        }
        game.hud.update()
    }

    function applyPeerFire(command) {
        const before = game.shots.length
        originals.applyPeerFire.call(game, command)
        // Native reconstruction only keeps weapon/power/piercing; restore the
        // custom behaviour tag on the bullets a guest sent.
        for (let index = before; index < game.shots.length; index++) tagCustom(game.shots[index])
    }

    function steerSeeker(shot, delta) {
        let target = null
        let nearest = Infinity
        for (const enemy of game.enemies) {
            if (enemy.destroyed || enemy.netRemote) continue
            const distance = Math.hypot(enemy.x - shot.x, enemy.y - shot.y)
            if (distance > 520 || distance >= nearest) continue
            target = enemy
            nearest = distance
        }
        if (!target) return
        const speed = Math.hypot(shot.velocity.x, shot.velocity.y) || 560
        const current = Math.atan2(shot.velocity.y, shot.velocity.x)
        const desired = Math.atan2(target.y - shot.y, target.x - shot.x)
        const difference = Math.atan2(Math.sin(desired - current), Math.cos(desired - current))
        const turn = Math.min(Math.abs(difference), 3.6 * delta) * Math.sign(difference)
        const next = current + turn
        shot.velocity.set(new VectorCtor(Math.cos(next) * speed, Math.sin(next) * speed))
    }

    function burstNova(shot) {
        const radius = 138
        game.spawnBurst(shot.x, shot.y, '#ffb27a', 26)
        game.audio.tone(41, .26, .09, 'sawtooth')
        for (const enemy of game.enemies) {
            if (enemy.destroyed || enemy.netRemote) continue
            if (Math.hypot(enemy.x - shot.x, enemy.y - shot.y) > radius) continue
            game.damageEnemy(enemy, enemy.x, enemy.y, 7)
        }
        shot.life = 0
    }

    function updateShots(delta) {
        // Only the world authority advances homing and explosions; a guest
        // rebuilds bullets from the host snapshot.
        if (!game.mirroring) {
            for (const shot of game.shots) {
                const type = shot.modWeapon?.type
                if (type === 'seeker') steerSeeker(shot, delta)
                else if (type === 'nova' && shot.life <= .30) burstNova(shot)
            }
        }
        return originals.updateShots.call(game, delta)
    }
    // Pickups, switching and broadcasting.

    function setEquip(index, rounds = 0) {
        equipped = index
        if (index >= 0) ammo = rounds
        else ammo = 0
        if (game?.net?.id) playerWeapons.set(game.net.id, { weapon: index, ammo })
        if (netConnected()) {
            contextRef.net.send(CH_EQUIP, { id: game.net.id, weapon: index, ammo })
        }
    }

    function broadcastNodes() {
        if (!netConnected() || !authoritative()) return
        nodeClock = 0
        contextRef.net.send(CH_NODES, {
            level: game.levelIndex,
            ready: nodes.map(node => Number(node.ready.toFixed(2)))
        })
    }

    function announceTaken(node) {
        game.spawnBurst(node.x, node.y, WEAPONS[node.weapon].color, 22)
        game.camera.shake(1.5, .12)
        if (netConnected() && authoritative()) {
            contextRef.net.send(CH_TAKEN, { node: node.id, weapon: node.weapon, id: game.net.id })
        }
    }

    function takeNode(node) {
        unlocked[node.weapon] = true
        setEquip(node.weapon, WEAPONS[node.weapon].ammo)
        node.ready = RESPAWN_SECONDS
        game.audio.tone(84, .20, .07, 'triangle')
        director.notice(`拾取 ${WEAPONS[node.weapon].name} · ${ammo} 发 · 按 ${cycleKey ? cycleKey.slice(3) : '按钮'} 切换`, 3)
        announceTaken(node)
        if (authoritative()) broadcastNodes()
        else contextRef.net.send(CH_TAKE, { node: node.id, id: game.net.id })
    }

    function cycleWeapon() {
        if (!canPlay()) return
        const available = unlocked.map((has, index) => has ? index : -1).filter(index => index >= 0)
        if (!available.length) {
            director.notice('尚未拾取武器 · 去找发光的刷新点', 1.8)
            return
        }
        const options = [-1, ...available]
        const position = options.indexOf(equipped)
        const next = options[(position + 1) % options.length]
        if (next < 0) {
            setEquip(-1)
            director.notice('已切回步枪', 1.2)
        } else {
            setEquip(next, WEAPONS[next].ammo)
            director.notice(`${WEAPONS[next].name} · ${ammo} 发`, 1.2)
        }
    }

    function onNetMessage(channel, data) {
        if (channel === CH_NODES) {
            if (!data || data.level !== game.levelIndex || !Array.isArray(data.ready)) return
            data.ready.forEach((value, index) => {
                if (nodes[index] && typeof value === 'number') nodes[index].ready = value
            })
            return
        }
        if (channel === CH_TAKE) {
            // Only the host decides node consumption; NetLink forwards a
            // guest request to the host automatically.
            if (!authoritative() || !data || typeof data.node !== 'number') return
            const node = nodes[data.node]
            if (!node) return
            if (node.ready <= 0) {
                node.ready = RESPAWN_SECONDS
                announceTaken(node)
            }
            broadcastNodes()
            return
        }
        if (channel === CH_TAKEN) {
            if (!data || typeof data.node !== 'number' || typeof data.weapon !== 'number') return
            const node = nodes[data.node]
            if (!node) return
            node.ready = RESPAWN_SECONDS
            game.spawnBurst(node.x, node.y, WEAPONS[data.weapon]?.color ?? '#ffffff', 22)
            if (data.id !== game.net.id) {
                director.notice(`同伴拾取了 ${WEAPONS[data.weapon]?.name ?? '新武器'}`, 1.6)
            }
            return
        }
        if (channel === CH_EQUIP) {
            if (!data || typeof data.id !== 'string') return
            const weapon = Number.isInteger(data.weapon) && data.weapon >= -1 && data.weapon < WEAPONS.length
                ? data.weapon : -1
            const rounds = Number.isFinite(data.ammo) ? Math.max(0, Math.min(99, Math.round(data.ammo))) : 0
            playerWeapons.set(data.id, { weapon, ammo: rounds })
        }
    }

    function pickKey() {
        const used = new Set(Object.values(game.input.bindings ?? {}))
        const candidates = ['KeyE', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM']
        return candidates.find(key => !used.has(key)) ?? ''
    }

    function onKey(event) {
        if (!cycleKey || event.code !== cycleKey || event.repeat || event.altKey || event.ctrlKey
            || event.metaKey || event.defaultPrevented
            || event.target?.closest?.('input, textarea, select, [contenteditable]')) return
        if (!canPlay()) return
        cycleWeapon()
        event.preventDefault()
    }

    function makeButton() {
        const control = document.createElement('button')
        control.type = 'button'
        control.style.whiteSpace = 'nowrap'
        control.addEventListener('click', cycleWeapon)
        const actions = document.querySelector('.masthead .actions') ?? game.view.canvas.parentElement
        actions?.append(control)
        return control
    }

    function syncButton() {
        if (!game || !cycleKey) return
        const active = game.mode === 'playing' && unlocked.some(Boolean)
        if (!active) {
            if (cycleButton) cycleButton.hidden = true
            return
        }
        cycleButton ??= makeButton()
        cycleButton.hidden = false
        const label = equipped < 0 ? '步枪' : `${WEAPONS[equipped].short} ${ammo}`
        const text = `换枪 ${cycleKey.slice(3)} · ${label}`
        if (cycleButton.textContent !== text) cycleButton.textContent = text
        cycleButton.title = '在步枪与已拾取的新武器之间切换'
    }

    function updateNodes(delta) {
        if (!canPlay()) return
        for (const node of nodes) node.ready = Math.max(0, node.ready - delta)
        if (netConnected() && authoritative()) {
            nodeClock += delta
            if (nodeClock >= .4) broadcastNodes()
        }
        for (const node of nodes) {
            if (node.ready > 0) continue
            if (Math.abs(game.player.x - node.x) > 30
                || Math.abs(game.player.y - 22 - node.y) > 34) continue
            takeNode(node)
        }
    }
    // Drawing: nodes, bullet trails, weapon tags and HUD.

    function drawNodes(api) {
            if (!nodes.length) return
            const c = api.ctx
            for (const node of nodes) {
                const ready = node.ready <= 0
                const weapon = WEAPONS[node.weapon]
                c.save()
                c.globalAlpha = ready ? 1 : .34
                c.fillStyle = '#0d2028'
                c.fillRect(node.x - 22, node.y - 9, 44, 14)
                c.fillStyle = weapon.color
                c.fillRect(node.x - 22, node.y - 11, 44, 3)
                const wave = api.time * 2.2 + node.id
                c.translate(node.x, node.y - 27 + Math.sin(wave) * 3)
                c.rotate(wave * .55)
                c.fillStyle = weapon.color
                c.fillRect(-7, -7, 14, 14)
                c.fillStyle = '#0b1a1f'
                c.fillRect(-3, -3, 6, 6)
                c.restore()
                c.save()
                c.globalAlpha = ready ? 1 : .5
                c.fillStyle = weapon.color
                c.font = 'bold 12px "Microsoft YaHei", sans-serif'
                c.textAlign = 'center'
                c.fillText(ready ? weapon.short : `${Math.ceil(node.ready)}s`, node.x, node.y - 51)
                c.restore()
            }
        }

    function drawShotFlair(api) {
        const c = api.ctx
        for (const shot of game.shots) {
            const type = shot.weapon
            const index = WEAPONS.findIndex(weapon => weapon.type === type)
            if (index < 0) continue
            const color = WEAPONS[index].color
            c.save()
            c.globalAlpha = .78
            c.strokeStyle = color
            c.lineWidth = type === 'rail' ? 4 : 2
            c.beginPath()
            c.moveTo(shot.x - shot.velocity.x * .022, shot.y - shot.velocity.y * .022)
            c.lineTo(shot.x, shot.y)
            c.stroke()
            c.fillStyle = color
            c.fillRect(shot.x - 2, shot.y - 2, 4, 4)
            c.restore()
        }
    }

    function drawWeaponTags(api) {
        const c = api.ctx
        for (const [id, info] of playerWeapons) {
            if (!info || info.weapon < 0) continue
            let x
            let y
            if (id === game.net.id) {
                x = game.player.x
                y = game.player.y
            } else {
                const remote = game.net.remotes.find(item => item.id === id)
                if (!remote) continue
                x = remote.state.x
                y = remote.state.y
            }
            const weapon = WEAPONS[info.weapon]
            c.save()
            c.fillStyle = 'rgba(9,20,27,.82)'
            c.fillRect(x - 34, y - 73, 68, 16)
            c.fillStyle = weapon.color
            c.fillRect(x - 34, y - 73, 68, 2)
            c.font = 'bold 11px "Microsoft YaHei", sans-serif'
            c.textAlign = 'center'
            c.fillText(`${weapon.short} ${info.ammo}`, x, y - 61)
            c.restore()
        }
    }

    function drawHud(api) {
        if (game.mode !== 'playing') return
        const c = api.ctx
        const width = 214
        const height = 64
        const left = api.width - width - 18
        const top = api.height - height - 18
        c.save()
        c.fillStyle = 'rgba(9,20,27,.84)'
        c.fillRect(left, top, width, height)
        c.strokeStyle = '#31555f'
        c.strokeRect(left + .5, top + .5, width - 1, height - 1)
        c.fillStyle = equipped < 0 ? '#9fb6b6' : WEAPONS[equipped].color
        c.fillRect(left + 8, top + 11, 3, 42)
        c.textAlign = 'left'
        c.font = 'bold 13px "Microsoft YaHei", sans-serif'
        c.fillText(equipped < 0 ? '步枪 · 制式' : WEAPONS[equipped].name, left + 18, top + 23)
        c.fillStyle = '#f4e8d2'
        c.font = '12px "Microsoft YaHei", sans-serif'
        c.fillText(`备弹 ${ammo} 发`, left + 18, top + 42)
        c.fillStyle = '#9fb6b6'
        c.fillText(netConnected() ? '联机同步 · 房主裁决' : '刷新点 12s', left + 18, top + 58)
        c.restore()
    }
    // Installation and lifecycle.

    function ensurePatches(context) {
        if (installed) return
        const host = game?.mods
        if (!game || !host || !director || typeof context.replaceLevels !== 'function'
            || typeof game.fireShot !== 'function' || typeof game.updateShots !== 'function'
            || typeof game.applyPeerFire !== 'function'
            || typeof game.calculateClearAwards !== 'function'
            || typeof director.updateEnding !== 'function' || typeof director.changeMode !== 'function'
            || !game.view?.byId) {
            throw new Error('当前游戏版本缺少五关军械库需要的接口')
        }
        originals = {
            fireShot: game.fireShot,
            updateShots: game.updateShots,
            applyPeerFire: game.applyPeerFire,
            calculateClearAwards: game.calculateClearAwards,
            updateEnding: director.updateEnding,
            changeMode: director.changeMode,
            beginStory: director.beginStory,
            updateCaption: director.updateCaption
        }
        game.fireShot = fireShot
        game.updateShots = updateShots
        game.applyPeerFire = applyPeerFire
        game.calculateClearAwards = calculateClearAwards
        director.updateEnding = updateEnding
        director.changeMode = changeMode
        director.beginStory = beginStory
        director.updateCaption = updateCaption
        Object.defineProperty(director, 'storyIndex', { configurable: true, get: storyIndex })
        installed = true
    }

    function setup(context) {
        contextRef = context
        // The context view hides the live game object; fall back to the debug
        // singleton when the view does not expose it.
        game = context.game?.game ?? globalThis.yuelu?.game
        director = game?.director
        ensurePatches(context)

        // Replace the whole level pack; the catalog switches to these five
        // levels immediately and restores them when the MOD is unloaded.
        context.replaceLevels(CAMPAIGN)

        // The MOD is usually enabled from the title screen, whose copy was
        // already painted, so refresh it right away.
        if (game.mode === 'title') {
            const tag = game.view.byId('tag')
            const description = game.view.byId('description')
            if (tag) tag.textContent = TITLE_TAG
            if (description) description.textContent = TITLE_TEXT
        }

        cycleKey = pickKey()
        keyHandler = onKey
        document.addEventListener('keydown', keyHandler)
        context.addLayer({ id: `${ID}-nodes`, stage: 'world', order: 22, draw: drawNodes })
        context.addLayer({ id: `${ID}-flair`, stage: 'world', order: 23, draw: drawShotFlair })
        context.addLayer({ id: `${ID}-tags`, stage: 'world', order: 24, draw: drawWeaponTags })
        context.addLayer({ id: `${ID}-hud`, stage: 'overlay', order: 72, draw: drawHud })

        // Rebuild the current level immediately: enabling the MOD swaps
        // game.level, platforms, enemies and supplies without waiting for the
        // next "start mission" or co-op snapshot.
        context.reloadLevel()
        context.log('五关军械库已装载 · 5 关 / 4 武器 / 联机同步')
    }

    const mod = {
        id: ID,
        name: '五关军械库 · 五关替换',
        version: VERSION,
        hooks: {
            levelStart(context, index) {
                resetNodes(index)
                syncButton()
            },
            update(context, delta) {
                if (!installed) return
                updateNodes(delta)
            },
            afterRender() {
                if (installed) syncButton()
            },
            events: {
                'net:message'(context, channel, data) {
                    if (installed) onNetMessage(channel, data)
                }
            }
        }
    }

    const module = { setup, default: mod }
    const registry = globalThis.yueluMods
    if (registry) registry.register(mod.id, module)
    else (globalThis.yueluModQueue = globalThis.yueluModQueue || []).push({ id: mod.id, module })
})()
