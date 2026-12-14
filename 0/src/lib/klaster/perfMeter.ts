'use client';
// Мини-инструментарий производительности — по мотивам PerformanceManager
// в tldraw: рамка считает fps и p95 времени кадра за последние 2 секунды.
// Включается флагом localStorage['zame-perf']='1'; без флага — ноль накладных
// расходов (ни подписок, ни rAF-цикла).
const KEY = 'zame-perf';
export function perfMeterEnabled(): boolean {
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1';
    }
    catch {
        return false;
    }
}
export function setPerfMeter(on: boolean): void {
    try {
        if (on)
            localStorage.setItem(KEY, '1');
        else
            localStorage.removeItem(KEY);
    }
    catch {
    }
    if (on)
        startPerfMeter();
    else
        stopPerfMeter();
}
let raf = 0;
let el: HTMLDivElement | null = null;
let frames: number[] = [];
let lastT = 0;
let uiTimer: ReturnType<typeof setInterval> | null = null;
function stopPerfMeter(): void {
    if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
    }
    if (uiTimer) {
        clearInterval(uiTimer);
        uiTimer = null;
    }
    el?.remove();
    el = null;
    frames = [];
    lastT = 0;
}
function p95(xs: number[]): number {
    if (!xs.length)
        return 0;
    const s = xs.slice().sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
}
function loop(t: number): void {
    if (lastT) {
        const dt = t - lastT;
        if (dt < 1000)
            frames.push(dt);
        const cutoff = t - 2000;
        while (frames.length && frames[0] < cutoff)
            frames.shift();
    }
    lastT = t;
    raf = requestAnimationFrame(loop);
}
export function startPerfMeter(): void {
    if (raf || typeof document === 'undefined' || el)
        return;
    el = document.createElement('div');
    el.id = 'zame-perf-meter';
    el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483646;' +
        'font:11px/1.4 ui-monospace,monospace;color:#0f0;background:rgba(0,0,0,.75);' +
        'padding:4px 8px;border-radius:6px;pointer-events:none;white-space:pre;';
    el.textContent = 'perf: …';
    document.body.appendChild(el);
    raf = requestAnimationFrame(loop);
    uiTimer = setInterval(() => {
        if (!el)
            return;
        const n = frames.length;
        const total = frames.reduce((a, b) => a + b, 0);
        const fps = total > 0 ? Math.round((n / total) * 1000) : 0;
        el.textContent = `fps ${fps}  p95 ${p95(frames).toFixed(1)}ms  frames ${n}`;
    }, 500);
}
