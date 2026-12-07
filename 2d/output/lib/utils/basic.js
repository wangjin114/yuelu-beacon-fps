// @ts-nocheck
export function choose(set) {
    return set[Math.floor(Math.random() * set.length)];
}
export function angle(angle) {
    return angle * (Math.PI / 180);
}
export function cut(n) {
    return Math.abs(n) < 1e-1 ? 0 : n;
}
export function fix(number, fractionDigits = 10) {
    return Number(number.toFixed(fractionDigits));
}
export function capSets(...sets) {
    if (!sets.length)
        return new Set();
    sets.sort((a, b) => a.size - b.size);
    const base = sets[0];
    return new Set(Array.from(base).filter(x => sets.every(set => set.has(x))));
}
export async function loop(fn, time, delay) {
    if (typeof delay === 'number')
        for (let i = 0; i < time; i++) {
            await fn(i);
            await wait(delay);
        }
    else
        for (let i = 0; i < time; i++)
            await fn(i);
}
export async function wait(delay) {
    await new Promise(resolve => setTimeout(resolve, delay));
}
export async function invoke(fn, delay = 0) {
    await wait(delay);
    fn();
}
export function zero(number) {
    return Math.abs(number) < 1e-6;
}
export function rt(angle) {
    return Math.abs(Math.tan(angle)) > 1e15;
}
export function bound(value, min, max) {
    return Math.min(max, Math.max(value, min));
}
export function trim(str, chars) {
    const escaped = chars.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`^[${escaped}]+|[${escaped}]+$`, 'g');
    return str.replace(pattern, '');
}
