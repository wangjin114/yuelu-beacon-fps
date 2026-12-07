import type {
    BossCadence, EncounterSpec, ExitEnding, LaneSpec, LevelData, PlatformSpec,
    SectionData, StoryBeat, StoryPanel, SupplySpec, ThreatConfig
} from './Types.js'

/** Decoded artwork, music and footage. */
export const ASSETS = {
    schoolEmblem: 'assets/images/school-emblem.jpg',
    csuWordmark: 'assets/images/csu-wordmark.png',
    csuBadge: 'assets/images/csu-wordmark.png',
    plateFinale: 'assets/images/plate-finale.webp'
} as const

/** Three layer chiptune soundtrack, keyed by the audio cue. */
export const CHIP_TRACKS = {
    opening: 'assets/audio/chip-opening.mp3',
    battle: 'assets/audio/chip-battle.mp3',
    victory: 'assets/audio/chip-victory.mp3'
} as const

/** Player strips for the optional painted backdrops, one per level. */
export const PLATE_URLS: readonly string[] = [
    'assets/images/plate-1.webp',
    'assets/images/plate-2.webp',
    'assets/images/plate-3.webp',
    'assets/images/plate-4.webp'
]

/** One cinematic per level plus the epilogue. */
export const FILM_URLS: readonly string[] = [
    'assets/video/story-1.mp4',
    'assets/video/story-2.mp4',
    'assets/video/story-3.mp4',
    'assets/video/story-4.mp4',
    'assets/video/story-5.mp4'
]

/**
 * Chapters that ship a synthesised voice line, keyed by `chapter-beat`.
 * Chapter one starts at the second beat, so `0-0` intentionally has no file.
 */
const VOICE_KEYS: ReadonlySet<string> = new Set([
    '0-1', '0-2', '0-3',
    '1-0', '1-1', '1-2', '1-3',
    '2-0', '2-1', '2-2', '2-3',
    '3-0', '3-1', '3-2', '3-3',
    '4-0', '4-1', '4-2', '4-3'
])

/** URL of the voice line for a beat, or an empty string when none was recorded. */
export function voiceUrl(chapter: number, beat: number): string {
    const key = `${chapter}-${beat}`
    return VOICE_KEYS.has(key) ? `assets/audio/voice/${key}.mp3` : ''
}

/** Music mix ladder: the battle layer opens up as the run gets harder. */
export const BATTLE_MIX_PROFILES = [
    { gain: .34, brightness: 4100, bass: -1.4 },
    { gain: .38, brightness: 5050, bass: -.2 },
    { gain: .42, brightness: 6150, bass: 1.1 },
    { gain: .46, brightness: 7250, bass: 2.1 },
    { gain: .50, brightness: 8600, bass: 3.2 }
] as const

/** One-line after action report shown when a level is cleared. */
export const MISSION_RECEIPTS: readonly string[] = [
    '校门的机械封锁已解除。异常信号指向检修厂。',
    '总装线停机。日志取回，记录指向山脊控制台。',
    '山脊信标已接通。停火广播还差湘江这一站。',
    '停火塔已接通。中南、湖大均收到广播。'
]

const FIRST_SECTIONS: readonly SectionData[] = [
    { x: 0, spawn: 115, ammo: 62, name: '中南鸟巢', hint: '用前方标靶练习瞄准 · 沿岳麓山道追踪电台' },
    { x: 1490, spawn: 1520, ammo: 52, name: '检修栈道', hint: '趴下可躲过普通射击 · 看到低位锁定线就换位置' },
    { x: 3160, spawn: 3190, ammo: 63, name: '湖大大礼堂', hint: '履带破门机亮红灯后会冲撞 · 等核心变绿再打' }
]

const FIRST_PLATFORMS: readonly PlatformSpec[] = [
    [522, 367, 130], [805, 353, 155], [1100, 382, 114],
    [1630, 372, 135], [1810, 309, 175], [2035, 266, 176],
    [2265, 309, 175], [2485, 354, 165], [2680, 308, 160], [2880, 374, 145],
    [3280, 358, 130], [3510, 329, 150], [4100, 350, 130]
]

const FIRST_ENCOUNTER: readonly EncounterSpec[] = [
    ['target', 385, 413, 2], ['walker', 657, 421, 3], ['drone', 850, 301, 2], ['walker', 1050, 421, 3],
    ['drone', 1280, 309, 3], ['walker', 1700, 421, 3], ['drone', 1910, 305, 3],
    ['walker', 2130, 421, 3], ['walker', 2380, 421, 4], ['drone', 2510, 273, 3],
    ['walker', 2730, 421, 4], ['drone', 2940, 288, 3], ['walker', 3380, 421, 4],
    ['drone', 3570, 285, 3], ['boss', 4030, 389, 22]
]

