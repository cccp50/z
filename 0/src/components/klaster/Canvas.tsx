'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '@/lib/klaster/store';
import type { DrawTool } from '@/lib/klaster/store';
import { measuredSizes } from '@/lib/klaster/types';
import type { DrawStroke, Viewport } from '@/lib/klaster/types';
import { renderStroke } from '@/lib/klaster/stroke';
import { normalizeDrawStrokes } from '@/lib/klaster/boardOps';
import { animateViewportTo, cancelCameraAnimation, canvasHandle, clientToWorld, notifyViewportChanged } from '@/lib/klaster/canvasHandle';
import { getSnapGuides, subscribeSnapGuides } from '@/lib/klaster/snapBus';
import type { SnapGuide } from '@/lib/klaster/snapBus';
import { queryCardsInRect } from '@/lib/klaster/spatialIndex';
import { addCardFromText, addCardsFromUriList, addDocumentFromFile, addImageFromFile, CARDS_CLIP_MARKER, isImageFile, isTextFile, } from '@/lib/klaster/clipboardImport';
import { toast } from '@/hooks/use-toast';
import { uid } from '@/lib/klaster/id';
import { CardView } from './CardView';
import { Connections } from './Connections';
import { bumpDrawRibbon, onDrawingDraftReset } from '@/lib/klaster/drawBus';
function clamp(v: number, min: number, max: number) {
    return Math.min(max, Math.max(min, v));
}
let vpPersistTimer: ReturnType<typeof setTimeout> | null = null;
export const drawingDraft = { count: 0, canUndo: false, canRedo: false };
const draftUndoFns: (() => void)[] = [];
const draftRedoStrokes: DrawStroke[] = [];
let draftAddFn: ((stroke: DrawStroke) => void) | null = null;
function syncDraftFlags() {
    drawingDraft.canUndo = draftUndoFns.length > 0;
    drawingDraft.canRedo = draftRedoStrokes.length > 0;
    bumpDrawRibbon();
}
export function undoDrawingDraft() {
    const popped = draftUndoFns.pop()?.();
    if (popped)
        draftRedoStrokes.push(popped);
    syncDraftFlags();
}
export function redoDrawingDraft() {
    const stroke = draftRedoStrokes.pop();
    if (!stroke)
        return;
    draftAddFn?.(stroke);
    syncDraftFlags();
}
export function confirmDiscardDrawing(): Promise<boolean> {
    return new Promise((resolve) => {
        let done = false;
        const finish = (ok: boolean) => {
            if (done)
                return;
            done = true;
            window.removeEventListener('keydown', onKey, true);
            overlay.remove();
            resolve(ok);
        };
        const onKey = (e: KeyboardEvent) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
                e.preventDefault();
                finish(true);
            }
            else if (e.key === 'Escape') {
                finish(false);
            }
        };
        const overlay = document.createElement('div');
        Object.assign(overlay.style, {
            position: 'fixed',
            inset: '0',
            zIndex: '9999',
            background: 'rgba(0,0,0,0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
        } as Partial<CSSStyleDeclaration>);
        overlay.addEventListener('pointerdown', (e) => {
            if (e.target === overlay)
                finish(false);
        });
        const box = document.createElement('div');
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-modal', 'true');
        box.setAttribute('aria-labelledby', 'zame-discard-title');
        Object.assign(box.style, {
            maxWidth: '360px',
            margin: '0 16px',
            padding: '16px 18px',
            background: 'var(--card-bg)',
            color: 'var(--text-main)',
            border: '1px solid var(--card-border)',
            borderRadius: '12px',
            boxShadow: '0 18px 48px rgba(0,0,0,0.4)',
        } as Partial<CSSStyleDeclaration>);
        const title = document.createElement('div');
        title.textContent = 'Удалить рисунок?';
        title.id = 'zame-discard-title';
        Object.assign(title.style, { fontSize: '14.5px', fontWeight: '600' } as Partial<CSSStyleDeclaration>);
        const hint = document.createElement('div');
        hint.textContent = 'Нарисованные штрихи будут потеряны.';
        Object.assign(hint.style, { marginTop: '6px', fontSize: '12px', color: 'var(--text-secondary)' } as Partial<CSSStyleDeclaration>);
        const row = document.createElement('div');
        Object.assign(row.style, { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '14px' } as Partial<CSSStyleDeclaration>);
        const no = document.createElement('button');
        no.textContent = 'Неа';
        Object.assign(no.style, {
            padding: '5px 14px', fontSize: '12.5px', borderRadius: '8px', cursor: 'pointer',
            background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--card-border)',
        } as Partial<CSSStyleDeclaration>);
        no.addEventListener('click', () => finish(false));
        const yes = document.createElement('button');
        yes.textContent = 'Так точно';
        Object.assign(yes.style, {
            padding: '5px 14px', fontSize: '12.5px', fontWeight: '600', borderRadius: '8px', cursor: 'pointer',
            background: 'var(--accent)', color: '#fff', border: '1px solid transparent',
        } as Partial<CSSStyleDeclaration>);
        yes.addEventListener('click', () => finish(true));
        row.append(no, yes);
        box.append(title, hint, row);
        overlay.append(box);
        document.body.append(overlay);
        window.addEventListener('keydown', onKey, true);
        setTimeout(() => yes.focus(), 0);
        // Простая ловушка фокуса внутри диалога (Tab ходит по двум кнопкам).
        overlay.addEventListener('keydown', (e) => {
            if (e.key !== 'Tab')
                return;
            const focusables = [no, yes];
            const idx = focusables.indexOf(document.activeElement as HTMLButtonElement);
            const next = e.shiftKey
                ? (idx <= 0 ? focusables.length - 1 : idx - 1)
                : (idx === focusables.length - 1 || idx < 0 ? 0 : idx + 1);
            e.preventDefault();
            focusables[next].focus();
        });
    });
}
function scheduleVpPersist(boardId: string) {
    if (vpPersistTimer)
        clearTimeout(vpPersistTimer);
    vpPersistTimer = setTimeout(() => {
        useAppStore.getState().setViewport(boardId, { ...canvasHandle.view });
    }, 900);
}
function applyVp(v: Viewport) {
    canvasHandle.view = v;
    canvasHandle.zoom = v.zoom;
    if (canvasHandle.world) {
        canvasHandle.world.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`;
    }
    notifyViewportChanged();
}
function commitDrawingSession(boardId: string, strokes: DrawStroke[]) {
    // bbox/паддинг/relative/baked — общий хелпер с commitEditDraw (store).
    const norm = normalizeDrawStrokes(strokes.filter((stroke) => stroke.points.length >= 2));
    if (!norm)
        return;
    const first = norm.strokes[0];
    useAppStore.getState().addDrawObject(boardId, norm.x, norm.y, norm.w, norm.h, {
        kind: 'draw',
        width: first.width,
        style: first.style,
        color: first.color,
        points: first.points,
        strokes: norm.strokes,
    });
}
function paintStrokeGroup(group: SVGGElement, rendered: ReturnType<typeof renderStroke>, color: string, strokeId?: string) {
    group.replaceChildren();
    if (strokeId)
        group.setAttribute('data-stroke-id', strokeId);
    if (!rendered.path)
        return;
    for (const layer of [rendered, ...(rendered.layers ?? [])]) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', layer.path);
        path.setAttribute('opacity', String(layer.opacity));
        path.setAttribute('stroke-linejoin', 'round');
        if (layer.kind === 'filled') {
            path.setAttribute('fill', color);
        }
        else {
            path.setAttribute('fill', 'none');
            path.setAttribute('stroke', color);
            if (layer.width)
                path.setAttribute('stroke-width', String(layer.width));
            path.setAttribute('stroke-linecap', layer.cap ?? 'round');
            if (layer.dashArray)
                path.setAttribute('stroke-dasharray', layer.dashArray);
        }
        group.append(path);
    }
}
export function zoomTo(boardId: string, z: number) {
    const v0 = canvasHandle.view;
    const v: Viewport = {
        x: v0.x * (z / v0.zoom),
        y: v0.y * (z / v0.zoom),
        zoom: z,
    };
    // Плавный переезд вместо прыжка (tldraw animateCamera); вьюпорт
    // персистим сразу к цели — анимация только визуальная.
    animateViewportTo(v, applyVp);
    useAppStore.getState().setViewport(boardId, { ...v });
}
export function fitView(boardId: string) {
    const board = useAppStore.getState().boards[boardId];
    const outer = canvasHandle.outer;
    if (!board || !outer)
        return;
    const childIds = new Set<string>();
    for (const c of board.cards) {
        if (c.data.kind === 'column')
            for (const cid of c.data.cardIds)
                childIds.add(cid);
    }
    const cards = board.cards.filter((c) => !childIds.has(c.id));
    if (!cards.length) {
        zoomTo(boardId, 1);
        return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const c of cards) {
        const m = measuredSizes.get(c.id);
        minX = Math.min(minX, c.x);
        minY = Math.min(minY, c.y);
        maxX = Math.max(maxX, c.x + c.w);
        maxY = Math.max(maxY, c.y + (m?.h ?? c.h));
    }
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const rect = outer.getBoundingClientRect();
    const zoom = clamp(Math.min((rect.width - 140) / bw, (rect.height - 180) / bh, 1.1), 0.05, 1.1);
    const v: Viewport = {
        x: -(minX + bw / 2) * zoom,
        y: -(minY + bh / 2) * zoom,
        zoom,
    };
    animateViewportTo(v, applyVp);
    useAppStore.getState().setViewport(boardId, { ...v });
}
interface Marquee {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
// Перенос tldraw (DrawShapeOptions.maxPointsPerShape): очень длинная линия
// режется на отдельные штрихи ещё во время рисования — рендер и hit-тест
// остаются O(размера одного штриха), а не всей линии.
const MAX_STROKE_POINTS = 600;
// Расстояние от точки до отрезка (в мировых координатах) — для хит-теста
// штрихов без обращения к DOM (getScreenCTM/isPointInStroke — дорогие
// layout-вызовы; tldraw тестирует попадания геометрией по своим данным).
function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    if (!len2)
        return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * dx + (py - y1) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
function minDistToStroke(px: number, py: number, points: number[]): number {
    const count = points.length / 2;
    if (count === 1)
        return Math.hypot(px - points[0], py - points[1]);
    let min = Infinity;
    for (let i = 0; i + 1 < count; i++) {
        const d = distToSegment(px, py, points[i * 2], points[i * 2 + 1], points[(i + 1) * 2], points[(i + 1) * 2 + 1]);
        if (d < min)
            min = d;
        if (min === 0)
            break;
    }
    return min;
}
/** Направляющие магнитной привязки: линии в экранных координатах
    (как оверлеи в tldraw — не масштабируются зумом). */
function SnapGuidesOverlay() {
    const [guides, setGuides] = useState<SnapGuide[]>(getSnapGuides());
    useEffect(() => subscribeSnapGuides(setGuides), []);
    if (!guides.length)
        return null;
    const outer = canvasHandle.outer;
    const rect = outer?.getBoundingClientRect();
    if (!rect)
        return null;
    const v = canvasHandle.view;
    const z = v.zoom || 1;
    const toScreenX = (wx: number) => rect.left + rect.width / 2 + v.x + wx * z;
    const toScreenY = (wy: number) => rect.top + rect.height / 2 + v.y + wy * z;
    return (<svg className="pointer-events-none fixed inset-0 z-40">
      {guides.map((g, i) => g.axis === 'x' ? (<line key={'gx' + i} x1={toScreenX(g.at)} y1={toScreenY(g.from)} x2={toScreenX(g.at)} y2={toScreenY(g.to)} stroke="var(--accent)" strokeWidth={1} strokeDasharray="4 3" opacity={0.9}/>) : (<line key={'gy' + i} x1={toScreenX(g.from)} y1={toScreenY(g.at)} x2={toScreenX(g.to)} y2={toScreenY(g.at)} stroke="var(--accent)" strokeWidth={1} strokeDasharray="4 3" opacity={0.9}/>))}
    </svg>);
}
export function Canvas({ boardId }: {
    boardId: string;
}) {
    const outerRef = useRef<HTMLDivElement>(null);
    const worldRef = useRef<HTMLDivElement>(null);
    const topLevelKey = useAppStore((s) => {
        const b = s.boards[boardId];
        if (!b)
            return '';
        const inColumn = new Set<string>();
        for (const c of b.cards) {
            if (c.data.kind === 'column')
                for (const cid of c.data.cardIds)
                    inColumn.add(cid);
        }
        let key = '';
        for (const c of b.cards) {
            if (!inColumn.has(c.id))
                key += c.id + ',';
        }
        return key;
    });
    const vp = useAppStore((s) => s.viewports[boardId]);
    const drawMode = useAppStore((s) => s.drawMode);
    const drawCancelled = useAppStore((s) => s.drawCancelled);
    const drawTool = useAppStore((s) => s.drawTool);
    const [marquee, setMarquee] = useState<Marquee | null>(null);
    const [spaceHeld, setSpaceHeld] = useState(false);
    const [, setPanning] = useState(false);
    const draftStrokesRef = useRef<DrawStroke[]>([]);
    const draftLayerRef = useRef<SVGGElement>(null);
    const livePathRef = useRef<SVGGElement>(null);
    const wasDrawMode = useRef(drawMode);
    const drawSessionBoardId = useRef(boardId);
    const touchPtrs = useRef<Map<number, {
        x: number;
        y: number;
    }>>(new Map());
    const gestureCancel = useRef<(() => void) | null>(null);
    const pinchRef = useRef<{
        dist: number;
        zoom: number;
        wx: number;
        wy: number;
    } | null>(null);
    const lastCanvasDown = useRef<{
        t: number;
        x: number;
        y: number;
    } | null>(null);
    const editingDrawCardId = useRef<string | null>(null);
    const [, setDrawSelIds] = useState<string[]>([]);
    const drawSelRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        if (!wasDrawMode.current && drawMode) {
            drawSessionBoardId.current = boardId;
            const st = useAppStore.getState();
            const editId = st.drawEditCardId;
            const card = editId ? st.boards[boardId]?.cards.find((c) => c.id === editId && c.type === 'draw') : null;
            const d = card?.data;
            if (card && d && d.kind === 'draw') {
                const existing = d.strokes?.length
                    ? d.strokes
                    : [{ id: uid(), width: d.width, style: d.style ?? 'ink', color: d.color, points: d.points ?? [] }];
                const offsetX = card.x;
                const offsetY = card.y;
                const abs: DrawStroke[] = existing.map((s) => ({
                    id: s.id ?? uid(),
                    width: s.width,
                    style: s.style,
                    color: s.color,
                    points: s.points.map((v, i) => v + (i % 2 === 0 ? offsetX : offsetY)),
                    pressures: s.pressures,
                }));
                editingDrawCardId.current = card.id;
                draftStrokesRef.current = abs;
                drawingDraft.count = abs.length;
                draftRedoStrokes.length = 0;
                draftUndoFns.length = 0;
                draftLayerRef.current?.replaceChildren();
                for (const stroke of abs) {
                    const rendered = renderStroke(stroke.points, stroke.width, stroke.style, stroke.pressures, true);
                    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
                    group.setAttribute('data-stroke-id', stroke.id);
                    group.style.pointerEvents = 'auto';
                    paintStrokeGroup(group, rendered, stroke.color ?? 'var(--text-main)', stroke.id);
                    draftLayerRef.current?.append(group);
                }
                syncDraftFlags();
            }
            else {
                editingDrawCardId.current = null;
            }
        }
        if (wasDrawMode.current && !drawMode) {
            gestureCancel.current?.();
            if (!drawCancelled) {
                const strokes = draftStrokesRef.current;
                if (editingDrawCardId.current) {
                    useAppStore.getState().commitEditDraw(editingDrawCardId.current, strokes);
                }
                else {
                    commitDrawingSession(drawSessionBoardId.current, strokes);
                }
            }
            editingDrawCardId.current = null;
            drawSelRef.current = new Set();
            setDrawSelIds([]);
            draftStrokesRef.current = [];
            draftUndoFns.length = 0;
            draftRedoStrokes.length = 0;
            drawingDraft.count = 0;
            drawingDraft.canUndo = false;
            drawingDraft.canRedo = false;
            draftLayerRef.current?.replaceChildren();
        }
        wasDrawMode.current = drawMode;
    }, [boardId, drawCancelled, drawMode]);
    useEffect(() => () => {
        if (!wasDrawMode.current)
            return;
        gestureCancel.current?.();
        if (!useAppStore.getState().drawCancelled) {
            const strokes = draftStrokesRef.current;
            if (editingDrawCardId.current) {
                useAppStore.getState().commitEditDraw(editingDrawCardId.current, strokes);
            }
            else {
                commitDrawingSession(drawSessionBoardId.current, strokes);
            }
        }
    }, []);
    useLayoutEffect(() => {
        const outerEl = outerRef.current;
        const worldEl = worldRef.current;
        canvasHandle.outer = outerEl;
        canvasHandle.world = worldEl;
        applyVp(useAppStore.getState().viewports[boardId] ?? { x: 0, y: 0, zoom: 1 });
        return () => {
            if (vpPersistTimer) {
                clearTimeout(vpPersistTimer);
                vpPersistTimer = null;
            }
            useAppStore.getState().setViewport(boardId, { ...canvasHandle.view });
            if (canvasHandle.outer === outerEl)
                canvasHandle.outer = null;
            if (canvasHandle.world === worldEl)
                canvasHandle.world = null;
        };
    }, [boardId]);
    // Undo/redo доски сбрасывают черновик рисования: штрихи были нарисованы
    // поверх прежнего состояния, и после отката они потеряли смысл.
    useEffect(() => onDrawingDraftReset(() => {
        draftUndoFns.length = 0;
        draftRedoStrokes.length = 0;
        draftStrokesRef.current = [];
        drawingDraft.count = 0;
        draftLayerRef.current?.replaceChildren();
        syncDraftFlags();
    }), []);
    useEffect(() => {
        if (vp && (vp.x !== canvasHandle.view.x || vp.y !== canvasHandle.view.y || vp.zoom !== canvasHandle.view.zoom)) {
            applyVp(vp);
        }
    }, [boardId, vp]);
    // ── Вставка внешнего содержимого (Ctrl+V) ─────────────────────────────
    // Приоритет: маркер внутренних карточек → картинка → uri-list → текст
    // (ссылка/стикер/документ) → фолбэк на внутренний буфер карточек.
    useEffect(() => {
        const onPaste = (e: ClipboardEvent) => {
            const st = useAppStore.getState();
            if (st.view !== 'board' || st.editingId || st.searchOpen || st.contextMenu)
                return;
            const target = e.target as HTMLElement | null;
            if (target instanceof HTMLElement &&
                (target.matches('input, textarea, select, [contenteditable="true"]') || target.isContentEditable))
                return;
            const dt = e.clipboardData;
            if (!dt)
                return;
            const outer = canvasHandle.outer;
            const r = outer?.getBoundingClientRect();
            if (!r)
                return;
            const w = clientToWorld(r.left + r.width / 2, r.top + r.height / 2);
            if (!w)
                return;
            const text = dt.getData('text/plain') || '';
            if (text === CARDS_CLIP_MARKER) {
                if (st.clipboard?.length) {
                    e.preventDefault();
                    st.pasteClipboard(w.x - 100, w.y - 60);
                }
                return;
            }
            for (const item of Array.from(dt.items)) {
                if (item.kind === 'file' && item.type.startsWith('image/')) {
                    const f = item.getAsFile();
                    if (f) {
                        e.preventDefault();
                        void addImageFromFile(f, w.x, w.y).catch(() => {
                            toast({ title: 'Не удалось вставить изображение' });
                        });
                        return;
                    }
                }
            }
            const uri = dt.getData('text/uri-list');
            if (uri.split(/\r?\n/).some((s) => s.trim() && !s.startsWith('#'))) {
                e.preventDefault();
                addCardsFromUriList(uri, w.x, w.y);
                return;
            }
            if (text.trim()) {
                e.preventDefault();
                addCardFromText(text, w.x, w.y);
                return;
            }
            if (st.clipboard?.length) {
                e.preventDefault();
                st.pasteClipboard(w.x - 100, w.y - 60);
            }
        };
        window.addEventListener('paste', onPaste);
        return () => window.removeEventListener('paste', onPaste);
    }, [boardId]);
    // ── Delete/Backspace удаляет выделенные штрихи в режиме рисования ─────
    // (выделение — инструмент «выбрать»); согласовано с ластиком: правки
    // черновика, как при стирании, без поштучного undo.
    useEffect(() => {
        if (!drawMode)
            return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Delete' && e.key !== 'Backspace')
                return;
            if (e.ctrlKey || e.metaKey || e.altKey)
                return;
            const target = e.target as HTMLElement | null;
            if (target instanceof HTMLElement &&
                (target.matches('input, textarea, select, [contenteditable="true"]') || target.isContentEditable))
                return;
            const ids = drawSelRef.current;
            if (!ids.size)
                return;
            e.preventDefault();
            const arr = draftStrokesRef.current;
            const removed = arr.filter((s) => ids.has(s.id));
            if (!removed.length)
                return;
            draftStrokesRef.current = arr.filter((s) => !ids.has(s.id));
            drawingDraft.count = draftStrokesRef.current.length;
            const layer = draftLayerRef.current;
            for (const s of removed) {
                const g = layer?.querySelector(`g[data-stroke-id="${CSS.escape(s.id)}"]`);
                g?.remove();
            }
            draftRedoStrokes.length = 0;
            drawSelRef.current = new Set();
            setDrawSelIds([]);
            syncDraftFlags();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [drawMode]);
    // ── Drop файлов/текста на холст ───────────────────────────────────────
    const onExternalDrop = (e: React.DragEvent) => {
        const st = useAppStore.getState();
        if (st.view !== 'board')
            return;
        const w = clientToWorld(e.clientX, e.clientY);
        if (!w)
            return;
        const dt = e.dataTransfer;
        const files = Array.from(dt.files ?? []);
        if (files.length) {
            e.preventDefault();
            e.stopPropagation();
            let skipped = 0;
            files.forEach((f, i) => {
                const fx = w.x + (i % 4) * 48;
                const fy = w.y + Math.floor(i / 4) * 48;
                if (isImageFile(f)) {
                    void addImageFromFile(f, fx, fy).catch(() => {
                        toast({ title: 'Не удалось вставить изображение', description: f.name });
                    });
                }
                else if (isTextFile(f)) {
                    void addDocumentFromFile(f, fx, fy).catch(() => {
                        toast({ title: 'Не удалось вставить файл', description: f.name });
                    });
                }
                else {
                    skipped++;
                }
            });
            if (skipped === files.length) {
                toast({ title: 'Формат не поддерживается', description: 'Перетащите изображение или .txt/.md файл.' });
            }
            return;
        }
        const uri = dt.getData('text/uri-list');
        if (uri.split(/\r?\n/).some((s) => s.trim() && !s.startsWith('#'))) {
            e.preventDefault();
            e.stopPropagation();
            addCardsFromUriList(uri, w.x, w.y);
            return;
        }
        const text = dt.getData('text/plain');
        if (text.trim()) {
            e.preventDefault();
            e.stopPropagation();
            addCardFromText(text, w.x, w.y);
        }
    };
    const onExternalDragOver = (e: React.DragEvent) => {
        if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/plain') || e.dataTransfer.types.includes('text/uri-list')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
        }
    };
    useEffect(() => {
        const el = outerRef.current;
        if (!el)
            return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            // Жест камеры всегда побеждает программную анимацию (как в tldraw).
            cancelCameraAnimation();
            const rect = el.getBoundingClientRect();
            const v = canvasHandle.view;
            if (e.ctrlKey || e.metaKey) {
                const factor = Math.exp(-e.deltaY * 0.0022);
                const nz = clamp(v.zoom * factor, 0.05, 4);
                const sx = e.clientX - rect.left - rect.width / 2;
                const sy = e.clientY - rect.top - rect.height / 2;
                const nx = sx - ((sx - v.x) / v.zoom) * nz;
                const ny = sy - ((sy - v.y) / v.zoom) * nz;
                applyVp({ x: nx, y: ny, zoom: nz });
            }
            else {
                const dx = e.shiftKey ? e.deltaY : e.deltaX;
                const dy = e.shiftKey ? 0 : e.deltaY;
                applyVp({ x: v.x - dx, y: v.y - dy, zoom: v.zoom });
            }
            scheduleVpPersist(boardId);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [boardId]);
    useEffect(() => {
        const onDocWheel = (e: WheelEvent) => {
            const t = e.target;
            if (!(t instanceof Element))
                return;
            let node: HTMLElement | null = t.parentElement;
            while (node && node !== document.body) {
                const oy = getComputedStyle(node).overflowY;
                if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight) {
                    e.stopPropagation();
                    return;
                }
                node = node.parentElement;
            }
        };
        document.addEventListener('wheel', onDocWheel, true);
        return () => document.removeEventListener('wheel', onDocWheel, true);
    }, []);
    useEffect(() => {
        const isEditable = (t: EventTarget | null) => t instanceof HTMLElement && t.matches('input, textarea, select, [contenteditable="true"]');
        const down = (e: KeyboardEvent) => {
            if (e.code === 'Space' && !isEditable(e.target)) {
                e.preventDefault();
                setSpaceHeld(true);
            }
        };
        const up = (e: KeyboardEvent) => {
            if (e.code === 'Space')
                setSpaceHeld(false);
        };
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        return () => {
            window.removeEventListener('keydown', down);
            window.removeEventListener('keyup', up);
        };
    }, []);
    useEffect(() => {
        const PAN_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);
        const PAN_SPEED = 620;
        const held = new Set<string>();
        let raf = 0;
        let prevT = 0;
        let panMovePushed = false;
        const keyOf = (e: KeyboardEvent): string => {
            if (e.code && PAN_KEYS.has(e.code))
                return e.code;
            switch (e.key.toLowerCase()) {
                case 'w':
                case 'ц': return 'KeyW';
                case 'a':
                case 'ф': return 'KeyA';
                case 's':
                case 'ы': return 'KeyS';
                case 'd':
                case 'в': return 'KeyD';
                default: return '';
            }
        };
        const isBlocked = (e: KeyboardEvent) => {
            const st = useAppStore.getState();
            if (st.view !== 'board')
                return true;
            if (st.searchOpen || st.shortcutsOpen || st.exportOpen || st.contextMenu)
                return true;
            if (e.ctrlKey || e.metaKey || e.altKey)
                return true;
            const t = e.target;
            return (t instanceof HTMLElement &&
                (t.matches('input, textarea, select, [contenteditable="true"]') || t.isContentEditable));
        };
        const tick = (t: number) => {
            const dt = prevT ? Math.min(64, t - prevT) : 16;
            prevT = t;
            let dx = 0;
            let dy = 0;
            if (held.has('KeyA'))
                dx += 1;
            if (held.has('KeyD'))
                dx -= 1;
            if (held.has('KeyW'))
                dy += 1;
            if (held.has('KeyS'))
                dy -= 1;
            if (dx || dy) {
                const k = (PAN_SPEED * dt) / 1000;
                const v = canvasHandle.view;
                const st = useAppStore.getState();
                if (st.dragging && st.selection.length) {
                    if (!panMovePushed) {
                        useAppStore.getState().pushHistory();
                        panMovePushed = true;
                    }
                    const wx = ((dx * -1) * k) / v.zoom;
                    const wy = ((dy * -1) * k) / v.zoom;
                    st.moveCards(st.selection, wx, wy);
                }
                else {
                    applyVp({ x: v.x + dx * k, y: v.y + dy * k, zoom: v.zoom });
                    scheduleVpPersist(boardId);
                }
            }
            if (held.size) {
                raf = requestAnimationFrame(tick);
            }
            else {
                raf = 0;
                prevT = 0;
                panMovePushed = false;
            }
        };
        const down = (e: KeyboardEvent) => {
            const code = keyOf(e);
            if (!code || held.has(code) || isBlocked(e))
                return;
            e.preventDefault();
            held.add(code);
            if (!raf) {
                prevT = 0;
                raf = requestAnimationFrame(tick);
            }
        };
        const up = (e: KeyboardEvent) => {
            if (e.code && PAN_KEYS.has(e.code)) {
                held.delete(e.code);
                return;
            }
            if (!e.code) {
                const code = keyOf(e);
                if (code)
                    held.delete(code);
            }
        };
        const clear = () => held.clear();
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        window.addEventListener('blur', clear);
        return () => {
            window.removeEventListener('keydown', down);
            window.removeEventListener('keyup', up);
            window.removeEventListener('blur', clear);
            if (raf)
                cancelAnimationFrame(raf);
            held.clear();
        };
    }, [boardId]);
    useEffect(() => {
        const clear = (e: PointerEvent) => {
            if (e.pointerType === 'touch')
                touchPtrs.current.delete(e.pointerId);
        };
        window.addEventListener('pointerup', clear);
        window.addEventListener('pointercancel', clear);
        return () => {
            window.removeEventListener('pointerup', clear);
            window.removeEventListener('pointercancel', clear);
        };
    }, []);
    useEffect(() => {
        const ALIGN_KEYS: Record<string, 'top' | 'left' | 'bottom' | 'right' | 'vcenter' | 'hcenter'> = {
            KeyW: 'top',
            KeyA: 'left',
            KeyS: 'bottom',
            KeyD: 'right',
            KeyH: 'vcenter',
            KeyV: 'hcenter',
        };
        const down = (e: KeyboardEvent) => {
            if (!e.altKey || e.ctrlKey || e.metaKey)
                return;
            const st = useAppStore.getState();
            if (st.view !== 'board' || st.drawMode || st.editingId || st.searchOpen)
                return;
            const target = e.target;
            if (target instanceof HTMLElement &&
                (target.matches('input, textarea, select, [contenteditable="true"]') || target.isContentEditable))
                return;
            if (e.shiftKey) {
                if (e.code === 'KeyH') {
                    e.preventDefault();
                    st.alignSelection('dist-h');
                    return;
                }
                if (e.code === 'KeyV') {
                    e.preventDefault();
                    st.alignSelection('dist-v');
                    return;
                }
                return;
            }
            const side = ALIGN_KEYS[e.code];
            if (!side)
                return;
            e.preventDefault();
            st.alignSelection(side);
        };
        window.addEventListener('keydown', down);
        return () => window.removeEventListener('keydown', down);
    }, []);
    const startPan = (e: React.PointerEvent) => {
        setPanning(true);
        const sx = e.clientX;
        const sy = e.clientY;
        const start = { ...canvasHandle.view };
        const move = (ev: PointerEvent) => {
            applyVp({ x: start.x + (ev.clientX - sx), y: start.y + (ev.clientY - sy), zoom: start.zoom });
        };
        const finish = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
            gestureCancel.current = null;
            setPanning(false);
            scheduleVpPersist(boardId);
        };
        gestureCancel.current = finish;
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
    };
    const startDblHoldPan = (e: React.PointerEvent) => {
        setPanning(true);
        const sx = e.clientX;
        const sy = e.clientY;
        const start = { ...canvasHandle.view };
        const move = (ev: PointerEvent) => {
            if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5)
                return;
            applyVp({ x: start.x + (ev.clientX - sx), y: start.y + (ev.clientY - sy), zoom: start.zoom });
        };
        const finish = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
            gestureCancel.current = null;
            setPanning(false);
            scheduleVpPersist(boardId);
        };
        gestureCancel.current = finish;
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
    };
    const startMarquee = (e: React.PointerEvent) => {
        e.preventDefault();
        window.getSelection()?.removeAllRanges();
        useAppStore.getState().clearSelection();
        const base = outerRef.current?.getBoundingClientRect();
        const bx = base?.left ?? 0;
        const by = base?.top ?? 0;
        const sx = e.clientX - bx;
        const sy = e.clientY - by;
        let lastIds = '';
        let frame = 0;
        let lastEv: PointerEvent | null = null;
        const move = (ev: PointerEvent) => {
            lastEv = ev;
            if (!frame)
                frame = requestAnimationFrame(() => {
                    frame = 0;
                    const e2 = lastEv;
                    if (!e2)
                        return;
                    const m = { x0: sx, y0: sy, x1: e2.clientX - bx, y1: e2.clientY - by };
                    setMarquee(m);
                    const a = clientToWorld(Math.min(m.x0, m.x1) + bx, Math.min(m.y0, m.y1) + by);
                    const b = clientToWorld(Math.max(m.x0, m.x1) + bx, Math.max(m.y0, m.y1) + by);
                    if (!a || !b)
                        return;
                    const st = useAppStore.getState();
                    const bd = st.boards[boardId];
                    if (!bd)
                        return;
                    const childIds = new Set<string>();
                    for (const c of bd.cards) {
                        if (c.data.kind === 'column')
                            for (const cid of c.data.cardIds)
                                childIds.add(cid);
                    }
                    // Рамка выборки через spatial index: O(k) по ячейкам сетки
                    // вместо полного прохода по всем карточкам на каждый кадр.
                    const hits = queryCardsInRect(bd, a.x, a.y, b.x, b.y);
                    const ids: string[] = [];
                    for (const c of hits) {
                        if (childIds.has(c.id))
                            continue;
                        ids.push(c.id);
                    }
                    const key = ids.join(',');
                    if (key !== lastIds) {
                        lastIds = key;
                        st.setSelection(ids);
                    }
                });
        };
        const up = (ev: PointerEvent) => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', cancel);
            gestureCancel.current = null;
            if (frame) {
                cancelAnimationFrame(frame);
                frame = 0;
            }
            setMarquee(null);
            if (Math.hypot(ev.clientX - bx - sx, ev.clientY - by - sy) < 4) {
                useAppStore.getState().clearSelection();
                useAppStore.getState().setEditing(null);
            }
        };
        const cancel = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', cancel);
            gestureCancel.current = null;
            if (frame) {
                cancelAnimationFrame(frame);
                frame = 0;
            }
            setMarquee(null);
        };
        gestureCancel.current = cancel;
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', cancel);
    };
    const keepDraftStroke = (pts: number[], pressures: number[], tool: DrawTool) => {
        if (pts.length < 2)
            return;
        const stroke: DrawStroke = { id: uid(), width: tool.width, style: tool.style, color: tool.color, points: [...pts], pressures: [...pressures] };
        draftRedoStrokes.length = 0;
        draftAddFn?.(stroke);
    };
    useEffect(() => {
        draftAddFn = (stroke: DrawStroke) => {
            draftStrokesRef.current.push(stroke);
            drawingDraft.count = draftStrokesRef.current.length;
            const rendered = renderStroke(stroke.points, stroke.width, stroke.style, stroke.pressures);
            const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            group.setAttribute('data-stroke-id', stroke.id);
            group.style.pointerEvents = 'auto';
            paintStrokeGroup(group, rendered, stroke.color ?? 'var(--text-main)', stroke.id);
            draftLayerRef.current?.append(group);
            draftUndoFns.push(() => {
                group.remove();
                draftStrokesRef.current.pop();
                drawingDraft.count = draftStrokesRef.current.length;
                return stroke;
            });
            syncDraftFlags();
        };
        return () => {
            draftAddFn = null;
        };
    }, []);
    const startStroke = (e: React.PointerEvent) => {
        const w0 = clientToWorld(e.clientX, e.clientY);
        if (!w0)
            return;
        const tool = { ...useAppStore.getState().drawTool };
        const pts: number[] = [w0.x, w0.y];
        const pressures = [e.pointerType === 'mouse' || e.pressure <= 0 ? 0.78 : e.pressure];
        let lastInput = { x: e.clientX, y: e.clientY, t: e.timeStamp };
        const zoom = canvasHandle.zoom || 1;
        const pointerId = e.pointerId;
        let frame = 0;
        let finished = false;
        const path = livePathRef.current;
        if (path)
            path.style.display = '';
        const queuePreview = () => {
            if (!frame)
                frame = requestAnimationFrame(() => drawPreview(false));
        };
        const drawPreview = (final = false) => {
            frame = 0;
            if (!path)
                return;
            const rendered = renderStroke(pts, tool.width, tool.style, pressures, final);
            paintStrokeGroup(path, rendered, tool.color ?? 'var(--text-main)');
        };
        queuePreview();
        const addSamples = (ev: PointerEvent) => {
            const samples = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [];
            const append = (sample: PointerEvent) => {
                const elapsed = Math.max(1, sample.timeStamp - lastInput.t);
                const speed = Math.hypot(sample.clientX - lastInput.x, sample.clientY - lastInput.y) / elapsed;
                lastInput = { x: sample.clientX, y: sample.clientY, t: sample.timeStamp };
                const w = clientToWorld(sample.clientX, sample.clientY);
                if (!w)
                    return;
                const px = pts[pts.length - 2];
                const py = pts[pts.length - 1];
                if (Math.hypot(w.x - px, w.y - py) * zoom < 0.5)
                    return;
                pts.push(w.x, w.y);
                const speedPressure = clamp(0.96 - Math.min(speed / 1.5, 1) * 0.68, 0.28, 0.96);
                pressures.push(sample.pointerType === 'mouse' || sample.pressure <= 0 ? speedPressure : sample.pressure);
                // tldraw maxPointsPerShape: фиксируем штрих в черновик и продолжаем
                // новым — линия не рвётся (штрихи contiguous), а рендер остаётся быстрым.
                if (pts.length / 2 >= MAX_STROKE_POINTS) {
                    keepDraftStroke(pts, pressures, tool);
                    const lx = pts[pts.length - 2];
                    const ly = pts[pts.length - 1];
                    const lp = pressures[pressures.length - 1];
                    pts.length = 0;
                    pressures.length = 0;
                    pts.push(lx, ly);
                    pressures.push(lp);
                }
            };
            for (const sample of samples.length ? samples : [ev])
                append(sample);
            if (samples.length)
                append(ev);
            queuePreview();
        };
        const detach = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', cancel);
            gestureCancel.current = null;
        };
        const move = (ev: PointerEvent) => {
            if (ev.pointerId === pointerId)
                addSamples(ev);
        };
        const up = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId || finished)
                return;
            addSamples(ev);
            finished = true;
            detach();
            if (frame)
                cancelAnimationFrame(frame);
            drawPreview(true);
            if (path)
                path.style.display = 'none';
            keepDraftStroke(pts, pressures, tool);
        };
        const cancel = (ev?: PointerEvent) => {
            if ((ev && ev.pointerId !== pointerId) || finished)
                return;
            finished = true;
            detach();
            if (frame)
                cancelAnimationFrame(frame);
            if (path)
                path.style.display = 'none';
        };
        gestureCancel.current = cancel;
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', cancel);
    };
    const startPinch = () => {
        const outer = outerRef.current;
        const pts = [...touchPtrs.current.values()];
        if (!outer || pts.length < 2)
            return;
        const rect = outer.getBoundingClientRect();
        const ax = pts[0].x - rect.left - rect.width / 2;
        const ay = pts[0].y - rect.top - rect.height / 2;
        const bx = pts[1].x - rect.left - rect.width / 2;
        const by = pts[1].y - rect.top - rect.height / 2;
        const v0 = canvasHandle.view;
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        pinchRef.current = {
            dist: Math.max(20, Math.hypot(bx - ax, by - ay)),
            zoom: v0.zoom,
            wx: (mx - v0.x) / v0.zoom,
            wy: (my - v0.y) / v0.zoom,
        };
        const move = (ev: PointerEvent) => {
            if (ev.pointerType !== 'touch' || !touchPtrs.current.has(ev.pointerId))
                return;
            touchPtrs.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
            const pin = pinchRef.current;
            if (!pin || !outerRef.current)
                return;
            const cur = [...touchPtrs.current.values()];
            if (cur.length < 2)
                return;
            const r = outerRef.current.getBoundingClientRect();
            const cax = cur[0].x - r.left - r.width / 2;
            const cay = cur[0].y - r.top - r.height / 2;
            const cbx = cur[1].x - r.left - r.width / 2;
            const cby = cur[1].y - r.top - r.height / 2;
            const dist = Math.max(20, Math.hypot(cbx - cax, cby - cay));
            const nz = clamp(pin.zoom * (dist / pin.dist), 0.05, 4);
            const nmx = (cax + cbx) / 2;
            const nmy = (cay + cby) / 2;
            applyVp({ x: nmx - pin.wx * nz, y: nmy - pin.wy * nz, zoom: nz });
            scheduleVpPersist(boardId);
        };
        const up = () => {
            if (touchPtrs.current.size >= 2)
                return;
            pinchRef.current = null;
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            scheduleVpPersist(boardId);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
    };
    const hitTestStrokeAt = (clientX: number, clientY: number): string | null => {
        const w = clientToWorld(clientX, clientY);
        if (!w)
            return null;
        const zoom = canvasHandle.zoom || 1;
        let best: { id: string; d: number } | null = null;
        for (const stroke of draftStrokesRef.current) {
            const tol = (stroke.width || 4) * 0.75 + 5 / zoom;
            const d = minDistToStroke(w.x, w.y, stroke.points);
            if (d > tol)
                continue;
            if (!best || d < best.d)
                best = { id: stroke.id, d };
        }
        return best ? best.id : null;
    };
    const applyDrawSelectionVisual = () => {
        const layer = draftLayerRef.current;
        if (!layer)
            return;
        for (const child of Array.from(layer.children)) {
            if (child instanceof SVGGElement) {
                const id = child.getAttribute('data-stroke-id');
                child.style.outline = id && drawSelRef.current.has(id) ? '2px dashed var(--accent)' : '';
                child.style.filter = id && drawSelRef.current.has(id) ? 'drop-shadow(0 0 0 var(--accent))' : '';
            }
        }
    };
    const startSelectDrag = (e: React.PointerEvent, hitId: string | null) => {
        e.preventDefault();
        if (hitId) {
            if (e.shiftKey) {
                if (drawSelRef.current.has(hitId))
                    drawSelRef.current.delete(hitId);
                else
                    drawSelRef.current.add(hitId);
            }
            else if (!drawSelRef.current.has(hitId)) {
                drawSelRef.current = new Set([hitId]);
            }
        }
        else if (!e.shiftKey) {
            drawSelRef.current = new Set();
        }
        setDrawSelIds([...drawSelRef.current]);
        applyDrawSelectionVisual();
        if (!drawSelRef.current.size)
            return;
        const w0 = clientToWorld(e.clientX, e.clientY);
        const sx = w0?.x ?? 0;
        const sy = w0?.y ?? 0;
        const layer = draftLayerRef.current;
        if (!layer)
            return;
        const selectedGroups: SVGGElement[] = [];
        for (const child of Array.from(layer.children)) {
            if (child instanceof SVGGElement) {
                const id = child.getAttribute('data-stroke-id');
                if (id && drawSelRef.current.has(id))
                    selectedGroups.push(child);
            }
        }
        const moveGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        moveGroup.setAttribute('data-draw-move', '1');
        moveGroup.setAttribute('transform', 'translate(0,0)');
        layer.append(moveGroup);
        for (const g of selectedGroups)
            moveGroup.append(g);
        let frame = 0;
        let lastEv: PointerEvent | null = null;
        let dx = 0;
        let dy = 0;
        let moved = false;
        const move = (ev: PointerEvent) => {
            lastEv = ev;
            if (!frame)
                frame = requestAnimationFrame(() => {
                    frame = 0;
                    const w = clientToWorld(lastEv!.clientX, lastEv!.clientY);
                    if (!w)
                        return;
                    dx = w.x - sx;
                    dy = w.y - sy;
                    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)
                        moved = true;
                    moveGroup.setAttribute('transform', `translate(${dx} ${dy})`);
                });
        };
        const finish = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
            gestureCancel.current = null;
            if (frame) {
                cancelAnimationFrame(frame);
                frame = 0;
            }
            if (moved) {
                const arr = draftStrokesRef.current;
                for (const stroke of arr) {
                    if (drawSelRef.current.has(stroke.id)) {
                        stroke.points = stroke.points.map((v, i) => v + (i % 2 === 0 ? dx : dy));
                        stroke.baked = undefined;
                        const g = layer.querySelector(`g[data-stroke-id="${CSS.escape(stroke.id)}"]`);
                        if (g instanceof SVGGElement) {
                            const rendered = renderStroke(stroke.points, stroke.width, stroke.style, stroke.pressures, true);
                            paintStrokeGroup(g, rendered, stroke.color ?? 'var(--text-main)', stroke.id);
                        }
                    }
                }
            }
            while (moveGroup.firstChild)
                layer.append(moveGroup.firstChild);
            moveGroup.remove();
            if (editingDrawCardId.current && !drawSelRef.current.size) {
            }
        };
        const cancel = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
            if (frame) {
                cancelAnimationFrame(frame);
                frame = 0;
            }
            while (moveGroup.firstChild)
                layer.append(moveGroup.firstChild);
            moveGroup.remove();
        };
        gestureCancel.current = cancel;
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
    };
    const startErase = (e: React.PointerEvent) => {
        e.preventDefault();
        const removeAt = (clientX: number, clientY: number) => {
            const id = hitTestStrokeAt(clientX, clientY);
            if (!id)
                return;
            const arr = draftStrokesRef.current;
            const idx = arr.findIndex((s) => s.id === id);
            if (idx < 0)
                return;
            arr.splice(idx, 1);
            drawingDraft.count = arr.length;
            const layer = draftLayerRef.current;
            if (layer) {
                const g = layer.querySelector(`g[data-stroke-id="${CSS.escape(id)}"]`);
                if (g)
                    g.remove();
            }
            drawSelRef.current.delete(id);
            setDrawSelIds([...drawSelRef.current]);
            draftRedoStrokes.length = 0;
            syncDraftFlags();
        };
        removeAt(e.clientX, e.clientY);
        const move = (ev: PointerEvent) => removeAt(ev.clientX, ev.clientY);
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            gestureCancel.current = null;
        };
        const cancel = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
        };
        gestureCancel.current = cancel;
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
    };
    const onPointerDown = (e: React.PointerEvent) => {
        // Пользовательский жест прерывает программную анимацию камеры.
        cancelCameraAnimation();
        if (e.target !== outerRef.current && e.target !== worldRef.current) {
            if (drawMode) {
                const hitId = hitTestStrokeAt(e.clientX, e.clientY);
                if (hitId && (drawTool.mode === 'select' || drawTool.mode === 'erase')) {
                    if (drawTool.mode === 'select') {
                        e.preventDefault();
                        startSelectDrag(e, hitId);
                    }
                    else {
                        startErase(e);
                    }
                    return;
                }
            }
            return;
        }
        useAppStore.getState().openContextMenu(null);
        useAppStore.getState().closeComments();
        if (e.pointerType === 'touch') {
            touchPtrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (touchPtrs.current.size >= 2) {
                gestureCancel.current?.();
                gestureCancel.current = null;
                startPinch();
            }
            else if (drawMode) {
                e.preventDefault();
                if (drawTool.mode === 'select') {
                    const hitId = hitTestStrokeAt(e.clientX, e.clientY);
                    startSelectDrag(e, hitId);
                }
                else if (drawTool.mode === 'erase') {
                    startErase(e);
                }
                else {
                    startStroke(e);
                }
            }
            else {
                e.preventDefault();
                const x0 = e.clientX;
                const y0 = e.clientY;
                let lpMoved = false;
                let lpTimer: number | null = null;
                const onLpMove = (ev: PointerEvent) => {
                    if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10)
                        lpMoved = true;
                };
                const stopLp = () => {
                    if (lpTimer !== null)
                        clearTimeout(lpTimer);
                    lpTimer = null;
                    window.removeEventListener('pointermove', onLpMove);
                    window.removeEventListener('pointerup', stopLp);
                    window.removeEventListener('pointercancel', stopLp);
                };
                window.addEventListener('pointermove', onLpMove);
                window.addEventListener('pointerup', stopLp, { once: true });
                window.addEventListener('pointercancel', stopLp, { once: true });
                lpTimer = window.setTimeout(() => {
                    stopLp();
                    if (lpMoved)
                        return;
                    gestureCancel.current?.();
                    gestureCancel.current = null;
                    setPanning(false);
                    const w = clientToWorld(x0, y0);
                    useAppStore.getState().openContextMenu({
                        kind: 'canvas',
                        x: x0,
                        y: y0,
                        wx: w?.x ?? 0,
                        wy: w?.y ?? 0,
                    });
                }, 600);
                startPan(e);
            }
            return;
        }
        if (e.button === 1 || (e.button === 0 && spaceHeld)) {
            e.preventDefault();
            startPan(e);
            return;
        }
        if (e.button === 0 && drawMode) {
            e.preventDefault();
            if (drawTool.mode === 'select') {
                const hitId = hitTestStrokeAt(e.clientX, e.clientY);
                startSelectDrag(e, hitId);
            }
            else if (drawTool.mode === 'erase') {
                startErase(e);
            }
            else {
                startStroke(e);
            }
            return;
        }
        if (e.button === 0) {
            const now = performance.now();
            const last = lastCanvasDown.current;
            lastCanvasDown.current = { t: now, x: e.clientX, y: e.clientY };
            if (last && now - last.t < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 8) {
                e.preventDefault();
                startDblHoldPan(e);
                return;
            }
            startMarquee(e);
        }
    };
    const onContextMenu = (e: React.MouseEvent) => {
        if (e.target !== outerRef.current && e.target !== worldRef.current)
            return;
        e.preventDefault();
        const w = clientToWorld(e.clientX, e.clientY);
        useAppStore.getState().openContextMenu({
            kind: 'canvas',
            x: e.clientX,
            y: e.clientY,
            wx: w?.x ?? 0,
            wy: w?.y ?? 0,
        });
    };
    const topLevel = useMemo(() => {
        const board = useAppStore.getState().boards[boardId];
        if (!board)
            return [];
        const inColumn = new Set<string>();
        for (const c of board.cards) {
            if (c.data.kind === 'column')
                for (const cid of c.data.cardIds)
                    inColumn.add(cid);
        }
        return board.cards.filter((c) => !inColumn.has(c.id));
        // topLevelKey — осознанный триггер пересчёта: board читается из getState().
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [boardId, topLevelKey]);
    return (<div ref={outerRef} data-canvas-root role="application" aria-label="Бесконечный холст с карточками" className="absolute inset-0 overflow-hidden" style={{
            touchAction: 'none',
            backgroundColor: 'var(--canvas-bg)',
            backgroundImage: 'radial-gradient(130% 115% at 50% 40%, var(--canvas-glow, transparent) 0%, transparent 55%),' +
                'radial-gradient(150% 130% at 50% 55%, transparent 55%, var(--canvas-vignette, transparent) 100%),' +
                'var(--page-image, none)',
            backgroundSize: 'auto, auto, var(--page-image-size, auto)',
            backgroundPosition: '0% 0%, 0% 0%, var(--page-image-position, 0% 0%)',
        }} onPointerDown={onPointerDown} onContextMenu={onContextMenu} onDragOver={onExternalDragOver} onDrop={onExternalDrop}>
      <div ref={worldRef} className="absolute left-1/2 top-1/2 h-0 w-0" style={{ transformOrigin: '0 0' }}>
        <Connections boardId={boardId}/>

        <svg className="pointer-events-none absolute left-0 top-0 h-px w-px overflow-visible">
          <g ref={draftLayerRef} style={{ pointerEvents: drawMode && drawTool.mode !== 'draw' ? 'auto' : 'none' }}/>
          <g ref={livePathRef} style={{ display: 'none' }}/>
        </svg>
        {topLevel.map((c) => (<CardView key={c.id} cardId={c.id} boardId={boardId}/>))}
      </div>

      {marquee ? (<div className="marquee absolute z-40 rounded-[2px]" style={{
                left: Math.min(marquee.x0, marquee.x1),
                top: Math.min(marquee.y0, marquee.y1),
                width: Math.abs(marquee.x1 - marquee.x0),
                height: Math.abs(marquee.y1 - marquee.y0),
                border: '1px solid var(--accent)',
                background: 'color-mix(in srgb, var(--accent) 10%, transparent)',
                pointerEvents: 'none',
            }}/>) : null}
      <SnapGuidesOverlay/>
    </div>);
}
export function focusCard(boardId: string, cardId: string) {
    const st = useAppStore.getState();
    const board = st.boards[boardId];
    if (!board)
        return;
    const card = board.cards.find((c) => c.id === cardId);
    if (!card)
        return;
    const m = measuredSizes.get(cardId);
    const h = m?.h ?? card.h;
    const cx = card.x + card.w / 2;
    const cy = card.y + h / 2;
    const zoom = canvasHandle.zoom || 1;
    const v: Viewport = {
        x: -cx * zoom,
        y: -cy * zoom,
        zoom,
    };
    animateViewportTo(v, applyVp);
    st.setViewport(boardId, { ...v });
    st.setSelection([cardId]);
    const el = document.querySelector(`[data-card-id="${cardId}"]`);
    if (el instanceof HTMLElement) {
        el.classList.add('card-flash');
        window.setTimeout(() => el.classList.remove('card-flash'), 1200);
    }
}
export function getBacklinks(boardId: string, cardId: string): {
    cardId: string;
    title: string;
    snippet: string;
    type: string;
}[] {
    const st = useAppStore.getState();
    const board = st.boards[boardId];
    if (!board)
        return [];
    const out: {
        cardId: string;
        title: string;
        snippet: string;
        type: string;
    }[] = [];
    const marker = `#block:${cardId}`;
    for (const c of board.cards) {
        if (c.id === cardId)
            continue;
        if (c.data.kind === 'note' || c.data.kind === 'text') {
            const text = c.data.text || '';
            const i = text.indexOf(marker);
            if (i !== -1) {
                out.push({
                    cardId: c.id,
                    title: text.slice(0, 40).replace(/\n/g, ' ').trim(),
                    snippet: text.slice(Math.max(0, i - 60), i).replace(/\n/g, ' ').trim(),
                    type: c.type,
                });
            }
        }
    }
    return out;
}
