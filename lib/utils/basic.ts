// @ts-nocheck
export function choose<T>(set: T[]): T {
    return set[Math.floor(Math.random() * set.length)]
}

export function angle(angle: number): number {
    return angle * (Math.PI / 180)
}

export function cut(n: number): number {
    return Math.abs(n) < 1e-1 ? 0 : n
}

export function fix(number: number, fractionDigits: number = 10): number {
    return Number(number.toFixed(fractionDigits))
}

export function capSets<T>(...sets: Set<T>[]): Set<T> {
    if (!sets.length) return new Set()

    sets.sort((a, b) => a.size - b.size)
    const base = sets[0]

    return new Set(Array.from(base).filter(x => sets.every(set => set.has(x))))
}

export async function loop(fn: (index: number) => any, time: number): Promise<void>
export async function loop(fn: (index: number) => any, time: number, delay: number): Promise<void>

export async function loop(fn: (index: number) => any, time: number, delay?: number): Promise<void> {
    if (typeof delay === 'number') for (let i = 0; i < time; i++) {
        await fn(i)
        await wait(delay)
    }
    else for (let i = 0; i < time; i++) await fn(i)
}

export async function wait(delay: number): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, delay))
}

export async function invoke(fn: Function, delay: number = 0): Promise<void> {
    await wait(delay)
    fn()
}

export function zero(number: number): boolean {
    return Math.abs(number) < 1e-6
}

export function rt(angle: number): boolean {
    return Math.abs(Math.tan(angle)) > 1e15
}

export function bound(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(value, min))
}

export function trim(str: string, chars: string): string {
    const escaped = chars.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern = new RegExp(`^[${escaped}]+|[${escaped}]+$`, 'g')
    return str.replace(pattern, '')
}