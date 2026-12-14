let version = 0;
const listeners = new Set<() => void>();
export function bumpDrawRibbon(): void {
    version += 1;
    for (const fn of listeners)
        fn();
}
export function getDrawRibbonVersion(): number {
    return version;
}
export function subscribeDrawRibbon(fn: () => void): () => void {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
}
// Сброс чернового рисования (undo/redo доски меняют состояние, под которое
// нарисованы черновые штрихи). Отдельный канал, чтобы store не зависел от Canvas.
const draftResetListeners = new Set<() => void>();
export function onDrawingDraftReset(fn: () => void): () => void {
    draftResetListeners.add(fn);
    return () => {
        draftResetListeners.delete(fn);
    };
}
export function notifyDrawingDraftReset(): void {
    for (const fn of draftResetListeners)
        fn();
}
