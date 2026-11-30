'use client';
import { flushSync } from 'react-dom';
export type ViewTransitionKind = 'bokeh' | 'iris' | 'paper' | 'pop' | 'ember' | 'swoosh' | 'ion' | 'term' | 'scan' | 'plain' | 'breeze';
interface ViewTransitionLike {
    finished: Promise<void>;
}
type StartViewTransition = (callback: () => void) => ViewTransitionLike;
let running = false;
function prefersReducedMotion(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function')
        return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
export function runViewTransition(kind: ViewTransitionKind, update: () => void) {
    if (typeof document === 'undefined') {
        update();
        return;
    }
    const doc = document as unknown as {
        startViewTransition?: StartViewTransition;
    };
    const start = doc.startViewTransition;
    const lowPower = typeof document !== 'undefined' && document.documentElement.dataset.perf === 'low';
    if (!start || running || prefersReducedMotion() || lowPower) {
        update();
        return;
    }
    running = true;
    const root = document.documentElement;
    root.dataset.vt = kind;
    let applied = false;
    const apply = () => {
        if (applied)
            return;
        applied = true;
        update();
    };
    const done = () => {
        running = false;
        delete root.dataset.vt;
    };
    try {
        const transition = start.call(doc, () => {
            try {
                flushSync(apply);
            }
            catch {
                apply();
            }
        });
        transition.finished.then(done, done);
    }
    catch {
        apply();
        done();
    }
}
