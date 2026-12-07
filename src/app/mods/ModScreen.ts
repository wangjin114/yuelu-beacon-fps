import type { ModHost } from './ModHost.js'
import type { ModManifestEntry, ModRequirementStatus } from './ModTypes.js'

/**
 * Full screen mod picker, built like the LAN lobby.
 *
 * Every manifest entry is a row with a load / unload button. Nothing is loaded
 * by default. Once a run or a room starts the list is frozen, because the host
 * and every guest must be running the same mods.
 */
export class ModScreen {
    private readonly mods: ModHost
    private readonly root: HTMLElement
    private readonly toggle: HTMLButtonElement
    private readonly status: HTMLElement
    private readonly hint: HTMLElement
    private readonly list: HTMLElement
    private readonly onOpen: (() => void) | null
    private readonly onClose: (() => void) | null
    private open: boolean
    private busy: boolean

    public constructor(mods: ModHost, onOpen: (() => void) | null = null, onClose: (() => void) | null = null) {
        this.mods = mods
        this.onOpen = onOpen
        this.onClose = onClose
        this.open = false
        this.busy = false
        this.installStyles()

        this.toggle = this.button('MOD', () => this.openScreen())
        this.toggle.className = 'mod-toggle'
        this.toggle.setAttribute('aria-expanded', 'false')

        this.status = this.node('div', 'mod-status', '未加载')
        this.hint = this.node('p', 'mod-hint')
        this.list = this.node('div', 'mod-list')
        this.root = this.node('div', 'mod-screen')
        this.root.append(this.buildCard())
        document.body.append(this.root)

        const actions = document.querySelector?.('.masthead .actions')
        if (actions) actions.prepend(this.toggle)
        else document.body.append(this.toggle)

        // The editor owns the keyboard while it is visible.
        document.addEventListener('keydown', event => {
            if (!this.open) return
            event.stopPropagation()
            if (event.code !== 'Escape') return
            event.preventDefault()
            this.close()
        }, true)

        this.refresh()
    }

    public openScreen(): void {
        if (!this.open) this.onOpen?.()
        this.open = true
        this.root.classList.add('open')
        this.toggle.setAttribute('aria-expanded', 'true')
        this.refresh()
    }

    public close(): void {
        if (!this.open) return
        this.open = false
        this.root.classList.remove('open')
        this.toggle.setAttribute('aria-expanded', 'false')
        this.onClose?.()
    }

    /** Rebuild every row from the manifest and the current loader state. */
    public refresh(): void {
        const locked = this.mods.locked
        const active = this.mods.loaded.length
        this.status.textContent = locked ? '已锁定' : active ? `已加载 ${active} 项` : '未加载'

        if (!this.mods.supported) {
            this.hint.textContent = '当前环境无法加载 MOD。'
        } else if (locked) {
            this.hint.textContent = '游戏已开始 · MOD 已锁定，结束本局并回到标题后才能重新选择。'
        } else {
            this.hint.textContent = '带「默认开启」标记的 MOD 会自动加载 · 有依赖的 MOD 会先自动加载依赖 · 开始游戏或联机后不能修改 · 联机双方必须加载相同的 MOD。'
        }

        this.list.replaceChildren(...this.mods.manifest.map(entry => this.buildRow(entry, locked)))
        if (!this.mods.manifest.length) {
            const empty = this.node('p', 'mod-note', this.mods.supported
                ? '没有可用的 MOD，或清单仍在加载。'
                : '当前环境无法读取 MOD 清单。')
            this.list.append(empty)
        }
    }

    private buildRow(entry: ModManifestEntry, locked: boolean): HTMLElement {
        const row = this.node('div', 'mod-row')
        const text = this.node('div', 'mod-text')
        const title = this.node('b', 'mod-name', entry.name)
        if (entry.version) title.append(this.node('span', 'mod-version', `v${entry.version}`))
        if (entry.enable) title.append(this.node('span', 'mod-default', '默认开启'))
        text.append(title)
        if (entry.description) text.append(this.node('small', 'mod-description', entry.description))

        const statuses = this.mods.requirementStatus(entry)
        const requirements = this.buildRequirements(statuses)
        if (requirements) text.append(requirements)

        const active = this.mods.isActive(entry.id)
        const dependents = active ? this.mods.dependentsOf(entry.id) : []
        if (dependents.length) {
            const names = dependents.map(item => item.name ?? item.id).join('、')
            text.append(this.node('small', 'mod-dependents', `被依赖：${names}`))
        }

        const failure = this.mods.rejected.find(item => item.entry.id === entry.id)
        if (!active && failure?.error) {
            text.append(this.node('small', 'mod-error', `加载失败：${failure.error}`))
        }

        const missing = statuses.filter(item => !item.available)
        const missingNames = missing
            .map(item => `${item.name}${item.version ? ` ${item.version}` : ''}`)
            .join('、')
        if (!active && missing.length) {
            text.append(this.node('small', 'mod-error', `缺少可用的依赖：${missingNames}`))
        }
        const blocked = dependents.length > 0
        const label = active ? (locked ? '已加载' : blocked ? '被依赖' : '取消') : '加载'
        const button = this.button(label, () => void this.toggleEntry(entry))
        button.classList.add('mod-toggle-entry')
        button.classList.toggle('active', active)
        button.disabled = locked || this.busy || !this.mods.supported || blocked
            || (!active && missing.length > 0)
        if (!active && missing.length) {
            button.title = `缺少可用的依赖：${missingNames}`
        } else if (blocked) {
            button.title = `需要先取消依赖它的 MOD：${dependents.map(item => item.name ?? item.id).join('、')}`
        }
        row.append(text, button)
        return row
    }

