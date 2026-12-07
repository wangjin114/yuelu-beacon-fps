import type { NetStatus } from './NetTypes.js'
import { decodeSignal, extractPayload, readInviteFromUrl, shareText } from './Signal.js'
import { DEFAULT_ROOM } from './NetTypes.js'
import type { SignalPayload } from './Signal.js'
import type { NetMode } from './NetTransport.js'
import type { NetLink } from './NetLink.js'

/** Human readable label for each connection state. */
const STATUS_TEXT: Readonly<Record<NetStatus, string>> = {
    idle: '未连接',
    offering: '创建房间',
    answering: '生成应答',
    waiting: '等待同伴',
    connecting: '建立通道',
    open: '已连接',
    closed: '已断开',
    failed: '连接失败'
}

/** Which side a pasted blob belongs to. */
type PayloadKind = 'offer' | 'answer' | 'unknown'

/** The lobby is a three step wizard; this is the step index. */
type Step = 0 | 1 | 2

/** Panels, one visible at a time. */
type PanelName = 'choose' | 'manual-host' | 'manual-guest' | 'manual-finish' | 'peer-host' | 'peer-guest' | 'wait'

/** Step captions per connector. */
const STEP_LABELS: Readonly<Record<NetMode, readonly string[]>> = {
    peer: ['1 选择方式', '2 建立连接', '3 完成'],
    manual: ['1 选择方式', '2 交换邀请', '3 确认连接']
}

/**
 * Full screen LAN lobby, one step at a time.
 *
 * The connector can be swapped at the top: PeerJS by room id (default) or the
 * manual SDP exchange (backup). Everything the player does is a button; there is
 * no paste box. The clipboard is only touched when a button says so.
 */
export class NetScreen {
    private readonly net: NetLink
    private readonly root: HTMLElement
    private readonly toggle: HTMLButtonElement
    private readonly status: HTMLElement
    private readonly hint: HTMLElement
    private readonly code: HTMLElement
    private readonly dots: HTMLElement[]
    private readonly panels: Readonly<Record<PanelName, HTMLElement>>
    private readonly modeButtons: Record<NetMode, HTMLButtonElement>
    private readonly waitTitle: HTMLElement
    private readonly waitNote: HTMLElement

    private readonly hostButton: HTMLButtonElement
    private readonly guestButton: HTMLButtonElement
    private readonly readOfferButton: HTMLButtonElement
    private readonly joinButton: HTMLButtonElement
    private readonly joinDirectButton: HTMLButtonElement
    private readonly readRoomButton: HTMLButtonElement
    private readonly connectButton: HTMLButtonElement
    private readonly peerHostNote: HTMLElement

    private readonly onOpen: (() => void) | null
    private readonly onClose: (() => void) | null
    private open: boolean
    private step: Step
    private role: '' | 'host' | 'guest'
    /** Manual invite received or opened from a link. */
    private offer: string