const FIRST_SUPPLIES: readonly SupplySpec[] = [
    [908, 419, 'ammo', 14], [1460, 419, 'ammo', 12], [1755, 419, 'ammo', 16],
    [2110, 242, 'shield'], [2457, 419, 'ammo', 14], [2810, 284, 'shield'],
    [3300, 419, 'ammo', 14], [3595, 419, 'shield'], [3650, 419, 'ammo', 20], [4190, 419, 'ammo', 14]
]

const EXTRA_LEVELS: readonly LevelData[] = [
    {
        name: '夜班检修厂', clearBonus: 1000,
        goal: 4630,
        end: 4950,
        barrier: 4370,
        gaps: [[690, 805], [2010, 2140], [2740, 2875]],
        sections: [
            { x: 0, spawn: 115, ammo: 64, name: '卸货区', hint: '潮湿的检修沟前看准青色边缘再起跳 · 前往总装线' },
            { x: 1320, spawn: 1360, ammo: 62, name: '装备仓', hint: '前方有火箭筒 · 每支只有一发，爆炸会伤到自己' },
            { x: 3060, spawn: 3095, ammo: 72, name: '总装线', hint: '跳过回收巨臂的贴地震波，等两只巨臂收回' }
        ],
        platforms: [
            [505, 374, 127], [728, 327, 136], [922, 362, 159], [1125, 305, 140],
            [1525, 349, 113], [1910, 383, 151], [2100, 329, 128], [2290, 365, 180],
            [2540, 315, 127], [2690, 365, 135], [2960, 373, 142],
            [3260, 357, 151], [3465, 305, 111], [4195, 365, 122]
        ],
        encounter: [
            ['walker', 375, 421, 4], ['drone', 555, 327, 3], ['walker', 910, 421, 4],
            ['drone', 1090, 265, 4], ['walker', 1250, 421, 4], ['drone', 1585, 320, 4],
            ['walker', 1740, 421, 4], ['drone', 1850, 312, 4], ['walker', 1940, 421, 4],
            ['walker', 2260, 421, 4], ['drone', 2390, 295, 4], ['walker', 2580, 421, 5],
            ['drone', 2640, 285, 4], ['walker', 2980, 421, 5], ['walker', 3240, 421, 4],
            ['drone', 3335, 285, 4], ['walker', 3470, 421, 5], ['boss', 3830, 389, 31]
        ],
        supplies: [
            [600, 419, 'ammo', 14], [792, 305, 'shield'], [1030, 419, 'ammo', 14],
            [1605, 419, 'ammo', 12], [2175, 307, 'ammo', 18], [2380, 419, 'shield'],
            [2600, 419, 'ammo', 15], [3175, 419, 'ammo', 14], [3525, 419, 'shield'],
            [3600, 419, 'ammo', 18], [4255, 419, 'ammo', 12]
        ],
        rocket: { x: 1452, y: 419 },
        special: { kind: 'scatter', label: '电弧散射枪', short: '散射', color: '#ffc880' },
        gear: [[1137, 419, 'weapon', 9], [1985, 358, 'guard']],
        boss: { score: 750 },
        threat: {
            speed: 1.06, rate: 1.105, proneDelay: 1.35,
            walkerRange: 304, droneRange: 376,
            walkerSpread: [0], droneSpread: [-.065, .065]
        }
    },
    {
        name: '山脊控制站', clearBonus: 1500,
        goal: 4920,
        end: 5240,
        barrier: 4670,
        gaps: [[610, 782], [1380, 1830], [2380, 2745], [3210, 3445]],
        sections: [
            { x: 0, spawn: 115, ammo: 71, name: '山腰坡道', hint: '前往山脊控制台 · 看准下一块平台再起跳' },
            { x: 1070, spawn: 1105, ammo: 70, name: '悬空栈桥', hint: '等横移平台靠近再登上，接近对岸时跳下' },
            { x: 2910, spawn: 2945, ammo: 80, name: '控制站外环', hint: '悬浮指挥机会横移扫射，降落后打它的核心' }
        ],
        platforms: [
            [485, 373, 91], [651, 387, 79], [836, 350, 102], [1020, 299, 103], [1210, 365, 113],
            [1455, 381, 126, { axis: 'x', range: 83, speed: .9, phase: -1.57 }],
            [1910, 364, 122], [2090, 308, 105], [2265, 370, 83],
            [2498, 383, 112, { axis: 'y', range: 44, speed: 1.25, phase: 0 }],
            [2800, 365, 122], [2985, 354, 97], [3280, 378, 93], [3520, 344, 126],
            [3700, 288, 107], [4520, 365, 125]
        ],
        encounter: [
            ['walker', 365, 421, 5], ['drone', 493, 292, 4], ['walker', 515, 421, 5],
            ['drone', 690, 320, 4], ['walker', 880, 421, 5], ['drone', 981, 259, 5],
            ['walker', 1185, 421, 6], ['drone', 1270, 305, 5],
            ['walker', 1930, 421, 5], ['drone', 1985, 269, 5], ['walker', 2060, 421, 6],
            ['drone', 2160, 291, 5], ['walker', 2280, 421, 5], ['drone', 2580, 278, 5],
            ['walker', 2865, 421, 5], ['walker', 3050, 421, 6],
            ['drone', 3240, 285, 5], ['drone', 3410, 311, 5], ['walker', 3560, 421, 6],
            ['drone', 3635, 250, 5], ['walker', 3730, 421, 5], ['drone', 3780, 267, 6], ['boss', 4100, 389, 44]
        ],
        supplies: [
            [558, 419, 'ammo', 14], [688, 365, 'shield'], [935, 419, 'ammo', 16],
            [1300, 419, 'shield'], [1848, 419, 'shield'], [1890, 419, 'ammo', 17],
            [2142, 286, 'ammo', 18], [2335, 419, 'shield'], [2805, 419, 'ammo', 16],
            [3025, 332, 'shield'], [3502, 419, 'shield'], [3655, 419, 'ammo', 19],
            [3745, 266, 'ammo', 16], [4625, 419, 'ammo', 12]
        ],
        special: { kind: 'pulse', label: '贯穿脉冲枪', short: '脉冲', color: '#b0d9ff' },
        gear: [[1150, 419, 'weapon', 9], [2845, 340, 'slow', 12]],
        boss: { score: 1000, min: 3810, max: 4510 },
        threat: {
            speed: 1.20, rate: 1.28, proneDelay: 1.05,
            walkerRange: 322, droneRange: 396,
            walkerSpread: [-.075, .075], droneSpread: [-.08, .08]
        }
    }
]

