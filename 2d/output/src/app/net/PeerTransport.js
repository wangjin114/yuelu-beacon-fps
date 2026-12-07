import { DEFAULT_ROOM, MAX_PLAYERS } from './NetTypes.js';
/** How long the broker may take to answer before we give up. */
const BROKER_TIMEOUT = 9000;
/** Suffix used only when a second host already owns the default room. */
function roomCode() {
    const tail = Math.random().toString(36).slice(2, 6);
    return `${DEFAULT_ROOM}-${tail}`;
}
/**
 * Default connector: PeerJS over a signalling server.
 *
 * The host registers one room id and accepts up to `MAX_PLAYERS - 1` guests;
 * every guest dials the same id. Messages are addressed by remote peer id, so
 * the host can broadcast a roster or relay one player's shot to the others.
 */
export class PeerTransport {
    constructor() {
        this.mode = 'peer';
        this.needsAnswer = false;
        /** The host carries the whole room, a guest only ever talks to the host. */
        this.capacity = MAX_PLAYERS - 1;
        this.role = '';
        this.status = 'idle';
        this.onStatus = null;
        this.onMessage = null;
        this.onOpen = null;
        this.onClose = null;
        this.peer = null;
        this.connections = new Map();
    }
    get connected() {
        for (const connection of this.connections.values())
            if (connection.open)
                return true;
        return false;
    }
    setStatus(status, detail) {
        this.status = status;
        this.onStatus?.(status, detail);
    }
    describe(error) {
        return error instanceof Error ? error.message : String(error);
    }
    /** Register a peer on the broker; resolves once it has an id. */
    openPeer(id) {
        return new Promise((resolve, reject) => {
            if (typeof Peer !== 'function') {
                reject(new Error('PeerJS 未加载'));
                return;
            }
            let peer;
            try {
                peer = id ? new Peer(id) : new Peer();
            }
            catch (error) {
                reject(error);
                return;
            }
            const timer = setTimeout(() => {
                peer.destroy();
                reject(new Error('信令服务器超时'));
            }, BROKER_TIMEOUT);
            peer.on('open', () => {
                clearTimeout(timer);
                resolve(peer);
            });
            peer.on('error', error => {
                clearTimeout(timer);
                this.setStatus('failed', this.describe(error));
                reject(error);
            });
        });
    }
    /** Host: register a room id and start accepting guests. */
    async host() {
        this.role = 'host';
        this.setStatus('offering', '创建房间');
        let peer;
        try {
            // The default id is shared by everyone, so guests can just join.
            peer = await this.openPeer(DEFAULT_ROOM);
        }
        catch (error) {
            // Another host already owns it on this broker; take a suffix and
            // let the lobby show the code for that rare case.
            if (!String(error?.type).includes('unavailable-id'))
                throw error;
            peer = await this.openPeer(roomCode());
        }
        this.peer = peer;
        peer.on('connection', connection => this.attach(connection));
        peer.on('disconnected', () => this.setStatus('closed', '信令连接断开'));
        this.setStatus('waiting', '等待同伴加入');
        return peer.id;
    }
    /** Guest: open a peer and dial the room id, default when none is given. */
    async join(room) {
        const code = room.trim() || DEFAULT_ROOM;
        this.role = 'guest';
        this.setStatus('connecting', '连接房间');
        const peer = await this.openPeer();
        this.peer = peer;
        peer.on('disconnected', () => this.setStatus('closed', '信令连接断开'));
        this.attach(peer.connect(code, { reliable: true }));
        return '';
    }
    /** PeerJS finishes the handshake itself, so there is nothing to accept. */
    async accept(_answer) {
        // Intentionally empty: the connection event drives the host.
    }
    attach(connection) {
        const from = connection.peer;
        if (this.connections.size >= this.capacity) {
            // Reject politely instead of silently dropping the handshake.
            const reject = () => {
                connection.send({ t: 'full', max: MAX_PLAYERS });
                setTimeout(() => connection.close(), 60);
            };
            if (connection.open)
                reject();
            else
                connection.on('open', reject);
            return;
        }
        this.connections.set(from, connection);
        connection.on('open', () => {
            this.setStatus('open');
            this.onOpen?.(from);
        });
        connection.on('data', data => {
            try {
                this.onMessage?.(data, from);
            }
            catch (error) {
                // A malformed frame is dropped, but keep the failure visible:
                // a thrown world snapshot would otherwise freeze silently.
                console.warn('联机消息处理失败', error);
            }
        });
        connection.on('close', () => {
            this.connections.delete(from);
            this.onClose?.(from);
            if (this.connections.size)
                this.setStatus('open', `${this.connections.size} 名同伴在线`);
            else
                this.setStatus('closed', '通道关闭');
        });
        connection.on('error', error => this.setStatus('failed', this.describe(error)));
    }
    /** Broadcast, or address one side of the room. */
    send(message, options) {
        for (const [from, connection] of this.connections) {
            if (options?.to && from !== options.to)
                continue;
            if (options?.except && from === options.except)
                continue;
            if (connection.open)
                connection.send(message);
        }
    }
    /** Host: close one guest's channel after rejecting its handshake. */
    closePeer(id) {
        const connection = this.connections.get(id);
        if (!connection)
            return;
        this.connections.delete(id);
        connection.close();
    }
    close() {
        for (const connection of this.connections.values()) {
            if (connection.open)
                connection.send({ t: 'bye' });
            connection.close();
        }
        this.connections.clear();
        this.peer?.destroy();
        this.peer = null;
        this.role = '';
        this.setStatus('idle');
    }
}
