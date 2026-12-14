'use client';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import DOMPurify from 'dompurify';
import ReactMarkdown from 'react-markdown';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { bumpTextFormat, clearActiveTextEditor, setActiveTextEditor } from '@/lib/klaster/textFormat';
import { generateHTML, getMarkRange } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { OrderedList } from '@tiptap/extension-ordered-list';
import Placeholder from '@tiptap/extension-placeholder';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle, FontSize } from '@tiptap/extension-text-style';
import type { EditorView } from '@tiptap/pm/view';
import { AlarmClock, ArrowUpRight, BellRing, Check, Clock, Copy, GripHorizontal, ImagePlus, Link2, Lock, MessageSquare, MoveDiagonal, Pencil, Plus, Smile, X, } from 'lucide-react';
import { selectContextTheme, useAppStore, findColumnOf } from '@/lib/klaster/store';
import { dblBlockIndex } from '@/lib/klaster/dblSelect';
import { cardDisplayName, ENTITY_FIELDS, ENTITY_TAG, formatAlarm, isAlarmDue, isAutoHeight, measuredSizes, CATALOG_CATEGORIES, nowToLocalInput, } from '@/lib/klaster/types';
import type { Card, CatalogCategory, CatalogLink, EntityFieldDef, TodoItem, NoteColor } from '@/lib/klaster/types';
import { ENTITY_ICON_NAMES, EntityIconGlyph } from '@/lib/klaster/icons';
import { CardIconPickerPanel, CardIconGlyph } from './IconPicker';
import { isPiconRef, piconName, PiconGlyph } from '@/lib/klaster/picon';
import { subscribeToTick } from '@/lib/klaster/ticker';
import { StrokeShape } from '@/lib/klaster/stroke';
import { useStrokeLod } from '@/lib/klaster/zoomLod';
import { uid } from '@/lib/klaster/id';
import { focusCard } from './Canvas';
import { dateKey, describeItemRepeat, nextOccurrence } from '@/lib/klaster/repeat';
import type { ItemRepeat } from '@/lib/klaster/types';
import { notePaletteWithMix } from '@/lib/klaster/useNotePalette';
import { applyImageFilter, IMAGE_FILTERS } from '@/lib/klaster/filters';
import { getImage, putImage, useVaultImage, useVaultThumb } from '@/lib/klaster/imageVault';
import { MAX_PHOTO_BYTES, MAX_PHOTO_SIDE, optimizeImageDataUrl } from '@/lib/klaster/imageData';
import type { ImageFilterId } from '@/lib/klaster/types';
import type { ThemeId } from '@/lib/klaster/theme';
import { canvasHandle, clientToWorld, panViewBy } from '@/lib/klaster/canvasHandle';
import { computeSnap } from '@/lib/klaster/snap';
import { clearSnapGuides, setSnapGuides } from '@/lib/klaster/snapBus';
import { attachSticky } from '@/lib/klaster/sticky';
import type { StickyHandle } from '@/lib/klaster/sticky';
import { observeCardVisibility } from '@/lib/klaster/viewport';
import { BoardThumb } from './BoardThumb';
import { DataBody } from './DataTable';
import { toast } from '@/hooks/use-toast';
import { Hint } from './Hint';
const MIN_W = 90;
let altLinkStash: {
    sourceId: string;
    label: string;
} | null = null;
function captureAltSelection(boardId: string, targetCardId: string) {
    const sel = window.getSelection();
    const label = sel?.toString().trim() ?? '';
    if (!label)
        return;
    const anchorNode = sel!.anchorNode;
    const sourceEl = anchorNode instanceof Element ? anchorNode : anchorNode?.parentElement;
    const sourceCardEl = sourceEl?.closest('[data-card-id]') as HTMLElement | null;
    const sourceId = sourceCardEl?.dataset.cardId;
    if (!sourceId || sourceId === targetCardId)
        return;
    const source = useAppStore.getState().boards[boardId]?.cards.find((c) => c.id === sourceId);
    if (source && (source.data.kind === 'note' || source.data.kind === 'text')) {
        altLinkStash = { sourceId, label };
    }
}
function insertBlockLink(raw: string, label: string, targetId: string): string | null {
    const href = `#block:${targetId}`;
    if (isJsonContent(raw)) {
        try {
            const doc = JSON.parse(unwrapStoredJson(raw));
            const patched = insertLinkMarkInDoc(doc, label, href);
            return patched ? JSON.stringify(patched) : null;
        }
        catch {
            return null;
        }
    }
    if (isHtmlContent(raw))
        return insertLinkIntoHtml(raw, label, href);
    if (raw.includes(label))
        return raw.replace(label, `[${label}](${href})`);
    return null;
}
interface PmNode {
    type: string;
    text?: string;
    marks?: {
        type: string;
        attrs?: Record<string, unknown>;
    }[];
    content?: PmNode[];
    __start?: number;
}
function insertLinkMarkInDoc(doc: unknown, label: string, href: string): unknown | null {
    if (!doc || typeof doc !== 'object')
        return null;
    const root = structuredClone(doc) as PmNode;
    let flat = '';
    const walkFlat = (n: PmNode) => {
        if (n.type === 'text') {
            n.__start = flat.length;
            flat += n.text ?? '';
            return;
        }
        for (const c of n.content ?? [])
            walkFlat(c);
    };
    walkFlat(root);
    const idx = flat.indexOf(label);
    if (idx === -1)
        return null;
    const end = idx + label.length;
    let changed = false;
    const transform = (n: PmNode): PmNode | PmNode[] => {
        if (n.type === 'text') {
            const s = n.text ?? '';
            const st = n.__start ?? 0;
            if (st + s.length <= idx || st >= end)
                return n;
            changed = true;
            const a = Math.max(idx, st) - st;
            const b = Math.min(end, st + s.length) - st;
            const parts: PmNode[] = [];
            if (a > 0)
                parts.push({ type: 'text', text: s.slice(0, a), marks: n.marks });
            const marks = [...(n.marks ?? [])];
            if (!marks.some((m) => m.type === 'link'))
                marks.push({ type: 'link', attrs: { href } });
            parts.push({ type: 'text', text: s.slice(a, b), marks });
            if (b < s.length)
                parts.push({ type: 'text', text: s.slice(b), marks: n.marks });
            return parts;
        }
        if (n.content) {
            const content: PmNode[] = [];
            for (const c of n.content) {
                const r = transform(c);
                if (Array.isArray(r))
                    content.push(...r);
                else
                    content.push(r);
            }
            return { ...n, content };
        }
        return n;
    };
    const out = transform(root) as PmNode;
    const clean = (n: unknown): unknown => {
        if (!n || typeof n !== 'object')
            return n;
        const o = n as Record<string, unknown>;
        delete o.__start;
        for (const v of Object.values(o))
            if (v && typeof v === 'object')
                clean(v);
        return o;
    };
    return changed ? clean(out) : null;
}
function insertLinkIntoHtml(html: string, label: string, href: string): string | null {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    let node: Text | null;
    while ((node = walker.nextNode() as Text | null)) {
        const s = node.nodeValue ?? '';
        const i = s.indexOf(label);
        if (i === -1)
            continue;
        const a = doc.createElement('a');
        a.setAttribute('href', href);
        a.textContent = label;
        const parent = node.parentNode;
        if (!parent)
            return null;
        parent.insertBefore(doc.createTextNode(s.slice(0, i)), node);
        parent.insertBefore(a, node);
        if (i + label.length < s.length)
            parent.insertBefore(doc.createTextNode(s.slice(i + label.length)), node);
        parent.removeChild(node);
        return doc.body.innerHTML;
    }
    return null;
}
function removeLinkMarkInDoc(doc: PmNode, href: string, label: string): PmNode | null {
    const strip = (root: PmNode, strict: boolean): PmNode | null => {
        let removed = false;
        const transform = (n: PmNode): PmNode => {
            if (n.type === 'text' && Array.isArray(n.marks) && n.marks.some((m) => m.type === 'link')) {
                const link = n.marks.find((m) => m.type === 'link')!;
                const hrefOk = (link.attrs?.href ?? '') === href;
                const labelOk = !strict || (n.text ?? '').trim() === label.trim();
                if (hrefOk && labelOk) {
                    removed = true;
                    const rest = n.marks.filter((m) => m.type !== 'link');
                    return { ...n, marks: rest.length ? rest : undefined };
                }
            }
            if (n.content)
                return { ...n, content: n.content.map(transform) };
            return n;
        };
        const out = transform(root);
        return removed ? out : null;
    };
    const strict = strip(structuredClone(doc), true);
    return strict ?? strip(structuredClone(doc), false);
}
function removeLinkFromContent(raw: string, href: string, label: string): string | null {
    if (isJsonContent(raw)) {
        try {
            const doc = JSON.parse(unwrapStoredJson(raw)) as PmNode;
            const patched = removeLinkMarkInDoc(doc, href, label);
            return patched ? JSON.stringify(patched) : null;
        }
        catch {
            return null;
        }
    }
    if (isHtmlContent(raw)) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(raw, 'text/html');
        const anchors = [...doc.querySelectorAll('a[href]')];
        const hit = anchors.find((a) => a.getAttribute('href') === href && (a.textContent ?? '').trim() === label.trim()) ??
            anchors.find((a) => a.getAttribute('href') === href);
        if (!hit)
            return null;
        hit.replaceWith(doc.createTextNode(hit.textContent ?? ''));
        return doc.body.innerHTML;
    }
    const i = raw.indexOf(`[${label}](${href})`);
    if (i !== -1)
        return raw.slice(0, i) + label + raw.slice(i + label.length + href.length + 4);
    const j = raw.indexOf(`](${href})`);
    if (j !== -1) {
        const start = raw.lastIndexOf('[', j);
        if (start !== -1)
            return raw.slice(0, start) + raw.slice(start + 1, j) + raw.slice(j + href.length + 3);
    }
    return null;
}
const FONT_STEPS = [11, 12, 14, 16, 18, 22, 26, 32];
function starPoints(cx: number, cy: number, outer: number, inner: number, spikes: number): string {
    const pts: string[] = [];
    for (let i = 0; i < spikes * 2; i++) {
        const r = i % 2 === 0 ? outer : inner;
        const a = (Math.PI * i) / spikes - Math.PI / 2;
        pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
    }
    return pts.join(' ');
}
function tagTint(card: Card, theme: ThemeId, cardsTheme: ThemeId | null): string {
    const palette = notePaletteWithMix(theme, { cards: cardsTheme });
    const c = palette[(card.tags?.[0] as NoteColor) ?? 'notebook'] ?? palette.notebook;
    return c.bg;
}
function stripColor(card: Card, theme: ThemeId, cardsTheme: ThemeId | null): string {
    const palette = notePaletteWithMix(theme, { cards: cardsTheme });
    const c = palette[(card.color ?? 'notebook') as NoteColor] ?? palette.notebook;
    return c.bg;
}
interface DragSession {
    mode: 'top' | 'child';
    ids: string[];
    cardId: string;
    columnId?: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    // Снапинг (tldraw-style): bbox выделения на момент захвата (мировые
    // единицы) и уже применённые суммарные дельты — магнит считается от
    // стартовой позиции, иначе карточка «сползает» с направляющей.
    boardId?: string;
    startBox?: {
        minX: number;
        minY: number;
        maxX: number;
        maxY: number;
    };
    appliedX?: number;
    appliedY?: number;
    // Edge scrolling: последняя позиция указателя и накопленный сдвиг
    // камеры за время драга (в мировых единицах).
    curX?: number;
    curY?: number;
    edgeX?: number;
    edgeY?: number;
}
/** bbox выделения на старте драга (мировые единицы, по всем доскам). */
function selectionStartBox(ids: string[]): {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
} | undefined {
    const st = useAppStore.getState();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let found = false;
    for (const b of Object.values(st.boards)) {
        for (const c of b.cards) {
            if (!ids.includes(c.id))
                continue;
            const h = measuredSizes.get(c.id)?.h ?? c.h;
            minX = Math.min(minX, c.x);
            minY = Math.min(minY, c.y);
            maxX = Math.max(maxX, c.x + c.w);
            maxY = Math.max(maxY, c.y + h);
            found = true;
        }
    }
    return found ? {
        minX,
        minY,
        maxX,
        maxY,
    } : undefined;
}
function boardIdOfCard(cardId: string): string | null {
    const st = useAppStore.getState();
    for (const [bid, b] of Object.entries(st.boards)) {
        if (b.cards.some((c) => c.id === cardId))
            return bid;
    }
    return null;
}
let session: DragSession | null = null;
// ── Edge scrolling (tldraw): у края экрана во время драга камера сама
// едет, карточка следует за курсором. Скорость нарастает у самого края.
const EDGE_ZONE = 56;
const EDGE_MAX_SPEED = 900;
let edgeRaf = 0;
let edgePrevT = 0;
let edgePersistTimer: ReturnType<typeof setTimeout> | null = null;
function edgeSpeed(distToEdge: number): number {
    const k = 1 - distToEdge / EDGE_ZONE;
    return EDGE_MAX_SPEED * (0.3 + 0.7 * k);
}
function stopEdgeScroll(): void {
    if (edgeRaf) {
        cancelAnimationFrame(edgeRaf);
        edgeRaf = 0;
    }
    edgePrevT = 0;
}
function edgeTick(s: DragSession): void {
    edgeRaf = 0;
    const now = performance.now();
    const dt = edgePrevT ? Math.min(64, now - edgePrevT) : 16;
    edgePrevT = now;
    const x = s.curX ?? 0;
    const y = s.curY ?? 0;
    const w = window.innerWidth;
    const h = window.innerHeight;
    let sx = 0;
    let sy = 0;
    // Конвенция камеры приложения (как WASD-пан): пан-влево = view.x растёт.
    // Левый край → хотим видеть содержимое левее → view.x увеличивается.
    if (x < EDGE_ZONE)
        sx = edgeSpeed(x);
    else if (w - x < EDGE_ZONE)
        sx = -edgeSpeed(w - x);
    if (y < EDGE_ZONE)
        sy = edgeSpeed(y);
    else if (h - y < EDGE_ZONE)
        sy = -edgeSpeed(h - y);
    if ((sx || sy) && session === s && s.mode === 'top') {
        const zoom = canvasHandle.zoom || 1;
        const k = dt / 1000;
        // Карточка остаётся под неподвижным курсором: пока камера уезжает на
        // sx*k экранных px, мир под курсором смещается на -sx*k/zoom мировых
        // единиц — ровно на столько двигаем карточку навстречу.
        const wx = -(sx * k) / zoom;
        const wy = -(sy * k) / zoom;
        panViewBy(sx * k, sy * k);
        const st = useAppStore.getState();
        if (s.boardId && st.boards[s.boardId]) {
            st.moveCards(s.ids, wx, wy);
            s.appliedX = (s.appliedX ?? 0) + wx;
            s.appliedY = (s.appliedY ?? 0) + wy;
            s.edgeX = (s.edgeX ?? 0) + wx;
            s.edgeY = (s.edgeY ?? 0) + wy;
        }
        if (edgePersistTimer)
            clearTimeout(edgePersistTimer);
        edgePersistTimer = setTimeout(() => {
            edgePersistTimer = null;
            useAppStore.getState().setViewport(s.boardId!, { ...canvasHandle.view });
        }, 900);
        edgeRaf = requestAnimationFrame(() => edgeTick(s));
    }
    else {
        edgePrevT = 0;
    }
}
function maybeStartEdgeScroll(s: DragSession): void {
    if (edgeRaf || s.mode !== 'top' || !s.boardId)
        return;
    const x = s.curX ?? 0;
    const y = s.curY ?? 0;
    const nearEdge = x < EDGE_ZONE || y < EDGE_ZONE || window.innerWidth - x < EDGE_ZONE || window.innerHeight - y < EDGE_ZONE;
    if (nearEdge) {
        edgePrevT = 0;
        edgeRaf = requestAnimationFrame(() => edgeTick(s));
    }
}
function setCardsDragging(on: boolean) {
    document.body.classList.toggle('is-dragging-cards', on);
    if (on) {
        try {
            window.getSelection()?.removeAllRanges();
        }
        catch { }
    }
}
async function copyLinkToClipboard(url: string): Promise<boolean> {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(url);
            return true;
        }
    }
    catch {
    }
    try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
    }
    catch {
        return false;
    }
}
function copyLinkNotice(url: string) {
    void copyLinkToClipboard(url).then((ok) => {
        if (ok) {
            toast({ title: 'СКОПИРОВАНО, ВСТАВЬТЕ В БРАУЗЕР', description: url });
        }
        else {
            toast({ title: 'Не удалось скопировать', description: url });
        }
    });
}
function suppressPostDragClick(draggedIds: Set<string>) {
    const onClick = (ev: MouseEvent) => {
        window.removeEventListener('click', onClick, true);
        const el = ev.target;
        if (!(el instanceof Element))
            return;
        const cardEl = el.closest('[data-card-id]') as HTMLElement | null;
        if (cardEl && draggedIds.has(cardEl.dataset.cardId ?? '')) {
            ev.stopPropagation();
            ev.preventDefault();
        }
    };
    window.addEventListener('click', onClick, true);
    window.setTimeout(() => window.removeEventListener('click', onClick, true), 500);
}
function endSession(e: PointerEvent) {
    if (sessionMoveFrame) {
        cancelAnimationFrame(sessionMoveFrame);
        sessionMoveFrame = 0;
        sessionMovePending = null;
    }
    window.removeEventListener('pointermove', onSessionMove);
    window.removeEventListener('pointerup', onSessionUp);
    window.removeEventListener('pointercancel', onSessionCancel);
    if (!session)
        return;
    const s = session;
    const st = useAppStore.getState();
    const t = st.dropPreview;
    if (s.mode === 'top' && s.moved) {
        if (t?.cardId) {
            st.mergeIntoColumn(s.ids, t.cardId);
        }
        else if (t?.columnId) {
            if (s.ids.length === 1) {
                st.moveCardToColumn(s.cardId, t.columnId, t.index ?? 999);
            }
            else {
                s.ids.forEach((id, i) => st.moveCardToColumn(id, t.columnId!, (t.index ?? 999) + i));
            }
        }
    }
    else if (s.mode === 'child' && s.moved) {
        if (st.extractGhost) {
            const w = clientToWorld(e.clientX, e.clientY);
            if (w)
                st.extractFromColumn(s.cardId, w.x, w.y);
        }
        else if (t?.cardId) {
            st.mergeIntoColumn([s.cardId], t.cardId);
        }
        else if (t?.columnId) {
            if (t.columnId === s.columnId) {
                st.reorderInColumn(s.cardId, t.columnId, t.index ?? 999);
            }
            else {
                st.moveCardToColumn(s.cardId, t.columnId, t.index ?? 999);
            }
        }
    }
    session = null;
    st.setDragging(false);
    st.setDropPreview(null);
    st.setExtractGhost(null);
    clearSnapGuides();
    stopEdgeScroll();
    setCardsDragging(false);
    if (s.moved) {
        const ids = new Set(s.ids);
        if (t?.cardId)
            ids.add(t.cardId);
        suppressPostDragClick(ids);
    }
}
function cancelSessionSilently() {
    if (sessionMoveFrame) {
        cancelAnimationFrame(sessionMoveFrame);
        sessionMoveFrame = 0;
        sessionMovePending = null;
    }
    window.removeEventListener('pointermove', onSessionMove);
    window.removeEventListener('pointerup', onSessionUp);
    window.removeEventListener('pointercancel', onSessionCancel);
    if (!session)
        return;
    session = null;
    const st = useAppStore.getState();
    st.setDragging(false);
    st.setDropPreview(null);
    st.setExtractGhost(null);
    clearSnapGuides();
    stopEdgeScroll();
    setCardsDragging(false);
}
function computeColumnIndex(colEl: HTMLElement, clientY: number, excludeId?: string): number {
    const children = Array.from(colEl.querySelectorAll<HTMLElement>('[data-child-id]')).filter((el) => el.dataset.childId !== excludeId);
    let index = 0;
    for (const ch of children) {
        const r = ch.getBoundingClientRect();
        const mid = r.top + r.height / 2;
        if (clientY > mid)
            index++;
    }
    return index;
}
function resolveDropTarget(clientX: number, clientY: number, excludeIds: string[]): {
    cardId?: string;
    columnId?: string;
    index?: number;
} | null {
    const els = document.elementsFromPoint(clientX, clientY);
    const exclude = new Set(excludeIds);
    for (const el of els) {
        const colEl = el.closest('[data-column-id]') as HTMLElement | null;
        const cardEl = el.closest('[data-card-id]') as HTMLElement | null;
        if (colEl && !exclude.has(colEl.dataset.columnId!)) {
            const draggedChild = excludeIds.length === 1 ? excludeIds[0] : undefined;
            return { columnId: colEl.dataset.columnId!, index: computeColumnIndex(colEl, clientY, draggedChild) };
        }
        if (cardEl && !exclude.has(cardEl.dataset.cardId!)) {
            return { cardId: cardEl.dataset.cardId! };
        }
    }
    return null;
}
let sessionMoveFrame = 0;
let sessionMovePending: PointerEvent | null = null;
function onSessionMove(e: PointerEvent) {
    sessionMovePending = e;
    if (sessionMoveFrame)
        return;
    sessionMoveFrame = requestAnimationFrame(() => {
        sessionMoveFrame = 0;
        const ev = sessionMovePending;
        sessionMovePending = null;
        if (!session || !ev)
            return;
        processSessionMove(ev);
    });
}
function processSessionMove(e: PointerEvent) {
    if (!session)
        return;
    const s = session;
    const st = useAppStore.getState();
    const zoom = canvasHandle.zoom || 1;
    if (!s.moved) {
        if (Math.hypot(e.clientX - s.startX, e.clientY - s.startY) < 4)
            return;
        s.moved = true;
        st.pushHistory();
        setCardsDragging(true);
        st.setDragging(true);
        if (s.mode === 'top')
            st.bringToFront(s.cardId);
        s.lastX = e.clientX;
        s.lastY = e.clientY;
    }
    const ddx = (e.clientX - s.lastX) / zoom;
    const ddy = (e.clientY - s.lastY) / zoom;
    s.lastX = e.clientX;
    s.lastY = e.clientY;
    // Edge scrolling: помним позицию указателя, при приближении к краю —
    // автопанорама; сдвиг камеры входит в суммарную дельту снапа.
    s.curX = e.clientX;
    s.curY = e.clientY;
    maybeStartEdgeScroll(s);
    if (s.mode === 'top') {
        if (s.startBox && s.boardId) {
            // Магнитная привязка (tldraw Snapping): считаем от стартового bbox,
            // применяем абсолютную суммарную дельту. Порог — 4 экранных px.
            const board = useAppStore.getState().boards[s.boardId];
            const totalX = (e.clientX - s.startX) / zoom + (s.edgeX ?? 0);
            const totalY = (e.clientY - s.startY) / zoom + (s.edgeY ?? 0);
            if (board) {
                const desired = {
                    minX: s.startBox.minX + totalX,
                    minY: s.startBox.minY + totalY,
                    maxX: s.startBox.maxX + totalX,
                    maxY: s.startBox.maxY + totalY,
                };
                const snap = computeSnap({
                    board,
                    movingIds: new Set(s.ids),
                    desired,
                    threshold: 4 / zoom,
                });
                const targetX = totalX + snap.dx;
                const targetY = totalY + snap.dy;
                const ax = targetX - (s.appliedX ?? 0);
                const ay = targetY - (s.appliedY ?? 0);
                if (ax || ay) {
                    st.moveCards(s.ids, ax, ay);
                    s.appliedX = targetX;
                    s.appliedY = targetY;
                }
                setSnapGuides(snap.guides);
            }
            else {
                st.moveCards(s.ids, ddx, ddy);
            }
        }
        else {
            st.moveCards(s.ids, ddx, ddy);
        }
    }
    else {
    }
    const t = s.moved ? resolveDropTarget(e.clientX, e.clientY, s.ids) : null;
    if (t?.cardId) {
        st.setDropPreview({ cardId: t.cardId });
        st.setExtractGhost(null);
    }
    else if (t?.columnId) {
        st.setDropPreview({ columnId: t.columnId, index: t.index });
        st.setExtractGhost(null);
    }
    else if (s.mode === 'child') {
        st.setDropPreview(null);
        st.setExtractGhost({ cardId: s.cardId, screenX: e.clientX, screenY: e.clientY });
    }
    else {
        st.setDropPreview(null);
    }
}
function onSessionUp(e: PointerEvent) {
    endSession(e);
}
function onSessionCancel() {
    cancelSessionSilently();
}
let resizeSession: {
    cardId: string;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
    minH: number;
    autoH: boolean;
    moved: boolean;
    hManualSet: boolean;
} | null = null;
function onResizeMove(e: PointerEvent) {
    if (!resizeSession)
        return;
    const r = resizeSession;
    const zoom = canvasHandle.zoom || 1;
    if (!r.moved) {
        if (Math.hypot(e.clientX - r.startX, e.clientY - r.startY) < 3)
            return;
        r.moved = true;
        useAppStore.getState().pushHistory();
    }
    const dx = (e.clientX - r.startX) / zoom;
    const dy = (e.clientY - r.startY) / zoom;
    const st = useAppStore.getState();
    if (r.autoH) {
        if (!r.hManualSet) {
            r.hManualSet = true;
            st.setCardMeta(r.cardId, { hManual: true }, false);
        }
        st.resizeCard(r.cardId, Math.max(MIN_W, r.startW + dx), Math.max(r.minH, r.startH + dy));
    }
    else {
        st.resizeCard(r.cardId, Math.max(MIN_W, r.startW + dx), Math.max(40, r.startH + dy));
    }
}
function onResizeUp() {
    window.removeEventListener('pointermove', onResizeMove);
    window.removeEventListener('pointerup', onResizeUp);
    window.removeEventListener('pointercancel', onResizeUp);
    resizeSession = null;
}
function pushOnce(key: string) {
    useAppStore.getState().pushHistoryTagged(key);
}
function blurEndEditing() {
    if (document.hasFocus())
        useAppStore.getState().setEditing(null);
}
function startTopDrag(e: React.PointerEvent, cardId: string, locked: boolean) {
    const st = useAppStore.getState();
    let ids = st.selection;
    if (e.shiftKey) {
        if (!ids.includes(cardId)) {
            st.toggleSelection(cardId);
            ids = useAppStore.getState().selection;
        }
    }
    else if (!ids.includes(cardId)) {
        st.setSelection([cardId]);
        ids = [cardId];
    }
    if (locked)
        return;
    const topIds = ids.includes(cardId) ? ids : [cardId];
    session = {
        mode: 'top',
        ids: topIds,
        cardId,
        boardId: boardIdOfCard(cardId) ?? undefined,
        startBox: selectionStartBox(topIds),
        appliedX: 0,
        appliedY: 0,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
    };
    window.addEventListener('pointermove', onSessionMove);
    window.addEventListener('pointerup', onSessionUp);
    window.addEventListener('pointercancel', onSessionCancel);
}
function startChildDrag(e: React.PointerEvent, cardId: string, columnId: string, locked: boolean) {
    const st = useAppStore.getState();
    st.setSelection([cardId]);
    if (locked)
        return;
    session = {
        mode: 'child',
        ids: [cardId],
        cardId,
        columnId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
    };
    window.addEventListener('pointermove', onSessionMove);
    window.addEventListener('pointerup', onSessionUp);
    window.addEventListener('pointercancel', onSessionCancel);
}
function contentHeightOf(shell: HTMLElement | null): number {
    if (!shell)
        return 40;
    const shellRect = shell.getBoundingClientRect();
    let bottom = 0;
    const pb = parseFloat(getComputedStyle(shell).paddingBottom) || 0;
    const walk = (el: HTMLElement) => {
        for (const child of Array.from(el.children) as HTMLElement[]) {
            const cs = getComputedStyle(child);
            if (cs.position === 'absolute' || cs.position === 'fixed')
                continue;
            if (child.className?.toString().includes('h-full') || cs.height === shellRect.height + 'px') {
                walk(child);
                continue;
            }
            const r = child.getBoundingClientRect();
            bottom = Math.max(bottom, r.bottom - shellRect.top);
        }
    };
    walk(shell);
    if (!bottom)
        bottom = shell.scrollHeight;
    return Math.max(52, Math.round(bottom + pb));
}
const tagTextMatchCache = new WeakMap<object, {
    tag: string;
    hit: boolean;
}>();
function cardHasTextTag(card: Card, tag: string): boolean {
    const d = card.data as {
        kind?: string;
        text?: string;
    };
    if ((d.kind !== 'note' && d.kind !== 'text') || !d.text)
        return false;
    const raw = d.text;
    const cached = tagTextMatchCache.get(card);
    if (cached && cached.tag === tag)
        return cached.hit;
    const marker = '#' + tag;
    let hit = false;
    const ti = raw.indexOf(marker);
    if (ti !== -1) {
        const after = ti + marker.length;
        const boundaryOk = ti <= 0 || /[\s("«]/.test(raw[ti - 1]);
        const tailOk = after >= raw.length || !/[A-Za-zА-Яа-яЁё0-9_\-]/.test(raw[after]);
        hit = boundaryOk && tailOk;
    }
    tagTextMatchCache.set(card, { tag, hit });
    return hit;
}
function startResize(e: React.PointerEvent, cardId: string, card: Card, autoH: boolean, minH: number) {
    e.stopPropagation();
    resizeSession = {
        cardId,
        startX: e.clientX,
        startY: e.clientY,
        startW: card.w,
        startH: card.h,
        minH: Math.max(40, minH),
        autoH,
        moved: false,
        hManualSet: card.hManual === true,
    };
    window.addEventListener('pointermove', onResizeMove);
    window.addEventListener('pointerup', onResizeUp);
    window.addEventListener('pointercancel', onResizeUp);
}
function startConnect(e: React.PointerEvent, cardId: string) {
    e.stopPropagation();
    e.preventDefault();
    const st = useAppStore.getState();
    const w = clientToWorld(e.clientX, e.clientY);
    if (!w)
        return;
    st.setConnecting({ from: cardId, x: w.x, y: w.y });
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
                const p = clientToWorld(e2.clientX, e2.clientY);
                if (p)
                    useAppStore.getState().setConnecting({ from: cardId, x: p.x, y: p.y });
                const els = document.elementsFromPoint(e2.clientX, e2.clientY);
                let hoverId: string | undefined;
                for (const el of els) {
                    const cand = el.closest('[data-card-id]') as HTMLElement | null;
                    if (cand && cand.dataset.cardId !== cardId) {
                        hoverId = cand.dataset.cardId;
                        break;
                    }
                }
                useAppStore.getState().setDropPreview(hoverId ? { cardId: hoverId } : null);
            });
    };
    const cancel = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        if (frame) {
            cancelAnimationFrame(frame);
            frame = 0;
        }
        const st2 = useAppStore.getState();
        st2.setDropPreview(null);
        st2.setConnecting(null);
    };
    const up = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        if (frame) {
            cancelAnimationFrame(frame);
            frame = 0;
        }
        const st2 = useAppStore.getState();
        st2.setDropPreview(null);
        const els = document.elementsFromPoint(ev.clientX, ev.clientY);
        let targetId: string | undefined;
        for (const el of els) {
            const cand = el.closest('[data-card-id]') as HTMLElement | null;
            if (cand && cand.dataset.cardId !== cardId) {
                targetId = cand.dataset.cardId;
                break;
            }
        }
        if (targetId) {
            useAppStore.getState().addConnection(cardId, targetId);
        }
        useAppStore.getState().setConnecting(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
}
const isHtmlContent = (s: string) => /^\s*<(p|div|h[1-6]|ul|ol|blockquote|pre|table|span)/i.test(s ?? '');
function unwrapStoredJson(s: string): string {
    let t = s ?? '';
    for (let i = 0; i < 2 && /^\s*"/.test(t) && t.includes('type'); i++) {
        try {
            const parsed = JSON.parse(t);
            if (typeof parsed === 'string') {
                t = parsed;
                continue;
            }
            break;
        }
        catch {
            break;
        }
    }
    return t;
}
const isJsonContent = (s: string) => {
    const t = unwrapStoredJson(s ?? '');
    return /^\s*\{\s*"/.test(t) && t.includes('"type":"doc"');
};
let pendingCaret: {
    cardId: string;
    x: number;
    y: number;
    block?: number;
} | null = null;
function titleFromContent(text: string): string {
    try {
        const j = JSON.parse(text) as {
            content?: Array<{
                content?: Array<{
                    text?: string;
                }>;
            }>;
        };
        for (const node of j.content ?? []) {
            const line = (node.content ?? []).map((t) => t.text ?? '').join('').trim();
            if (line)
                return line.slice(0, 120);
        }
        return 'Документ';
    }
    catch {
        const line = String(text ?? '').split('\n').map((s) => s.trim()).find(Boolean);
        return line ? line.slice(0, 120) : 'Документ';
    }
}
function plainTextToHtml(s: string): string {
    return s
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
        .join('');
}
function HtmlRichText({ html, boardId, onUnlink, pm }: {
    html: string;
    boardId?: string;
    onUnlink?: (href: string, label: string) => void;
    pm?: boolean;
}) {
    const onClick = (e: React.MouseEvent) => {
        const a = (e.target as HTMLElement).closest('a');
        if (!a)
            return;
        const tag = a.getAttribute('data-tag');
        if (tag && a.classList.contains('tag-link')) {
            e.preventDefault();
            e.stopPropagation();
            useAppStore.getState().setBottomPanel({ kind: 'tag', tag });
            return;
        }
        const href = a.getAttribute('href') ?? '';
        const label = a.textContent ?? '';
        if (e.altKey && onUnlink && href && (href.startsWith('#block:') || /^https?:\/\//i.test(href))) {
            e.preventDefault();
            e.stopPropagation();
            onUnlink(href, label);
            return;
        }
        if (href.startsWith('#block:') && boardId) {
            e.preventDefault();
            e.stopPropagation();
            focusCard(boardId, href.slice('#block:'.length));
        }
        else if (href && !href.startsWith('#')) {
            e.preventDefault();
            e.stopPropagation();
            copyLinkNotice(href);
        }
    };
    const clean = useMemo(() => DOMPurify.sanitize(html, {
        ALLOWED_ATTR: ['href', 'class', 'data-tag', 'style', 'src', 'alt', 'colspan', 'rowspan'],
        FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button'],
    }), [html]);
    return (<div className={pm ? 'rte-view rte-view-pm' : 'rte-view'} onClick={onClick} onDoubleClick={(e) => e.stopPropagation()}>
      <div dangerouslySetInnerHTML={{ __html: clean }}/>
    </div>);
}
const OrderedListNoAuto = OrderedList.extend({
    addInputRules() {
        return [];
    },
    addPasteRules() {
        return [];
    },
    addKeyboardShortcuts() {
        return {};
    },
});
function dominantFontFromPmDoc(doc: EditorView['state']['doc']): number | null {
    const counts = new Map<number, number>();
    doc.descendants((node) => {
        if (!node.isText || !node.text)
            return;
        const style = node.marks.find((m) => m.type.name === 'textStyle');
        const px = parseFloat(String(style?.attrs?.fontSize ?? ''));
        if (!Number.isFinite(px) || px <= 0)
            return;
        counts.set(px, (counts.get(px) ?? 0) + node.text!.length);
    });
    let best: number | null = null;
    let bestN = 0;
    for (const [px, n] of counts) {
        if (n > bestN) {
            bestN = n;
            best = px;
        }
    }
    return best;
}
function applyBlockKegl(view: EditorView) {
    const { state } = view;
    if (!state.selection.empty)
        return;
    const $pos = state.selection.$from;
    const ts = state.schema.marks.textStyle;
    if (!ts)
        return;
    if ($pos.marks().some((m) => m.type.name === 'textStyle' && m.attrs?.fontSize))
        return;
    const stored = state.storedMarks ?? [];
    if (stored.some((m) => m.type.name === 'textStyle' && m.attrs?.fontSize))
        return;
    const dom = dominantFontFromPmDoc(state.doc);
    if (!dom)
        return;
    const marks = [...stored.filter((m) => m.type.name !== 'textStyle'), ts.create({ fontSize: `${dom}px` })];
    view.dispatch(state.tr.setStoredMarks(marks));
}
export function stepKegl(view: EditorView, dir: -1 | 0 | 1) {
    const { state } = view;
    const sel = state.selection;
    const ranges: {
        from: number;
        to: number;
    }[] = [];
    if (!sel.empty) {
        ranges.push({ from: sel.from, to: sel.to });
    }
    else {
        state.doc.descendants((node, pos) => {
            if (node.isText && node.text?.trim())
                ranges.push({ from: pos, to: pos + node.text!.length });
        });
    }
    if (!ranges.length)
        return true;
    const ts = state.schema.marks.textStyle;
    if (!ts)
        return true;
    let cur = NaN;
    const at = state.doc.nodeAt(sel.from);
    if (at)
        cur = parseFloat(String(at.marks.find((m) => m.type.name === 'textStyle')?.attrs?.fontSize ?? ''));
    if (!Number.isFinite(cur) || cur <= 0)
        cur = dominantFontFromPmDoc(state.doc) ?? 14;
    let next: number | null;
    if (dir === 0) {
        next = null;
    }
    else {
        const idx = FONT_STEPS.findIndex((v) => v >= cur);
        const ni = (idx === -1 ? 2 : idx) + dir;
        next = FONT_STEPS[Math.max(0, Math.min(FONT_STEPS.length - 1, ni))];
        if (next === cur && dir < 0)
            next = null;
    }
    const tr = state.tr;
    for (const r of ranges) {
        if (next)
            tr.addMark(r.from, r.to, ts.create({ fontSize: `${next}px` }));
        else
            tr.removeMark(r.from, r.to, ts);
    }
    view.dispatch(tr.scrollIntoView());
    applyBlockKegl(view);
    return true;
}
function TiptapEditor({ cardId, kind, initial, onEscape }: {
    cardId: string;
    kind: 'note' | 'text' | 'document';
    initial: string;
    onEscape?: () => void;
}) {
    const pendingRef = useRef<string | null>(null);
    const activeEditorRef = useRef<Editor | null>(null);
    const [askDoc, setAskDoc] = useState(false);
    const pendingPasteRef = useRef<string | null>(null);
    const timerRef = useRef<number | null>(null);
    const commitRef = useRef<() => void>(() => { });
    const insertPlainPaste = (plain: string) => {
        const lines = plain.split(/\n+/).map((p) => p.trim()).filter(Boolean);
        if (lines.length > 1) {
            const content = lines
                .map((p) => '<p>' + p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</p>')
                .join('');
            editor?.chain().focus().insertContent(content).run();
        }
        else {
            editor?.chain().focus().insertContent(plain).run();
        }
    };
    const editor = useEditor({
        immediatelyRender: true,
        extensions: [
            StarterKit.configure({
                heading: { levels: [1, 2, 3] },
                orderedList: false,
                link: { openOnClick: false, autolink: true },
            }),
            OrderedListNoAuto,
            TextStyle,
            FontSize,
            TextAlign.configure({ types: ['heading', 'paragraph'] }),
            Placeholder.configure({
                placeholder: kind === 'note' ? 'Введите текст…' : 'Введите текст…',
            }),
        ],
        content: isJsonContent(initial)
            ? JSON.parse(initial)
            : isHtmlContent(initial)
                ? initial
                : plainTextToHtml(initial ?? ''),
        editorProps: {
            attributes: {
                class: 'rte-content',
                'data-nodrag': 'true',
                spellcheck: 'true',
            },
            handleKeyDown: (view, event) => {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    commitRef.current();
                    if (kind === 'document' && onEscape) {
                        onEscape();
                        return true;
                    }
                    useAppStore.getState().setEditing(null);
                    return true;
                }
                if (event.key === 'Delete') {
                    const emptyDoc = view.state.doc.childCount <= 1 && view.state.doc.textContent === '';
                    if (emptyDoc) {
                        event.preventDefault();
                        const st = useAppStore.getState();
                        st.setEditing(null);
                        st.deleteCards([cardId]);
                        return true;
                    }
                }
                if ((event.ctrlKey || event.metaKey) && event.code === 'KeyA') {
                    event.preventDefault();
                    event.stopPropagation();
                    editor?.commands.selectAll();
                    return true;
                }
                if ((event.ctrlKey || event.metaKey) && event.altKey) {
                    const { code } = event;
                    if (code === 'Equal' || code === 'NumpadAdd') {
                        event.preventDefault();
                        return stepKegl(view, 1);
                    }
                    if (code === 'Minus' || code === 'NumpadSubtract') {
                        event.preventDefault();
                        return stepKegl(view, -1);
                    }
                    if (code === 'Digit0') {
                        event.preventDefault();
                        return stepKegl(view, 0);
                    }
                }
                return false;
            },
            handleClick: (view, pos, event) => {
                if (!event.altKey)
                    return false;
                try {
                    const { state } = view;
                    const $pos = state.doc.resolve(pos);
                    const linkMark = $pos.marks().find((m) => m.type.name === 'link');
                    if (!linkMark)
                        return false;
                    const range = getMarkRange($pos, linkMark.type);
                    const from = range ? range.from : pos;
                    const to = range ? range.to : pos + 1;
                    view.dispatch(state.tr.removeMark(from, to, linkMark.type));
                    applyBlockKegl(view);
                    toast({ title: 'Ссылка убрана' });
                    return true;
                }
                catch {
                    return false;
                }
            },
            handlePaste: (view, event) => {
                const cd = event.clipboardData;
                if (!cd)
                    return false;
                const plain = (cd.getData('text/plain') ?? '').replace(/\r\n/g, '\n').trim();
                if (!plain.trim())
                    return false;
                event.preventDefault();
                if (kind !== 'document' && plain.length > 1000) {
                    pendingPasteRef.current = plain;
                    setAskDoc(true);
                    return true;
                }
                insertPlainPaste(plain);
                applyBlockKegl(view);
                return true;
            },
        },
        onCreate: ({ editor: ed }) => {
            applyBlockKegl(ed.view);
            activeEditorRef.current = ed;
            setActiveTextEditor(ed);
        },
        onDestroy: () => {
            clearActiveTextEditor(activeEditorRef.current);
            activeEditorRef.current = null;
        },
        onTransaction: () => bumpTextFormat(),
        onSelectionUpdate: ({ editor: ed }) => {
            applyBlockKegl(ed.view);
            bumpTextFormat();
        },
        onUpdate: ({ editor }) => {
            const text = editor.getText();
            if (/^\[[ x]\]?\s*$/i.test(text)) {
                const st = useAppStore.getState();
                st.updateCardData(cardId, {
                    kind: 'todo',
                    items: [{ id: uid(), text: '', done: /[x]/i.test(text) }],
                });
                st.setEditing(null);
                st.setSelection([cardId]);
                return;
            }
            pendingRef.current = editor.isEmpty ? '' : JSON.stringify(editor.getJSON());
            if (timerRef.current)
                clearTimeout(timerRef.current);
            timerRef.current = window.setTimeout(() => commitRef.current(), 700);
        },
        onBlur: () => {
            commitRef.current();
            blurEndEditing();
        },
    }, [cardId, kind]);
    useEffect(() => {
        // commit-замыкание должно видеть свежий рендер: обновляем его после
        // коммита, а не во время render-фазы (рефы в рендере трогать нельзя).
        commitRef.current = () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
                timerRef.current = null;
            }
            if (pendingRef.current === null)
                return;
            const content = pendingRef.current;
            pendingRef.current = null;
            const st = useAppStore.getState();
            st.pushHistoryTagged(`tiptap:${cardId}`);
            const card = st.boards[st.breadcrumb[st.breadcrumb.length - 1]]?.cards.find((c) => c.id === cardId);
            if (kind === 'document') {
                const doc = card?.data.kind === 'document' ? card.data : null;
                const autoTitle = doc ? titleFromContent(doc.text) : '';
                const cur = doc?.title ?? '';
                const keepManual = !!cur && cur !== 'Документ' && cur !== autoTitle;
                st.updateCardData(cardId, { kind: 'document', text: content, title: keepManual ? cur : titleFromContent(content) });
            }
            else if (kind === 'note') {
                st.updateCardData(cardId, { kind: 'note', text: content, color: card?.data.kind === 'note' ? card.data.color : 'yellow' });
            }
            else {
                st.updateCardData(cardId, { kind: 'text', text: content });
            }
        };
    });
    useEffect(() => {
        if (!editor)
            return;
        const t = setTimeout(() => {
            if (pendingCaret && pendingCaret.cardId === cardId) {
                try {
                    const pos = editor.view.posAtCoords({ left: pendingCaret.x, top: pendingCaret.y });
                    const { doc } = editor.state;
                    let blockSel: {
                        from: number;
                        to: number;
                    } | null = null;
                    if (pendingCaret.block !== undefined && doc.childCount > 0) {
                        const idx = Math.min(Math.max(0, pendingCaret.block), doc.childCount - 1);
                        let offset = 0;
                        for (let k = 0; k < idx; k++)
                            offset += doc.child(k).nodeSize;
                        const node = doc.child(idx);
                        if (node.isTextblock) {
                            blockSel = { from: offset + 1, to: offset + 1 + node.content.size };
                        }
                        else if (node.firstChild?.isTextblock) {
                            blockSel = { from: offset + 2, to: offset + 2 + node.firstChild.content.size };
                        }
                    }
                    if (blockSel) {
                        editor.chain().focus().setTextSelection(blockSel).run();
                    }
                    else {
                        editor.commands.focus(pos?.pos ?? 'end');
                    }
                }
                catch {
                    editor.commands.focus('end');
                }
                pendingCaret = null;
            }
            else if (kind === 'document') {
                editor.commands.focus('start');
            }
            else {
                editor.commands.focus('end');
            }
        }, 0);
        return () => {
            clearTimeout(t);
            commitRef.current();
        };
    }, [editor, cardId, kind]);
    if (!editor)
        return null;
    return (<div data-nodrag className="w-full rte-wrapper" onPointerDown={(e) => e.stopPropagation()}>
      <EditorContent editor={editor}/>
      {askDoc
            ? createPortal(<div className="fixed inset-0 z-[60] flex items-center justify-center" style={{
                    pointerEvents: 'none',
                    backdropFilter: 'blur(4px) saturate(115%)',
                    WebkitBackdropFilter: 'blur(4px) saturate(115%)',
                }}>

              <div data-nodrag className="fmt-question rounded-lg border border-[var(--panel-border)] bg-[var(--panel-bg)] py-1 shadow-[var(--menu-shadow)]" style={{ pointerEvents: 'auto', minWidth: 200 }} onPointerDown={(e) => e.stopPropagation()}>
                <div className="border-b border-[var(--panel-border)] px-3.5 pb-1.5 pt-2 text-[13px] font-bold uppercase tracking-[0.08em]" style={{ color: 'var(--text-main)', fontFamily: 'var(--font-plex), system-ui, sans-serif' }}>
                  Документ?
                </div>
                <button type="button" className="flex w-full cursor-pointer items-center px-3.5 py-[7px] text-left text-[13px] transition-colors hover:bg-[var(--hover-bg)]" style={{ color: 'var(--text-main)' }} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => {
                    setAskDoc(false);
                    const pasted = pendingPasteRef.current;
                    pendingPasteRef.current = null;
                    if (!pasted)
                        return;
                    commitRef.current();
                    useAppStore.getState().makeDocument(cardId, pasted);
                    useAppStore.getState().setEditing(null);
                }}>
                  Так точно
                </button>
                <button type="button" className="flex w-full cursor-pointer items-center px-3.5 py-[7px] text-left text-[13px] transition-colors hover:bg-[var(--hover-bg)]" style={{ color: 'var(--text-main)' }} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => {
                    setAskDoc(false);
                    const pasted = pendingPasteRef.current;
                    pendingPasteRef.current = null;
                    if (!pasted)
                        return;
                    insertPlainPaste(pasted);
                    if (editor)
                        applyBlockKegl(editor.view);
                }}>
                  Не надо
                </button>
              </div>
            </div>, document.body)
            : null}
    </div>);
}
function DocumentGlyph({ icon }: {
    icon?: string;
}) {
    // Документ без своей иконки: дефолт — классический «лист с текстом»
    // (Lucide FileText). Персональная иконка: picon, Lucide-имя или эмодзи.
    if (icon) {
        if (isPiconRef(icon)) {
            return (<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-main)' }}>
          <PiconGlyph name={piconName(icon)} size={64} style={{ width: 'min(56%, 96px)', height: 'auto' }}/>
        </div>);
        }
        if (/^[A-Za-z][\w-]*$/.test(icon)) {
            return (<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-main)' }}>
          <EntityIconGlyph name={icon} size={72} strokeWidth={1.1} style={{ width: 'min(56%, 96px)', height: 'auto' }}/>
        </div>);
        }
        return (<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'min(44px, 40%)', lineHeight: 1 }} aria-hidden>
          {icon}
        </div>);
    }
    return (<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-main)' }}>
      <EntityIconGlyph name="FileText" size={72} strokeWidth={1.1} style={{ width: 'min(56%, 96px)', height: 'auto' }}/>
    </div>);
}
function DocumentWindow({ cardId, text, title, onClose }: {
    cardId: string;
    text: string;
    title: string;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState(title || '');
    useEffect(() => {
        // Синхронизация черновика с внешним prop title (переименование).
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setDraft(title || '');
    }, [title]);
    useEffect(() => {
        const h = (e: KeyboardEvent) => {
            if (e.key === 'Escape')
                onClose();
        };
        window.addEventListener('keydown', h);
        return () => window.removeEventListener('keydown', h);
    }, [onClose]);
    const saveTitle = () => {
        const st = useAppStore.getState();
        const board = st.boards[st.breadcrumb[st.breadcrumb.length - 1]];
        const card = board?.cards.find((c) => c.id === cardId);
        if (!card || card.data.kind !== 'document')
            return;
        const next = draft.trim();
        if ((card.data.title ?? '') === next)
            return;
        st.updateCardData(cardId, { kind: 'document', text: card.data.text, title: next || 'Документ' });
    };
    return (<>
      <div aria-hidden className="fixed inset-0 z-[24]" style={{
            background: 'transparent',
            backdropFilter: 'blur(7px) saturate(115%)',
            WebkitBackdropFilter: 'blur(7px) saturate(115%)',
        }} onPointerDown={(e) => {
            e.stopPropagation();
            onClose();
        }}/>
      <div className="fixed z-[25] flex flex-col overflow-hidden rounded-[var(--radius-panel)] border" style={{
            left: 0,
            right: 0,
            top: 14,
            bottom: 48,
            margin: '0 auto',
            width: 'min(720px, 92vw)',
            background: 'var(--panel-bg)',
            borderColor: 'var(--panel-border)',
            boxShadow: 'var(--menu-shadow)',
            fontFamily: 'var(--app-font), system-ui, sans-serif',
        }}>
        <div className="flex shrink-0 items-center border-b px-4 py-2" style={{ borderColor: 'var(--panel-border)' }}>
          <input data-nodrag aria-label="Название документа" className="min-w-0 flex-1 cursor-text truncate bg-transparent outline-none" style={{
            color: 'var(--text-main)',
            fontFamily: 'var(--app-font), system-ui, sans-serif',
            fontWeight: 600,
            fontSize: 20,
        }} placeholder="Название…" value={draft} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => setDraft(e.target.value)} onBlur={saveTitle} onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' || e.key === 'Escape') {
                e.preventDefault();
                saveTitle();
                e.currentTarget.blur();
            }
        }}/>
        </div>
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <TiptapEditor cardId={cardId} kind="document" initial={text} onEscape={onClose}/>
        </div>
      </div>
    </>);
}
const jsonToHtmlCache = new Map<string, string | null>();
function jsonToHtml(json: string): string | null {
    const cached = jsonToHtmlCache.get(json);
    if (cached !== undefined)
        return cached;
    let out: string | null = null;
    try {
        const html = generateHTML(JSON.parse(unwrapStoredJson(json)), [
            StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false } }),
            TextStyle,
            FontSize,
            TextAlign.configure({ types: ['heading', 'paragraph'] }),
        ]);
        out = linkifyTagHtml(html);
    }
    catch {
        out = null;
    }
    if (jsonToHtmlCache.size > 400)
        jsonToHtmlCache.clear();
    jsonToHtmlCache.set(json, out);
    return out;
}
const TAG_TOKEN_RE = /#([A-Za-zА-Яа-яЁё0-9_]+(?:\/[A-Za-zА-Яа-яЁё0-9_]+)*)/g;
const linkifyCache = new Map<string, string>();
function linkifyTagHtml(html: string): string {
    if (!html || html.indexOf('#') === -1)
        return html;
    const cached = linkifyCache.get(html);
    if (cached !== undefined)
        return cached;
    try {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
        const targets: {
            node: Text;
            frag: DocumentFragment;
        }[] = [];
        let node: Text | null;
        while ((node = walker.nextNode() as Text | null)) {
            const text = node.nodeValue ?? '';
            const p = node.parentElement;
            if (!p || p.closest('a, pre, code'))
                continue;
            TAG_TOKEN_RE.lastIndex = 0;
            if (!TAG_TOKEN_RE.test(text))
                continue;
            const frag = doc.createDocumentFragment();
            let last = 0;
            TAG_TOKEN_RE.lastIndex = 0;
            let m: RegExpExecArray | null;
            while ((m = TAG_TOKEN_RE.exec(text)) !== null) {
                const start = m.index;
                const prev = start > 0 ? text[start - 1] : '';
                if (prev && !/[\s(«"']/.test(prev))
                    continue;
                if (start > last)
                    frag.appendChild(doc.createTextNode(text.slice(last, start)));
                const a = doc.createElement('a');
                a.className = 'tag-link';
                a.setAttribute('data-tag', m[1]);
                a.setAttribute('href', '#');
                a.textContent = m[0];
                frag.appendChild(a);
                last = start + m[0].length;
            }
            if (last < text.length)
                frag.appendChild(doc.createTextNode(text.slice(last)));
            targets.push({ node, frag });
        }
        for (const t of targets)
            t.node.parentNode?.replaceChild(t.frag, t.node);
        const out = doc.body.innerHTML;
        if (linkifyCache.size > 400)
            linkifyCache.clear();
        linkifyCache.set(html, out);
        return out;
    }
    catch {
        return html;
    }
}
function MarkdownView({ text, boardId, onUnlink }: {
    text: string;
    boardId?: string;
    onUnlink?: (href: string, label: string) => void;
}) {
    return (<div className="md-body break-words">
      <ReactMarkdown components={{
            a: ({ href, children, ...props }) => {
                if (href && href.startsWith('#block:') && boardId) {
                    const targetId = href.slice('#block:'.length);
                    return (<a href="#" className="block-link" onClick={(e) => {
                            if (e.altKey && onUnlink) {
                                e.preventDefault();
                                e.stopPropagation();
                                onUnlink(href, e.currentTarget.textContent ?? '');
                                return;
                            }
                            e.preventDefault();
                            if (boardId)
                                focusCard(boardId, targetId);
                        }}>
                  {children}
                </a>);
                }
                return (<a {...props} href={href} onClick={(e) => {
                        if (e.altKey && onUnlink && href && /^https?:\/\//i.test(href)) {
                            e.preventDefault();
                            e.stopPropagation();
                            onUnlink(href, e.currentTarget.textContent ?? '');
                            return;
                        }
                        if (!href)
                            return;
                        e.preventDefault();
                        copyLinkNotice(href);
                    }}>
                {children}
              </a>);
            },
        }}>
        {text}
      </ReactMarkdown>
    </div>);
}
function NoteTextWithLinks({ text, boardId, onUnlink }: {
    text: string;
    boardId?: string;
    onUnlink?: (href: string, label: string) => void;
}) {
    if (!boardId)
        return <>{text}</>;
    const parts: React.ReactNode[] = [];
    const re = /\[([^\]]+)\]\(#block:([\w-]+)\)|(^|[\s(])#([A-Za-zА-Яа-яЁё0-9_-]+(?:\/[A-Za-zА-Яа-яЁё0-9_-]+)*)/g;
    let last = 0;
    let m: RegExpExecArray | null;
    let key = 0;
    while ((m = re.exec(text)) !== null) {
        if (m.index > last)
            parts.push(text.slice(last, m.index));
        if (m[2]) {
            const targetId = m[2];
            const labelText = m[1] ?? '';
            parts.push(<a key={'l' + key++} href="#" className="block-link" onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.altKey && onUnlink) {
                        onUnlink(`#block:${targetId}`, labelText);
                        return;
                    }
                    focusCard(boardId, targetId);
                }}>
          {m[1]}
        </a>);
            last = m.index + m[0].length;
        }
        else {
            const pre = m[3] ?? '';
            const tag = m[4];
            const tagStart = m.index + pre.length;
            if (m.index + pre.length > last)
                parts.push(text.slice(last, m.index + pre.length));
            parts.push(<a key={'t' + key++} href="#" className="tag-link" onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    useAppStore.getState().setBottomPanel({ kind: 'tag', tag });
                }}>
          #{tag}
        </a>);
            last = tagStart + 1 + tag.length;
        }
    }
    if (last < text.length)
        parts.push(text.slice(last));
    return <>{parts}</>;
}
function PlainNoteText({ text, boardId, onUnlink }: {
    text: string;
    boardId?: string;
    onUnlink?: (href: string, label: string) => void;
}) {
    const paras = (text ?? '').split(/\n{2,}/);
    return (<div className="rte-view rte-view-pm">
      {paras.map((p, i) => (<p key={i}>
          <NoteTextWithLinks text={p} boardId={boardId} onUnlink={onUnlink}/>
        </p>))}
    </div>);
}
function TodoRow({ card, item, index, inputRef, }: {
    card: Card;
    item: TodoItem;
    index: number;
    inputRef: (el: HTMLInputElement | null) => void;
}) {
    const items = card.data.kind === 'todo' ? card.data.items : [];
    const [repeatOpen, setRepeatOpen] = useState(false);
    const [repeatKind, setRepeatKind] = useState<string>(item.repeat?.kind ?? 'none');
    const [everyN, setEveryN] = useState(item.repeat?.kind === 'daily' ? item.repeat.everyN
        : item.repeat?.kind === 'weekly' ? item.repeat.everyNWeeks
            : item.repeat?.kind === 'nthWeekday' ? item.repeat.everyNMonths
                : item.repeat?.kind === 'monthlyDay' ? item.repeat.everyNMonths
                    : 1);
    const [nth, setNth] = useState(item.repeat?.kind === 'nthWeekday' ? item.repeat.nth : 1);
    const [weekday, setWeekday] = useState(item.repeat?.kind === 'weekly' || item.repeat?.kind === 'nthWeekday' ? item.repeat.weekday : 1);
    const [delayVal, setDelayVal] = useState(1);
    const [delayUnit, setDelayUnit] = useState<'m' | 'h' | 'd'>('d');
    const [afterBase, setAfterBase] = useState('');
    const [yearlyMonth, setYearlyMonth] = useState(new Date().getMonth());
    const [yearlyDay, setYearlyDay] = useState(1);
    const [dayOfMonth, setDayOfMonth] = useState(item.due ? Number(item.due.slice(8, 10)) : new Date().getDate());
    const setItems = (next: TodoItem[], push = false) => {
        if (push)
            pushOnce(`todo:${card.id}:${item.id}`);
        const title = card.data.kind === 'todo' ? card.data.title ?? '' : '';
        useAppStore.getState().updateCardData(card.id, { kind: 'todo', title, items: next });
    };
    const patch = (p: Partial<TodoItem>) => setItems(items.map((it, i) => (i === index ? { ...it, ...p } : it)), true);
    const activeDue = (() => {
        const r = item.repeat;
        if (!r || r.kind === 'none' || !item.due)
            return item.due;
        const lastDone = item.doneDates?.length ? item.doneDates[item.doneDates.length - 1] : null;
        if (!lastDone)
            return item.due;
        return nextOccurrence(r, lastDone) ?? item.due;
    })();
    const isDoneNow = item.repeat && item.repeat.kind !== 'none'
        ? (activeDue ? (item.doneDates ?? []).includes(activeDue) : false)
        : item.done;
    const toggleDone = () => {
        if (item.repeat && item.repeat.kind !== 'none' && activeDue) {
            const dates = item.doneDates ?? [];
            patch({
                doneDates: dates.includes(activeDue) ? dates.filter((d) => d !== activeDue) : [...dates, activeDue],
            });
        }
        else {
            patch({ done: !item.done });
        }
    };
    const saveRepeat = () => {
        const due = item.due ?? dateKey(new Date());
        let repeat: ItemRepeat = { kind: 'none' };
        if (repeatKind === 'daily')
            repeat = { kind: 'daily', everyN: Math.max(1, everyN) };
        else if (repeatKind === 'weekly')
            repeat = { kind: 'weekly', everyNWeeks: Math.max(1, everyN), weekday };
        else if (repeatKind === 'nthWeekday')
            repeat = { kind: 'nthWeekday', everyNMonths: Math.max(1, everyN), nth, weekday };
        else if (repeatKind === 'monthlyDay')
            repeat = { kind: 'monthlyDay', everyNMonths: Math.max(1, everyN), day: Math.max(1, dayOfMonth) };
        else if (repeatKind === 'yearly')
            repeat = { kind: 'yearly', month: yearlyMonth, day: Math.max(1, yearlyDay) };
        else if (repeatKind === 'after') {
            const minutes = delayUnit === 'm' ? delayVal : delayUnit === 'h' ? delayVal * 60 : delayVal * 1440;
            repeat = { kind: 'after', base: afterBase, delayMinutes: minutes };
        }
        patch({ repeat, due: repeat.kind === 'none' ? item.due : due });
        setRepeatOpen(false);
    };
    const otherItems = items.filter((it, i) => i !== index && it.text.trim());
    const overdue = activeDue && activeDue < dateKey(new Date()) && !isDoneNow;
    return (<div data-child-row>
      <div className="group/item flex items-start gap-2 rounded" data-child-row>
        <button data-nodrag aria-label={isDoneNow ? 'Отметить как невыполненную' : 'Отметить как выполненную'} className="todo-check mt-[3px] flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-[3px] border-[1.5px]" style={{
            borderColor: isDoneNow ? 'var(--accent)' : 'var(--text-faint)',
            background: isDoneNow ? 'var(--accent)' : 'transparent',
        }} onClick={(e) => {
            e.stopPropagation();
            pushOnce(`todo:${card.id}:${item.id}`);
            toggleDone();
        }} onPointerDown={(e) => e.stopPropagation()}>
          {isDoneNow ? <Check size={11} color="#fff" strokeWidth={3}/> : null}
        </button>
        <div className="min-w-0 flex-1">
          <input ref={inputRef} data-nodrag className="min-w-0 w-full border-0 bg-transparent p-0 outline-none" style={{
            fontSize: 'calc(13.5px * var(--content-scale))',
            lineHeight: 1.45,
            color: isDoneNow ? 'var(--text-muted)' : overdue ? '#c92a2a' : 'var(--text-main)',
            textDecoration: isDoneNow ? 'line-through' : 'none',
        }} value={item.text} data-todo-id={item.id} placeholder="Новый пункт" onChange={(e) => setItems(items.map((it, i) => (i === index ? { ...it, text: e.target.value } : it)), true)} onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
                e.preventDefault();
                const newId = uid();
                const next = [...items];
                next.splice(index + 1, 0, { id: newId, text: '', done: false });
                setItems(next, true);
                setTimeout(() => {
                    const el = document.querySelector<HTMLInputElement>(`input[data-todo-id="${newId}"]`);
                    el?.focus();
                }, 30);
            }
            else if (e.key === 'Backspace' && item.text === '' && items.length > 1) {
                e.preventDefault();
                setItems(items.filter((_, i) => i !== index), true);
                useAppStore.getState().pruneAfterRepeats();
            }
        }}/>
          {activeDue ? (<div className="flex items-center gap-1 text-[10.5px]" style={{ color: overdue ? '#c92a2a' : 'var(--text-muted)' }}>
              <Clock size={10}/>
              {overdue ? 'просрочено: ' : 'срок: '}
              {activeDue}
              {item.repeat && item.repeat.kind !== 'none' ? ' · ' + describeItemRepeat(item.repeat) : null}
            </div>) : null}
        </div>
        <button data-nodrag aria-label="Срок и повтор" className="mt-[2px] flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] opacity-0 hover:bg-[var(--hover-bg)] group-hover/item:opacity-100" onClick={(e) => {
            e.stopPropagation();
            setRepeatOpen((v) => !v);
        }} onPointerDown={(e) => e.stopPropagation()}>
          <Clock size={12}/>
        </button>
        <button data-nodrag aria-label="Удалить пункт" className="mt-[2px] flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] pointer-events-none opacity-0 hover:bg-[var(--hover-bg)] group-hover/item:pointer-events-auto group-hover/item:opacity-100" onClick={(e) => {
            e.stopPropagation();
            setItems(items.filter((_, i) => i !== index), true);
            useAppStore.getState().pruneAfterRepeats();
        }} onPointerDown={(e) => e.stopPropagation()}>
          <X size={12}/>
        </button>
      </div>

      {repeatOpen ? (<div className="repeat-form" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <div className="flex flex-wrap items-center gap-1.5">
            <input type="date" value={item.due ?? dateKey(new Date())} onChange={(e) => patch({ due: e.target.value })} className="rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-2 py-1 text-[12px] text-[var(--text-main)] outline-none"/>
            <select value={repeatKind} onChange={(e) => setRepeatKind(e.target.value)} className="rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-2 py-1 text-[12px] text-[var(--text-main)] outline-none">
              <option value="none">Без повтора</option>
              <option value="daily">Ежедневно</option>
              <option value="weekly">Еженедельно</option>
              <option value="nthWeekday">Каждый k-й день недели месяца</option>
              <option value="monthlyDay">Каждое N-е число месяца</option>
              <option value="yearly">Ежегодно</option>
              <option value="after">После другой задачи</option>
            </select>
            {repeatKind === 'daily' ? (<span className="flex items-center gap-1 text-[12px] text-[var(--text-secondary)]">
                каждые <input type="number" min={1} value={everyN} onChange={(e) => setEveryN(Number(e.target.value) || 1)} className="w-14 rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]"/> дня
              </span>) : null}
            {repeatKind === 'weekly' ? (<span className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                каждые
                <input type="number" min={1} value={everyN} onChange={(e) => setEveryN(Number(e.target.value) || 1)} className="w-14 rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]"/>
                нед. по
                <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} className="rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]">
                  {['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'].map((w, i) => (<option key={i} value={i}>{w}</option>))}
                </select>
              </span>) : null}
            {repeatKind === 'nthWeekday' ? (<span className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                каждый
                <select value={nth} onChange={(e) => setNth(Number(e.target.value))} className="rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]">
                  {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}-й</option>)}
                  <option value={-1}>последний</option>
                </select>
                <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} className="rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]">
                  {['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'].map((w, i) => (<option key={i} value={i}>{w}</option>))}
                </select>
                месяца, каждые
                <input type="number" min={1} value={everyN} onChange={(e) => setEveryN(Number(e.target.value) || 1)} className="w-14 rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]"/>
                мес
              </span>) : null}
            {repeatKind === 'monthlyDay' ? (<span className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                число
                <input type="number" min={1} max={31} value={dayOfMonth} onChange={(e) => setDayOfMonth(Number(e.target.value) || 1)} className="w-14 rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]"/>
                , каждые
                <input type="number" min={1} value={everyN} onChange={(e) => setEveryN(Number(e.target.value) || 1)} className="w-14 rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]"/>
                мес
              </span>) : null}
            {repeatKind === 'yearly' ? (<span className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                <select value={yearlyMonth} onChange={(e) => setYearlyMonth(Number(e.target.value))} className="rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]">
                  {['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'].map((m, i) => (<option key={i} value={i}>{m}</option>))}
                </select>
                <input type="number" min={1} max={31} value={yearlyDay} onChange={(e) => setYearlyDay(Number(e.target.value) || 1)} className="w-14 rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]"/>
              </span>) : null}
            {repeatKind === 'after' ? (<span className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                после
                <select value={afterBase} onChange={(e) => setAfterBase(e.target.value)} className="max-w-[220px] rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]">
                  <option value="">— выбрать —</option>
                  <option value={'alarm:' + card.id}>срока этого блока</option>
                  {otherItems.map((it) => (<option key={it.id} value={'item:' + card.id + ':' + it.id}>
                      пункта «{(it.text || 'пункт').slice(0, 24)}»
                    </option>))}
                </select>
                через
                <input type="number" min={1} value={delayVal} onChange={(e) => setDelayVal(Number(e.target.value) || 1)} className="w-14 rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]"/>
                <select value={delayUnit} onChange={(e) => setDelayUnit(e.target.value as 'm' | 'h' | 'd')} className="rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-1.5 py-1 text-[var(--text-main)]">
                  <option value="m">мин</option>
                  <option value="h">час.</option>
                  <option value="d">дн.</option>
                </select>
              </span>) : null}
          </div>
          <div className="mt-1.5 flex gap-1.5">
            <button className="repeat-save" onClick={() => saveRepeat()}>Сохранить</button>
            <button className="repeat-clear" onClick={() => {
                patch({ repeat: { kind: 'none' }, doneDates: [] });
                setRepeatKind('none');
                setRepeatOpen(false);
            }}>
              Убрать срок
            </button>
          </div>
        </div>) : null}
    </div>);
}
function StateBadges({ card, due }: {
    card: Card;
    due: boolean;
}) {
    const chips: React.ReactNode[] = [];
    if (card.locked) {
        chips.push(<Hint key="lock" label="Расположение заблокировано" side="top">
        <span className="state-badge">
          <Lock size={9} strokeWidth={2.4}/>
        </span>
      </Hint>);
    }
    if (card.status === 'urgent') {
        chips.push(<Hint key="urgent" label="Срочно" side="top">
        <span className="state-badge status-urgent">!</span>
      </Hint>);
    }
    if (card.status === 'actual') {
        chips.push(<Hint key="actual" label="Актуально" side="top">
        <span className="state-badge status-actual"><span className="diode diode-glow"/></span>
      </Hint>);
    }
    if (card.status === 'done') {
        chips.push(<Hint key="done" label="Выполнено" side="top">
        <span className="state-badge status-done"><span className="diode"/></span>
      </Hint>);
    }
    if (card.alarmAt) {
        chips.push(<Hint key="alarm" label={due ? `Срок наступил (${formatAlarm(card.alarmAt)})` : `Срок: ${formatAlarm(card.alarmAt)}`} side="top">
        <span className={'state-badge' + (due ? ' is-due' : '')}>
          <BellRing size={10} strokeWidth={2.2}/>
        </span>
      </Hint>);
    }
    if (!chips.length)
        return null;
    return <div className="state-badges">{chips}</div>;
}
function IconChip({ icon, small, onClick, }: {
    icon?: string;
    small?: boolean;
    onClick: () => void;
}) {
    return (<Hint label={icon ? 'Изменить иконку' : 'Задать иконку'} side="top">
      <button data-nodrag data-icon-chip className={'icon-chip' + (small ? ' icon-chip-sm' : '')} onClick={(e) => {
            e.stopPropagation();
            onClick();
        }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        {icon ? <CardIconGlyph icon={icon} size={small ? 12 : 14}/> : <Smile size={small ? 12 : 14} strokeWidth={1.8}/>}
      </button>
    </Hint>);
}
function AlarmPanel({ value, onSave, onClose, }: {
    value: string | null;
    onSave: (v: string | null) => void;
    onClose: () => void;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const [draft, setDraft] = useState(value ?? nowToLocalInput());
    useEffect(() => {
        const onDown = (ev: PointerEvent) => {
            const t = ev.target;
            if (!(t instanceof Node))
                return;
            if (ref.current?.contains(t))
                return;
            if (t instanceof Element && t.closest('[data-meta-alarm]'))
                return;
            onClose();
        };
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key === 'Escape')
                onClose();
        };
        window.addEventListener('pointerdown', onDown, true);
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('pointerdown', onDown, true);
            window.removeEventListener('keydown', onKey);
        };
    }, [onClose]);
    return (<div ref={ref} data-nodrag className="alarm-panel" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1.5" style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-main)' }}>
        <AlarmClock size={13}/>
        Срок
      </div>
      <div style={{ fontSize: 10.5, lineHeight: 1.4, color: 'var(--text-muted)', marginTop: 3 }}>
        С этого времени блок подсвечивается как дедлайн
      </div>
      <input type="datetime-local" className="alarm-input" value={draft} autoFocus onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
                e.preventDefault();
                onSave(draft || null);
            }
        }}/>
      <div className="flex items-center justify-end gap-1.5" style={{ marginTop: 7 }}>
        {value ? (<button className="alarm-btn" onClick={(e) => {
                e.stopPropagation();
                onSave(null);
            }}>
            Убрать
          </button>) : null}
        <button className="alarm-btn alarm-btn-primary" onClick={(e) => {
            e.stopPropagation();
            onSave(draft || null);
        }}>
          Установить
        </button>
      </div>
    </div>);
}
type EntityKind = 'subject' | 'organization' | 'object';
function EntityField({ card, def, value, onChange, }: {
    card: Card;
    def: EntityFieldDef;
    value: string;
    onChange: (v: string, push?: boolean) => void;
}) {
    const areaRef = useRef<HTMLTextAreaElement>(null);
    useEffect(() => {
        if (!def.area)
            return;
        const el = areaRef.current;
        if (!el)
            return;
        el.style.height = 'auto';
        el.style.height = el.scrollHeight + 'px';
    }, [value, def.area]);
    return (<div className="flex flex-col gap-[2px]">
      <div style={{
            fontSize: 9.5,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.07em',
            color: 'var(--text-faint)',
            padding: '0 1px',
        }}>
        {def.label}
      </div>
      {def.area ? (<textarea ref={areaRef} data-nodrag rows={1} className="w-full resize-none border-0 bg-transparent p-0 outline-none" style={{ fontSize: 12.5, lineHeight: 1.45, color: 'var(--text-main)' }} value={value} placeholder={def.placeholder} onFocus={() => pushOnce(`ent:${card.id}:${def.key}`)} onChange={(e) => onChange(e.target.value, true)} onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape')
                    e.currentTarget.blur();
            }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}/>) : (<input data-nodrag className="w-full border-0 bg-transparent p-0 outline-none" style={{ fontSize: 12.5, lineHeight: 1.45, color: 'var(--text-main)' }} value={value} placeholder={def.placeholder} onFocus={() => pushOnce(`ent:${card.id}:${def.key}`)} onChange={(e) => onChange(e.target.value, true)} onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape')
                    e.currentTarget.blur();
            }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}/>)}
    </div>);
}
function EntityBody({ cardId, card, kind, iconPanelOpen, onToggleIcon, }: {
    cardId: string;
    card: Card;
    kind: EntityKind;
    iconPanelOpen: boolean;
    onToggleIcon: () => void;
}) {
    const tag = ENTITY_TAG[kind]!;
    const fields = ENTITY_FIELDS[kind]!;
    const d = card.data as Extract<Card['data'], {
        kind: EntityKind;
    }>;
    const setField = (key: string, value: string, push = false) => {
        if (push)
            pushOnce(`ent:${cardId}:${key}`);
        const next = { ...d, [key]: value } as typeof d;
        useAppStore.getState().updateCardData(cardId, next);
    };
    const setIcon = (icon: string | undefined) => {
        useAppStore.getState().setCardMeta(cardId, { icon });
    };
    const iconName = card.icon && (ENTITY_ICON_NAMES.has(card.icon) || isPiconRef(card.icon)) ? card.icon : undefined;
    // Иконку организации красим цветом, приданным карточке вручную.
    const orgTheme = useAppStore(selectContextTheme);
    const orgMixCards = useAppStore((s) => s.simpleMix?.cards ?? null);
    const orgPalette = notePaletteWithMix(orgTheme, { cards: orgMixCards });
    const orgTint = card.color ? (orgPalette[card.color] ?? null) : null;
    return (<div className="flex-1 w-full p-[10px] pb-[9px]" style={{
            background: 'var(--card-bg)',
            border: '1px solid var(--card-border)',
            color: 'var(--text-main)',
            borderRadius: 'var(--radius-card)',
            minHeight: 76,
        }} onDoubleClick={(e) => e.stopPropagation()}>

      <div className="flex items-center gap-1.5" style={{ padding: '0 1px' }}>
        <span className="h-[7px] w-[7px] rounded-full" style={{ background: tag.dot, flexShrink: 0 }}/>
        <span style={{
            fontSize: 9.5,
            fontWeight: 700,
            letterSpacing: '0.08em',
            color: 'var(--text-faint)',
            textTransform: 'uppercase',
        }}>
          {tag.label}
        </span>
      </div>

      <div className="mt-1 flex items-center gap-1.5">
        <Hint label={iconName ? 'Изменить иконку' : 'Задать иконку'} side="top">
          <button data-nodrag data-icon-chip className="icon-chip" onClick={(e) => {
            e.stopPropagation();
            onToggleIcon();
        }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
            <EntityIconGlyph kind="organization" name={iconName} size={15} strokeWidth={1.7} style={orgTint ? { color: orgTint.bg } : undefined}/>
          </button>
        </Hint>
        <input data-nodrag className="min-w-0 flex-1 border-0 bg-transparent p-0 outline-none" style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35, color: 'var(--text-main)' }} value={d.name} placeholder="" onFocus={() => pushOnce(`ent:${cardId}:name`)} onChange={(e) => setField('name', e.target.value)} onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape')
                e.currentTarget.blur();
        }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}/>
      </div>

      {iconPanelOpen ? (<div className="mt-1.5">
          <CardIconPickerPanel kind="organization" icon={iconName} onPick={(name) => setIcon(name)} onClear={() => {
                setIcon(undefined);
                onToggleIcon();
            }} onClose={onToggleIcon}/>
        </div>) : null}

      <div className="mt-1.5 flex flex-col gap-[7px]">
        {fields.map((f) => (<EntityField key={f.key} card={card} def={f} value={(d as unknown as Record<string, string>)[f.key] ?? ''} onChange={(v, push) => setField(f.key, v, push)}/>))}
      </div>
    </div>);
}
const ENTITY_VISUAL_H = 210;
const ENTITY_VISUAL_EXPANDED_H = 120;
const SUBJECT_NAME_FIELD: EntityFieldDef = { key: 'name', label: 'Имя', placeholder: '' };
const OBJECT_NAME_FIELD: EntityFieldDef = { key: 'name', label: 'Название', placeholder: '' };
function EntityVisualBody({ cardId, card, kind, expanded, onToggleExpanded, iconPanelOpen, onToggleIcon, }: {
    cardId: string;
    card: Card;
    kind: 'subject' | 'object';
    expanded: boolean;
    onToggleExpanded: () => void;
    iconPanelOpen: boolean;
    onToggleIcon: () => void;
}) {
    const tag = ENTITY_TAG[kind]!;
    const fields = ENTITY_FIELDS[kind]!;
    const d = card.data as Extract<Card['data'], {
        kind: 'subject' | 'object';
    }>;
    const photoFileRef = useRef<HTMLInputElement>(null);
    const setField = (key: string, value: string, push = false) => {
        if (push)
            pushOnce(`ent:${cardId}:${key}`);
        const next = { ...d, [key]: value } as typeof d;
        useAppStore.getState().updateCardData(cardId, next);
    };
    const setPhoto = (photo: string) => {
        pushOnce(`ent:${cardId}:photo`);
        useAppStore.getState().updateCardData(cardId, { ...d, photo } as typeof d);
    };
    const setIcon = (name: string | undefined) => {
        useAppStore.getState().setCardMeta(cardId, { icon: name });
    };
    const readPhoto = (file: File) => {
        if (file.size > 10 * 1024 * 1024) {
            toast({ title: 'Фото слишком большое', description: 'Выберите файл до 10 МБ.' });
            return;
        }
        const reader = new FileReader();
        reader.onload = async () => {
            try {
                const src = await optimizeImageDataUrl(String(reader.result), {
                    maxSide: MAX_PHOTO_SIDE,
                    maxBytes: MAX_PHOTO_BYTES,
                });
                setPhoto(await putImage(src));
            }
            catch (e) {
                console.error('photo error', e);
                toast({ title: 'Не удалось сохранить фото в защищённое хранилище', description: 'Попробуйте ещё раз' });
            }
        };
        reader.readAsDataURL(file);
    };
    const iconName = card.icon && (ENTITY_ICON_NAMES.has(card.icon) || isPiconRef(card.icon)) ? card.icon : undefined;
    const photo = useVaultImage(d.photo) || '';
    // Цвет, приданный карточке вручную, — им красим иконку сущности.
    const entTheme = useAppStore(selectContextTheme);
    const entMixCards = useAppStore((s) => s.simpleMix?.cards ?? null);
    const entPalette = notePaletteWithMix(entTheme, { cards: entMixCards });
    const tint = card.color ? (entPalette[card.color] ?? null) : null;
    const iconColor = tint ? tint.bg : undefined;
    const visualH = expanded ? ENTITY_VISUAL_EXPANDED_H : ENTITY_VISUAL_H;
    const glyphSize = expanded ? 40 : Math.round(Math.min(92, visualH * 0.36));
    // Закрытое состояние без фото — «самостоятельная фигура»: большая иконка
    // цвета карточки с компактной подписью, без плашки-подложки.
    if (!expanded && !photo) {
        const figureSize = Math.max(64, Math.round(Math.min(card.w - 28, visualH - 58)));
        return (<div className="entity-figure" style={{ height: visualH, color: iconColor ?? 'var(--text-secondary)' }} onClick={onToggleExpanded} onDoubleClick={(e) => e.stopPropagation()}>
        <EntityIconGlyph kind={kind} name={iconName} size={figureSize} strokeWidth={1.05}/>
        <div className="entity-figure-caption">
          <span className="entity-figure-dot" style={{ background: tag.dot }}/>
          <span className="entity-figure-name">{d.name || tag.label}</span>
        </div>
      </div>);
    }
    return (<div className="flex-1 w-full" style={{
            background: 'var(--card-bg)',
            border: '1px solid var(--card-border)',
            borderRadius: 'var(--radius-card)',
            color: 'var(--text-main)',
            overflow: 'hidden',
        }} onDoubleClick={(e) => e.stopPropagation()}>

      <div className={'entity-visual' + (expanded ? ' is-expanded' : '') + (photo ? ' has-photo' : '')} style={{ height: visualH }} onClick={onToggleExpanded}>
        {photo ? (<img src={photo} alt={d.name || tag.label} className="entity-visual-photo" draggable={false} decoding="async"/>) : (<div className="entity-visual-icon" style={iconColor ? { color: iconColor } : undefined}>
            <EntityIconGlyph kind={kind} name={iconName} size={glyphSize} strokeWidth={1.1}/>
          </div>)}

        <div className={'entity-visual-tag' + (photo ? ' on-photo' : '')}>
          <span className="h-[7px] w-[7px] rounded-full" style={{ background: tag.dot, flexShrink: 0 }}/>
          <span>{tag.label}</span>
        </div>

        <div className={'entity-visual-name' + (photo ? ' on-photo' : '')}>{d.name || tag.label}</div>
      </div>

      {expanded ? (<div className="entity-expanded">
          <EntityField card={card} def={kind === 'subject' ? SUBJECT_NAME_FIELD : OBJECT_NAME_FIELD} value={d.name} onChange={(v, push) => setField('name', v, push)}/>

          <div className="entity-controls">
            <button data-nodrag className="entity-ctl-btn" onClick={(e) => {
                e.stopPropagation();
                photoFileRef.current?.click();
            }} onPointerDown={(e) => e.stopPropagation()}>
              <ImagePlus size={13} strokeWidth={1.8}/>
              {photo ? 'Заменить фото' : 'Загрузить фото'}
            </button>
            <button data-nodrag className={'entity-ctl-btn' + (iconPanelOpen ? ' is-open' : '')} onClick={(e) => {
                e.stopPropagation();
                onToggleIcon();
            }} onPointerDown={(e) => e.stopPropagation()}>
              <EntityIconGlyph kind={kind} name={iconName} size={13} strokeWidth={1.8}/>
              Иконка
            </button>
            {photo ? (<button data-nodrag className="entity-ctl-btn" onClick={(e) => {
                    e.stopPropagation();
                    setPhoto('');
                }} onPointerDown={(e) => e.stopPropagation()}>
                <X size={13} strokeWidth={1.8}/>
                Убрать фото
              </button>) : null}
          </div>

          {iconPanelOpen ? (<CardIconPickerPanel kind={kind} icon={iconName} onPick={(name) => {
                    setIcon(name);
                    setPhoto('');
                }} onClear={() => {
                    setIcon(undefined);
                    onToggleIcon();
                }} onClose={onToggleIcon}/>) : null}

          <div className="mt-1 flex flex-col gap-[7px]">
            {fields.map((f) => (<EntityField key={f.key} card={card} def={f} value={(d as unknown as Record<string, string>)[f.key] ?? ''} onChange={(v, push) => setField(f.key, v, push)}/>))}
          </div>
        </div>) : null}

      <input ref={photoFileRef} type="file" accept="image/*" className="hidden" onChange={(e) => {
            const f = e.target.files?.[0];
            if (f)
                readPhoto(f);
            e.target.value = '';
        }}/>
    </div>);
}
interface CardViewProps {
    cardId: string;
    boardId: string;
}
function CardViewInner({ cardId, boardId }: CardViewProps) {
    const card = useAppStore((s) => s.boards[boardId]?.cards.find((c) => c.id === cardId));
    // LOD штрихов (tldraw forceSolid): один расчёт на карточку, дальше —
    // упрощённая геометрия для всех штрихов при далёком зуме.
    const strokeLod = useStrokeLod();
    const lodSrc = card && card.data.kind === 'image' ? card.data.src : undefined;
    const [useFullBitmap, setUseFullBitmap] = useState(false);
    // tldraw-приём: на малом зуме дорогие визуальные эффекты упрощаются
    // (у них стикер теряет тень в пользу плоской границы). Гистерезис 0.5/0.6.
    const [zoomLow, setZoomLow] = useState(false);
    useEffect(() => {
        const apply = (z: number) => {
            if (z > 0.7)
                setUseFullBitmap(true);
            else if (z < 0.6)
                setUseFullBitmap(false);
            if (z > 0.6)
                setZoomLow(false);
            else if (z < 0.5)
                setZoomLow(true);
        };
        apply(useAppStore.getState().viewports[boardId]?.zoom ?? 1);
        return useAppStore.subscribe((s) => apply(s.viewports[boardId]?.zoom ?? 1));
    }, [boardId]);
    const lodFull = useVaultImage(useFullBitmap ? lodSrc : undefined);
    const lodThumb = useVaultThumb(useFullBitmap ? undefined : lodSrc);
    const imageSrc = useFullBitmap ? lodFull : lodThumb;
    const selected = useAppStore((s) => s.selection.includes(cardId));
    const wasSelectedOnDown = useRef(false);
    const [vpVisible, setVpVisible] = useState(true);
    useEffect(() => {
        if (!rootRef.current)
            return;
        return observeCardVisibility('card:' + cardId, rootRef.current, setVpVisible);
    }, [cardId]);
    const theme = useAppStore(selectContextTheme);
    const mixCards = useAppStore((s) => s.simpleMix?.cards ?? null);
    const dropPreviewCard = useAppStore((s) => s.dropPreview?.cardId === cardId);
    const extractGhost = useAppStore((s) => s.extractGhost?.cardId === cardId);
    const editingId = useAppStore((s) => s.editingId);
    const dragging = useAppStore((s) => s.dragging && s.selection.includes(cardId));
    const [filterBusy, setFilterBusy] = useState(false);
    const [docOpen, setDocOpen] = useState(() => useAppStore.getState().docToOpen === cardId);
    useEffect(() => {
        if (docOpen && useAppStore.getState().docToOpen === cardId) {
            useAppStore.getState().setDocToOpen(null);
        }
    }, [docOpen, cardId]);
    const columnParentId = useAppStore((s) => {
        const b = s.boards[boardId];
        if (!b)
            return null;
        for (const c of b.cards) {
            if (c.data.kind === 'column' && c.data.cardIds.includes(cardId))
                return c.id;
        }
        return null;
    });
    const rootRef = useRef<HTMLDivElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const [linkEdit, setLinkEdit] = useState(false);
    const [urlDraft, setUrlDraft] = useState('');
    const [titleDraft, setTitleDraft] = useState('');
    const [descDraft, setDescDraft] = useState('');
    const linkUrlRef = useRef<HTMLInputElement>(null);
    const [hovered, setHovered] = useState(false);
    const todoInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
    const [panel, setPanel] = useState<'alarm' | 'icon' | null>(null);
    // Документ: «клик с задержкой берёт» — таймер удержания глифа.
    const glyphHoldTimer = useRef<number | null>(null);
    const glyphPointerDown = useRef(false);
    useEffect(() => {
        const release = () => {
            glyphPointerDown.current = false;
        };
        window.addEventListener('pointerup', release);
        window.addEventListener('pointercancel', release);
        return () => {
            window.removeEventListener('pointerup', release);
            window.removeEventListener('pointercancel', release);
            if (glyphHoldTimer.current)
                clearTimeout(glyphHoldTimer.current);
        };
    }, []);
    const [entExpanded, setEntExpanded] = useState(false);
    // Сущность в закрытом виде без фото — «самостоятельная фигура» (большая
    // иконка цвета карточки): оболочке не нужны тень, цветная полоса и
    // тонировка тегами, они рисовали бы прямоугольник вокруг прозрачной фигуры.
    const entityFigure = !!card &&
        (card.type === 'subject' || card.type === 'object') &&
        !entExpanded &&
        !((card.data.kind === 'subject' || card.data.kind === 'object') && card.data.photo);
    const [, tickAlarm] = useState(0);
    const alarmAt = card?.alarmAt ?? null;
    const alarmDue = isAlarmDue(alarmAt);
    useEffect(() => {
        if (!alarmAt)
            return;
        return subscribeToTick(() => tickAlarm((n) => n + 1));
    }, [alarmAt]);
    const prevDueRef = useRef<boolean | null>(null);
    useEffect(() => {
        const prev = prevDueRef.current;
        prevDueRef.current = alarmDue;
        if (prev !== false || !alarmDue || !alarmAt)
            return;
        const st = useAppStore.getState();
        const c = st.boards[boardId]?.cards.find((cc) => cc.id === cardId);
        if (!c)
            return;
        toast({
            title: '⏰ Дедлайн наступил',
            description: `«${cardDisplayName(c, st.boards)}» — время вышло (${formatAlarm(alarmAt)})`,
        });
    }, [alarmDue, alarmAt, boardId, cardId]);
    useEffect(() => {
        const el = rootRef.current;
        if (!el)
            return;
        let raf = 0;
        const ro = new ResizeObserver(() => {
            if (useAppStore.getState().dragging)
                return;
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(() => {
                const rect = el.getBoundingClientRect();
                const zoom = canvasHandle.zoom || 1;
                const w = rect.width / zoom;
                const h = rect.height / zoom;
                const prev = measuredSizes.get(cardId);
                if (!prev || Math.abs(prev.w - w) > 0.5 || Math.abs(prev.h - h) > 0.5) {
                    measuredSizes.set(cardId, { w, h });
                    useAppStore.getState().bumpLayout();
                }
            });
        });
        ro.observe(el);
        return () => {
            ro.disconnect();
            cancelAnimationFrame(raf);
        };
    }, [cardId]);
    useEffect(() => {
        const onReplaceImage = (ev: Event) => {
            if ((ev as CustomEvent).detail === cardId)
                fileRef.current?.click();
        };
        const onEditLink = (ev: Event) => {
            if ((ev as CustomEvent).detail !== cardId || card?.data.kind !== 'link')
                return;
            // Логика дублирует openLinkEditor (он объявлен ниже, после раннего
            // return — хуки не могут ссылаться на него без TDZ).
            setUrlDraft(card.data.url);
            setTitleDraft(card.data.title ?? '');
            setDescDraft(card.data.description ?? '');
            setLinkEdit(true);
            setTimeout(() => linkUrlRef.current?.focus(), 0);
        };
        const onAlarm = (ev: Event) => {
            if ((ev as CustomEvent).detail === cardId)
                setPanel('alarm');
        };
        const onDocIcon = (ev: Event) => {
            if ((ev as CustomEvent).detail === cardId)
                setPanel('icon');
        };
        const onClearDone = (ev: Event) => {
            if ((ev as CustomEvent).detail === cardId && card?.data.kind === 'todo') {
                useAppStore.getState().pushHistory();
                useAppStore.getState().updateCardData(cardId, {
                    kind: 'todo',
                    title: card.data.title ?? '',
                    items: card.data.items.filter((i) => !i.done),
                });
                useAppStore.getState().pruneAfterRepeats();
            }
        };
        window.addEventListener('klaster-replace-image', onReplaceImage);
        window.addEventListener('klaster-edit-link', onEditLink);
        window.addEventListener('klaster-todo-clear-done', onClearDone);
        window.addEventListener('klaster-alarm', onAlarm);
        window.addEventListener('klaster-doc-icon', onDocIcon);
        return () => {
            window.removeEventListener('klaster-replace-image', onReplaceImage);
            window.removeEventListener('klaster-edit-link', onEditLink);
            window.removeEventListener('klaster-todo-clear-done', onClearDone);
            window.removeEventListener('klaster-alarm', onAlarm);
            window.removeEventListener('klaster-doc-icon', onDocIcon);
        };
    }, [cardId, card]);
    // Хуки обязаны вызываться до любых ранних return: при удалении карточки
    // число хуков не должно меняться между рендерами одного инстанса.
    const statusFilter = useAppStore((s) => s.statusFilter);
    const tagFilter = useAppStore((s) => s.tagFilter);
    const commentsOpen = useAppStore((s) => s.commentsOpenIds.includes(cardId));
    const [ctDraft, setCtDraft] = useState('');
    const [handlesSticky, setHandlesSticky] = useState(false);
    const stickyTimer = useRef<number | null>(null);
    const stickyRef = useRef<StickyHandle | null>(null);
    useEffect(() => () => {
        if (stickyTimer.current)
            window.clearTimeout(stickyTimer.current);
        stickyRef.current?.dispose();
    }, []);
    useEffect(() => {
        if (theme !== 'kinopio' && theme !== 'kinopio-dark') {
            stickyRef.current?.dispose();
            stickyRef.current = null;
        }
    }, [theme]);
    const openLinkEditor = () => {
        if (!card || card.data.kind !== 'link')
            return;
        setUrlDraft(card.data.url);
        setTitleDraft(card.data.title ?? '');
        setDescDraft(card.data.description ?? '');
        setLinkEdit(true);
        setTimeout(() => linkUrlRef.current?.focus(), 0);
    };
    if (!card)
        return null;
    const cancelLinkEditor = () => {
        setLinkEdit(false);
        if (card?.data.kind === 'link' && !card.data.url)
            return;
    };
    const saveLink = () => {
        if (card?.data.kind !== 'link')
            return;
        let url = urlDraft.trim();
        if (!url)
            return;
        if (!/^https?:\/\//.test(url))
            url = 'https://' + url;
        let host = url;
        try {
            host = new URL(url).hostname.replace(/^www\./, '');
        }
        catch {
            host = url;
        }
        pushOnce(`link:${cardId}`);
        useAppStore.getState().updateCardData(cardId, {
            kind: 'link',
            url,
            title: titleDraft.trim() || host,
            description: descDraft.trim(),
        });
        setLinkEdit(false);
    };
    const isChild = columnParentId !== null;
    const autoH = isAutoHeight(card.type);
    const unlinkFromCard = (href: string, label: string) => {
        const st = useAppStore.getState();
        const cur = st.boards[boardId]?.cards.find((c) => c.id === cardId);
        if (!cur || (cur.data.kind !== 'note' && cur.data.kind !== 'text'))
            return;
        const raw = (cur.data as {
            text?: string;
        }).text ?? '';
        const next = removeLinkFromContent(raw, href, label);
        if (next === null) {
            toast({ title: 'Ссылку не нашлось' });
            return;
        }
        pushOnce(`unlink:${cardId}`);
        st.updateCardData(cardId, { kind: cur.data.kind, text: next } as never);
        toast({ title: 'Ссылка убрана' });
    };
    const onPointerDown = (e: React.PointerEvent) => {
        if (e.button !== 0)
            return;
        // Ребёнок в колонке: гасим всплытие, иначе обработчик оболочки колонки
        // получит тот же pointerdown и ПЕРЕЗАПИШЕТ сессию драгом всей колонки
        // (module-level `session`). Сброс такой «колонки» на её собственного
        // ребёнка разворачивал детей переносимой колонки поверх цели —
        // карточка дублировалась внутри колонки.
        if (isChild)
            e.stopPropagation();
        stickyRef.current?.reset();
        const stDown = useAppStore.getState();
        wasSelectedOnDown.current = stDown.selection.includes(cardId) && stDown.selection.length === 1;
        const linkEl = (e.target as HTMLElement).closest('a, .block-link, .tag-link');
        if (e.altKey && linkEl) {
            e.stopPropagation();
            return;
        }
        if ((e.target as HTMLElement).closest('[data-nodrag]'))
            return;
        if (linkEl) {
            e.stopPropagation();
            return;
        }
        if (e.altKey) {
            e.stopPropagation();
            captureAltSelection(boardId, cardId);
            return;
        }
        if (e.pointerType === 'touch') {
            const x0 = e.clientX;
            const y0 = e.clientY;
            let cancelled = false;
            let lpTimer: number | null = null;
            const cancelLp = () => {
                if (lpTimer !== null)
                    clearTimeout(lpTimer);
                lpTimer = null;
                window.removeEventListener('pointermove', onLpMove);
                window.removeEventListener('pointerup', cancelLp);
                window.removeEventListener('pointercancel', cancelLp);
            };
            const onLpMove = (ev: PointerEvent) => {
                if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) {
                    cancelled = true;
                    cancelLp();
                }
            };
            window.addEventListener('pointermove', onLpMove);
            window.addEventListener('pointerup', cancelLp, { once: true });
            window.addEventListener('pointercancel', cancelLp, { once: true });
            lpTimer = window.setTimeout(() => {
                if (cancelled)
                    return;
                cancelLp();
                cancelSessionSilently();
                const st = useAppStore.getState();
                if (!st.selection.includes(cardId))
                    st.setSelection([cardId]);
                st.openContextMenu({ kind: 'card', cardId, x: x0, y: y0 });
            }, 550);
        }
        beginDrag(e);
    };
    const beginDrag = (e: React.PointerEvent) => {
        if (isChild) {
            const colId = findColumnOf(useAppStore.getState().boards[boardId], cardId)!;
            startChildDrag(e, cardId, colId, !!card.locked);
        }
        else {
            startTopDrag(e, cardId, !!card.locked);
        }
    };
    const handleAltClick = (targetCardId: string, altLabel: string, altSourceId?: string) => {
        const st = useAppStore.getState();
        if (altLabel && altSourceId) {
            const source = st.boards[boardId]?.cards.find((c) => c.id === altSourceId);
            if (source && altSourceId !== targetCardId && (source.data.kind === 'note' || source.data.kind === 'text')) {
                const next = insertBlockLink((source.data as {
                    text?: string;
                }).text ?? '', altLabel, targetCardId);
                if (next !== null) {
                    st.pushHistory();
                    st.updateCardData(altSourceId, {
                        kind: source.data.kind,
                        text: next,
                    } as never);
                    toast({ title: 'Ссылка вставлена' });
                    return;
                }
            }
        }
        st.setSelection([targetCardId]);
        st.setBottomPanel({ kind: 'backlinks', cardId: targetCardId, boardId });
    };
    const onAltClick = (e: React.MouseEvent) => {
        if (!e.altKey)
            return;
        e.preventDefault();
        e.stopPropagation();
        const stash = altLinkStash;
        altLinkStash = null;
        handleAltClick(cardId, stash?.label ?? '', stash?.sourceId);
    };
    const onShellClick = (e: React.MouseEvent) => {
        onAltClick(e);
        if (e.defaultPrevented)
            return;
        if (stickyTheme && (e.ctrlKey || e.metaKey) && card.type !== 'column') {
            const st = useAppStore.getState();
            const board = st.boards[boardId];
            if (board) {
                const ids = new Set([cardId]);
                let grew = true;
                while (grew) {
                    grew = false;
                    for (const cn of board.connections) {
                        if (ids.has(cn.from) && !ids.has(cn.to)) {
                            ids.add(cn.to);
                            grew = true;
                        }
                        if (ids.has(cn.to) && !ids.has(cn.from)) {
                            ids.add(cn.from);
                            grew = true;
                        }
                    }
                }
                if (ids.size > 1) {
                    e.stopPropagation();
                    st.setSelection([...ids]);
                    return;
                }
            }
        }
        if (card.type !== 'note' && card.type !== 'text')
            return;
        if (card.locked)
            return;
        const t = e.target as HTMLElement;
        if (t.closest('[data-nodrag], input, textarea, button, a, .block-link, .tag-link'))
            return;
        const st = useAppStore.getState();
        if (st.dragging || st.editingId === cardId)
            return;
        if (wasSelectedOnDown.current) {
            e.stopPropagation();
            pendingCaret = { cardId, x: e.clientX, y: e.clientY, block: dblBlockIndex(cardId) ?? undefined };
            st.setEditing(cardId);
        }
    };
    const onDoubleClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        const st = useAppStore.getState();
        const d = card.data as Record<string, unknown>;
        switch (card.type) {
            case 'note':
            case 'text':
                pendingCaret = { cardId, x: e.clientX, y: e.clientY, block: dblBlockIndex(cardId) ?? undefined };
                st.setEditing(cardId);
                break;
            case 'todo':
                st.setEditing(null);
                break;
            case 'image':
                if (!d.src)
                    fileRef.current?.click();
                break;
            case 'link':
                if (!d.url) {
                    openLinkEditor();
                }
                else {
                    copyLinkNotice(d.url as string);
                }
                break;
            case 'board':
                if (d.boardId)
                    st.openSubBoard(d.boardId as string);
                break;
            case 'column':
                st.setEditing(cardId);
                break;
            case 'document':
                setDocOpen(true);
                break;
        }
    };
    const onContextMenu = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const st = useAppStore.getState();
        if (!st.selection.includes(cardId))
            st.setSelection([cardId]);
        st.openContextMenu({ kind: 'card', cardId, x: e.clientX, y: e.clientY });
    };
    const onDropFile = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (card.type !== 'image')
            return;
        const file = e.dataTransfer.files?.[0];
        if (!file || !file.type.startsWith('image/'))
            return;
        void readImage(file);
    };
    const readImage = (file: File) => {
        if (file.size > 10 * 1024 * 1024) {
            toast({ title: 'Изображение слишком большое', description: 'Выберите файл до 10 МБ.' });
            return;
        }
        const reader = new FileReader();
        reader.onload = async () => {
            try {
                const src = await optimizeImageDataUrl(String(reader.result));
                pushOnce(`img:${cardId}`);
                const ref = await putImage(src);
                useAppStore.getState().updateCardData(cardId, { kind: 'image', src: ref, alt: file.name, filter: null });
            }
            catch (e) {
                console.error('image error', e);
                toast({ title: 'Не удалось сохранить изображение в защищённое хранилище', description: 'Попробуйте ещё раз' });
            }
        };
        reader.readAsDataURL(file);
    };
    const applyFilter = (id: ImageFilterId) => {
        const d = card.data as Extract<Card['data'], {
            kind: 'image';
        }>;
        if (card.type !== 'image' || !d.src || filterBusy)
            return;
        const st = useAppStore.getState();
        st.pushHistory();
        const baseRef = d.srcOriginal || d.src;
        if (id === 'original') {
            useAppStore.getState().updateCardData(cardId, {
                kind: 'image',
                src: baseRef,
                alt: d.alt,
                filter: null,
            });
            return;
        }
        setFilterBusy(true);
        void (async () => {
            try {
                const baseSrc = await getImage(baseRef);
                if (!baseSrc)
                    throw new Error('нет картинки');
                const out = await applyImageFilter(baseSrc, id);
                const squeezed = await optimizeImageDataUrl(out);
                useAppStore.getState().updateCardData(cardId, {
                    kind: 'image',
                    src: await putImage(squeezed),
                    alt: d.alt,
                    srcOriginal: await putImage(baseSrc),
                    filter: id,
                });
            }
            catch (e) {
                console.error('filter error', e);
                toast({ title: 'Не удалось применить фильтр', description: 'Попробуйте ещё раз' });
            }
            finally {
                setFilterBusy(false);
            }
        })();
    };
    const isDraw = card.type === 'draw';
    const flexShell = card.type === 'draw' || card.type === 'shape' || card.type === 'image'
        ? {}
        : { display: 'flex', flexDirection: 'column' } as const;
    const shellStyle: React.CSSProperties = isChild
        ? {
            width: card.w,
            ...flexShell,
            ...(extractGhost ? { opacity: 0.3 } : null),
        }
        : {
            left: card.x,
            top: card.y,
            width: card.w,
            ...flexShell,
            ...(autoH
                ?
                    { minHeight: Math.max(52, card.h) }
                : { height: card.h }),
            zIndex: isDraw ? 4 : dragging ? 40 : panel ? 45 : selected ? 20 : 10,
            ...(extractGhost ? { opacity: 0.3 } : null),
        };
    const shadowCls = isDraw || entityFigure || (zoomLow && !dragging) || (card.type === 'document' && !dragging)
        ?
            ''
        : dragging
            ? 'shadow-[var(--card-shadow-drag)] '
            : 'shadow-[var(--card-shadow)] ';
    const dimmed = (statusFilter !== null && card.status !== statusFilter) ||
        (tagFilter !== null &&
            !(card.tags ?? []).some((t) => t === tagFilter || t.startsWith(tagFilter + '/')) &&
            !cardHasTextTag(card, tagFilter));
    const hasComments = (card.comments?.length ?? 0) > 0;
    const shellClass = (isChild ? 'group relative card-child ' : 'group absolute ') +
        'card-shell select-none transition-[box-shadow,opacity] duration-150 ' +
        (dragging ? 'is-dragging ' : '') +
        (dimmed ? 'is-dimmed ' : '') +
        (card.status ? 'has-status status-' + card.status + ' ' : '') +
        (hasComments ? 'has-comments ' : '') +
        shadowCls;
    const stickyTheme = theme === 'kinopio' || theme === 'kinopio-dark';
    const onCardEnter = () => {
        setHovered(true);
        if (stickyTimer.current) {
            window.clearTimeout(stickyTimer.current);
            stickyTimer.current = null;
        }
        if (stickyTheme && rootRef.current && !card.locked && card.type !== 'draw' && card.type !== 'shape') {
            stickyRef.current?.dispose();
            stickyRef.current = attachSticky(rootRef.current, () => {
                const s = useAppStore.getState();
                const t = selectContextTheme(s);
                return !s.lowPower && (t === 'kinopio' || t === 'kinopio-dark') && !s.dragging && s.editingId !== cardId;
            });
            stickyRef.current.enter();
        }
    };
    const onCardLeave = () => {
        setHovered(false);
        setHandlesSticky(true);
        stickyRef.current?.leave();
        if (stickyTimer.current)
            window.clearTimeout(stickyTimer.current);
        stickyTimer.current = window.setTimeout(() => setHandlesSticky(false), 900);
    };
    const showHandles = (hovered || selected || handlesSticky) && !dragging;
    const previewStyle: React.CSSProperties = dropPreviewCard
        ? { boxShadow: '0 0 0 3px color-mix(in srgb, var(--accent) 33%, transparent), 0 0 0 2px var(--accent)' }
        : {};
    const glassStyle: React.CSSProperties = theme === 'apple' || theme === 'apple-night'
        ? { backdropFilter: 'blur(24px) saturate(180%)', WebkitBackdropFilter: 'blur(24px) saturate(180%)' }
        : {};
    const mergedStyle: React.CSSProperties = { ...shellStyle, ...glassStyle, ...previewStyle };
    const sNow = useAppStore.getState();
    const cardOnScreen = vpVisible ||
        selected ||
        panel !== null ||
        sNow.editingId === cardId ||
        (sNow.dragging && sNow.selection.includes(cardId));
    if (!cardOnScreen) {
        return (<div ref={rootRef} data-card-id={cardId} data-column-id={card.type === 'column' ? cardId : undefined} className={shellClass} style={mergedStyle} onPointerDown={onPointerDown} onClick={onShellClick} onContextMenu={onContextMenu} onMouseEnter={onCardEnter} onMouseLeave={onCardLeave}/>);
    }
    let inner: React.ReactNode = null;
    if (card.type === 'note') {
        const d = card.data as Extract<Card['data'], {
            kind: 'note';
        }>;
        const palette = notePaletteWithMix(theme, { cards: mixCards });
        const c = palette[d.color] ?? palette.yellow;
        const editing = editingId === cardId;
        inner = (<div className="flex-1 w-full note-body" style={{
                background: c.bg,
                border: `1px solid ${c.border}`,
                color: c.fg ?? 'var(--note-text, var(--text-main))',
                minHeight: 'calc(52px * var(--kegl, 1))',
                padding: 'calc(16px * var(--kegl, 1))',
                borderRadius: 'var(--radius-card)',
            }} onDoubleClick={onDoubleClick}>
        <div className="kegl-zoom">
        {editing ? (<TiptapEditor cardId={cardId} kind="note" initial={d.text ?? ''}/>) : d.text ? (isJsonContent(d.text) ? (<HtmlRichText html={jsonToHtml(d.text) ?? ''} boardId={boardId} onUnlink={unlinkFromCard} pm/>) : isHtmlContent(d.text) ? (<HtmlRichText html={linkifyTagHtml(d.text)} boardId={boardId} onUnlink={unlinkFromCard}/>) : (<PlainNoteText text={d.text} boardId={boardId} onUnlink={unlinkFromCard}/>)) : (<div className="whitespace-pre-wrap break-words" style={{ fontSize: '14px', lineHeight: 1.45 }}>
          </div>)}
        </div>
      </div>);
    }
    else if (card.type === 'document') {
        const d = card.data as Extract<Card['data'], {
            kind: 'document';
        }>;
        const titleKegl = Math.max(12, Math.min(32, Math.round(16 * Math.max(card.w / 152, card.h / 190))));
        inner = (<div className="relative flex h-full w-full cursor-pointer select-none flex-col items-center gap-1.5 py-1.5" onDoubleClick={onDoubleClick}>
        <div className="doc-glyph-area min-h-0 w-full flex-1 px-1" onPointerDown={(e) => {
                if (e.button !== 0)
                    return;
                // «Одиночный клик с задержкой берёт»: удержание ~220 мс без
                // движения поднимает карточку (визуальный захват). Двойной
                // клик открывает документ (onDoubleClick на контейнере),
                // правая кнопка — меню с иконкой и цветом. Палитра по
                // одиночному клику больше не открывается.
                glyphPointerDown.current = true;
                if (glyphHoldTimer.current)
                    clearTimeout(glyphHoldTimer.current);
                glyphHoldTimer.current = window.setTimeout(() => {
                    glyphHoldTimer.current = null;
                    if (!glyphPointerDown.current)
                        return;
                    const st = useAppStore.getState();
                    if (!st.dragging && st.selection.includes(cardId)) {
                        st.bringToFront(cardId);
                        st.setDragging(true);
                    }
                }, 220);
            }}>
          {/* pointerdown НЕ гасим: он должен дойти до оболочки, иначе карточку
              не тащить за иконку. Панель иконок — из контекстного меню
              (правая кнопка). */}
          <Hint label={card.icon ? 'Сменить иконку' : 'Задать иконку'} side="top">
            <div className="doc-glyph-hit">
              <DocumentGlyph icon={card.icon}/>
            </div>
          </Hint>
        </div>
        <span className="select-none px-2 text-center" style={{
                color: 'var(--text-main)',
                fontFamily: 'var(--app-font), system-ui, sans-serif',
                fontWeight: 600,
                fontSize: `${titleKegl}px`,
                lineHeight: 1.25,
                display: '-webkit-box',
                WebkitLineClamp: 3,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
            }}>
          {d.title || 'Документ'}
        </span>
      </div>);
        if (docOpen) {
            inner = (<>
          {inner}
          {createPortal(<DocumentWindow cardId={cardId} text={d.text} title={d.title || 'Документ'} onClose={() => setDocOpen(false)}/>, document.body)}
        </>);
        }
    }
    else if (card.type === 'text') {
        const d = card.data as Extract<Card['data'], {
            kind: 'text';
        }>;
        const editing = editingId === cardId;
        inner = (<div className="flex-1 w-full" style={{
                background: 'var(--card-bg)',
                border: `1px solid var(--card-border)`,
                color: 'var(--text-main)',
                minHeight: 'calc(44px * var(--kegl, 1))',
                padding: 'calc(16px * var(--kegl, 1))',
                borderRadius: 'var(--radius-card)',
            }} onDoubleClick={onDoubleClick}>
        <div className="kegl-zoom">
        {editing ? (<TiptapEditor cardId={cardId} kind="text" initial={d.text ?? ''}/>) : (<>
            {d.text ? (isJsonContent(d.text) ? (<HtmlRichText html={jsonToHtml(d.text) ?? ''} boardId={boardId} onUnlink={unlinkFromCard} pm/>) : isHtmlContent(d.text) ? (<HtmlRichText html={linkifyTagHtml(d.text)} boardId={boardId} onUnlink={unlinkFromCard}/>) : (<div className="rte-view">
                  <MarkdownView text={d.text} boardId={boardId} onUnlink={unlinkFromCard}/>
                </div>)) : (<div className="whitespace-pre-wrap break-words" style={{ fontSize: '14px', lineHeight: 1.45 }}>
                <span style={{ color: 'var(--text-muted)' }}>…</span>
              </div>)}
          </>)}
        </div>
      </div>);
    }
    else if (card.type === 'shape') {
        const d = card.data as Extract<Card['data'], {
            kind: 'shape';
        }>;
        const palette = notePaletteWithMix(theme, { cards: mixCards });
        const c = palette[d.color] ?? palette.greenery;
        const s = { fill: c.bg, stroke: c.border === 'transparent' ? 'rgba(0,0,0,0.25)' : c.border, strokeWidth: 2 };
        inner = (<svg width={card.w} height={card.h} style={{ display: 'block' }} onDoubleClick={onDoubleClick}>
        {d.shape === 'circle' ? <circle cx={card.w / 2} cy={card.h / 2} r={Math.min(card.w, card.h) / 2 - 4} {...s}/> : null}
        {d.shape === 'square' ? <rect x={6} y={6} width={card.w - 12} height={card.h - 12} rx={10} {...s}/> : null}
        {d.shape === 'triangle' ? (<polygon points={`${card.w / 2},6 ${card.w - 6},${card.h - 6} 6,${card.h - 6}`} {...s}/>) : null}
        {d.shape === 'star' ? (<polygon points={starPoints(card.w / 2, card.h / 2, Math.min(card.w, card.h) / 2 - 6, Math.min(card.w, card.h) / 4 - 2, 5)} {...s}/>) : null}
      </svg>);
    }
    else if (card.type === 'draw') {
        const d = card.data as Extract<Card['data'], {
            kind: 'draw';
        }>;
        const strokes = d.strokes?.length
            ? d.strokes
            : [{ id: uid(), width: d.width, style: d.style, color: d.color, points: d.points ?? [], pressures: undefined, baked: undefined }];
        inner = (<svg width={card.w} height={card.h} className="overflow-visible" style={{ display: 'block', pointerEvents: 'none' }}>
        {strokes.map((stroke, index) => (<StrokeShape key={index} points={stroke.points} width={stroke.width || 4} style={stroke.style ?? 'ink'} color={stroke.color ?? 'var(--text-main)'} pressures={stroke.pressures} baked={stroke.baked} lod={card.type === 'draw' ? strokeLod : 'full'}/>))}
      </svg>);
    }
    else if (card.type === 'todo') {
        const d = card.data as Extract<Card['data'], {
            kind: 'todo';
        }>;
        inner = (<div className="flex-1 w-full p-[10px] pb-[6px]" style={{ background: 'var(--card-bg)', border: `1px solid var(--card-border)`, color: 'var(--text-main)', minHeight: 60, borderRadius: 'var(--radius-card)' }}>
        <div className="flex flex-col gap-[6px]">

          <input data-nodrag className="w-full border-0 bg-transparent p-0 outline-none" style={{
                fontSize: 'calc(13.5px * var(--content-scale))',
                fontWeight: 600,
                lineHeight: 1.4,
                color: 'var(--text-main)',
            }} value={d.title ?? ''} placeholder="Заголовок списка" onFocus={() => pushOnce(`todo-title:${cardId}`)} onChange={(e) => useAppStore.getState().updateCardData(cardId, {
                kind: 'todo',
                title: e.target.value,
                items: d.items,
            })} onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape')
                    e.currentTarget.blur();
            }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}/>
          {d.items.map((item, i) => (<TodoRow key={item.id} card={card} item={item} index={i} inputRef={(el) => {
                    if (el)
                        todoInputRefs.current.set(item.id, el);
                    else
                        todoInputRefs.current.delete(item.id);
                }}/>))}
          {d.items.length === 0 ? (<div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Добавьте первый пункт</div>) : null}
          <button data-nodrag className="flex items-center gap-1.5 rounded px-1 py-[3px] text-left" style={{ color: 'var(--text-muted)', fontSize: 12.5 }} onClick={(e) => {
                e.stopPropagation();
                pushOnce(`todo-items:${cardId}`);
                const id = uid();
                useAppStore.getState().updateCardData(cardId, {
                    kind: 'todo',
                    title: d.title ?? '',
                    items: [...d.items, { id, text: '', done: false }],
                });
                setTimeout(() => todoInputRefs.current.get(id)?.focus(), 30);
            }} onPointerDown={(e) => e.stopPropagation()}>
            <Plus size={13}/>
            Добавить пункт
          </button>
        </div>
      </div>);
    }
    else if (card.type === 'image') {
        const d = card.data as Extract<Card['data'], {
            kind: 'image';
        }>;
        inner = imageSrc ? (<div className="group/img relative h-full w-full overflow-hidden" style={{ background: 'var(--hover-bg)', borderRadius: 'var(--radius-card)' }}>
        <img src={imageSrc} alt={d.alt || 'Изображение'} loading="lazy" decoding="async" className="h-full w-full object-cover" draggable={false}/>
        {hovered || selected ? (<div data-nodrag className="absolute inset-x-1 bottom-1 flex flex-wrap items-center gap-1 rounded-md border border-[var(--panel-border)] p-1" style={{ background: 'color-mix(in srgb, var(--panel-bg) 88%, transparent)', backdropFilter: 'blur(4px)' }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
            {IMAGE_FILTERS.map((f) => {
                    const active = (d.filter ?? 'original') === f.id;
                    return (<button key={f.id} className={'rounded px-1.5 py-0.5 text-[10.5px] transition-colors ' + (active ? 'font-semibold' : '')} style={{
                            background: active ? 'var(--accent-soft)' : 'transparent',
                            color: active ? 'var(--accent)' : 'var(--text-secondary)',
                            opacity: filterBusy ? 0.5 : 1,
                        }} disabled={filterBusy} onClick={(e) => {
                            e.stopPropagation();
                            applyFilter(f.id);
                        }}>
                  {f.label}
                </button>);
                })}
          </div>) : null}
      </div>) : (<button data-nodrag className="flex h-full w-full flex-col items-center justify-center gap-2 border-2 border-dashed text-[13px]" style={{ borderColor: 'var(--panel-border)', color: 'var(--text-muted)', background: 'var(--chip-bg)', borderRadius: 'var(--radius-card)' }} onClick={(e) => {
                e.stopPropagation();
                fileRef.current?.click();
            }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        <ImagePlus size={22} strokeWidth={1.5}/>
        Загрузить изображение
        <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>или перетащите файл сюда</span>
      </button>);
    }
    else if (card.type === 'link') {
        const d = card.data as Extract<Card['data'], {
            kind: 'link';
        }>;
        if (linkEdit || !d.url) {
            const isEdit = !!d.url;
            inner = (<div className="flex w-full flex-col gap-1.5 p-[10px]" style={{ background: 'var(--card-bg)', border: `1px solid var(--card-border)`, borderRadius: 'var(--radius-card)' }} onDoubleClick={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)', fontSize: 12 }}>
            <Link2 size={13}/>
            {isEdit ? 'Изменить ссылку' : 'Новая ссылка'}
          </div>
          <input ref={linkUrlRef} data-nodrag className="min-w-0 rounded border px-2 py-1 outline-none focus:border-[var(--accent)]" style={{ borderColor: 'var(--card-border)', fontSize: 12.5, color: 'var(--text-main)', background: 'transparent', width: '100%' }} placeholder="https://example.com" value={urlDraft} onChange={(e) => setUrlDraft(e.target.value)} onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        saveLink();
                    }
                    else if (e.key === 'Escape') {
                        cancelLinkEditor();
                    }
                }}/>
          <input data-nodrag className="min-w-0 rounded border px-2 py-1 outline-none focus:border-[var(--accent)]" style={{ borderColor: 'var(--card-border)', fontSize: 12.5, color: 'var(--text-main)', background: 'transparent', width: '100%' }} placeholder="Название ссылки" value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        saveLink();
                    }
                    else if (e.key === 'Escape') {
                        cancelLinkEditor();
                    }
                }}/>
          <textarea data-nodrag className="min-w-0 resize-none rounded border px-2 py-1 outline-none focus:border-[var(--accent)]" style={{ borderColor: 'var(--card-border)', fontSize: 12.5, color: 'var(--text-main)', background: 'transparent', width: '100%', height: 44 }} placeholder="Краткое описание (необязательно)" value={descDraft} onChange={(e) => setDescDraft(e.target.value)} onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Escape')
                        cancelLinkEditor();
                }}/>
          <div className="flex items-center justify-end gap-1.5">
            {isEdit ? (<button data-nodrag className="rounded border px-2 py-1" style={{ borderColor: 'var(--card-border)', color: 'var(--text-secondary)', fontSize: 12, background: 'transparent' }} onClick={(e) => {
                        e.stopPropagation();
                        cancelLinkEditor();
                    }} onPointerDown={(e) => e.stopPropagation()}>
                Отмена
              </button>) : null}
            <button data-nodrag className="rounded px-2.5 py-1 text-white" style={{ background: 'var(--accent)', fontSize: 12 }} onClick={(e) => {
                    e.stopPropagation();
                    saveLink();
                }} onPointerDown={(e) => e.stopPropagation()}>
              Сохранить
            </button>
          </div>
        </div>);
        }
        else {
            let host = d.url;
            try {
                host = new URL(d.url).hostname.replace(/^www\./, '');
            }
            catch {
                host = d.url.replace(/^https?:\/\//, '');
            }
            inner = (<div className="flex flex-1 w-full items-start gap-2.5 p-[10px]" style={{ background: 'var(--card-bg)', border: `1px solid var(--card-border)`, borderRadius: 'var(--radius-card)' }} onDoubleClick={onDoubleClick}>
          <div className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full" style={{ background: 'var(--chip-bg)', color: 'var(--text-secondary)' }}>
            <Link2 size={15}/>
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate" style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-main)' }}>
              {d.title || host}
            </div>
            {d.description ? (<div className="break-words" style={{
                        fontSize: 11.5,
                        lineHeight: 1.4,
                        color: 'var(--text-muted)',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                    }}>
                {d.description}
              </div>) : null}
            <div className="truncate" style={{ fontSize: 11, color: 'var(--text-faint)' }}>
              {d.url.replace(/^https?:\/\//, '')}
            </div>
          </div>
          <ArrowUpRight size={14} style={{ color: 'var(--text-muted)', marginTop: 4, flexShrink: 0 }}/>
        </div>);
        }
    }
    else if (card.type === 'board') {
        inner = <BoardCardBody cardId={cardId} card={card} onToggleIcon={() => setPanel(panel === 'icon' ? null : 'icon')}/>;
    }
    else if (card.type === 'column') {
        const d = card.data as Extract<Card['data'], {
            kind: 'column';
        }>;
        inner = <ColumnBody cardId={cardId} boardId={boardId} card={card} d={d}/>;
    }
    else if (card.type === 'catalog') {
        const d = card.data as Extract<Card['data'], {
            kind: 'catalog';
        }>;
        inner = <CatalogBody cardId={cardId} card={card} d={d}/>;
    }
    else if (card.type === 'data') {
        const d = card.data as Extract<Card['data'], {
            kind: 'data';
        }>;
        inner = <DataBody cardId={cardId} boardId={boardId} d={d}/>;
    }
    else if (card.type === 'subject' || card.type === 'object') {
        inner = (<EntityVisualBody cardId={cardId} card={card} kind={card.type} expanded={entExpanded} onToggleExpanded={() => {
                setEntExpanded(!entExpanded);
                if (entExpanded)
                    setPanel(null);
            }} iconPanelOpen={panel === 'icon'} onToggleIcon={() => setPanel(panel === 'icon' ? null : 'icon')}/>);
    }
    else if (card.type === 'organization') {
        inner = (<EntityBody cardId={cardId} card={card} kind="organization" iconPanelOpen={panel === 'icon'} onToggleIcon={() => setPanel(panel === 'icon' ? null : 'icon')}/>);
    }
    const showMeta = !isDraw;
    return (<div ref={rootRef} data-card-id={cardId} data-column-id={card.type === 'column' ? cardId : undefined} className={shellClass} style={mergedStyle} onPointerDown={onPointerDown} onClick={onShellClick} onMouseEnter={onCardEnter} onMouseLeave={onCardLeave} onDoubleClick={card.type === 'column' ? onDoubleClick : undefined} onContextMenu={onContextMenu} onDragOver={card.type === 'image' ? (e) => e.preventDefault() : undefined} onDrop={card.type === 'image' ? onDropFile : undefined}>

      {showMeta && alarmDue ? <div className="deadline-overlay"/> : null}

      {inner}

      {card.type !== 'note' && card.type !== 'shape' && card.color && !entityFigure ? (<div className="pointer-events-none absolute bottom-0 left-0 right-0" style={{
                height: 8,
                background: stripColor(card, theme, mixCards),
                borderBottomLeftRadius: 'calc(var(--radius-card) - 1px)',
                borderBottomRightRadius: 'calc(var(--radius-card) - 1px)',
            }}/>) : null}

      {card.tags && card.tags.length && !entityFigure ? (<div className="pointer-events-none absolute inset-0 rounded-[inherit]" style={{ background: tagTint(card, theme, mixCards), opacity: 0.22 }}/>) : null}

      {showMeta ? <StateBadges card={card} due={alarmDue}/> : null}
      {showMeta && panel === 'alarm' ? (<div style={{
                position: 'absolute',
                zIndex: 60,
                bottom: 34,
                right: 0,
            }}>
          <AlarmPanel value={card.alarmAt ?? null} onSave={(v) => {
                useAppStore.getState().setCardMeta(cardId, { alarmAt: v });
                setPanel(null);
            }} onClose={() => setPanel(null)}/>
        </div>) : null}

      {showMeta && panel === 'icon' && (card.type === 'board' || card.type === 'document') ? (<div style={{ position: 'absolute', top: 4, left: 4, right: 4, zIndex: 60 }}>
          <CardIconPickerPanel icon={card.icon} defaultTab={card.type === 'document' ? 'docs' : 'picon'} onPick={(ref) => useAppStore.getState().setCardMeta(cardId, { icon: ref })} onClear={() => {
                useAppStore.getState().setCardMeta(cardId, { icon: undefined });
                setPanel(null);
            }} onClose={() => setPanel(null)}/>
        </div>) : null}

      {!isDraw ? (<div data-nodrag className="mln-drag-handle" style={{
                opacity: showHandles && !card.locked ? 1 : 0,
                pointerEvents: showHandles && !card.locked ? 'auto' : 'none',
            }} onPointerDown={(e) => {
                if (e.button !== 0)
                    return;
                e.stopPropagation();
                beginDrag(e);
            }}>
          <span className="mln-knob">
            <GripHorizontal size={13} strokeWidth={2}/>
          </span>
        </div>) : null}

      <button data-nodrag aria-label="Создать связь" className="mln-dot mln-dot-left" style={{ opacity: showHandles && !isDraw ? 1 : 0, pointerEvents: showHandles && !isDraw ? 'auto' : 'none' }} onPointerDown={(e) => startConnect(e, cardId)}/>
      <button data-nodrag aria-label="Создать связь" className="mln-dot mln-dot-right" style={{ opacity: showHandles && !isDraw ? 1 : 0, pointerEvents: showHandles && !isDraw ? 'auto' : 'none' }} onPointerDown={(e) => startConnect(e, cardId)}/>
      <button data-nodrag aria-label="Создать связь" className="mln-dot mln-dot-top" style={{ opacity: showHandles && !isDraw ? 1 : 0, pointerEvents: showHandles && !isDraw ? 'auto' : 'none' }} onPointerDown={(e) => startConnect(e, cardId)}/>
      <button data-nodrag aria-label="Создать связь" className="mln-dot mln-dot-bottom" style={{ opacity: showHandles && !isDraw ? 1 : 0, pointerEvents: showHandles && !isDraw ? 'auto' : 'none' }} onPointerDown={(e) => startConnect(e, cardId)}/>

      {(card.comments?.length ?? 0) > 0 || commentsOpen ? (<button data-nodrag aria-label="Комментарии" className="comment-badge" onClick={(e) => {
                e.stopPropagation();
                useAppStore.getState().toggleCommentsOpen(cardId);
            }} onPointerDown={(e) => e.stopPropagation()}>
          <MessageSquare size={12}/>
          <span>{card.comments?.length ?? 0}</span>
        </button>) : null}
      {commentsOpen ? (<div data-nodrag className="comments-thread" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <div className="ct-list">
            {(card.comments ?? []).length === 0 ? (<div className="ct-empty">Комментариев пока нет</div>) : ((card.comments ?? []).map((c) => (<div key={c.id} className="ct-msg">
                  <div className="ct-meta">
                    <span className="ct-author">Вы</span>
                    <button className="ct-del" aria-label="Удалить комментарий" onClick={(e) => {
                    e.stopPropagation();
                    useAppStore.getState().deleteComment(cardId, c.id);
                }}>
                      ×
                    </button>
                  </div>
                  <div className="ct-text">{c.text}</div>
                </div>)))}
          </div>
          <input data-nodrag className="ct-input" placeholder="Комментарий…" value={ctDraft} onChange={(e) => setCtDraft(e.target.value)} onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter' && ctDraft.trim()) {
                    useAppStore.getState().addComment(cardId, ctDraft.trim());
                    setCtDraft('');
                }
                if (e.key === 'Escape')
                    e.currentTarget.blur();
            }}/>
        </div>) : null}

      {!isDraw ? (<div data-nodrag className="mln-resize" style={{
                opacity: showHandles && !card.locked ? 1 : 0,
                pointerEvents: showHandles && !card.locked ? 'auto' : 'none',
            }} onPointerDown={(e) => {
                if (e.button !== 0)
                    return;
                if (card.locked)
                    return;
                startResize(e, cardId, card, autoH, autoH ? contentHeightOf(rootRef.current) : card.h);
            }}>
          <MoveDiagonal size={10} strokeWidth={2.2}/>
        </div>) : null}

      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => {
            const f = e.target.files?.[0];
            if (f)
                readImage(f);
            e.target.value = '';
        }}/>
    </div>);
}
// ── Вложенный лист: клик по миниатюре открывает лист, клик по названию ──
// переименовывает, правая кнопка — контекстное меню с «Переименовать».
function BoardCardBody({ cardId, card, onToggleIcon }: {
    cardId: string;
    card: Card;
    onToggleIcon: () => void;
}) {
    const d = card.data as Extract<Card['data'], {
        kind: 'board';
    }>;
    const subBoardId = d.boardId;
    const title = useAppStore((s) => s.boards[subBoardId]?.title) ?? '';
    const [renaming, setRenaming] = useState(false);
    useEffect(() => {
        const onStart = (ev: Event) => {
            if ((ev as CustomEvent).detail !== cardId)
                return;
            setRenaming(true);
        };
        window.addEventListener('klaster-rename-board', onStart);
        return () => window.removeEventListener('klaster-rename-board', onStart);
    }, [cardId]);
    return (<div className="flex h-full w-full flex-col overflow-hidden" style={{ background: 'var(--card-bg)', border: `1px solid var(--card-border)`, borderRadius: 'var(--radius-card)' }}>
      {/* Миниатюра — единственное место входа в лист */}
      <div className="min-h-0 flex-1 p-[6px] pb-0" data-nodrag role="button" tabIndex={0} aria-label={`Открыть лист «${title || 'Без названия'}»`} style={{ cursor: 'pointer' }} onClick={(e) => {
            e.stopPropagation();
            if (subBoardId)
                useAppStore.getState().openSubBoard(subBoardId);
        }} onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
                e.preventDefault();
                if (subBoardId)
                    useAppStore.getState().openSubBoard(subBoardId);
            }
        }}>
        <BoardThumb boardId={subBoardId} width={card.w - 12} height={card.h - 44}/>
      </div>
      <div className="flex items-center gap-1.5 px-[8px] py-[6px]">
        <IconChip small icon={card.icon} onClick={onToggleIcon}/>
        {renaming ? (<input data-nodrag autoFocus aria-label="Название листа" className="min-w-0 flex-1 border-b bg-transparent outline-none" style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-main)', borderColor: 'var(--accent)' }} value={title} placeholder="Название листа" onFocus={() => pushOnce(`board-title:${cardId}`)} onChange={(e) => useAppStore.getState().renameBoard(subBoardId, e.target.value)} onBlur={() => setRenaming(false)} onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter' || e.key === 'Escape')
                    e.currentTarget.blur();
            }}/>) : (<button data-nodrag type="button" className="min-w-0 flex-1 cursor-text truncate text-left" style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-main)', background: 'transparent', border: 0, padding: 0 }} onClick={(e) => {
                e.stopPropagation();
                setRenaming(true);
            }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
            {title || 'Без названия'}
          </button>)}
        <ArrowUpRight size={13} style={{ color: 'var(--text-muted)', marginLeft: 'auto', flexShrink: 0 }}/>
      </div>
    </div>);
}
function ColumnBody({ cardId, boardId, d, }: {
    cardId: string;
    boardId: string;
    card: Card;
    d: Extract<Card['data'], {
        kind: 'column';
    }>;
}) {
    const board = useAppStore((s) => s.boards[boardId]);
    const dropPreview = useAppStore((s) => s.dropPreview);
    const editing = useAppStore((s) => s.editingId === cardId);
    const titleRef = useRef<HTMLInputElement>(null);
    const isDropTarget = dropPreview?.columnId === cardId;
    const byId = useMemo(() => new Map((board?.cards ?? []).map((c) => [c.id, c])), [board]);
    const children = d.cardIds
        .map((cid) => byId.get(cid))
        .filter((c): c is Card => !!c);
    return (<div className="flex-1 w-full p-[8px]" style={{
            background: isDropTarget ? 'var(--accent-soft)' : 'var(--chip-bg)',
            border: `1px ${isDropTarget ? 'dashed var(--accent)' : 'solid var(--card-border)'}`,
            borderRadius: 'var(--radius-card)',
        }}>
      <div className="mb-1.5 px-1">
        {editing ? (<input data-nodrag ref={titleRef} autoFocus className="w-full border-b outline-none" style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)', borderColor: 'var(--accent)', background: 'transparent' }} value={d.title} placeholder="Название колонки" onFocus={() => pushOnce(`col-title:${cardId}`)} onChange={(e) => useAppStore.getState().updateCardData(cardId, { kind: 'column', title: e.target.value, cardIds: d.cardIds })} onBlur={blurEndEditing} onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape' || e.key === 'Enter')
                    e.currentTarget.blur();
            }}/>) : (<div className="truncate" style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }} onDoubleClick={(e) => {
                e.stopPropagation();
                useAppStore.getState().setEditing(cardId);
            }}>
            {d.title || <span style={{ color: 'var(--text-muted)' }}>Колонка</span>}
          </div>)}
      </div>

      <div className="flex flex-col gap-[8px]">
        {children.map((child, i) => (<div key={child.id} data-child-id={child.id}>
            {isDropTarget && dropPreview?.index === i ? <InsertLine /> : null}
            <CardView cardId={child.id} boardId={boardId}/>
          </div>))}
        {isDropTarget && (dropPreview?.index ?? 0) >= children.length ? <InsertLine /> : null}
        {children.length === 0 && !isDropTarget ? (<div className="flex h-[64px] items-center justify-center rounded-[4px] border border-dashed" style={{ borderColor: 'var(--panel-border)', color: 'var(--text-muted)', fontSize: 12 }}>
            Перетащите карточку сюда
          </div>) : null}
      </div>
    </div>);
}
function InsertLine() {
    return <div className="my-[-2px] h-[3px] w-full rounded-full" style={{ background: 'var(--accent)' }}/>;
}
interface LinkDragSession {
    link: CatalogLink;
    fromCardId: string;
    ghost: HTMLElement;
    line: HTMLElement;
    startX: number;
    startY: number;
    moved: boolean;
}
function detachLinkLine(line: HTMLElement) {
    line.parentElement?.removeChild(line);
}
function linkDropListAt(x: number, y: number): {
    list: HTMLElement;
    cardId: string;
    row: HTMLElement | null;
} | null {
    const els = document.elementsFromPoint(x, y);
    for (const el of els) {
        const rowEl = el.closest('[data-catalog-row]') as HTMLElement | null;
        if (rowEl) {
            const list = rowEl.closest('[data-catalog-list]') as HTMLElement | null;
            if (list?.dataset.catalogList)
                return { list, cardId: list.dataset.catalogList, row: rowEl };
        }
        const bodyEl = el.closest('[data-catalog-body]') as HTMLElement | null;
        if (bodyEl?.dataset.catalogBody) {
            const list = bodyEl.querySelector('[data-catalog-list]') as HTMLElement | null;
            if (list)
                return { list, cardId: bodyEl.dataset.catalogBody, row: null };
        }
    }
    return null;
}
function moveCatalogLink(link: CatalogLink, fromCardId: string, toCardId: string, index: number) {
    const st = useAppStore.getState();
    const board = Object.values(st.boards).find((b) => b.cards.some((c) => c.id === fromCardId));
    if (!board)
        return;
    const srcCard = board.cards.find((c) => c.id === fromCardId);
    const dstCard = board.cards.find((c) => c.id === toCardId);
    if (!srcCard || !dstCard || srcCard.data.kind !== 'catalog' || dstCard.data.kind !== 'catalog')
        return;
    const srcLinks = srcCard.data.links.filter((l) => l.id !== link.id);
    if (fromCardId === toCardId) {
        const i = Math.max(0, Math.min(index, srcLinks.length));
        srcLinks.splice(i, 0, link);
        st.updateCardData(fromCardId, { kind: 'catalog', category: srcCard.data.category, title: srcCard.data.title, links: srcLinks });
        return;
    }
    const dstLinks = dstCard.data.links.slice();
    const i = Math.max(0, Math.min(index, dstLinks.length));
    dstLinks.splice(i, 0, link);
    st.updateCardData(fromCardId, { kind: 'catalog', category: srcCard.data.category, title: srcCard.data.title, links: srcLinks });
    st.updateCardData(toCardId, { kind: 'catalog', category: dstCard.data.category, title: dstCard.data.title, links: dstLinks });
}
function startCatalogLinkDrag(e: React.PointerEvent, link: CatalogLink, fromCardId: string) {
    if (e.button !== 0)
        return;
    e.preventDefault();
    e.stopPropagation();
    const ghost = document.createElement('div');
    ghost.textContent = link.title || (link.url ? link.url.replace(/^https?:\/\//, '') : 'Ссылка');
    Object.assign(ghost.style, {
        position: 'fixed',
        zIndex: '10000',
        maxWidth: '260px',
        padding: '5px 10px',
        fontSize: '12px',
        fontWeight: '500',
        color: 'var(--text-main)',
        background: 'var(--card-bg)',
        border: '1px solid var(--accent)',
        borderRadius: '8px',
        boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
        pointerEvents: 'none',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        left: `${e.clientX + 14}px`,
        top: `${e.clientY + 10}px`,
    } as Partial<CSSStyleDeclaration>);
    document.body.append(ghost);
    const line = document.createElement('div');
    line.style.height = '3px';
    line.style.width = '100%';
    line.style.borderRadius = '2px';
    line.style.background = 'var(--accent)';
    line.style.margin = '1px 0';
    const s: LinkDragSession = { link, fromCardId, ghost, line, startX: e.clientX, startY: e.clientY, moved: false };
    const move = (ev: PointerEvent) => {
        ghost.style.left = `${ev.clientX + 14}px`;
        ghost.style.top = `${ev.clientY + 10}px`;
        if (!s.moved) {
            if (Math.hypot(ev.clientX - s.startX, ev.clientY - s.startY) < 4)
                return;
            s.moved = true;
            useAppStore.getState().pushHistory();
        }
        const target = linkDropListAt(ev.clientX, ev.clientY);
        if (target && line.parentElement !== target.list) {
            detachLinkLine(line);
            target.list.append(line);
        }
        else if (!target) {
            detachLinkLine(line);
        }
        if (target?.row) {
            target.list.insertBefore(line, target.row);
        }
        else if (target) {
            target.list.append(line);
        }
    };
    const up = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        detachLinkLine(line);
        ghost.remove();
        if (!s.moved)
            return;
        const st = useAppStore.getState();
        const target = linkDropListAt(ev.clientX, ev.clientY);
        if (target) {
            const srcRow = target.list.querySelector(`[data-catalog-row][data-row-id="${s.link.id}"]`);
            let index = 0;
            for (const child of Array.from(target.list.children)) {
                if (child === line)
                    break;
                if (!(child instanceof HTMLElement) || !child.dataset.rowId)
                    continue;
                if (child === srcRow)
                    continue;
                index++;
            }
            moveCatalogLink(s.link, s.fromCardId, target.cardId, index);
            return;
        }
        const overAnyCatalog = !!document.elementsFromPoint(ev.clientX, ev.clientY).find((el) => (el as Element).closest?.('[data-catalog-body]'));
        if (!overAnyCatalog) {
            const w = clientToWorld(ev.clientX, ev.clientY);
            if (w) {
                const id = st.addCard('link', w.x - 130, w.y - 40);
                if (id) {
                    st.setSelection([id]);
                    st.updateCardData(id, {
                        kind: 'link',
                        url: s.link.url,
                        title: s.link.title || (s.link.url ? (() => { try {
                            return new URL(s.link.url).hostname.replace(/^www\./, '');
                        }
                        catch {
                            return s.link.url;
                        } })() : 'Ссылка'),
                        description: s.link.task ?? '',
                    });
                }
            }
        }
    };
    const cancel = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        detachLinkLine(line);
        ghost.remove();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
}
const azCollator = new Intl.Collator('ru');
function isCyrillicStart(s: string): boolean {
    return /[а-яё]/i.test(s.trim()[0] ?? '');
}
function azCompare(a: CatalogLink, b: CatalogLink, hostOf: (url: string) => string): number {
    const ta = (a.title || hostOf(a.url) || '').toLowerCase();
    const tb = (b.title || hostOf(b.url) || '').toLowerCase();
    const ra = isCyrillicStart(ta);
    const rb = isCyrillicStart(tb);
    if (ra !== rb)
        return ra ? -1 : 1;
    return azCollator.compare(ta, tb);
}
function CatalogBody({ cardId, d, }: {
    cardId: string;
    card: Card;
    d: Extract<Card['data'], {
        kind: 'catalog';
    }>;
}) {
    const [editLinkId, setEditLinkId] = useState<string | null>(null);
    const [urlDraft, setUrlDraft] = useState('');
    const [titleDraft, setTitleDraft] = useState('');
    const [taskDraft, setTaskDraft] = useState('');
    const [sortAZ, setSortAZ] = useState(false);
    const urlRef = useRef<HTMLInputElement>(null);
    const patch = (p: Partial<{
        category: CatalogCategory;
        title: string;
        links: CatalogLink[];
    }>, push = false) => {
        if (push)
            pushOnce(`cat:${cardId}:${Object.keys(p)[0] ?? ''}`);
        useAppStore.getState().updateCardData(cardId, {
            kind: 'catalog',
            category: p.category ?? d.category,
            title: p.title ?? d.title,
            links: p.links ?? d.links,
        });
    };
    const hostOf = (url: string) => {
        try {
            return new URL(url).hostname.replace(/^www\./, '');
        }
        catch {
            return url.replace(/^https?:\/\//, '');
        }
    };
    const openLinkEditor = (link: CatalogLink) => {
        setEditLinkId(link.id);
        setUrlDraft(link.url);
        setTitleDraft(link.title);
        setTaskDraft(link.task ?? '');
        setTimeout(() => urlRef.current?.focus(), 0);
    };
    const addLink = () => {
        const link: CatalogLink = { id: uid(), url: '', title: '' };
        patch({ links: [...d.links, link] }, true);
        setEditLinkId(link.id);
        setUrlDraft('');
        setTitleDraft('');
        setTaskDraft('');
        setTimeout(() => urlRef.current?.focus(), 0);
    };
    const saveLink = () => {
        let url = urlDraft.trim();
        const title = titleDraft.trim();
        const task = taskDraft.trim();
        if (!url) {
            patch({ links: d.links.filter((l) => l.id !== editLinkId) }, true);
            setEditLinkId(null);
            return;
        }
        if (!/^https?:\/\//.test(url))
            url = 'https://' + url;
        const host = hostOf(url);
        patch({ links: d.links.map((l) => (l.id === editLinkId ? { ...l, url, title: title || host, task } : l)) }, true);
        setEditLinkId(null);
    };
    const removeLink = (id: string) => {
        patch({ links: d.links.filter((l) => l.id !== id) }, true);
        if (editLinkId === id)
            setEditLinkId(null);
    };
    return (<div data-catalog-body={cardId} className="relative flex w-full flex-1 flex-col p-[10px]" style={{
            background: 'var(--card-bg)',
            border: '1px solid var(--card-border)',
            color: 'var(--text-main)',
            borderRadius: 'var(--radius-card)',
            minHeight: 60,
        }} onDoubleClick={(e) => e.stopPropagation()}>

      <div className="flex flex-wrap items-center gap-1">
        {(Object.keys(CATALOG_CATEGORIES) as CatalogCategory[]).map((cat) => {
            const active = d.category === cat;
            return (<button key={cat} data-nodrag className="rounded-full px-2 py-[2px] transition-colors" style={{
                    fontSize: 10.5,
                    lineHeight: 1.4,
                    fontWeight: active ? 600 : 400,
                    background: active ? 'var(--accent-soft)' : 'var(--chip-bg)',
                    color: active ? 'var(--accent-strong)' : 'var(--text-muted)',
                    border: `1px solid ${active ? 'transparent' : 'var(--chip-border)'}`,
                }} onClick={(e) => {
                    e.stopPropagation();
                    patch({ category: cat }, true);
                }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
              {CATALOG_CATEGORIES[cat]}
            </button>);
        })}
      </div>

      <div className="mt-1 flex items-center">
        <button data-nodrag aria-label="Расположить по алфавиту" className="rounded-full px-2 py-[2px] transition-colors" style={{
            fontSize: 10.5,
            lineHeight: 1.4,
            fontWeight: sortAZ ? 600 : 400,
            background: sortAZ ? 'var(--accent-soft)' : 'var(--chip-bg)',
            color: sortAZ ? 'var(--accent-strong)' : 'var(--text-muted)',
            border: `1px solid ${sortAZ ? 'transparent' : 'var(--chip-border)'}`,
        }} onClick={(e) => {
            e.stopPropagation();
            setSortAZ((v) => !v);
        }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          А-Я
        </button>
      </div>

      <button data-nodrag aria-label="Скопировать ссылки текстом" className="absolute flex items-center justify-center rounded transition-colors" style={{ right: 3, bottom: 3, width: 18, height: 18, color: 'var(--text-muted)', opacity: 0.55 }} onClick={(e) => {
            e.stopPropagation();
            const text = [d.title || 'Каталог', ...d.links.map((l) => (l.title ? l.title + ' — ' : '') + l.url)].join('\n');
            void navigator.clipboard?.writeText(text).catch(() => { });
        }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        <Copy size={11} strokeWidth={1.8}/>
      </button>

      <input data-nodrag className="mt-1.5 w-full border-0 bg-transparent p-0 outline-none" style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35, color: 'var(--text-main)' }} value={d.title} placeholder="" onFocus={() => pushOnce(`cat-title:${cardId}`)} onChange={(e) => patch({ title: e.target.value })} onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape')
                e.currentTarget.blur();
        }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}/>

      <div className="mt-1.5 mb-1 h-px w-full" style={{ background: 'var(--card-border)' }}/>

      <div className="flex flex-col gap-[2px]" data-catalog-list={cardId}>
        {(sortAZ ? [...d.links].sort((a, b) => azCompare(a, b, hostOf)) : d.links).map((link) => editLinkId === link.id ? (<div key={link.id} className="flex flex-col gap-1 rounded px-1 py-1" style={{ background: 'var(--chip-bg)' }}>
              <input ref={urlRef} data-nodrag className="w-full rounded border px-2 py-1 outline-none focus:border-[var(--accent)]" style={{ borderColor: 'var(--card-border)', fontSize: 12, color: 'var(--text-main)', background: 'transparent' }} placeholder="https://example.com" value={urlDraft} onChange={(e) => setUrlDraft(e.target.value)} onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                    e.preventDefault();
                    saveLink();
                }
                else if (e.key === 'Escape') {
                    setEditLinkId(null);
                }
            }}/>
              <input data-nodrag className="w-full rounded border px-2 py-1 outline-none focus:border-[var(--accent)]" style={{ borderColor: 'var(--card-border)', fontSize: 12, color: 'var(--text-main)', background: 'transparent' }} placeholder="Название ссылки" value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                    e.preventDefault();
                    saveLink();
                }
                else if (e.key === 'Escape') {
                    setEditLinkId(null);
                }
            }}/>
              <input data-nodrag className="w-full rounded border px-2 py-1 outline-none focus:border-[var(--accent)]" style={{ borderColor: 'var(--card-border)', fontSize: 12, color: 'var(--text-main)', background: 'transparent' }} placeholder="Задача — зачем ссылка, что с ней делать" value={taskDraft} onChange={(e) => setTaskDraft(e.target.value)} onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                    e.preventDefault();
                    saveLink();
                }
                else if (e.key === 'Escape') {
                    setEditLinkId(null);
                }
            }}/>
              <div className="flex items-center justify-end gap-1.5">
                <button data-nodrag className="rounded px-2 py-[3px]" style={{ fontSize: 11.5, color: 'var(--text-secondary)', border: '1px solid var(--card-border)', background: 'transparent' }} onClick={(e) => {
                e.stopPropagation();
                setEditLinkId(null);
            }} onPointerDown={(e) => e.stopPropagation()}>
                  Отмена
                </button>
                <button data-nodrag className="rounded px-2.5 py-[3px] text-white" style={{ fontSize: 11.5, background: 'var(--accent)' }} onClick={(e) => {
                e.stopPropagation();
                saveLink();
            }} onPointerDown={(e) => e.stopPropagation()}>
                  Сохранить
                </button>
              </div>
            </div>) : (<div key={link.id} className="group/link flex items-start gap-2 rounded px-1 py-[3px] hover:bg-[var(--hover-bg)]" data-catalog-row data-row-id={link.id}>
              <span data-nodrag aria-label="Перетащить ссылку" className="mt-[1px] flex h-[18px] w-[12px] shrink-0 cursor-grab items-center justify-center opacity-40 transition-opacity group-hover/link:opacity-100" onPointerDown={(e) => startCatalogLinkDrag(e, link, cardId)} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                <GripHorizontal size={12} style={{ color: 'var(--text-muted)' }}/>
              </span>
              <Link2 size={13} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: 2 }}/>
              <div className="min-w-0 flex-1">
                <div className="whitespace-pre-wrap break-words" style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text-main)', lineHeight: 1.35 }} onDoubleClick={(e) => {
                e.stopPropagation();
                if (link.url)
                    copyLinkNotice(link.url);
            }}>
                  {link.title || (link.url ? hostOf(link.url) : 'Без названия')}
                </div>
                {link.url ? (<div className="break-all" style={{ fontSize: 11.5, fontWeight: 500, color: 'var(--text-secondary)', lineHeight: 1.35 }} onDoubleClick={(e) => {
                    e.stopPropagation();
                    copyLinkNotice(link.url);
                }}>
                    {link.url.replace(/^https?:\/\//, '')}
                  </div>) : null}
                {link.task ? (<div className="break-words" style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.35 }}>
                    {link.task}
                  </div>) : null}
              </div>
              <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/link:opacity-100">
                <button data-nodrag aria-label="Изменить ссылку" className="flex h-[18px] w-[18px] items-center justify-center rounded" style={{ color: 'var(--text-muted)' }} onClick={(e) => {
                e.stopPropagation();
                openLinkEditor(link);
            }} onPointerDown={(e) => e.stopPropagation()}>
                  <Pencil size={11}/>
                </button>
                <button data-nodrag aria-label="Удалить ссылку" className="flex h-[18px] w-[18px] items-center justify-center rounded" style={{ color: 'var(--danger, #D25454)' }} onClick={(e) => {
                e.stopPropagation();
                removeLink(link.id);
            }} onPointerDown={(e) => e.stopPropagation()}>
                  <X size={12}/>
                </button>
              </div>
            </div>))}
        {d.links.length === 0 && !editLinkId ? (<div style={{ color: 'var(--text-muted)', fontSize: 12, padding: '2px 4px' }}>
            Добавьте первую ссылку
          </div>) : null}
        <button data-nodrag className="mt-0.5 flex items-center gap-1.5 rounded px-1 py-[3px] text-left" style={{ color: 'var(--text-muted)', fontSize: 12 }} onClick={(e) => {
            e.stopPropagation();
            addLink();
        }} onPointerDown={(e) => e.stopPropagation()}>
          <Plus size={12}/>
          Добавить ссылку
        </button>
      </div>
    </div>);
}
export const CardView = memo(CardViewInner);