const FOURTH_LEVEL: LevelData = {
    name: '湘江终局', clearBonus: 2000, goal: 5050, end: 5380, barrier: 4795,
    gaps: [[710, 850], [1590, 1978], [2800, 3155], [3545, 3765]],
    sections: [
        { x: 0, spawn: 115, ammo: 73, name: '江岸晨雾', hint: '把停火信号送到江对岸 · 看准青色边缘过缺口' },
        { x: 1430, spawn: 1465, ammo: 77, name: '双层浮桥', hint: '搭横移渡台过江 · 巡卫布下的能量球可用射击或手刃清除' },
        { x: 2742, spawn: 2760, ammo: 76, name: '货台闸门', hint: '检查点已保存 · 等货台降下再起跳' },
        { x: 3875, spawn: 3910, ammo: 82, name: '江岸阵地', hint: '先压制阵地上的巡逻机 · 前方有决战检查点' },
        { x: 4200, spawn: 4215, ammo: 88, name: '停火塔', hint: '橙线贴地波要跳 · 粉线中位扫射要趴 · 核心亮起再打' }
    ],
    platforms: [
        [535, 382, 122], [745, 378, 72], [962, 365, 135], [1150, 318, 112],
        [1420, 375, 108], [1660, 384, 132, { axis: 'x', range: 66, speed: .95, phase: -1.55 }],
        [2065, 365, 133], [2305, 325, 138], [2540, 372, 125],
        [2902, 383, 129, { axis: 'y', range: 43, speed: 1.1 }], [3195, 362, 125],
        [3410, 368, 110], [3630, 378, 70], [3835, 365, 123], [4485, 361, 125]
    ],
    encounter: [
        ['walker', 355, 421, 5], ['drone', 525, 305, 5], ['walker', 620, 421, 5],
        ['drone', 815, 315, 5], ['walker', 957, 421, 5], ['drone', 1080, 276, 5], ['walker', 1135, 421, 5],
        ['walker', 1205, 421, 6], ['drone', 1340, 295, 5], ['walker', 1510, 421, 4],
        ['drone', 1740, 277, 5], ['walker', 2045, 421, 5], ['drone', 2160, 298, 5], ['drone', 2260, 266, 4],
        ['walker', 2410, 421, 6], ['warden', 2548, 322, 30], ['walker', 2660, 421, 5],
        ['drone', 2950, 293, 6], ['walker', 3280, 421, 5], ['drone', 3390, 293, 5], ['walker', 3458, 421, 5],
        ['drone', 3650, 305, 5], ['walker', 3830, 421, 5],
        ['drone', 4025, 305, 6], ['walker', 4090, 421, 6], ['boss', 4380, 389, 61]
    ],
    supplies: [
        [640, 419, 'ammo', 15], [780, 350, 'shield'], [1060, 419, 'ammo', 17],
        [2040, 419, 'ammo', 19], [2325, 419, 'ammo', 10], [2365, 300, 'shield'],
        [2685, 419, 'ammo', 16], [3215, 419, 'shield'], [3450, 419, 'ammo', 18],
        [4020, 419, 'shield'], [4170, 419, 'ammo', 22], [4610, 419, 'ammo', 12]
    ],
    special: { kind: 'pulse', label: '桥面脉冲枪', short: '脉冲', color: '#a5eee7' },
    gear: [[2265, 419, 'weapon', 10], [3905, 419, 'guard']],
    boss: { score: 1250, min: 4100, max: 4760 },
    warden: { score: 600, barrier: 2730 },
    threat: {
        speed: 1.31, rate: 1.49, proneDelay: .80,
        walkerRange: 340, droneRange: 422,
        walkerSpread: [-.09, .09], droneSpread: [-.08, .08],
        eliteDroneSpread: [-.12, 0, .12]
    }
}