    public constructor(net: NetLink, onOpen: (() => void) | null = null, onClose: (() => void) | null = null) {
        this.net = net
        this.onOpen = onOpen
        this.onClose = onClose
        this.open = false
        this.step = 0
        this.role = ''
        this.offer = ''
        this.installStyles()

        this.toggle = this.button('联机', () => this.openScreen())
        this.toggle.className = 'net-toggle'
        this.toggle.setAttribute('aria-expanded', 'false')

        this.status = this.node('div', 'net-status', STATUS_TEXT.idle)
        this.hint = this.node('p', 'net-hint', '选择一种方式开始。')
        this.code = this.node('p', 'net-code')
        this.code.hidden = true

        this.hostButton = this.button('我是房主', () => this.chooseHost(), 'choice')
        this.guestButton = this.button('我是同伴', () => this.chooseGuest(), 'choice')
        this.readOfferButton = this.button('读取邀请链接', () => void this.readOffer())
        this.joinButton = this.button('生成并复制应答', () => void this.joinRoom(), 'primary')
        this.joinDirectButton = this.button('直接加入房间', () => void this.joinDirect(), 'primary')
        this.readRoomButton = this.button('读取房间号并连接', () => void this.readRoom())
        this.connectButton = this.button('读取应答并连接', () => void this.connect(), 'primary')
        this.peerHostNote = this.node('p', 'net-note', '正在向信令服务器注册房间号…')

        this.modeButtons = {
            peer: this.button('直连（4 人）', () => this.switchMode('peer'), 'mode'),
            manual: this.button('备用（2 人）', () => this.switchMode('manual'), 'mode')
        }

        this.dots = []
        this.waitTitle = this.node('h3', 'net-step-title', '第 3 步 · 等待连接')
        this.waitNote = this.node('p', 'net-note', '连接成功后这一页会自动关闭。')
        this.panels = this.buildPanels()

        this.root = this.node('div', 'net-screen')
        this.root.append(this.buildCard())
        document.body.append(this.root)

        const actions = document.querySelector?.('.masthead .actions')
        if (actions) actions.prepend(this.toggle)
        else document.body.append(this.toggle)

        this.net.onStatusChange((state, detail) => {
            this.status.textContent = detail ? `${STATUS_TEXT[state]} · ${detail}` : STATUS_TEXT[state]
            this.status.dataset.state = state
            this.toggle.dataset.live = String(state === 'open')
            this.toggle.textContent = state === 'open' ? '联机 · 已连接' : '联机'
            if ((state === 'closed' || state === 'idle') && this.net.rejection) {
                this.hint.textContent = this.net.rejection
            }
            if (state === 'idle' && this.net.rejection && this.role === 'guest') {
                // Only the guest leaves the lobby; the host keeps its room open.
                setTimeout(() => this.close(), 900)
            }
            if (state !== 'open') return
            this.hint.textContent = '连接成功，正在返回游戏。'
            setTimeout(() => this.close(), 800)
        })

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && this.open) this.close()
        })

        this.updateModeUi()
    }

    /** Open the lobby, optionally pre-filled with a manual invite payload. */
    public openScreen(prefill: string = ''): void {
        if (!this.open) this.onOpen?.()
        this.open = true
        this.root.classList.add('open')
        this.toggle.setAttribute('aria-expanded', 'true')
        this.code.hidden = true

        if (prefill) {
            // A share link always carries a manual invite, so switch connectors.
            this.net.setMode('manual')
            this.updateModeUi()
            this.role = 'guest'
            this.offer = extractPayload(prefill)
            this.hint.textContent = '邀请已读取，点“生成并复制应答”。'
            this.showStep(1)
            return
        }
        this.role = ''
        this.offer = ''
        this.hint.textContent = '选择一种方式开始。'
        this.showStep(0)
    }

    /** Open automatically when the page was reached through an invite link. */
    public openFromUrl(): boolean {
        const invite = readInviteFromUrl()
        if (!invite) return false
        this.openScreen(invite)
        return true
    }

    public close(): void {
        if (!this.open) return
        this.open = false
        this.root.classList.remove('open')
        this.toggle.setAttribute('aria-expanded', 'false')
        this.onClose?.()
    }

    // Wizard

    private switchMode(mode: NetMode): void {
        if (this.net.mode === mode) return
        this.net.setMode(mode)
        this.role = ''
        this.offer = ''
        this.code.hidden = true
        this.updateModeUi()
        this.hint.textContent = mode === 'peer'
            ? '直连最多 4 人，房间号固定，同伴直接加入即可。'
            : '备用方案：双方手动交换一次邀请码。'
        this.showStep(0)
    }

    private updateModeUi(): void {
        for (const mode of ['peer', 'manual'] as const) {
            this.modeButtons[mode].classList.toggle('is-active', this.net.mode === mode)
        }
        const labels = STEP_LABELS[this.net.mode]
        this.dots.forEach((dot, index) => { dot.textContent = labels[index] })
    }

    private showStep(step: Step): void {
        this.step = step
        const peer = this.net.mode === 'peer'
        let active: PanelName = 'choose'
        if (step === 1) {
            if (this.role === 'guest') active = peer ? 'peer-guest' : 'manual-guest'
            else active = peer ? 'peer-host' : 'manual-host'
        } else if (step === 2) {
            active = !peer && this.role === 'host' ? 'manual-finish' : 'wait'
            this.waitTitle.textContent = peer ? '第 3 步 · 等待连接' : '第 3 步 · 等待房主确认'
            this.waitNote.textContent = peer
                ? '房间号已经交换，连接成功后这一页会自动关闭。'
                : '应答码已复制并发送给房主。连接成功后这一页会自动关闭。'
        }

        for (const [name, panel] of Object.entries(this.panels)) {
            panel.hidden = name !== active
        }
        this.dots.forEach((dot, index) => dot.classList.toggle('is-active', index === step))
    }

    private chooseHost(): void {
        this.role = 'host'
        this.showStep(1)
        void this.createRoom()
    }

    private chooseGuest(): void {
        this.role = 'guest'
        this.showStep(1)
        this.hint.textContent = this.net.mode === 'peer'
            ? '复制房主发来的房间号，点下面的按钮。'
            : '点“读取邀请链接”，或直接打开房主发来的链接。'
    }

    private next(): void {
        if (this.step >= 2) return
        this.showStep((this.step + 1) as Step)
    }

    private back(): void {
        if (this.step === 0) return
        this.showStep((this.step - 1) as Step)
    }

    // Hosting

    private async createRoom(): Promise<void> {
        this.hostButton.disabled = true
        this.peerHostNote.textContent = '正在向信令服务器注册房间号…'
        this.hint.textContent = this.net.mode === 'peer' ? '正在创建房间…' : '正在生成邀请…'
        try {
            const code = await this.net.host()
            if (!code) {
                this.hint.textContent = this.net.mode === 'peer'
                    ? '直连失败：信令服务器不可达或 PeerJS 未就绪，可切换“备用：手动”。'
                    : '当前环境不支持 WebRTC，请用 localhost 或 https 打开。'
                this.showStep(0)
                return
            }

            const copied = await this.copy(this.net.share())
            if (this.net.mode === 'peer') {
                const fixed = this.net.code === DEFAULT_ROOM
                this.peerHostNote.textContent = fixed
                    ? `房间号固定为 ${DEFAULT_ROOM}，同伴直接加入即可。`
                    : `默认房间号被占用，已改用 ${this.net.code}，请发给同伴。`
                this.showStep(2)
                this.hint.textContent = fixed
                    ? '房间已开好，等同伴加入。'
                    : (copied ? '新房间号已复制，发给同伴。' : '房间号已生成，点“重新复制房间号”再发送。')
                return
            }

            if (copied) {
                this.hint.textContent = '邀请已复制，发给同伴；收到应答后点“下一步”。'
                return
            }
            this.showCode(this.net.share())
            this.hint.textContent = '复制失败，请手动选中下面这段邀请发给同伴。'
        } finally {
            this.hostButton.disabled = false
        }
    }

    /** Re-copy the room id or invite produced by `host`. */
    private async copyCode(): Promise<void> {
        const text = this.net.share()
        if (!text) {
            this.hint.textContent = '房间还没创建好，稍等一下。'
            return
        }
        if (await this.copy(text)) {
            this.hint.textContent = this.net.mode === 'peer' ? '房间号已复制。' : '邀请已复制。'
            return
        }
        this.showCode(text)
        this.hint.textContent = '复制失败，请手动选中下面这段内容。'
    }

    // Joining

    /** PeerJS: the room id is fixed, so joining needs no code at all. */
    private async joinDirect(): Promise<void> {
        this.joinDirectButton.disabled = true
        this.hint.textContent = '正在加入默认房间…'
        try {
            await this.net.join('')
            this.showStep(2)
        } finally {
            this.joinDirectButton.disabled = false
        }
    }

    /** PeerJS: read the room id from the clipboard and dial it. */
    private async readRoom(): Promise<void> {
        const text = await this.readText('粘贴房主的房间号')
        if (!text) {
            this.hint.textContent = '没有读到房间号，再试一次。'
            return
        }
        const code = /yuelu-[a-z0-9]+/i.exec(text)?.[0] ?? text.trim()
        this.readRoomButton.disabled = true
        this.hint.textContent = '正在连接房主…'
        try {
            const answer = await this.net.join(code)
            if (answer === '' && this.net.status === 'failed') return
            this.showStep(2)
        } finally {
            this.readRoomButton.disabled = false
        }
    }

    /** Manual: read the invite blob from the clipboard. */
    private async readOffer(): Promise<void> {
        const text = await this.readText('粘贴房主的邀请')
        if (!text) {
            this.hint.textContent = '没有读到邀请，再试一次或直接打开房主发来的链接。'
            return
        }
        const raw = extractPayload(text)
        if (this.classify(raw) !== 'offer') {
            this.hint.textContent = '没识别出邀请码，请确认复制完整后重试。'
            return
        }
        this.offer = raw
        this.hint.textContent = '邀请已读取，点“生成并复制应答”。'
    }

    private async joinRoom(): Promise<void> {
        if (!this.offer) {
            this.hint.textContent = '先点“读取邀请链接”。'
            return
        }
        this.joinButton.disabled = true
        this.hint.textContent = '正在生成应答…'
        try {
            const answer = await this.net.join(this.offer)
            if (!answer) return
            const copied = await this.copy(answer)
            if (copied) {
                this.hint.textContent = '应答码已复制，发回房主，然后点“下一步”。'
                return
            }
            this.showCode(answer)
            this.hint.textContent = '复制失败，请手动选中下面这段应答码发给房主。'
        } finally {
            this.joinButton.disabled = false
        }
    }

    /** Manual host: read the answer from the clipboard and connect. */
    private async connect(): Promise<void> {
        const text = await this.readText('粘贴同伴发回的应答码')
        if (!text) {
            this.hint.textContent = '没有读到应答码，再试一次。'
            return
        }
        const raw = extractPayload(text)
        if (this.classify(raw) !== 'answer') {
            this.hint.textContent = '没识别出应答码，请确认复制完整后重试。'
            return
        }
        this.connectButton.disabled = true
        this.hint.textContent = '正在完成握手…'
        try {
            const ok = await this.net.acceptAnswer(raw)
            this.hint.textContent = ok ? '握手完成，等待通道打开…' : '应答码无效，请让同伴重新加入。'
        } finally {
            this.connectButton.disabled = false
        }
    }

    // Clipboard helpers

    /** Clipboard first, browser prompt only when the clipboard is unavailable. */
    private async readText(promptText: string): Promise<string> {
        const text = await this.clipboardText()
        if (text) return text
        try {
            return (window.prompt?.(promptText) ?? '').trim()
        } catch {
            return ''
        }
    }

    private classify(payload: string): PayloadKind {
        try {
            const signal = decodeSignal<SignalPayload>(payload)
            if (signal.kind === 'offer' || signal.kind === 'answer') return signal.kind
            if (signal.sdp?.includes('a=setup:actpass')) return 'offer'
            if (signal.sdp?.includes('a=setup:active')) return 'answer'
            return 'unknown'
        } catch {
            return 'unknown'
        }
    }

    private async clipboardText(): Promise<string> {
        try {
            if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) return ''
            return (await navigator.clipboard.readText()).trim()
        } catch {
            return ''
        }
    }

    private async copy(text: string): Promise<boolean> {
        if (!text) return false
        try {
            if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return false
            await navigator.clipboard.writeText(text)
            return true
        } catch {
            return false
        }
    }

    /** Show a code block, only used when the clipboard refused to copy. */
    private showCode(text: string): void {
        this.code.textContent = text
        this.code.hidden = false
    }

    // Markup

    private buildCard(): HTMLElement {
        const card = this.node('section', 'net-card')
        const head = this.node('header', 'net-head')
        head.append(
            this.node('h2', 'net-title', '局域网联机'),
            this.status,
            this.button('返回游戏', () => this.close(), 'ghost')
        )

        const modes = this.node('div', 'net-modes')
        modes.append(this.modeButtons.peer, this.modeButtons.manual)

        const steps = this.node('nav', 'net-steps')
        for (const label of STEP_LABELS.peer) {
            const dot = this.node('span', 'net-dot', label)
            this.dots.push(dot)
            steps.append(dot)
        }

        card.append(head, modes, steps,
            this.panels.choose, this.panels['peer-host'], this.panels['peer-guest'],
            this.panels['manual-host'], this.panels['manual-guest'], this.panels['manual-finish'],
            this.panels.wait, this.code, this.hint)
        return card
    }

    private buildPanels(): Readonly<Record<PanelName, HTMLElement>> {
        const choose = this.panel('choose')
        choose.append(
            this.node('h3', 'net-step-title', '选择联机方式'),
            this.node('p', 'net-note', '同一局域网最多 4 人：一人当房主，其余直接加入。备用方式为双人。'),
            this.hostButton,
            this.guestButton
        )

        const peerHost = this.panel('peer-host')
        peerHost.append(
            this.node('h3', 'net-step-title', '第 2 步 · 房间号'),
            this.peerHostNote,
            this.row(
                this.button('重新复制房间号', () => void this.copyCode()),
                this.button('等待连接', () => this.next(), 'primary')
            )
        )

        const peerGuest = this.panel('peer-guest')
        peerGuest.append(
            this.node('h3', 'net-step-title', '第 2 步 · 加入房间'),
            this.node('p', 'net-note', `房间号固定为 ${DEFAULT_ROOM}，直接加入即可；只有房主提示被占用时才需要读取新的房间号。`),
            this.row(
                this.joinDirectButton,
                this.readRoomButton,
                this.button('上一步', () => this.back(), 'ghost')
            )
        )

        const manualHost = this.panel('manual-host')
        manualHost.append(
            this.node('h3', 'net-step-title', '第 2 步 · 把邀请发给同伴'),
            this.node('p', 'net-note', '邀请已经复制到剪贴板，直接发给同伴即可。'),
            this.row(
                this.button('重新复制邀请', () => void this.copyCode()),
                this.button('下一步', () => this.next(), 'primary')
            )
        )

        const manualGuest = this.panel('manual-guest')
        manualGuest.append(
            this.node('h3', 'net-step-title', '第 2 步 · 用邀请加入'),
            this.row(this.readOfferButton, this.joinButton),
            this.row(this.button('下一步', () => this.next()))
        )

        const manualFinish = this.panel('manual-finish')
        manualFinish.append(
            this.node('h3', 'net-step-title', '第 3 步 · 读取同伴的应答码'),
            this.node('p', 'net-note', '同伴把应答码发回来并复制后，直接点下面的按钮。'),
            this.row(
                this.connectButton,
                this.button('上一步', () => this.back(), 'ghost')
            )
        )

        const wait = this.panel('wait')
        wait.append(
            this.waitTitle,
            this.waitNote,
            this.row(this.button('返回游戏', () => this.close(), 'ghost'))
        )

        return {
            choose,
            'peer-host': peerHost,
            'peer-guest': peerGuest,
            'manual-host': manualHost,
            'manual-guest': manualGuest,
            'manual-finish': manualFinish,
            wait
        }
    }

    private panel(name: string): HTMLElement {
        const element = this.node('section', 'net-panel')
        element.dataset.panel = name
        element.hidden = true
        return element
    }

    private row(...children: HTMLElement[]): HTMLElement {
        const element = this.node('div', 'net-row')
        element.append(...children)
        return element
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
        element.className = variant ? `net-btn ${variant}` : 'net-btn'
        element.textContent = label
        element.addEventListener('click', action)
        return element
    }

    private installStyles(): void {
        if (document.getElementById('net-screen-style')) return
        const style = document.createElement('style')
        style.id = 'net-screen-style'
        style.textContent = [
            '.net-toggle{background:#111;border-color:#555;color:#eee}',
            '.net-toggle:hover:not(:disabled){background:#1c1c1c;border-color:#fff;color:#fff}',
            '.net-toggle[data-live="true"]{border-color:#fff;color:#fff}',
            '.net-screen{position:fixed;inset:0;z-index:70;display:none;overflow:auto;padding:40px 20px;background:#000;color:#f2f2f2;font:13px/1.7 "Microsoft YaHei",sans-serif}',
            '.net-screen.open{display:block}',
            '.net-card{max-width:560px;margin:0 auto;padding:24px;background:#0a0a0a;border:1px solid #3a3a3a}',
            '.net-head{display:flex;align-items:center;gap:14px;padding-bottom:14px;border-bottom:1px solid #333}',
            '.net-title{margin:0;font-size:19px;font-weight:700;letter-spacing:.14em}',
            '.net-status{margin-left:auto;padding:2px 10px;border:1px solid #4a4a4a;color:#c8c8c8;font-size:12px}',
            '.net-status[data-state="open"]{border-color:#fff;color:#fff}',
            '.net-status[data-state="failed"],.net-status[data-state="closed"]{border-color:#666;color:#8a8a8a}',
            '.net-modes{display:flex;gap:8px;margin:14px 0 4px}',
            '.net-screen .net-btn.mode{flex:1;background:transparent;border-color:#3f3f3f;color:#8a8a8a}',
            '.net-screen .net-btn.mode.is-active{background:#f2f2f2;border-color:#fff;color:#000;font-weight:700}',
            '.net-steps{display:flex;gap:10px;margin:12px 0 18px;font-size:12px;color:#6f6f6f}',
            '.net-dot{flex:1;padding:6px 0;text-align:center;border-bottom:2px solid #2c2c2c}',
            '.net-dot.is-active{color:#fff;border-bottom-color:#fff}',
            '.net-panel[hidden]{display:none}',
            '.net-step-title{margin:0 0 12px;font-size:14px;font-weight:700;letter-spacing:.08em}',
            '.net-note{margin:10px 0 0;color:#8c8c8c;font-size:12px}',
            '.net-row{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0}',
            '.net-screen .net-btn{padding:7px 14px;background:#141414;border:1px solid #4a4a4a;color:#e6e6e6;font:13px/1.4 inherit;cursor:pointer}',
            '.net-screen .net-btn:hover:not(:disabled){background:#1f1f1f;border-color:#8a8a8a}',
            '.net-screen .net-btn:disabled{opacity:.45;cursor:default}',
            '.net-screen .net-btn.primary{background:#f2f2f2;border-color:#fff;color:#000;font-weight:700}',
            '.net-screen .net-btn.primary:hover:not(:disabled){background:#fff}',
            '.net-screen .net-btn.ghost{background:transparent;border-color:#3f3f3f;color:#a8a8a8}',
            '.net-screen .net-btn.choice{display:block;width:100%;margin:10px 0 0;padding:16px;text-align:left;background:#101010;border-color:#4a4a4a;font-size:14px}',
            '.net-screen .net-btn.choice:hover:not(:disabled){border-color:#fff;background:#181818}',
            '.net-code{margin:12px 0 0;padding:9px 11px;background:#000;border:1px solid #3f3f3f;color:#ccc;font:11px/1.5 ui-monospace,monospace;word-break:break-all;max-height:120px;overflow:auto;user-select:all}',
            '.net-hint{margin:18px 0 0;padding:9px 11px;border-left:2px solid #fff;background:#101010;color:#bdbdbd;font-size:12px}'
        ].join('')
        document.head.append(style)
    }
}
