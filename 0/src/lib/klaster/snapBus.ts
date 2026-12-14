'use client';
// Направляющие магнитной привязки: глобальное состояние на время драга
// (одновременных драгов не бывает). Canvas подписывается и рисует линии.
export type SnapGuide = {
    /** 'x' — вертикальная линия (совпадение по X), 'y' — горизонтальная. */
    axis: 'x' | 'y';
    /** Координата линии (мировые единицы). */
    at: number;
    /** Диапазон прочерчивания (мировые единицы, по другой оси). */
    from: number;
    to: number;
};
let guides: SnapGuide[] = [];
const listeners = new Set<(g: SnapGuide[]) => void>();
export function setSnapGuides(next: SnapGuide[]): void {
    if (guides.length === next.length && guides.every((g, i) => g.axis === next[i].axis && g.at === next[i].at && g.from === next[i].from && g.to === next[i].to))
        return;
    guides = next;
    for (const fn of listeners)
        fn(guides);
}
export function clearSnapGuides(): void {
    setSnapGuides([]);
}
export function getSnapGuides(): SnapGuide[] {
    return guides;
}
export function subscribeSnapGuides(cb: (g: SnapGuide[]) => void): () => void {
    listeners.add(cb);
    return () => {
        listeners.delete(cb);
    };
}
