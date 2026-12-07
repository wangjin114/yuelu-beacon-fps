import type { NetMessage, NetRole, NetStatus } from './NetTypes.js'

/** Addressing for one outgoing message. Omitting both means broadcast. */
export interface NetSendOptions {
    /** Deliver to one remote player only. */
    readonly to?: string
    /** Broadcast, skipping one remote player. */
    readonly except?: string
}

/** Which connector the lobby is using. */
export type NetMode = 'peer' | 'manual'

/**
 * Common surface of both connectors.
 *
 * `PeerTransport` registers a room id on a signalling server and connects to it
 * directly; `ManualTransport` exchanges one SDP blob per side by hand. The game
 * layer only talks to this interface, so the two modes differ in how the room
 * code is produced, never in how messages travel afterwards.
 */
export interface NetTransport {
    readonly mode: NetMode
    readonly role: NetRole
    readonly status: NetStatus
    readonly connected: boolean
    /** Manual signalling needs a returning answer, PeerJS does not. */
    readonly needsAnswer: boolean
    /** How many remote players this connector can carry. */
    readonly capacity: number
    onStatus: ((status: NetStatus, detail?: string) => void) | null
    onMessage: ((message: NetMessage, from: string) => void) | null
    onOpen: ((from: string) => void) | null
    /** A channel closed; the link drops that player. */
    onClose: ((from: string) => void) | null
    /** Create a room; resolves with the code the peer needs. */
    host(): Promise<string>
    /** Join a room; resolves with a follow-up code, empty when none is needed. */
    join(code: string): Promise<string>
    /** Finish a manual handshake; a no-op for PeerJS. */
    accept(answer: string): Promise<void>
    send(message: NetMessage, options?: NetSendOptions): void
    /** Host: drop one peer after a rejected handshake. */
    closePeer(id: string): void
    close(): void
}
