/**
 * Every tunable number in one place.
 *
 * The simulation, the renderer and the audio graph all read from here, so
 * balance passes never have to hunt for magic literals across the code base.
 */

// Presentation

/** Logical canvas height. */
export const H = 540

/** Y coordinate of the walkable ground line. */
export const GROUND = 443

/** Width used on desktop and on landscape phones. */
export const WIDE_WIDTH = 960

/** Width used when a portrait phone is detected. */
export const NARROW_WIDTH = 720

/** Pixels of the world the player can walk before the camera starts. */
export const CAMERA_LEAD = 290

/** Fraction of the viewport the player is kept at while following. */
export const CAMERA_FOCUS = .344

/** Camera easing factors for gameplay and for the ending fly-by. */
export const CAMERA_DAMPING = 6.8
export const CAMERA_GLIDE_DAMPING = 5

/** Short camera jolt when the local player loses a shield segment. */
export const DAMAGE_SHAKE_MAGNITUDE = 4
/** Total jitter time and sampling step, both in milliseconds. */
export const DAMAGE_SHAKE_DURATION = 140
export const DAMAGE_SHAKE_INTERVAL = 24

// Player

/** Horizontal speeds while walking and while crawling. */
export const WALK_SPEED = 254
export const CRAWL_SPEED = 112

/** Jump impulse and gravity, in pixels per second. */
export const JUMP_SPEED = 525
export const GRAVITY = 1280

/** Seconds a jump is still allowed after walking off a ledge. */
export const JUMP_GRACE = .085

/** Seconds a jump press is remembered before landing. */
export const JUMP_BUFFER = .10

/** Seconds of invulnerability after taking a hit or respawning. */
export const HIT_INVINCIBLE = 1.2
export const RESPAWN_INVINCIBLE = 1.6

/** Seconds the body lies down before a co-op respawn puts it back on its feet. */
export const DEATH_RESPAWN_DELAY = 2.4

/** Seconds a death marker stays on the ground after the body is gone. */
export const DEATH_MARK_HOLD = 8

/** Shield segments the player starts every checkpoint with. */
export const MAX_SHIELD = 4

/** Lives shown in the HUD at the start of a run, including the current one. */
export const STARTING_LIVES = 5

/** Revives handed out at the beginning of a run. */
export const MAX_REVIVES = STARTING_LIVES - 1

/** Score awarded for every unused revive at the end of the run. */
export const POINTS_PER_UNUSED_REVIVE = 1000

/** How long the crest shield stays raised, and how long it flashes. */
export const SHIELD_DURATION = 1
export const SHIELD_BLOCK_FLASH = .19

// Weapons

/** Rifle cadence, recoil and bullet speed. */
export const RIFLE_COOLDOWN = .113
export const RIFLE_RECOIL = .075
export const RIFLE_SPEED = 1060
export const RIFLE_LIFE = .8
export const MUZZLE_OFFSET = 18

/** Melee reach and timing. */
export const MELEE_REACH = 58
export const MELEE_REACH_ARMORED = 83
export const MELEE_HEIGHT = 34
export const MELEE_COOLDOWN = .38
export const MELEE_DURATION = .2
export const MELEE_DAMAGE = 2

/** Secondary weapons. */
export const SCATTER_SPEED = 890
export const SCATTER_LIFE = .28
export const SCATTER_COOLDOWN = .37
export const SCATTER_SPREAD = [-.23, -.115, 0, .115, .23]
export const PULSE_SPEED = 1240
export const PULSE_LIFE = .62
export const PULSE_COOLDOWN = .47
export const PULSE_POWER = 3

/** Rocket launcher. */
export const ROCKET_SPEED = 510
export const ROCKET_LIFE = 1.3
export const ROCKET_COOLDOWN = .42
export const ROCKET_RECOIL = .14
export const ROCKET_RADIUS = 126
export const ROCKET_BLAST_LIFE = .55

/** Pickup interaction boxes. */
export const SUPPLY_PICKUP_WIDTH = 23
export const SUPPLY_PICKUP_HEIGHT = 30
export const GEAR_PICKUP_WIDTH = 25
export const GEAR_PICKUP_HEIGHT = 29
export const ROCKET_PICKUP_WIDTH = 24
export const ROCKET_PICKUP_HEIGHT = 32

/** Energy orbs dropped by the bridge warden. */
export const ORB_HIT_RADIUS = 11
export const ORB_SPEED = 356
export const ORB_LOCK_DURATION = .59
export const ORB_SHOT_RADIUS = 15
export const ORB_MELEE_REACH = 65
export const ORB_MELEE_HEIGHT = 38
export const ORB_LIFE_TAIL = 2.08
export const ORB_DEPLOY_DELAY = .73
export const ORB_DEPLOY_STAGGER = .27
export const ORB_DEPLOY_POINTS: readonly (readonly [number, number])[] = [
    [-252, 391], [-157, 330], [-72, 391]
]

// Robots

/** Bullet speed for regular robots and for armored ones. */
export const ENEMY_BULLET_SPEED = 316
export const ARMORED_BULLET_SPEED = 343
export const ENEMY_BULLET_LIFE = 1.95
export const ENEMY_BULLET_OFFSET = 18

