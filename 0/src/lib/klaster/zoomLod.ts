'use client';
// Перенос приёмов tldraw (packages/tldraw/src/lib/shapes/draw/DrawShapeUtil.tsx):
//
// 1. getEfficientZoomLevel — во время движения камеры дорогие потребители
//    используют «осевший» зум: событие камеры дебаунсится (LOD_SETTLE_MS),
//    пересчёт геометрии происходит один раз после остановки, а не на кадр.
//
// 2. forceSolid — при зуме ниже порога штрихи рисуются упрощённо
//    (одна polyline-линия вместо полного freehand-контура). На далёком зуме
//    идеальная геометрия всё равно не видна глазу, а узлов пути в десятки
//    раз меньше. Гистерезис (SOLID_BELOW/FULL_ABOVE) исключает дребезг
//    на границе порога.
import { useEffect, useState } from 'react';
import { canvasHandle, subscribeViewport } from './canvasHandle';
const LOD_SETTLE_MS = 140;
const SOLID_BELOW = 0.5;
const FULL_ABOVE = 0.65;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
const zoomListeners = new Set<(z: number) => void>();
let subscribed = false;
function onViewport(z: number): void {
    if (settleTimer)
        clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
        settleTimer = null;
        for (const fn of zoomListeners)
            fn(z);
    }, LOD_SETTLE_MS);
}
function ensureSubscribed(): void {
    if (subscribed)
        return;
    subscribed = true;
    subscribeViewport(onViewport);
}
/** Зум, «осевший» после движения камеры (аналог editor.getEfficientZoomLevel). */
export function useEfficientZoom(): number {
    const [zoom, setZoom] = useState(() => canvasHandle.zoom || 1);
    useEffect(() => {
        ensureSubscribed();
        const onSettle = (z: number) => setZoom(z);
        zoomListeners.add(onSettle);
        return () => {
            zoomListeners.delete(onSettle);
        };
    }, []);
    return zoom;
}
/** LOD отрисовки штрихов: 'solid' — упрощённая линия, 'full' — полный контур. */
export type StrokeLod = 'solid' | 'full';
function flipLod(prev: StrokeLod, zoom: number): StrokeLod {
    if (prev === 'full' && zoom < SOLID_BELOW)
        return 'solid';
    if (prev === 'solid' && zoom > FULL_ABOVE)
        return 'full';
    return prev;
}
export function useStrokeLod(): StrokeLod {
    const [state, setState] = useState<{ lod: StrokeLod }>(() => {
        const z = canvasHandle.zoom || 1;
        return { lod: (z < SOLID_BELOW ? 'solid' : 'full') as StrokeLod };
    });
    useEffect(() => {
        ensureSubscribed();
        const onSettle = (z: number) => setState((prev) => ({ lod: flipLod(prev.lod, z) }));
        zoomListeners.add(onSettle);
        return () => {
            zoomListeners.delete(onSettle);
        };
    }, []);
    return state.lod;
}