/** All four levels in play order. */
export const LEVELS: readonly LevelData[] = [{
    name: '岳麓山道', clearBonus: 500, goal: 4745, end: 5060, barrier: 4430,
    gaps: [], sections: FIRST_SECTIONS, platforms: FIRST_PLATFORMS,
    encounter: FIRST_ENCOUNTER, supplies: FIRST_SUPPLIES,
    boss: { score: 500, min: 3730, max: 4370, charge: 390, warning: 1.12, exposure: 2.93, spread: [0] },
    threat: {
        speed: .88, rate: .79, proneDelay: 1.60,
        walkerRange: 289, droneRange: 361,
        walkerSpread: [0], droneSpread: [0]
    }
}, ...EXTRA_LEVELS, FOURTH_LEVEL]

/** Story chapters: one per level plus the epilogue. */
export const STORIES: readonly StoryBeat[] = [
    {
        title: '中南告急',
        footage: 11,
        duration: 16,
        insert: 'radio',
        accent: '#ffbd82',
        locations: [
            [0, '中南大学 · 校本部校门'],
            [1.42, '中南大学 · 中南鸟巢'],
            [2.86, '岳麓山道 · 傍晚'],
            [11, '前锋背包 · 电台']
        ],
        beats: [
            [0, '电台里反复播放的广播', '湖南大学攻打了过来，\n中南必将解放湖大'],
            [2.9, '指挥部', '校门没回话。前锋，你过去看看。'],
            [7.1, '前锋', '听见了。我走山道。'],
            [11.45, '前锋', '又是这句。连停顿都一样。']
        ]
    },
    {
        title: '夜班检修厂',
        footage: 11,
        duration: 16,
        insert: 'trace',
        accent: '#ffc383',
        locations: [
            [0, '湖南大学 · 大礼堂'],
            [1.5, '检修厂外环'],
            [6.35, '检修厂 · 总装线'],
            [11, '检修厂外 · 线路追踪']
        ],
        beats: [
            [.2, '前锋', '信号就在厂里。'],
            [3.45, '指挥部', '跟着电缆走。日志在总装线。'],
            [7.15, '前锋', '门里还有动静。机器没停。'],
            [11.45, '前锋', '我去断总装线。日志我带回来。']
        ]
    },
    {
        title: '山脊总部',
        footage: 12,
        duration: 17.5,
        insert: 'terminal',
        accent: '#a3d8ff',
        locations: [
            [0, '岳麓山 · 爱晚亭'],
            [1.65, '山脊 · 悬空栈桥'],
            [7.08, '山脊总部'],
            [12, '检修厂日志 · 两份停火回执']
        ],
        beats: [
            [.2, '指挥部', '总装线停了。记录指向山脊。'],
            [4.15, '前锋', '下面断了。我从栈桥上去。'],
            [7.95, '指挥部', '信标还离线。得从控制台接上。'],
            [12.85, '前锋', '等一下……这两份都签了停火。']
        ]
    },
    {
        title: '湘江终局',
        footage: 11,
        duration: 16.5,
        insert: 'bridge',
        accent: '#abe9e5',
        locations: [
            [0, '湘江 · 晨雾'],
            [4, '双层浮桥'],
            [7.5, '停火塔'],
            [11, '湘江两岸 · 短波联络']
        ],
        beats: [
            [.2, '湖大值班员', '湖大值班室。前锋，听得到吗？'],
            [4.15, '指挥部', '短波通了。双塔还扣着广播。'],
            [7.85, '前锋', '我去停火塔。你别挂。'],
            [11.55, '湖大值班员', '行，我就在这儿。']
        ]
    },
    {
        title: '最中幻想',
        footage: 12,
        duration: 18.5,
        insert: 'campus',
        accent: '#f9d69a',
        locations: [
            [0, '停火之后 · 湘江两岸'],
            [4, '中南与湖大 · 联合校区'],
            [12, '开学日 · 湘江步道']
        ],
        beats: [
            [.2, '旁白', '那天一早，两岸都收到了停火广播。'],
            [4.45, '旁白', '再开学时，中南和湖大已经合并。'],
            [8.45, '前锋', '去上课，还是走那条路？'],
            [12.65, '湖大值班员', '走桥上吧。你快迟到了。']
        ]
    }
]

