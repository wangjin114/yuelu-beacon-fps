/** Gameplay actions with a rebindable keyboard key. */
export type InputAction =
    | 'left'
    | 'right'
    | 'jump'
    | 'prone'
    | 'rocket'
    | 'special'
    | 'guard'
    | 'pause'

/** One row of the key binding editor. */
export interface KeyActionSpec {
    readonly action: InputAction
    readonly label: string
    readonly hint: string
}

/** Actions shown in the editor, in reading order. */
export const KEY_ACTIONS: readonly KeyActionSpec[] = [
    { action: 'left', label: '向左移动', hint: '按住向左走' },
    { action: 'right', label: '向右移动', hint: '按住向右走' },
    { action: 'jump', label: '跳跃', hint: '按下起跳' },
    { action: 'prone', label: '趴下', hint: '按住贴地，躲开中位扫射' },
    { action: 'rocket', label: '火箭筒', hint: '拾取后切换火箭筒' },
    { action: 'special', label: '特殊武器', hint: '拾取后切换本关武器' },
    { action: 'guard', label: '校徽盾牌', hint: '举盾 1 秒抵挡敌弹' },
    { action: 'pause', label: '暂停 / 跳过剧情', hint: '暂停游戏，剧情中跳过' }
]

/** The keys every player starts with. */
export const DEFAULT_BINDINGS: Readonly<Record<InputAction, string>> = {
    left: 'KeyA',
    right: 'KeyD',
    jump: 'KeyW',
    prone: 'KeyS',
    rocket: 'KeyR',
    special: 'KeyQ',
    guard: 'KeyF',
    pause: 'Escape'
}

/** localStorage key for the player's custom layout. */
const STORAGE_KEY = 'yuelu.keys'

/** Codes whose label is not a plain letter or digit. */
const NAMED_KEYS: Readonly<Record<string, string>> = {
    Escape: 'Esc',
    Space: '空格',
    Enter: '回车',
    NumpadEnter: '回车',
    Tab: 'Tab',
    Backspace: '退格',
    Delete: 'Del',
    Insert: 'Ins',
    Home: 'Home',
    End: 'End',
    PageUp: 'PgUp',
    PageDown: 'PgDn',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    ShiftLeft: 'Shift',
    ShiftRight: 'Shift',
    ControlLeft: 'Ctrl',
    ControlRight: 'Ctrl',
    AltLeft: 'Alt',
    AltRight: 'Alt',
    MetaLeft: 'Win',
    MetaRight: 'Win',
    CapsLock: 'Caps',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backquote: '`',
    NumpadAdd: '+',
    NumpadSubtract: '-',
    NumpadMultiply: '*',
    NumpadDivide: '/',
    NumpadDecimal: '.'
}

/** Human readable label for a `KeyboardEvent.code`. */
export function keyLabel(code: string): string {
    if (!code) return '未绑定'
    if (NAMED_KEYS[code]) return NAMED_KEYS[code]
    if (code.startsWith('Key')) return code.slice(3)
    if (code.startsWith('Digit')) return code.slice(5)
    if (code.startsWith('Numpad')) return `小键盘 ${code.slice(6)}`
    return code
}

/** Read the saved layout, falling back to defaults for anything malformed. */
export function loadBindings(): Record<InputAction, string> {
    const bindings: Record<InputAction, string> = { ...DEFAULT_BINDINGS }
    try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return bindings
        const saved = JSON.parse(raw) as Partial<Record<InputAction, unknown>>
        for (const spec of KEY_ACTIONS) {
            const code = saved[spec.action]
            if (typeof code === 'string' && code) bindings[spec.action] = code
        }
    } catch {
        // Private mode or a stale payload: defaults are always safe.
    }
    return bindings
}

/** Persist the current layout; storage failures never affect gameplay. */
export function saveBindings(bindings: Readonly<Record<InputAction, string>>): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(bindings))
    } catch {
        // The layout still applies for this session.
    }
}
