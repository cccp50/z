'use client';
// Магнитная привязка при перетаскивании — по мотивам модуля Snapping в tldraw:
// края и центры переносимого выделения ищут ближайшее совпадение с краями,
// центрами остальных карточек. Порог — в экранных пикселях (переводится в
// мировые единицы делением на зум), поэтому «липкость» одинакова на любом зуме.
// Чистая функция без DOM и store — удобно тестировать.
import type { Board } from './types';
import { measuredSizes } from './types';
import type { SnapGuide } from './snapBus';
export type { SnapGuide };
export type SnapInput = {
    board: Board;
    movingIds: Set<string>;
    /** bbox выделения в целевой позиции (после переноса), мировые единицы. */
    desired: {
        minX: number;
        minY: number;
        maxX: number;
        maxY: number;
    };
    /** Порог в мировых единицах (экранный порог / зум). */
    threshold: number;
};
export type SnapResult = {
    dx: number;
    dy: number;
    guides: SnapGuide[];
};
const heightOf = (c: Board['cards'][number]): number => measuredSizes.get(c.id)?.h ?? c.h;
export function computeSnap({ board, movingIds, desired, threshold }: SnapInput): SnapResult {
    const xs: number[] = [];
    const ys: number[] = [];
    let bestX: {
        d: number;
        at: number;
    } | null = null;
    let bestY: {
        d: number;
        at: number;
    } | null = null;
    for (const c of board.cards) {
        if (movingIds.has(c.id))
            continue;
        xs.push(c.x, c.x + c.w / 2, c.x + c.w);
        ys.push(c.y, c.y + heightOf(c) / 2, c.y + heightOf(c));
    }
    if (xs.length) {
        const mvX = [desired.minX, (desired.minX + desired.maxX) / 2, desired.maxX];
        const mvY = [desired.minY, (desired.minY + desired.maxY) / 2, desired.maxY];
        for (const m of mvX) {
            for (const x of xs) {
                const d = x - m;
                if (Math.abs(d) <= threshold && (!bestX || Math.abs(d) < Math.abs(bestX.d)))
                    bestX = {
                        d,
                        at: x,
                    };
            }
        }
        for (const m of mvY) {
            for (const y of ys) {
                const d = y - m;
                if (Math.abs(d) <= threshold && (!bestY || Math.abs(d) < Math.abs(bestY.d)))
                    bestY = {
                        d,
                        at: y,
                    };
            }
        }
    }
    const guides: SnapGuide[] = [];
    if (bestX)
        guides.push({
            axis: 'x',
            at: bestX.at,
            from: desired.minY,
            to: desired.maxY,
        });
    if (bestY)
        guides.push({
            axis: 'y',
            at: bestY.at,
            from: desired.minX,
            to: desired.maxX,
        });
    return {
        dx: bestX ? bestX.d : 0,
        dy: bestY ? bestY.d : 0,
        guides,
    };
}