/** Overlay copy for every non-playing screen. */
export const PANELS: Readonly<Record<string, StoryPanel>> = {
    title: ['四关连续挑战', '岳麓信标', '电台一直在重复同一句话。你是前锋队员，从岳麓山道追到湘江，把停火广播送过江。', '开始任务'],
    paused: ['任务暂停', '暂停', '按 Esc 或点击继续。', '继续任务'],
    lost: ['训练中断', '护盾耗尽', '从最近的检查点继续。', '从检查点复活'],
    failed: ['任务结算', '挑战结束', '复活次数已用完。', '再玩一次'],
    cleared: ['关卡完成', '', '', '进入下一关'],
    won: ['四关通关', '最中幻想', '', '再玩一次']
}

/** Scripted demolition played at the end of levels two to four. */
export const EXIT_ENDINGS: Readonly<Record<number, ExitEnding>> = {
    1: { duration: 2.35, collapse: .51, bursts: [[.10, -74, 54, 59, '#ffb279'], [.48, 9, 76, 113, '#fb985c'], [.76, 85, 40, 53, '#f1a261']] },
    2: { duration: 2.68, collapse: .65, bursts: [[.16, 4, 156, 55, '#b6dfff'], [.43, 56, 98, 76, '#ffd68a'], [.62, -12, 63, 134, '#ffa36c']] },
    3: { duration: 2.08, bursts: [[.32, 0, 150, 63, '#a4f4e6'], [.72, 0, 93, 75, '#ffe19e']] }
}

/** Volley cadence of the specialist bosses, keyed by level index. */
export const BOSS_CADENCE: Readonly<Record<number, BossCadence>> = {
    1: { name: '回收巨臂', range: 390, warning: 1.14, rounds: [.19, .90], exposure: 2.54, downtime: 1.42 },
    2: { name: '悬浮指挥机', range: 430, warning: .97, rounds: [.12, .61, 1.13], exposure: 2.38, downtime: 1.55 },
    3: { name: '双塔守卫' }
}

/** Cadence used by mod supplied levels that do not describe their own boss. */
export const DEFAULT_BOSS_CADENCE: BossCadence = {
    name: '重型核心', range: 420, warning: 1.0, rounds: [.18, .72], exposure: 2.4, downtime: 1.3
}

/** Sweep lanes of the twin tower boss: ground wave, upper volley, mid sweep. */
export const RIVER_LANES: Readonly<Record<string, LaneSpec>> = {
    lower: { side: -1, height: 434, color: '#ffc36f', speed: 352, cue: 'waveWarning' },
    upper: { side: 1, height: 373, color: '#e0a4ff', speed: 406, cue: 'upperWarning' },
    middle: { side: -1, height: 412, color: '#ff9da9', speed: 390, cue: 'middleWarning' }
}

/** How far a tower sweep travels before it expires. */
export const RIVER_SWEEP_RANGE = 540

/** Attack script of the twin tower boss, normal and overloaded. */
export const RIVER_PATTERN = {
    range: 454, warning: 1.02,
    attacks: [[.13, 'lower'], [.88, 'upper'], [1.50, 'middle']] as const,
    active: 1.96, exposure: 2.14
}

export const RIVER_OVERLOAD = {
    range: 478, warning: .90,
    attacks: [[.12, 'lower'], [.30, 'upper'], [1.04, 'middle'], [1.85, 'lower']] as const,
    active: 2.22, exposure: 1.88
}

/** Default tuning reused by the threat helper when a level omits a field. */
export const DEFAULT_THREAT: ThreatConfig = {
    speed: 1, rate: 1, proneDelay: 1.2, walkerRange: 300, droneRange: 380,
    walkerSpread: [0], droneSpread: [0]
}
