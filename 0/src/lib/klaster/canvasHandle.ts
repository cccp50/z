'use client';
import type { Viewport } from './types';
// Событие «камера двинулась»: пан/зум пишут transform напрямую в DOM,
// React об этом не знает. Подписчики (LOD-рендер штрихов, палитры) слушают
// сюда вместо опроса. Приём из tldraw: тяжёлые пересчёты едут на
// «осевший» зум, а не на каждый кадр движения камеры.
type ViewportListener = (zoom: number) => void;
const viewportListeners = new Set<ViewportListener>();
export const canvasHandle: {
    outer: HTMLDivElement | null;
    world: HTMLDivElement | null;
    zoom: number;
    view: Viewport;
} = {
    outer: null,
    world: null,
    zoom: 1,
    view: { x: 0, y: 0, zoom: 1 },
};
export function notifyViewportChanged(): void {
    const z = canvasHandle.view.zoom;
    if (canvasHandle.zoom !== z)
        canvasHandle.zoom = z;
    for (const fn of viewportListeners)
        fn(z);
}
export function subscribeViewport(cb: ViewportListener): () => void {
    viewportListeners.add(cb);
    return () => viewportListeners.delete(cb);
}
/** Пан камеры без React (edge scrolling при драге у края экрана). */
export function panViewBy(dx: number, dy: number): void {
    const v = canvasHandle.view;
    const nv = {
        x: v.x + dx,
        y: v.y + dy,
        zoom: v.zoom,
    };
    canvasHandle.view = nv;
    if (canvasHandle.world) {
        canvasHandle.world.style.transform = `translate(${nv.x}px, ${nv.y}px) scale(${nv.zoom})`;
    }
    notifyViewportChanged();
}
export function clientToWorld(clientX: number, clientY: number): {
    x: number;
    y: number;
} | null {
    const world = canvasHandle.world;
    if (!world)
        return null;
    const rect = world.getBoundingClientRect();
    return {
        x: (clientX - rect.left) / canvasHandle.zoom,
        y: (clientY - rect.top) / canvasHandle.zoom,
    };
}
// ── Анимация камеры (по мотивам системы анимаций tldraw) ──────────────
// Программные переходы (fitView, фокус на карточке) едут с easing, а не
// прыгают. Любое пользовательское движение (wheel/pointer) прерывает
// анимацию — как в tldraw, где жест камеры всегда побеждает.
let animRaf = 0;
export function cancelCameraAnimation(): void {
    if (animRaf) {
        cancelAnimationFrame(animRaf);
        animRaf = 0;
    }
}
export function isCameraAnimating(): boolean {
    return animRaf !== 0;
}
export function animateViewportTo(target: Viewport, apply: (v: Viewport) => void, durationMs = 320): void {
    cancelCameraAnimation();
    const from = { ...canvasHandle.view };
    const dx = target.x - from.x;
    const dy = target.y - from.y;
    const dz = target.zoom - from.zoom;
    // На микро-дистанциях анимация только добавляет latency.
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(dz) < 0.001) {
        apply(target);
        return;
    }
    const t0 = performance.now();
    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
    const step = (now: number) => {
        const t = Math.min(1, (now - t0) / durationMs);
        const k = easeOutCubic(t);
        apply({
            x: from.x + dx * k,
            y: from.y + dy * k,
            zoom: from.zoom + dz * k,
        });
        if (t < 1) {
            animRaf = requestAnimationFrame(step);
        }
        else {
            animRaf = 0;
        }
    };
    animRaf = requestAnimationFrame(step);
}
