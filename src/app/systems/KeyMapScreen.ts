import { DEFAULT_BINDINGS, KEY_ACTIONS, keyLabel } from './KeyBindings.js'
import type { InputAction } from './KeyBindings.js'
import type { InputController } from './InputController.js'

/** Resting copy shown under the rows. */
const DEFAULT_HINT = '点击键位后按下新按键 · Esc 取消 · 冲突键位自动交换'

/**
 * Full screen key binding editor.
 *
 * Shares the LAN lobby's black and white card style: one header, one row per
 * action, and a button for every control. Clicking a key starts capture and
 * the next key press becomes the binding; the layout is stored by the input
 * controller so it survives a reload.
 */
export class KeyMapScreen {
    private readonly input: InputController
    private readonly root: HTMLElement
    private readonly toggle: HTMLButtonElement
    private readonly status: HTMLElement
    private readonly hint: HTMLElement
    private readonly cells: Map<InputAction, HTMLButtonElement>
    private readonly onOpen: (() => void) | null
    private readonly onClose: (() => void) | null
    private open: boolean
    private capture: InputAction | null

    public constructor(input: InputController, onOpen: (() => void) | null = null, onClose: (() => void) | null = null) {
        this.input = input
        this.onOpen = onOpen
        this.onClose = onClose
        this.open = false
        this.capture = null
        this.cells = new Map()
        this.installStyles()

        this.toggle = this.button('按键映射', () => this.openScreen())
        this.toggle.className = 'key-toggle'
        this.toggle.setAttribute('aria-expanded', 'false')

        this.status = this.node('div', 'key-status', '默认键位')
        this.hint = this.node('p', 'key-hint', DEFAULT_HINT)

        this.root = this.node('div', 'key-screen')
        this.root.append(this.buildCard())
        document.body.append(this.root)

        const actions = document.querySelector?.('.masthead .actions')
        if (actions) actions.prepend(this.toggle)
        else document.body.append(this.toggle)

        // Capture phase so a key being picked never reaches the game.
        document.addEventListener('keydown', event => this.onKeyDown(event), true)
        this.refresh()
    }

    /** Open the editor, releasing any key the game still thinks is held. */
    public openScreen(): void {
        if (!this.open) this.onOpen?.()
        this.open = true
        this.capture = null
        this.input.clear()
        this.root.classList.add('open')
        this.toggle.setAttribute('aria-expanded', 'true')
        this.hint.textContent = DEFAULT_HINT
        this.refresh()
    }

    public close(): void {
        if (!this.open) return
        this.open = false
        this.capture = null
        this.root.classList.remove('open')
        this.toggle.setAttribute('aria-expanded', 'false')
        this.onClose?.()
    }

    // Capture

    private onKeyDown(event: KeyboardEvent): void {
        if (!this.open) return
        // The editor owns the keyboard while it is visible, so a key being
        // picked (or the game running in co-op) never reacts behind it.
        event.stopPropagation()
        if (this.capture) {
            event.preventDefault()
            if (event.code === 'Escape') this.cancelCapture()
            else this.apply(event.code)
            return
        }
        if (event.code === 'Escape') {
            event.preventDefault()
            this.close()
        }
    }

    private beginCapture(action: InputAction): void {
        if (this.capture === action) {
            this.cancelCapture()
            return
        }
        this.capture = action
        this.hint.textContent = '请按下新的按键 · Esc 取消'
        this.refresh()
    }

    private cancelCapture(): void {
        this.capture = null
        this.hint.textContent = DEFAULT_HINT
        this.refresh()
    }

    private apply(code: string): void {
        const action = this.capture
        if (!action) return
        this.input.setBinding(action, code)
        this.capture = null
        this.hint.textContent = `已绑定 ${keyLabel(code)} · 冲突键位已自动交换`
        this.refresh()
    }

    private reset(): void {
        this.input.resetBindings()
        this.capture = null
        this.hint.textContent = '已恢复默认键位'
        this.refresh()
    }

    // Markup

    private refresh(): void {
        for (const spec of KEY_ACTIONS) {
            const cell = this.cells.get(spec.action)
            if (!cell) continue
            const capturing = this.capture === spec.action
            cell.textContent = capturing ? '按下按键…' : keyLabel(this.input.keyFor(spec.action))
            cell.classList.toggle('capturing', capturing)
        }
        const pristine = KEY_ACTIONS.every(spec =>
            this.input.keyFor(spec.action) === DEFAULT_BINDINGS[spec.action])
        this.status.textContent = pristine ? '默认键位' : '已自定义'
    }

