/**
 * Manual signalling payloads.
 *
 * The backup transport trades one base64 blob per side, so these helpers encode,
 * decode and recognise that blob. They are also used by the lobby to tell an
 * invite from an answer, which is why generation and recognition live together:
 * both sides must agree on exactly one format.
 */

/** Encode a description as text the peer can paste into a chat window. */
export function encodeSignal(value: unknown): string {
    const json = JSON.stringify(value)
    const bytes = new TextEncoder().encode(json)
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary)
}

/** Decode the text produced by `encodeSignal`, tolerating wrapped chat text. */
export function decodeSignal<T>(text: string): T {
    // Chat apps wrap long codes with newlines, and some clients hand out the
    // URL safe alphabet. Both are folded back before decoding.
    const cleaned = text.trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
    const binary = atob(cleaned)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
    return JSON.parse(new TextDecoder().decode(bytes)) as T
}

/** A serialised offer or answer, including every gathered ICE candidate. */
export interface SignalPayload {
    readonly sdp: string
    /** Lets the receiver tell a fresh offer from a returning answer. */
    readonly kind: 'offer' | 'answer'
}

/** Current page URL, or empty when there is no browser location. */
function currentHref(): string {
    return typeof location === 'undefined' ? '' : location.href
}

/** Turn a payload into a link the peer can just open. */
export function buildInviteLink(payload: string, href: string = currentHref()): string {
    const url = new URL(href)
    url.hash = `net=${encodeURIComponent(payload)}`
    return url.toString()
}

/**
 * What the host actually copies.
 *
 * A link only makes sense when the page is served over http(s). Opened from
 * disk the URL starts with a local file path that means nothing on another
 * machine, so the raw code is shared instead.
 */
export function shareText(payload: string, href: string = currentHref()): string {
    if (!href || !/^https?:\/\//i.test(href)) return payload
    return buildInviteLink(payload, href)
}

/** Read an invite payload out of a share link, or empty when there is none. */
export function readInviteFromUrl(href: string = currentHref()): string {
    // Parsed by hand instead of `URLSearchParams`: that would turn a base64 plus
    // sign into a space and break the payload. The capture stops at anything
    // outside the payload alphabet, so a link pasted inside a chat message still
    // yields exactly the code and nothing else.
    const pattern = /(?:^|[#&?])net=([A-Za-z0-9+/=%._~-]+)/g
    let match: RegExpExecArray | null
    while ((match = pattern.exec(href)) !== null) {
        try {
            return decodeURIComponent(match[1])
        } catch {
            return match[1]
        }
    }
    return ''
}

/**
 * One rule for both sides: a shared link or a bare code resolves to the very
 * same payload. Generation and recognition can never disagree again.
 */
export function extractPayload(text: string): string {
    const raw = text.trim()
    if (!raw) return ''
    if (raw.includes('net=')) {
        const inner = readInviteFromUrl(raw)
        if (inner) return inner
    }
    return raw
}