/** Contact damage boxes and patrol speeds. */
export const ENEMY_CONTACT_WIDTH = 22
export const ENEMY_CONTACT_HEIGHT = 19
export const ARMOR_CONTACT_WIDTH = 52
export const ARMOR_CONTACT_HEIGHT = 54
export const WALKER_STEP = 86
export const DRONE_STEP = 112
export const WALKER_PATROL = 72
export const DRONE_PATROL = 82
/** Extra pixels beyond a player's screen at which robots fall asleep / wake up. */
export const ENEMY_AWAKE_MARGIN = 70
/** Minimum recovery granted when a sleeping robot wakes up. */
export const ENEMY_WAKE_DELAY = .42
/** Robots never walk closer than this to the world edge. */
export const ENEMY_WORLD_MARGIN = 26

/** Boss arena and charge behaviour of the level one machine. */
export const BOSS_TRIGGER_RANGE = 390
export const BOSS_CHARGE_TIME = 1
export const DRONE_ALTITUDE = 34

/** Bridge warden sweep timings. */
export const WARDEN_TRIGGER_RANGE = 395
export const WARDEN_ORB_MIN_RANGE = 145
export const WARDEN_ORB_MAX_HEIGHT = GROUND - 55
export const WARDEN_WARNING = .78
export const WARDEN_SECOND_VOLLEY = .58
export const WARDEN_VOLLEY_END = 1.01
export const WARDEN_EXPOSED_TIME = 2.06
export const WARDEN_LANDING = 387

/** Score for defeating a regular enemy, keyed by its type. */
export const ENEMY_SCORES: Readonly<Record<string, number>> = {
    target: 25,
    walker: 100,
    drone: 150
}

// Progression

/** Time and ammo bonus thresholds for every level, in level order. */
export interface ClearAwardRule {
    timeCap: number
    fast: number
    slow: number
    ammoCap: number
}

export const CLEAR_AWARD_RULES: readonly ClearAwardRule[] = [
    { timeCap: 20, fast: 40, slow: 100, ammoCap: 15 },
    { timeCap: 30, fast: 60, slow: 145, ammoCap: 20 },
    { timeCap: 40, fast: 85, slow: 195, ammoCap: 25 },
    { timeCap: 9, fast: 90, slow: 205, ammoCap: 30 }
]

/** Minimum camera pan used by the ending set piece. */
export const ENDING_MIN_DURATION = 1.8

// Story and UI

/** Seconds the story title stays on screen before the insert takes over. */
export const STORY_TITLE_HOLD = 3.55

/** Seconds of story clock given up before a beat's voice can start mid-way. */
export const VOICE_SEEK_TOLERANCE = .15

/** Default and long banner durations. */
export const NOTICE_DEFAULT = 2.6
export const NOTICE_LONG = 3.6

/** Seconds the after action report stays on screen. */
export const MISSION_RECEIPT_HOLD = 5

/** Volume of the synthesised story voice. */
export const VOICE_VOLUME = .94

/** Ducking levels for the soundtrack while a voice line is playing. */
export const MUSIC_VOLUME_INTRO = .27
export const MUSIC_VOLUME_INTRO_SPEAKING = .11
export const MUSIC_VOLUME_PLAYING = .36
export const MUSIC_VOLUME_RESULT = .52

/** Range at which a robot counts as engaged for the music mix. */
export const BATTLE_MIX_RANGE = 485
export const BATTLE_MIX_HOLD = .72

/** Frames per second cap applied to the delta time. */
export const MAX_DELTA = .025

/** Idle drift of the story camera. */
export const STORY_PAN_SPEED = 17

// Combat audio cues

export interface CombatSound {
    interval: number
    notes: readonly (readonly [number, number, number, string, number?])[]
}

/** Throttled note clusters played when the player hits something. */
export const COMBAT_SOUNDS: Readonly<Record<string, CombatSound>> = {
    armor: { interval: .15, notes: [[76, .065, .048, 'triangle'], [61, .08, .032, 'square', .03]] },
    blade: { interval: .19, notes: [[65, .09, .065, 'triangle'], [83, .075, .039, 'triangle', .025]] },
    core: { interval: .11, notes: [[87, .089, .055, 'triangle'], [94, .12, .041, 'triangle', .04]] },
    coreReady: { interval: .24, notes: [[65, .12, .060, 'triangle'], [72, .16, .057, 'triangle', .09], [77, .19, .037, 'triangle', .17]] },
    waveWarning: { interval: .14, notes: [[47, .14, .065, 'triangle'], [40, .15, .055, 'triangle', .10]] },
    upperWarning: { interval: .14, notes: [[71, .11, .045, 'square'], [78, .12, .038, 'triangle', .09]] },
    middleWarning: { interval: .14, notes: [[63, .09, .054, 'triangle'], [63, .13, .051, 'square', .11]] },
    orbLock: { interval: .13, notes: [[81, .06, .046, 'square'], [81, .075, .039, 'triangle', .08]] },
    shieldRaise: { interval: .20, notes: [[57, .12, .065, 'triangle'], [69, .16, .058, 'triangle', .07]] },
    shieldBlock: { interval: .085, notes: [[79, .06, .064, 'triangle'], [65, .09, .041, 'square', .025]] }
}