    private buildCard(): HTMLElement {
        const card = this.node('section', 'key-card')
        const head = this.node('header', 'key-head')
        head.append(
            this.node('h2', 'key-title', '按键映射'),
            this.status,
            this.button('返回游戏', () => this.close(), 'ghost')
        )

        const note = this.node('p', 'key-note',
            '默认键位与现在一致；瞄准和攻击仍由鼠标或触控摇杆完成。')

        const list = this.node('div', 'key-list')
        for (const spec of KEY_ACTIONS) {
            const row = this.node('div', 'key-row')
            const text = this.node('div', 'key-text')
            text.append(
                this.node('b', 'key-name', spec.label),
                this.node('small', 'key-description', spec.hint)
            )
            const cell = this.button('', () => this.beginCapture(spec.action), 'key-cell')
            cell.dataset.action = spec.action
            this.cells.set(spec.action, cell)
            row.append(text, cell)
            list.append(row)
        }

        const footer = this.node('div', 'key-actions')
        footer.append(this.button('恢复默认', () => this.reset(), 'primary'))

        card.append(head, note, list, footer, this.hint)
        return card
    }

    private node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: string = ''): HTMLElementTagNameMap[K] {
        const element = document.createElement(tag)
        element.className = className
        if (text) element.textContent = text
        return element
    }

    private button(label: string, action: () => void, variant: string = ''): HTMLButtonElement {
        const element = document.createElement('button')
        element.type = 'button'
        element.className = variant ? `key-btn ${variant}` : 'key-btn'
        element.textContent = label
        element.addEventListener('click', action)
        return element
    }

    private installStyles(): void {
        if (document.getElementById('key-screen-style')) return
        const style = document.createElement('style')
        style.id = 'key-screen-style'
        style.textContent = [
            '.key-toggle{background:#111;border-color:#555;color:#eee}',
            '.key-toggle:hover:not(:disabled){background:#1c1c1c;border-color:#fff;color:#fff}',
            '.key-toggle[aria-expanded="true"]{border-color:#fff;color:#fff}',
            '.key-screen{position:fixed;inset:0;z-index:70;display:none;overflow:auto;padding:40px 20px;background:#000;color:#f2f2f2;font:13px/1.7 "Microsoft YaHei",sans-serif}',
            '.key-screen.open{display:block}',
            '.key-card{max-width:560px;margin:0 auto;padding:24px;background:#0a0a0a;border:1px solid #3a3a3a}',
            '.key-head{display:flex;align-items:center;gap:14px;padding-bottom:14px;border-bottom:1px solid #333}',
            '.key-title{margin:0;font-size:19px;font-weight:700;letter-spacing:.14em}',
            '.key-status{margin-left:auto;padding:2px 10px;border:1px solid #4a4a4a;color:#c8c8c8;font-size:12px}',
            '.key-note{margin:14px 0 0;color:#8c8c8c;font-size:12px}',
            '.key-list{display:flex;flex-direction:column;gap:8px;margin:16px 0 0}',
            '.key-row{display:flex;align-items:center;gap:14px;padding:8px 10px;background:#111;border:1px solid #2e2e2e}',
            '.key-text{display:flex;flex-direction:column;gap:1px;min-width:0}',
            '.key-name{font-weight:700;letter-spacing:.04em}',
            '.key-description{color:#8c8c8c;font-size:11px}',
            '.key-screen .key-btn{padding:7px 14px;background:#141414;border:1px solid #4a4a4a;color:#e6e6e6;font:13px/1.4 inherit;cursor:pointer}',
            '.key-screen .key-btn:hover:not(:disabled){background:#1f1f1f;border-color:#8a8a8a}',
            '.key-screen .key-btn.primary{background:#f2f2f2;border-color:#fff;color:#000;font-weight:700}',
            '.key-screen .key-btn.primary:hover:not(:disabled){background:#fff}',
            '.key-screen .key-btn.ghost{background:transparent;border-color:#3f3f3f;color:#a8a8a8}',
            '.key-screen .key-btn.key-cell{margin-left:auto;min-width:112px;text-align:center;font-family:ui-monospace,monospace}',
            '.key-screen .key-btn.key-cell.capturing{background:#f2f2f2;border-color:#fff;color:#000;font-weight:700}',
            '.key-actions{display:flex;gap:8px;margin:16px 0 0}',
            '.key-hint{margin:16px 0 0;padding:9px 11px;border-left:2px solid #fff;background:#101010;color:#bdbdbd;font-size:12px}'
        ].join('')
        document.head.append(style)
    }
}
