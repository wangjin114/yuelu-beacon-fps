import type { NetMessage, NetRole, NetStatus } from './NetTypes.js'
import type { NetSendOptions, NetTransport } from './NetTransport.js'
import { encodeSignal, decodeSignal } from './Signal.js'
import type { SignalPayload } from './Signal.js'

/** How long to wait for ICE gathering before shipping a partial candidate list. */
const GATHER_TIMEOUT = 2600

/**
 * Backup connector: WebRTC with manual signalling.
 *
 * There is no signalling server. The host copies one blob, the guest turns it
 * into an answer blob and copies that back, and once the channel opens the two
 * browsers talk directly. This is the flow the lobby calls 备用方案.
 */
export class ManualTransport implements NetTransport {
    public readonly mode = 'manual' as const
    public readonly needsAnswer = true
    /** The backup flow is a strict one to one exchange. */
    public readonly capacity = 1
    public role: NetRole
    public status: NetStatus
    public onStatus: ((status: NetStatus, detail?: string) => void) | null
    public onMessage: ((message: NetMessage, from: string) => void) | null
    public onOpen: ((from: string) => void) | null
    public onClose: ((from: string) => void) | null

    private connection: RTCPeerConnection | null
    private channel: RTCDataChannel | null

    public constructor() {
        this.role = ''
        this.status = 'idle'
        this.onStatus = null
        this.onMessage = null
        this.onOpen = null
        this.onClose = null
        this.connection = null
        this.channel = null
    }

    public get connected(): boolean {
        return this.status === 'open' && this.channel?.readyState === 'open'
    }

    private setStatus(status: NetStatus, detail?: string): void {
        this.status = status
        this.onStatus?.(status, detail)
    }

    /** Create the peer connection and wire its data channel. */
    private createConnection(): RTCPeerConnection {
        const connection = new RTCPeerConnection({ iceServers: [] })
        connection.onconnectionstatechange = () => {
            const state = connection.connectionState
            if (state === 'connected') this.setStatus('open')
            else if (state === 'failed') this.setStatus('failed', '连接失败')
            else if (state === 'disconnected') this.setStatus('closed', '连接断开')
            else if (state === 'closed') this.setStatus('closed')
            else this.setStatus('connecting')
        }
        connection.ondatachannel = event => this.attach(event.channel)
        this.connection = connection
        return connection
    }

    private attach(channel: RTCDataChannel): void {
        this.channel = channel
        channel.onopen = () => {
            this.setStatus('open')
            this.onOpen?.('peer')
        }
        channel.onclose = () => {
            this.setStatus('closed', '通道关闭')
            this.onClose?.('peer')
        }
        channel.onerror = event => this.setStatus('failed', String((event as ErrorEvent).message ?? '通道错误'))
        channel.onmessage = event => {
            try {
                this.onMessage?.(JSON.parse(String(event.data)) as NetMessage, 'peer')
            } catch (error) {
                // A malformed frame is dropped, but keep the failure visible.
                console.warn('联机消息处理失败', error)
            }
        }
    }

    /** Resolve once ICE gathering finishes or the timeout elapses. */
    private gather(connection: RTCPeerConnection): Promise<void> {
        if (connection.iceGatheringState === 'complete') return Promise.resolve()
        return new Promise(resolve => {
            const timer = setTimeout(done, GATHER_TIMEOUT)
            function done(): void {
                clearTimeout(timer)
                connection.removeEventListener('icegatheringstatechange', check)
                resolve()
            }
            function check(): void {
                if (connection.iceGatheringState === 'complete') done()
            }
            connection.addEventListener('icegatheringstatechange', check)
        })
    }

    /** Host a room; the returned blob is the invite to hand to the guest. */
    public async host(): Promise<string> {
        this.role = 'host'
        this.setStatus('offering')
        const connection = this.createConnection()
        this.attach(connection.createDataChannel('yuelu', { ordered: true }))
        const offer = await connection.createOffer()
        await connection.setLocalDescription(offer)
        await this.gather(connection)
        return encodeSignal({
            sdp: connection.localDescription?.sdp ?? '',
            kind: 'offer'
        } satisfies SignalPayload)
    }

    /** Join a room from the host invite; returns the answer to send back. */
    public async join(invite: string): Promise<string> {
        this.role = 'guest'
        this.setStatus('answering')
        const connection = this.createConnection()
        const offer = decodeSignal<SignalPayload>(invite)
        await connection.setRemoteDescription({ type: 'offer', sdp: offer.sdp })
        const answer = await connection.createAnswer()
        await connection.setLocalDescription(answer)
        await this.gather(connection)
        return encodeSignal({
            sdp: connection.localDescription?.sdp ?? '',
            kind: 'answer'
        } satisfies SignalPayload)
    }

    /** Host side: apply the guest's answer and wait for the channel. */
    public async accept(answer: string): Promise<void> {
        const connection = this.connection
        if (!connection) throw new Error('还没有创建房间')
        const signal = decodeSignal<SignalPayload>(answer)
        await connection.setRemoteDescription({ type: 'answer', sdp: signal.sdp })
        this.setStatus('connecting')
    }

    /** Send one message; silently drops it when the channel is not open. */
    public send(message: NetMessage, _options?: NetSendOptions): void {
        if (this.channel?.readyState !== 'open') return
        this.channel.send(JSON.stringify(message))
    }

    /**
     * Manual rooms carry one guest, so dropping it ends the channel but not
     * the host's room state: the host stays on the room screen and can open a
     * fresh invite, while only the rejected guest closes its own side.
     */
    public closePeer(_id: string): void {
        this.releaseChannel()
        this.setStatus('closed', '同伴已断开')
    }

    /** Detach and close the current channel without touching the host role. */
    private releaseChannel(): void {
        if (this.channel) {
            // Detach first: a local close must not look like the peer leaving.
            this.channel.onopen = null
            this.channel.onclose = null
            this.channel.onmessage = null
            this.channel.onerror = null
            this.channel.close()
        }
        this.connection?.close()
        this.channel = null
        this.connection = null
    }

    /** Close the channel and the peer connection. */
    public close(): void {
        this.send({ t: 'bye' })
        this.releaseChannel()
        this.role = ''
        this.setStatus('idle')
    }
}