    /** Render the optional `required` list of one entry. */
    private buildRequirements(statuses: readonly ModRequirementStatus[]): HTMLElement | null {
        if (!statuses.length) return null
        const line = this.node('small', 'mod-requires')
        line.append(this.node('span', 'mod-requires-label', '前置模组：'))
        statuses.forEach((status, index) => {
            if (index) line.append(document.createTextNode('、'))
            const text = `${status.name}${status.version ? ` ${status.version}` : ''}`
            const item = this.node('span', 'mod-require', text)
            item.classList.toggle('satisfied', status.satisfied)
            item.classList.toggle('missing', !status.present || !status.available)
            item.classList.toggle('pending', status.available && !status.satisfied)
            if (status.active && !status.satisfied) {
                item.title = `已加载版本 ${status.activeVersion ?? '未知'}，不满足 ${status.version ?? '要求'}`
            }
            line.append(item)
        })
        return line
    }

    private async toggleEntry(entry: ModManifestEntry): Promise<void> {
        if (this.mods.locked || this.busy) return
        this.busy = true
        this.refresh()
        try {
            await this.mods.setEnabled(entry.id, !this.mods.isActive(entry.id))
        } finally {
            this.busy = false
            this.refresh()
        }
    }

    // Markup

    private buildCard(): HTMLElement {
        const card = this.node('section', 'mod-card')
        const head = this.node('header', 'mod-head')
        head.append(
            this.node('h2', 'mod-title', 'MOD'),
            this.status,
            this.button('返回游戏', () => this.close(), 'ghost')
        )
        card.append(head, this.list, this.hint)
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
        element.className = variant ? `mod-btn ${variant}` : 'mod-btn'
        element.textContent = label
        element.addEventListener('click', action)
        return element
    }

    private installStyles(): void {
        if (document.getElementById('mod-screen-style')) return
        const style = document.createElement('style')
        style.id = 'mod-screen-style'
        style.textContent = [
            '.mod-toggle{background:#111;border-color:#555;color:#eee}',
            '.mod-toggle:hover:not(:disabled){background:#1c1c1c;border-color:#fff;color:#fff}',
            '.mod-toggle[aria-expanded="true"]{border-color:#fff;color:#fff}',
            '.mod-screen{position:fixed;inset:0;z-index:70;display:none;overflow:auto;padding:40px 20px;background:#000;color:#f2f2f2;font:13px/1.7 "Microsoft YaHei",sans-serif}',
            '.mod-screen.open{display:block}',
            '.mod-card{max-width:560px;margin:0 auto;padding:24px;background:#0a0a0a;border:1px solid #3a3a3a}',
            '.mod-head{display:flex;align-items:center;gap:14px;padding-bottom:14px;border-bottom:1px solid #333}',
            '.mod-title{margin:0;font-size:19px;font-weight:700;letter-spacing:.14em}',
            '.mod-status{margin-left:auto;padding:2px 10px;border:1px solid #4a4a4a;color:#c8c8c8;font-size:12px}',
            '.mod-list{display:flex;flex-direction:column;gap:8px;margin:16px 0 0}',
            '.mod-row{display:flex;align-items:center;gap:14px;padding:10px 12px;background:#111;border:1px solid #2e2e2e}',
            '.mod-text{display:flex;flex-direction:column;gap:2px;min-width:0}',
            '.mod-name{font-weight:700;letter-spacing:.04em}',
            '.mod-version{margin-left:8px;padding:0 5px;border:1px solid #3f3f3f;color:#8c8c8c;font-size:11px;font-weight:400}',
            '.mod-default{margin-left:8px;padding:0 5px;border:1px solid #6b6b6b;color:#f2f2f2;font-size:11px;font-weight:400}',
            '.mod-description{color:#8c8c8c;font-size:11px}',
            '.mod-requires{color:#8c8c8c;font-size:11px}',
            '.mod-requires-label{color:#bdbdbd}',
            '.mod-require{padding:0 4px;border:1px solid #3f3f3f}',
            '.mod-require.satisfied{color:#9fe3c8;border-color:#3f6f5f}',
            '.mod-require.pending{color:#f0cf8a;border-color:#7a6335}',
            '.mod-require.missing{color:#ff9c85;border-color:#7a4235}',
            '.mod-dependents{color:#8fa8c8;font-size:11px}',
            '.mod-error{color:#ff9c85;font-size:11px}',
            '.mod-note{margin:6px 0 0;color:#8c8c8c;font-size:12px}',
            '.mod-screen .mod-btn{padding:7px 14px;background:#141414;border:1px solid #4a4a4a;color:#e6e6e6;font:13px/1.4 inherit;cursor:pointer}',
            '.mod-screen .mod-btn:hover:not(:disabled){background:#1f1f1f;border-color:#8a8a8a}',
            '.mod-screen .mod-btn:disabled{opacity:.45;cursor:default}',
            '.mod-screen .mod-btn.ghost{background:transparent;border-color:#3f3f3f;color:#a8a8a8}',
            '.mod-screen .mod-btn.mod-toggle-entry{margin-left:auto;min-width:104px;text-align:center}',
            '.mod-screen .mod-btn.mod-toggle-entry.active{background:#f2f2f2;border-color:#fff;color:#000;font-weight:700}',
            '.mod-hint{margin:16px 0 0;padding:9px 11px;border-left:2px solid #fff;background:#101010;color:#bdbdbd;font-size:12px}'
        ].join('')
        document.head.append(style)
    }
}
