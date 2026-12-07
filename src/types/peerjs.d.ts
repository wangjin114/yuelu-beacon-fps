/**
 * Ambient types for the vendored PeerJS build.
 *
 * The browser bundle lives at `vendor/peerjs.min.js` and is loaded by a classic
 * script tag before the game, so it is deliberately not part of the TypeScript
 * build. This file describes only the small surface the game uses: create a
 * peer, wait for the broker, accept or open one data connection, exchange JSON.
 *
 * Keep it in sync with the vendored version (see `vendor/peerjs.min.js`); the
 * upstream package ships a much larger declaration we do not need here.
 */
declare namespace PeerJS {
    /** Options forwarded to the PeerServer broker. */
    interface PeerOptions {
        /** Broker host, defaults to the public PeerJS cloud. */
        host?: string
        port?: number
        path?: string
        /** True for wss/https brokers. */
        secure?: boolean
        /** Broker key, defaults to `peerjs`. */
        key?: string
        /** 0 = silent, 3 = errors only, 5 = verbose. */
        debug?: number
        /** Extra ICE configuration. */
        config?: RTCConfiguration
    }

    /** Options for `Peer.connect`. */
    interface ConnectOptions {
        /** Reliable ordered channel; the default in PeerJS is reliable. */
        reliable?: boolean
        /** Channel label, useful when several connections share a peer. */
        label?: string
        /** Optional payload handed to the remote `connection` event. */
        metadata?: unknown
    }

    /** Error shape emitted by PeerJS; `type` names the failure. */
    type PeerError = Error & { type?: string }

    /** Events emitted by a `Peer`. */
    interface PeerEvents {
        /** The broker assigned an id and the peer can receive connections. */
        open: (id: string) => void
        /** A remote peer opened a data connection to us. */
        connection: (connection: DataConnection) => void
        error: (error: PeerError) => void
        /** The peer was destroyed. */
        close: () => void
        /** The broker connection dropped; existing channels stay open. */
        disconnected: (id: string) => void
    }

    /** Events emitted by a `DataConnection`. */
    interface ConnectionEvents {
        open: () => void
        /** PeerJS deserialises JSON payloads before emitting them here. */
        data: (data: unknown) => void
        close: () => void
        error: (error: PeerError) => void
    }

    /** One data channel to one remote peer. */
    class DataConnection {
        /** Broker id of the remote peer. */
        readonly peer: string
        readonly open: boolean
        readonly label: string
        on<K extends keyof ConnectionEvents>(event: K, handler: ConnectionEvents[K]): this
        send(data: unknown): void
        close(): void
    }

    /** A peer registered on the broker. */
    class Peer {
        constructor(options?: PeerOptions)
        constructor(id: string, options?: PeerOptions)
        /** Broker id; only valid after the `open` event fired. */
        readonly id: string
        readonly open: boolean
        readonly destroyed: boolean
        on<K extends keyof PeerEvents>(event: K, handler: PeerEvents[K]): this
        connect(id: string, options?: ConnectOptions): DataConnection
        destroy(): void
        disconnect(): void
    }
}

/** Global installed by `vendor/peerjs.min.js`. */
declare const Peer: typeof PeerJS.Peer
