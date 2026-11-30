import type { Editor } from '@tiptap/react';
let active: Editor | null = null;
let version = 0;
const listeners = new Set<() => void>();
function bump(): void {
    version += 1;
    for (const fn of listeners)
        fn();
}
export function setActiveTextEditor(ed: Editor | null): void {
    active = ed;
    bump();
}
export function clearActiveTextEditor(ed: Editor | null): void {
    if (active === ed) {
        active = null;
        bump();
    }
}
export function bumpTextFormat(): void {
    bump();
}
export function getActiveTextEditor(): Editor | null {
    return active;
}
export function getTextFormatVersion(): number {
    return version;
}
export function subscribeTextFormat(fn: () => void): () => void {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
}
