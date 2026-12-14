'use client';
import { create } from 'zustand';
import type { Board, Card, CardData, CardMetaPatch, CardStatus, CalendarTask, CardType, Connection, ConnectionArrow, DrawStroke, Viewport, NoteColor, } from './types';
import { cardDefaultSize, measuredSizes, DRAW_WIDTH, DRAW_STYLES, NOTE_COLORS } from './types';
import type { DrawStyle, DrawToolMode } from './types';
const ARROW_ORDER: ConnectionArrow[] = ['end', 'start', 'both', 'none'];
function nextArrow(a?: ConnectionArrow): ConnectionArrow {
    const i = ARROW_ORDER.indexOf(a ?? 'none');
    return ARROW_ORDER[(i + 1) % ARROW_ORDER.length];
}
import { uid } from './id';
import { MAX_IMAGE_SRC_BYTES, MAX_PHOTO_BYTES, MAX_PHOTO_SIDE, dataUrlBytes, optimizeImageDataUrl, } from './imageData';
import { isThemeId, THEME_BOOT_MS } from './theme';
import type { ThemeId } from './theme';
import { appendPlainToText, clone, cloneTree, collectDescendants, collectImageRefs, compactImageCards, disableDanglingAfterRepeats, migrateEntityCards, normalizeDrawStrokes, repairColumnRefs } from './boardOps';
// Публичный API store переэкспортирует функции, живущие теперь в boardOps.
export { buildBreadcrumbPath, findCardInBoards } from './boardOps';
import { IMAGE_REF_PREFIX, ensureLocalImageKey, extractImagesToVault, pruneImages, setImageKeyFromPassword, } from './imageVault';
import { toast } from '@/hooks/use-toast';
import { hostAvailable, hostCall } from './host';
import { notifyDrawingDraftReset } from './drawBus';
import { runViewTransition } from './viewTransition';
import type { ViewTransitionKind } from './viewTransition';
import { broadcastBoards, initTabSync, tabSyncAvailable } from './tabSync';

export type { ThemeId };
const STORAGE_KEY = 'klaster-app-v3';
const SAVE_INTERVAL_MS = 60000;
let saveDirty = false;
let saveLoopStarted = false;
const SAVE_GLYPHS = '§#@%&*+=<>/\\|~^01ОБЩЕСТВЕННОЕ';
const SAVE_LABEL = 'СОХРАНЯЕТСЯ.';
const SAVE_SCREEN_MIN_MS = 700;
let saveScreenFrame: number | null = null;
function showSavingScreen() {
    try {
        if (document.getElementById('zame-saving'))
            return;
        const d = document.createElement('div');
        d.id = 'zame-saving';
        d.style.cssText =
            'position:fixed;inset:0;z-index:2147483647;background:#050506;' +
                'display:flex;flex-direction:column;align-items:center;justify-content:center;';
        const label = document.createElement('div');
        label.style.cssText =
            'font-family:var(--font-jbmono), ui-monospace, monospace;' +
                'font-size:clamp(18px, 3.4vw, 34px);font-weight:700;letter-spacing:0.08em;' +
                'color:#8f8b80;white-space:pre;';
        label.textContent = SAVE_LABEL;
        document.body.appendChild(d);
        let frame = 0;
        let shown = 0;
        saveScreenFrame = window.setInterval(() => {
            frame++;
            if (shown < SAVE_LABEL.length) {
                if (frame % 2 === 0)
                    shown++;
                label.textContent = SAVE_LABEL.split('')
                    .map((c, i) => (i < shown || c === ' ' ? c : SAVE_GLYPHS[Math.floor(Math.random() * SAVE_GLYPHS.length)]))
                    .join('');
                label.style.color = shown >= SAVE_LABEL.length ? '#c9c4b8' : '#8f8b80';
            }
            else if (saveScreenFrame !== null) {
                window.clearInterval(saveScreenFrame);
                saveScreenFrame = null;
                label.textContent = SAVE_LABEL;
                label.style.color = '#c9c4b8';
            }
        }, 45);
    }
    catch {
    }
}
function hideSavingScreen() {
    try {
        if (saveScreenFrame !== null) {
            window.clearInterval(saveScreenFrame);
            saveScreenFrame = null;
        }
        document.getElementById('zame-saving')?.remove();
    }
    catch {
    }
}
function nextPaint(): Promise<void> {
    return new Promise((resolve) => {
        let done = false;
        const finish = () => {
            if (done)
                return;
            done = true;
            resolve();
        };
        try {
            requestAnimationFrame(() => requestAnimationFrame(finish));
        }
        catch {
            finish();
        }
        window.setTimeout(finish, 120);
    });
}
function startSaveLoop(get: () => AppState) {
    if (saveLoopStarted)
        return;
    saveLoopStarted = true;
    window.setInterval(() => {
        if (!saveDirty)
            return;
        saveDirty = false;
        saveScheduled = true;
        const run = () => {
            saveScheduled = false;
            void saveToStorage(get());
        };
        const idle = (window as unknown as {
            requestIdleCallback?: (cb: () => void, o?: {
                timeout?: number;
            }) => void;
        }).requestIdleCallback;
        if (typeof idle === 'function')
            idle(run, { timeout: 5000 });
        else
            window.setTimeout(run, 200);
    }, SAVE_INTERVAL_MS);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden' && (saveDirty || saveScheduled)) {
            saveDirty = false;
            saveScheduled = false;
            void saveToStorage(get());
        }
    });
    // pagehide срабатывает надёжнее beforeunload при закрытии вкладки:
    // localStorage-запись синхронная, поэтому успевает до выгрузки страницы.
    window.addEventListener('pagehide', () => {
        if (saveDirty || saveScheduled) {
            saveDirty = false;
            saveScheduled = false;
            void saveToStorage(get());
        }
    });
    (window as unknown as {
        __zameFlush?: (force?: boolean) => Promise<unknown>;
    }).__zameFlush = async (force = false) => {
        let saved = true;
        try {
            if (saveDirty || saveScheduled || savePending > 0 || force) {
                saveDirty = false;
                saveScheduled = false;
                showSavingScreen();
                await nextPaint();
                const startedAt = Date.now();
                try {
                    flushSave(get, true);
                    await saveInFlight;
                }
                catch {
                    saved = false;
                }
                const rest = SAVE_SCREEN_MIN_MS - (Date.now() - startedAt);
                if (rest > 0)
                    await new Promise((r) => window.setTimeout(r, rest));
            }
        }
        catch {
            saved = false;
        }
        if (!saved)
            hideSavingScreen();
        if (!hostAvailable()) {
            hideSavingScreen();
        }
        try {
            const wv = (window as unknown as {
                chrome?: {
                    webview?: {
                        postMessage?: (m: unknown) => void;
                    };
                };
            }).chrome;
            wv?.webview?.postMessage?.({ id: -1, op: 'flushed' });
        }
        catch {
        }
        return 1;
    };
}
let quotaWarned = false;
export type FontId = 'golos' | 'inter' | 'jbmono' | 'plex' | 'piazzolla' | 'spectral' | 'literata' | 'pattaya' | 'vibes' | 'caveat' | 'shantell';
export const DEFAULT_FONT: FontId = 'jbmono';
export const DEFAULT_THEME: ThemeId = 'tetrad';
export const DEFAULT_CONTENT_SCALE = 1;
export const CONTENT_SCALE_MIN = 0.85;
export const CONTENT_SCALE_MAX = 2;
export function clampContentScale(v: number): number {
    if (!Number.isFinite(v))
        return DEFAULT_CONTENT_SCALE;
    return Math.min(CONTENT_SCALE_MAX, Math.max(CONTENT_SCALE_MIN, v));
}
function sanitizeSimpleMix(raw: unknown): SimpleMix | null {
    if (!raw || typeof raw !== 'object')
        return null;
    const r = raw as {
        canvas?: unknown;
        cards?: unknown;
        accent?: unknown;
    };
    const pick = (v: unknown): ThemeId | null => (isThemeId(v) ? v : null);
    const mix: SimpleMix = { canvas: pick(r.canvas), cards: pick(r.cards), accent: pick(r.accent) };
    return mix.canvas || mix.cards || mix.accent ? mix : null;
}
let themeBootTimer: ReturnType<typeof setTimeout> | null = null;
function applyFontToDom(font: FontId) {
    if (typeof document !== 'undefined')
        document.documentElement.dataset.font = font;
}
function applyContentScaleToDom(scale: number) {
    if (typeof document !== 'undefined') {
        document.documentElement.style.setProperty('--content-scale', String(scale));
        document.documentElement.style.setProperty('--kegl', String(scale));
    }
}
function applyThemeToDom(theme: ThemeId) {
    if (typeof document !== 'undefined')
        document.documentElement.dataset.theme = theme;
}
function applyPerfToDom(low: boolean) {
    if (typeof document === 'undefined')
        return;
    if (low)
        document.documentElement.dataset.perf = 'low';
    else
        delete document.documentElement.dataset.perf;
}
export interface SimpleMix {
    canvas: ThemeId | null;
    cards: ThemeId | null;
    accent: ThemeId | null;
}
function applySimpleMixToDom(theme: ThemeId, mix: SimpleMix | null) {
    if (typeof document === 'undefined')
        return;
    const root = document.documentElement;
    const on = theme === 'simple' || theme === 'simple-dark';
    const set = (key: 'canvasTheme' | 'cardsTheme' | 'accentTheme', v: ThemeId | null | undefined) => {
        if (on && v)
            root.dataset[key] = v;
        else
            delete root.dataset[key];
    };
    set('canvasTheme', mix?.canvas);
    set('cardsTheme', mix?.cards);
    set('accentTheme', mix?.accent);
}
export function selectContextTheme(s: {
    view: 'home' | 'board';
    breadcrumb: string[];
    boards: Record<string, {
        theme?: ThemeId;
    }>;
    theme: ThemeId;
}): ThemeId {
    if (s.view !== 'board' || !s.breadcrumb.length)
        return s.theme;
    return s.boards[s.breadcrumb[s.breadcrumb.length - 1]]?.theme ?? DEFAULT_THEME;
}
interface HistorySnapshot {
    boards: Record<string, Board>;
}
export type ContextMenuKind = 'card' | 'canvas' | 'connection' | 'board-card';
export interface ContextMenuState {
    x: number;
    y: number;
    wx?: number;
    wy?: number;
    kind: ContextMenuKind;
    cardId?: string;
    connectionId?: string;
}
export interface DropPreview {
    columnId?: string;
    cardId?: string;
    index?: number;
}
export interface DrawTool {
    width: number;
    style: DrawStyle;
    color: string | null;
    mode: DrawToolMode;
}
interface AppState {
    loaded: boolean;
    loadError: boolean;
    boards: Record<string, Board>;
    view: 'home' | 'board';
    breadcrumb: string[];
    viewports: Record<string, Viewport>;
    selection: string[];
    editingId: string | null;
    clipboard: Card[] | null;
    lastPastePos: {
        x: number;
        y: number;
    } | null;
    docToOpen: string | null;
    dragNewType: CardType | null;
    dragging: boolean;
    dropPreview: DropPreview | null;
    connecting: {
        from: string;
        x: number;
        y: number;
    } | null;
    extractGhost: {
        cardId: string;
        screenX: number;
        screenY: number;
    } | null;
    contextMenu: ContextMenuState | null;
    drawMode: boolean;
    drawCancelled: boolean;
    drawEditCardId: string | null;
    drawTool: DrawTool;
    savingDisk: boolean;
    searchOpen: boolean;
    searchDraft: string;
    shortcutsOpen: boolean;
    exportOpen: boolean;
    statusFilter: CardStatus | null;
    tagFilter: string | null;
    commentsOpenIds: string[];
    backlinksOpen: string | null;
    bottomPanel: {
        kind: 'tag' | 'backlinks';
        tag?: string;
        cardId?: string;
        boardId?: string;
    } | null;
    calendarTasks: CalendarTask[];
    font: FontId;
    theme: ThemeId;
    simpleMix: SimpleMix | null;
    backupOnExit: boolean;
    hideHelp: boolean;
    lowPower: boolean;
    defaultNoteColor: NoteColor;
    defaultNoteColorMigrated: boolean;
    lockGate: 'off' | 'locked' | 'new' | 'unlocking';
    contentScale: number;
    themeBoot: boolean;
    layoutTick: number;
    past: HistorySnapshot[];
    future: HistorySnapshot[];
    load: () => void;
    persist: () => void;
    setFont: (font: FontId) => void;
    setTheme: (theme: ThemeId) => void;
    setSimpleMix: (mix: SimpleMix | null) => void;
    setBackupOnExit: (v: boolean) => void;
    setHideHelp: (v: boolean) => void;
    setLowPower: (v: boolean) => void;
    setDefaultNoteColor: (c: NoteColor) => void;
    unlockVault: (pass: string) => Promise<boolean>;
    setLockGate: (v: 'off' | 'locked' | 'new' | 'unlocking') => void;
    setContentScale: (scale: number) => void;
    setView: (view: 'home' | 'board') => void;
    openBoardRoot: (boardId: string) => void;
    openSubBoard: (boardId: string) => void;
    navigateTo: (depth: number) => void;
    setViewport: (boardId: string, vp: Viewport) => void;
    getViewport: (boardId: string) => Viewport;
    pushHistory: () => void;
    pushHistoryTagged: (tag: string) => void;
    pruneAfterRepeats: () => void;
    undo: () => void;
    redo: () => void;
    bumpLayout: () => void;
    /** Серия мутаций как одна транзакция: один undo-шаг, один план сохранения. */
    batchMutate: (fn: () => void) => void;
    createBoard: (title: string) => string;
    deleteBoardTree: (boardId: string) => void;
    duplicateBoardTree: (boardId: string) => string;
    makeDocument: (cardId: string, textOverride?: string) => string;
    renameBoard: (boardId: string, title: string) => void;
    importBoards: (json: unknown) => Promise<boolean>;
    addCard: (type: CardType, x: number, y: number) => string | null;
    addDrawObject: (boardId: string, x: number, y: number, w: number, h: number, data: Extract<CardData, {
        kind: 'draw';
    }>) => string | null;
    updateCardData: (cardId: string, data: CardData) => void;
    setCardMeta: (cardId: string, patch: CardMetaPatch, push?: boolean) => void;
    moveCards: (ids: string[], dx: number, dy: number) => void;
    alignSelection: (side: 'top' | 'left' | 'bottom' | 'right' | 'vcenter' | 'hcenter' | 'dist-h' | 'dist-v') => void;
    resizeCard: (cardId: string, w: number, h: number) => void;
    setCardSize: (cardId: string, w: number, h: number) => void;
    deleteCards: (ids: string[]) => void;
    bringToFront: (cardId: string) => void;
    sendToBack: (cardId: string) => void;
    duplicateCards: (ids: string[]) => void;
    mergeStrokes: (ids: string[]) => void;
    setSelection: (ids: string[]) => void;
    toggleSelection: (id: string) => void;
    selectAll: () => void;
    clearSelection: () => void;
    setEditing: (id: string | null) => void;
    copySelection: () => void;
    cutSelection: () => void;
    pasteClipboard: (x: number, y: number) => void;
    mergeIntoColumn: (draggedIds: string[], targetCardId: string) => void;
    moveCardToColumn: (cardId: string, columnId: string, index: number) => void;
    reorderInColumn: (cardId: string, columnId: string, index: number) => void;
    extractFromColumn: (cardId: string, x: number, y: number) => void;
    unstackColumn: (columnId: string) => void;
    addConnection: (from: string, to: string) => void;
    deleteConnection: (connectionId: string) => void;
    cycleConnectionArrow: (connectionId: string) => void;
    setConnectionArrow: (connectionId: string, arrow: ConnectionArrow) => void;
    setConnectionControlPoint: (connectionId: string, pt: {
        x: number;
        y: number;
    } | null) => void;
    setConnectionLabel: (connectionId: string, label: string | null) => void;
    setBoardTag: (ids: string[], label: string | null) => void;
    setConnecting: (connecting: {
        from: string;
        x: number;
        y: number;
    } | null) => void;
    setDragNewType: (t: CardType | null) => void;
    setDocToOpen: (id: string | null) => void;
    setDragging: (dragging: boolean) => void;
    setDropPreview: (p: DropPreview | null) => void;
    setExtractGhost: (g: {
        cardId: string;
        screenX: number;
        screenY: number;
    } | null) => void;
    openContextMenu: (m: ContextMenuState | null) => void;
    setDrawMode: (on: boolean) => void;
    cancelDrawMode: () => void;
    setDrawTool: (patch: Partial<DrawTool>) => void;
    enterEditDraw: (cardId: string) => void;
    commitEditDraw: (cardId: string, strokes: DrawStroke[]) => void;
    setSearchOpen: (open: boolean) => void;
    setSearchDraft: (q: string) => void;
    setStatusFilter: (f: CardStatus | null) => void;
    setTagFilter: (t: string | null) => void;
    toggleCommentsOpen: (cardId: string) => void;
    closeComments: () => void;
    setBacklinksOpen: (cardId: string | null) => void;
    setBottomPanel: (p: {
        kind: 'tag' | 'backlinks';
        tag?: string;
        cardId?: string;
        boardId?: string;
    } | null) => void;
    addComment: (cardId: string, text: string) => void;
    deleteComment: (cardId: string, commentId: string) => void;
    addCalendarTask: (text: string, repeat: CalendarTask['repeat']) => string;
    toggleCalendarTaskDone: (taskId: string, dateKey: string) => void;
    deleteCalendarTask: (taskId: string) => void;
    setShortcutsOpen: (open: boolean) => void;
    setExportOpen: (open: boolean) => void;
}
type PersistShape = {
    boards: Record<string, Board>;
    view: 'home' | 'board';
    breadcrumb: string[];
    viewports: Record<string, Viewport>;
    font?: FontId;
    theme?: ThemeId;
    simpleMix?: SimpleMix | null;
    backupOnExit?: boolean;
    hideHelp?: boolean;
    lowPower?: boolean;
    defaultNoteColor?: NoteColor;
    defaultNoteColorMigrated?: boolean;
    contentScale?: number;
    drawTool?: DrawTool;
    calendarTasks?: CalendarTask[];
};
function saveToStorage(s: AppState): Promise<void> {
    if (s.loadError)
        return Promise.resolve();
    try {
        const payload: PersistShape = {
            boards: s.boards,
            view: s.view,
            breadcrumb: s.breadcrumb,
            viewports: s.viewports,
            font: s.font,
            theme: s.theme,
            simpleMix: s.simpleMix,
            backupOnExit: s.backupOnExit,
            hideHelp: s.hideHelp,
            lowPower: s.lowPower,
            defaultNoteColor: s.defaultNoteColor,
            defaultNoteColorMigrated: s.defaultNoteColorMigrated === true,
            contentScale: s.contentScale,
            drawTool: s.drawTool,
            calendarTasks: s.calendarTasks,
        };
        const json = JSON.stringify(payload);
        if (hostAvailable()) {
            useAppStore.setState({ savingDisk: true });
            savePending += 1;
            saveInFlight = hostCall('save', json)
                .then(() => {
                savePending -= 1;
                saveFailureCount = 0;
                useAppStore.setState({ savingDisk: false });
            })
                .catch(() => {
                savePending -= 1;
                useAppStore.setState({ savingDisk: false });
                saveDirty = true;
                saveFailureCount++;
                const delay = Math.min(30000, 2 ** saveFailureCount * 1000);
                const jitter = delay / 2 + Math.random() * (delay / 2);
                if (saveRetryTimer)
                    clearTimeout(saveRetryTimer);
                saveRetryTimer = setTimeout(() => {
                    saveDirty = false;
                    void saveToStorage(useAppStore.getState());
                }, jitter);
                toast({ title: 'Не удаётся записать данные — пробую ещё раз', description: 'Ничего не потеряется: повтор сохранения через пару секунд.' });
            });
            return saveInFlight;
        }
        localStorage.setItem(STORAGE_KEY, json);
        saveFailureCount = 0;
        useAppStore.setState({ savingDisk: true });
        window.setTimeout(() => useAppStore.setState({ savingDisk: false }), 1200);
        // Другие вкладки с тем же ключом storage: синхронизация как в tldraw.
        if (tabSyncAvailable())
            broadcastBoards(s.boards);
        return Promise.resolve();
    }
    catch {
        saveDirty = true;
        if (!quotaWarned) {
            quotaWarned = true;
            toast({
                title: 'Изменения не сохраняются',
                description: 'Локальное хранилище браузера переполнено — обычно из-за изображений. Выгрузите листы в JSON и удалите крупные картинки.',
            });
        }
    }
    return Promise.resolve();
}
let saveInFlight: Promise<void> = Promise.resolve();
let saveFailureCount = 0;
let saveRetryTimer: ReturnType<typeof setTimeout> | null = null;
let savePending = 0;
let saveScheduled = false;
function scheduleSave(get: () => AppState) {
    saveDirty = true;
    startSaveLoop(get);
    scheduleBroadcast();
}
// Вещание в другие вкладки (демо): отдельный дебаунс — диск пишет раз в
// минуту, а вкладки пусть видят правки почти сразу. Структурированное
// клонирование в postMessage дешевле полной записи, но не бесплатное,
// поэтому не чаще раза в 1.5 с.
let broadcastTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleBroadcast(): void {
    if (!tabSyncAvailable() || broadcastTimer)
        return;
    broadcastTimer = setTimeout(() => {
        broadcastTimer = null;
        try {
            broadcastBoards(useAppStore.getState().boards);
        }
        catch {
        }
    }, 1500);
}
function flushSave(get: () => AppState, force = false) {
    // force: сохраняем текущее состояние даже если «ничего не менялось» —
    // так команда выхода из обёртки (__zameFlush) гарантированно пишет файл,
    // а не полагается на то, что фоновый цикл успел сохраниться раньше.
    if (!saveDirty && !force)
        return;
    saveDirty = false;
    if (saveRetryTimer) {
        clearTimeout(saveRetryTimer);
        saveRetryTimer = null;
    }
    void saveToStorage(get());
}
function viewTransitionKind(theme: ThemeId): ViewTransitionKind {
    switch (theme) {
        case 'academic': return 'iris';
        case 'academic-light': return 'paper';
        case 'shaomi': return 'pop';
        case 'shaomi-dark': return 'ember';
        case 'miuay': return 'swoosh';
        case 'miuay-dark': return 'ion';
        case 'lin': return 'term';
        case 'lin-dark': return 'scan';
        case 'simple':
        case 'simple-dark': return 'plain';
        case 'tetrad':
        case 'tetrad-dark': return 'breeze';
        default: return 'bokeh';
    }
}
function isCardData(v: unknown): v is CardData {
    if (!v || typeof v !== 'object')
        return false;
    const kind = (v as Record<string, unknown>).kind;
    // kind обязан быть из известного набора: malformed import с неизвестным
    // kind отфильтровывается здесь, а не падает в рендере.
    return typeof kind === 'string' && CARD_DATA_KINDS.has(kind);
}
// Глубокая нормализация импортированной карточки (по мотивам валидаторов
// записей tldraw): мусорная геометрия чинится, битые данные выкидываются
// поштучно — одна кривая карточка не должна ломать лист.
function sanitizeImportedCard(c: Card): Card {
    const def = cardDefaultSize(c.type);
    c.x = Number.isFinite(c.x) ? c.x : 0;
    c.y = Number.isFinite(c.y) ? c.y : 0;
    c.w = Number.isFinite(c.w) && c.w > 0 ? Math.min(c.w, 8000) : def.w;
    c.h = Number.isFinite(c.h) && c.h > 0 ? Math.min(c.h, 8000) : def.h;
    const d = c.data as Record<string, unknown>;
    if (d.kind === 'todo' && Array.isArray(d.items)) {
        d.items = (d.items as unknown[]).filter((it) => {
            const item = it as Record<string, unknown> | null;
            return !!item && typeof item.id === 'string' && !!item.id && typeof item.text === 'string';
        });
    }
    else if ((d.kind === 'note' || d.kind === 'text' || d.kind === 'document') && typeof d.text !== 'string') {
        d.text = '';
    }
    else if (d.kind === 'link') {
        if (typeof d.url !== 'string')
            d.url = '';
        if (typeof d.title !== 'string')
            d.title = '';
    }
    else if (d.kind === 'column' && !Array.isArray(d.cardIds)) {
        d.cardIds = [];
    }
    else if (d.kind === 'catalog' && !Array.isArray(d.links)) {
        d.links = [];
    }
    else if (d.kind === 'data') {
        if (!Array.isArray(d.columns))
            d.columns = [];
        if (!Array.isArray(d.rows))
            d.rows = [];
    }
    return c;
}
const CARD_DATA_KINDS: ReadonlySet<string> = new Set([
    'document',
    'note',
    'text',
    'todo',
    'image',
    'link',
    'board',
    'column',
    'draw',
    'catalog',
    'subject',
    'organization',
    'object',
    'shape',
    'data',
]);
function sanitizeTool(v: unknown): DrawTool {
    const t = (v ?? {}) as Partial<DrawTool>;
    const width = typeof t.width === 'number' && t.width > 0 && t.width <= 40 ? t.width : DRAW_WIDTH;
    const style: DrawStyle = t.style && DRAW_STYLES.includes(t.style) ? t.style : 'ink';
    const color = typeof t.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(t.color) ? t.color : null;
    const mode: DrawToolMode = t.mode === 'select' || t.mode === 'erase' ? t.mode : 'draw';
    return { width, style, color, mode };
}
const HIST_MERGE_MS = 1200;
let histTag: string | null = null;
let histTagAt = 0;
// Транзакция (аналог editor.run в tldraw): серия операций внутри batchMutate
// даёт один undo-шаг и один план сохранения вместо N.
let batchDepth = 0;
let batchHistPushed = false;
// Софт-лимит размера листа (maxShapesPerPage в tldraw) — только подсказка.
const BOARD_SOFT_LIMIT = 1500;
const softLimitWarned = new Set<string>();
function makeCard(type: CardType, x: number, y: number, subBoardId?: string, tool?: DrawTool, noteColor?: NoteColor): Card {
    const def = cardDefaultSize(type);
    let data: CardData;
    switch (type) {
        case 'document':
            data = { kind: 'document', text: '', title: 'Документ' };
            break;
        case 'note':
            data = { kind: 'note', text: '', color: noteColor ?? 'notebook' };
            break;
        case 'text':
            data = { kind: 'text', text: '' };
            break;
        case 'todo':
            data = { kind: 'todo', title: '', items: [] };
            break;
        case 'image':
            data = { kind: 'image', src: '', alt: '' };
            break;
        case 'link':
            data = { kind: 'link', url: '', title: '', description: '' };
            break;
        case 'board':
            data = { kind: 'board', boardId: subBoardId ?? '' };
            break;
        case 'column':
            data = { kind: 'column', title: '', cardIds: [] };
            break;
        case 'draw':
            data = {
                kind: 'draw',
                width: tool?.width ?? DRAW_WIDTH,
                style: tool?.style ?? 'pen',
                color: tool?.color ?? null,
                points: [],
            };
            break;
        case 'catalog':
            data = { kind: 'catalog', category: 'theme', title: '', links: [] };
            break;
        case 'subject':
            data = { kind: 'subject', name: '', role: '', contacts: '', about: '', photo: '' };
            break;
        case 'organization':
            data = { kind: 'organization', name: '', orgType: '', sphere: '', contacts: '', address: '' };
            break;
        case 'object':
            data = { kind: 'object', name: '', objType: '', status: '', about: '', photo: '' };
            break;
        case 'shape':
            data = { kind: 'shape', shape: 'circle', color: 'greenery' };
            break;
        case 'data':
            data = { kind: 'data' };
            break;
    }
    return { id: uid(), type, x, y, w: def.w, h: def.h, data };
}
const DEFAULT_VP: Viewport = { x: 0, y: 0, zoom: 1 };
export const useAppStore = create<AppState>()((set, get) => {
    type MutBoardFn = (boardId: string, fn: (b: Board) => void, touch?: boolean) => void;
    const mutBoard: MutBoardFn = (boardId, fn, touch = true) => {
        set((s) => {
            const b = s.boards[boardId];
            if (!b)
                return s;
            const copy = clone(b);
            fn(copy);
            if (touch)
                copy.updatedAt = Date.now();
            return { boards: { ...s.boards, [boardId]: copy } };
        });
        scheduleSave(get);
    };
    const currentBoardId = () => {
        const s = get();
        return s.breadcrumb.length ? s.breadcrumb[s.breadcrumb.length - 1] : null;
    };
    const applyContextTheme = () => {
        const t = selectContextTheme(get());
        applyThemeToDom(t);
        applySimpleMixToDom(t, get().simpleMix);
        return t;
    };
    const expandWithChildren = (boards: Record<string, Board>, ids: string[]): string[] => {
        const out = new Set<string>();
        const allCards = new Map<string, {
            card: Card;
            boardId: string;
        }>();
        for (const b of Object.values(boards))
            for (const c of b.cards)
                allCards.set(c.id, { card: c, boardId: b.id });
        for (const id of ids) {
            const found = allCards.get(id);
            if (!found)
                continue;
            out.add(id);
            if (found.card.data.kind === 'column') {
                for (const cid of found.card.data.cardIds)
                    out.add(cid);
            }
        }
        return [...out];
    };
    const startImageCleanup = () => {
        const jobs: {
            boardId: string;
            cardId: string;
            field: 'src' | 'srcOriginal' | 'photo';
        }[] = [];
        for (const b of Object.values(get().boards)) {
            for (const c of b.cards) {
                const d = c.data as {
                    kind: string;
                    src?: string;
                    srcOriginal?: string;
                    photo?: string;
                };
                if (d.kind === 'image') {
                    if (typeof d.src === 'string' && dataUrlBytes(d.src) > MAX_IMAGE_SRC_BYTES) {
                        jobs.push({ boardId: b.id, cardId: c.id, field: 'src' });
                    }
                    if (typeof d.srcOriginal === 'string' && dataUrlBytes(d.srcOriginal) > MAX_IMAGE_SRC_BYTES) {
                        jobs.push({ boardId: b.id, cardId: c.id, field: 'srcOriginal' });
                    }
                }
                else if ((d.kind === 'subject' || d.kind === 'object') &&
                    typeof d.photo === 'string' &&
                    dataUrlBytes(d.photo) > MAX_PHOTO_BYTES) {
                    jobs.push({ boardId: b.id, cardId: c.id, field: 'photo' });
                }
            }
        }
        if (!jobs.length)
            return;
        let changed = false;
        const run = async () => {
            for (const job of jobs) {
                const card = get().boards[job.boardId]?.cards.find((c) => c.id === job.cardId);
                if (!card)
                    continue;
                const data = card.data as Record<string, unknown>;
                const current = data[job.field];
                if (typeof current !== 'string' || !current.startsWith('data:image/'))
                    continue;
                if (dataUrlBytes(current) <= 96 * 1024)
                    continue;
                const next = await optimizeImageDataUrl(current, job.field === 'photo' ? { maxSide: MAX_PHOTO_SIDE, maxBytes: MAX_PHOTO_BYTES } : undefined);
                if (next === current)
                    continue;
                let applied = false;
                set((state) => {
                    const b = state.boards[job.boardId];
                    if (!b)
                        return state;
                    const idx = b.cards.findIndex((c) => c.id === job.cardId);
                    if (idx < 0)
                        return state;
                    const cardNow = b.cards[idx];
                    const dataNow = cardNow.data as Record<string, unknown>;
                    if (dataNow[job.field] !== current)
                        return state;
                    const nextCard = { ...cardNow, data: { ...dataNow, [job.field]: next } as Card['data'] };
                    applied = true;
                    return {
                        boards: {
                            ...state.boards,
                            [job.boardId]: {
                                ...b,
                                cards: b.cards.map((c, i) => (i === idx ? nextCard : c)),
                            },
                        },
                    };
                });
                if (applied)
                    changed = true;
                await new Promise<void>((resolve) => {
                    if (typeof requestIdleCallback === 'function') {
                        requestIdleCallback(() => resolve(), { timeout: 1500 });
                    }
                    else {
                        setTimeout(resolve, 60);
                    }
                });
            }
            if (changed)
                scheduleSave(get);
        };
        const kick = () => { void run(); };
        if (typeof requestIdleCallback === 'function') {
            requestIdleCallback(kick, { timeout: 2500 });
        }
        else {
            setTimeout(kick, 800);
        }
    };
    return {
        loaded: false,
        loadError: false,
        boards: {},
        view: 'home',
        breadcrumb: [],
        viewports: {},
        selection: [],
        editingId: null,
        clipboard: null,
        lastPastePos: null,
        docToOpen: null,
        dragNewType: null,
        dragging: false,
        dropPreview: null,
        connecting: null,
        extractGhost: null,
        contextMenu: null,
        drawMode: false,
        drawCancelled: false,
        drawEditCardId: null,
        drawTool: { width: DRAW_WIDTH, style: 'ink', color: null, mode: 'draw' },
        savingDisk: false,
        statusFilter: null,
        tagFilter: null,
        commentsOpenIds: [],
        backlinksOpen: null,
        bottomPanel: null,
        calendarTasks: [],
        searchOpen: false,
        searchDraft: '',
        shortcutsOpen: false,
        exportOpen: false,
        font: DEFAULT_FONT,
        theme: DEFAULT_THEME,
        simpleMix: null,
        backupOnExit: false,
        hideHelp: false,
        lowPower: false,
        defaultNoteColor: 'notebook',
        defaultNoteColorMigrated: false,
        lockGate: 'off',
        contentScale: DEFAULT_CONTENT_SCALE,
        themeBoot: false,
        layoutTick: 0,
        past: [],
        future: [],
        load: () => {
            let resolveLoad: () => void = () => { };
            const promise = new Promise<void>((res) => { resolveLoad = res; });
            const apply = async (raw: string | null) => {
                let broken = false;
                try {
                    if (raw) {
                        const data = JSON.parse(raw) as PersistShape;
                        if (data && data.boards && typeof data.boards === 'object') {
                            const entitiesChanged = migrateEntityCards(data.boards);
                            const imagesChanged = compactImageCards(data.boards);
                            // Ремонт ссылок колонок после сбоя драга: дубли id
                            // в cardIds рендерились как «размноженные» карточки.
                            const colsRepaired = repairColumnRefs(data.boards);
                            const vaultChanged = await extractImagesToVault(data.boards as unknown as Record<string, {
                                cards: Record<string, unknown>[];
                            }>);
                            set({
                                boards: data.boards,
                                view: data.view === 'board' && data.breadcrumb?.length ? 'board' : 'home',
                                breadcrumb: Array.isArray(data.breadcrumb) ? data.breadcrumb : [],
                                viewports: data.viewports ?? {},
                                font: data.font ?? DEFAULT_FONT,
                                theme: isThemeId(data.theme) ? data.theme : DEFAULT_THEME,
                                simpleMix: sanitizeSimpleMix(data.simpleMix),
                                backupOnExit: data.backupOnExit === true,
                                hideHelp: data.hideHelp === true,
                                lowPower: data.lowPower === true,
                                defaultNoteColor: data.defaultNoteColorMigrated !== true
                                    ? 'notebook'
                                    : typeof data.defaultNoteColor === 'string' && data.defaultNoteColor in NOTE_COLORS
                                        ? data.defaultNoteColor
                                        : 'notebook',
                                defaultNoteColorMigrated: true,
                                contentScale: clampContentScale(data.contentScale ?? DEFAULT_CONTENT_SCALE),
                                drawTool: sanitizeTool(data.drawTool),
                                calendarTasks: Array.isArray(data.calendarTasks) ? data.calendarTasks : [],
                                loaded: true,
                            });
                            applyFontToDom(get().font);
                            applyContextTheme();
                            applyPerfToDom(get().lowPower);
                            applyContentScaleToDom(get().contentScale);
                            if (entitiesChanged || imagesChanged || vaultChanged || colsRepaired)
                                scheduleSave(get);
                            if (hostAvailable()) {
                                void hostCall('backupOnExit', 'get')
                                    .then((raw) => set({ backupOnExit: raw === '1' }))
                                    .catch(() => { });
                            }
                            resolveLoad();
                            startImageCleanup();
                            const referenced = collectImageRefs(get().boards);
                            for (const h of [...get().past, ...get().future]) {
                                for (const r of collectImageRefs(h.boards))
                                    referenced.add(r);
                            }
                            for (const c of get().clipboard ?? []) {
                                const d = c.data as Record<string, unknown>;
                                if (!d)
                                    continue;
                                for (const field of ['src', 'srcOriginal', 'photo'] as const) {
                                    const v = d[field];
                                    if (typeof v === 'string' && v.startsWith(IMAGE_REF_PREFIX))
                                        referenced.add(v);
                                }
                            }
                            void pruneImages(referenced);
                            return;
                        }
                    }
                }
                catch {
                    broken = true;
                }
                if (broken) {
                    set({ loaded: true, loadError: true });
                    toast({
                        title: 'Данные повреждены',
                        description: 'Файл хранилища не читается. Приложение не сохраняет поверх него — перезапустите или восстановите резерв из папки rezerv.',
                    });
                    resolveLoad();
                    return;
                }
                applyFontToDom(DEFAULT_FONT);
                applyThemeToDom(DEFAULT_THEME);
                applySimpleMixToDom(DEFAULT_THEME, null);
                applyContentScaleToDom(DEFAULT_CONTENT_SCALE);
                let seed: {
                    boards: Record<string, Board>;
                    openBoardId: string | null;
                } | null = null;
                try {
                    seed = (await import('./demo')).createSeed();
                }
                catch {
                    seed = null;
                }
                if (seed) {
                    try {
                        await extractImagesToVault(seed.boards as unknown as Record<string, {
                            cards: Record<string, unknown>[];
                        }>);
                    }
                    catch (e) {
                        // Картинки остаются inline — старт всё равно должен состояться.
                        console.warn('seed: картинки не перенесены в vault', e);
                    }
                }
                set({
                    boards: seed?.boards ?? {},
                    view: 'home',
                    breadcrumb: [],
                    viewports: {},
                    loaded: true,
                });
                scheduleSave(get);
                resolveLoad();
            };
            if (hostAvailable()) {
                void hostCall('load')
                    .then((raw) => apply(raw))
                    .catch((e: Error) => {
                    if (e.message === 'locked')
                        set({ lockGate: 'locked' });
                    else if (e.message === 'new')
                        set({ lockGate: 'new' });
                    else {
                        set({ loaded: true, loadError: true });
                        toast({
                            title: 'Данные не загрузились',
                            description: 'Хранилище не ответило. Чтобы не потерять листы, приложение не показывает пустой лист и не сохраняет — перезапустите его.',
                        });
                    }
                });
                return;
            }
            try {
                // В браузере без пароля включаем локальный ключ vault ДО apply:
                // иначе inline-картинки из старых данных некуда перекладывать.
                void ensureLocalImageKey().finally(() => {
                    try {
                        apply(localStorage.getItem(STORAGE_KEY));
                    }
                    catch {
                        apply(null);
                    }
                });
                // Синхронизация вкладок (демо): входящие доски мержим по
                // updatedAt (LWW на уровне доски), свои несохранённые правки
                // не затираем — чужие доски проходят только если свежее.
                initTabSync((remoteBoards) => {
                    const st = useAppStore.getState();
                    if (st.loadError || !st.loaded)
                        return;
                    const merged = { ...st.boards };
                    let changed = false;
                    for (const [id, b] of Object.entries(remoteBoards)) {
                        if (!b || typeof b.id !== 'string' || !Array.isArray(b.cards))
                            continue;
                        const cur = merged[id];
                        if (!cur || (b.updatedAt ?? 0) > (cur.updatedAt ?? 0)) {
                            merged[id] = b;
                            changed = true;
                        }
                    }
                    if (changed)
                        set({ boards: merged });
                });
            }
            catch {
                apply(null);
            }
            return promise;
        },
        persist: () => {
            flushSave(get, true);
        },
        setFont: (font) => {
            set({ font });
            applyFontToDom(font);
            scheduleSave(get);
        },
        setContentScale: (scale) => {
            const contentScale = clampContentScale(scale);
            set({ contentScale });
            applyContentScaleToDom(contentScale);
            scheduleSave(get);
        },
        setTheme: (theme) => {
            const s = get();
            const ctxId = s.view === 'board' && s.breadcrumb.length ? s.breadcrumb[s.breadcrumb.length - 1] : null;
            if (!ctxId) {
                if (s.theme === theme)
                    return;
                set({ theme });
            }
            else {
                if ((s.boards[ctxId]?.theme ?? s.theme) === theme)
                    return;
                mutBoard(ctxId, (b) => {
                    b.theme = theme;
                });
            }
            applyThemeToDom(theme);
            applySimpleMixToDom(theme, get().simpleMix);
            get().bumpLayout();
            set({ themeBoot: true });
            if (themeBootTimer)
                clearTimeout(themeBootTimer);
            themeBootTimer = setTimeout(() => {
                themeBootTimer = null;
                set({ themeBoot: false });
            }, THEME_BOOT_MS);
            scheduleSave(get);
        },
        unlockVault: async (pass) => {
            const mode = get().lockGate;
            if (mode !== 'locked' && mode !== 'new')
                return true;
            try {
                await hostCall(mode === 'new' ? 'create' : 'unlock', pass);
            }
            catch {
                return false;
            }
            await setImageKeyFromPassword(pass);
            set({ lockGate: 'unlocking' });
            await get().load();
            return true;
        },
        setLockGate: (v) => {
            set({ lockGate: v });
        },
        setBackupOnExit: (v) => {
            set({ backupOnExit: v });
            if (hostAvailable()) {
                void hostCall('backupOnExit', v ? '1' : '0').catch(() => { });
                if (v) {
                    void hostCall('backupNow')
                        .then(() => toast({
                        title: 'Резервная копия записана',
                        description: 'Папка rezerv рядом с приложением (копия data на всякий случай).',
                    }))
                        .catch(() => toast({ title: 'Резервную копию записать не удалось' }));
                }
            }
            scheduleSave(get);
        },
        setHideHelp: (v) => {
            set({ hideHelp: v });
            scheduleSave(get);
        },
        setLowPower: (v) => {
            set({ lowPower: v });
            applyPerfToDom(v);
            scheduleSave(get);
        },
        setDefaultNoteColor: (c) => {
            set({ defaultNoteColor: c });
            scheduleSave(get);
        },
        setSimpleMix: (mix) => {
            const m: SimpleMix | null = mix && (mix.canvas || mix.cards || mix.accent)
                ? { canvas: mix.canvas ?? null, cards: mix.cards ?? null, accent: mix.accent ?? null }
                : null;
            set({ simpleMix: m });
            applySimpleMixToDom(selectContextTheme(get()), m);
            scheduleSave(get);
        },
        setView: (view) => {
            if (view === get().view)
                return;
            const target = view === 'home' ? get().theme : get().theme;
            runViewTransition(viewTransitionKind(target), () => {
                set({ view, editingId: null, contextMenu: null, drawMode: false });
                applyContextTheme();
            });
            scheduleSave(get);
        },
        openBoardRoot: (boardId) => {
            if (!get().boards[boardId])
                return;
            const target = get().boards[boardId]?.theme ?? get().theme;
            runViewTransition(viewTransitionKind(target), () => {
                set({ view: 'board', breadcrumb: [boardId], selection: [], editingId: null, contextMenu: null, drawMode: false });
                applyContextTheme();
            });
            scheduleSave(get);
        },
        openSubBoard: (boardId) => {
            if (!get().boards[boardId])
                return;
            const target = get().boards[boardId]?.theme ?? get().theme;
            runViewTransition(viewTransitionKind(target), () => {
                set((s) => ({
                    view: 'board',
                    breadcrumb: [...s.breadcrumb, boardId],
                    selection: [],
                    editingId: null,
                    contextMenu: null,
                    drawMode: false,
                }));
                applyContextTheme();
            });
            scheduleSave(get);
        },
        navigateTo: (depth) => {
            const nextDepth = Math.max(1, depth + 1);
            if (nextDepth === get().breadcrumb.length)
                return;
            const s = get();
            const target = s.boards[s.breadcrumb[nextDepth - 1]]?.theme ?? s.theme;
            runViewTransition(viewTransitionKind(target), () => {
                set((st) => {
                    const bc = st.breadcrumb.slice(0, Math.max(1, depth + 1));
                    return { breadcrumb: bc, selection: [], editingId: null, contextMenu: null, drawMode: false };
                });
                applyContextTheme();
            });
            scheduleSave(get);
        },
        setViewport: (boardId, vp) => {
            set((s) => ({ viewports: { ...s.viewports, [boardId]: vp } }));
            scheduleSave(get);
        },
        getViewport: (boardId) => get().viewports[boardId] ?? DEFAULT_VP,
        pushHistory: () => {
            if (batchDepth > 0) {
                // Внутри транзакции история пушится один раз — на первом шаге.
                if (batchHistPushed)
                    return;
                batchHistPushed = true;
            }
            histTag = null;
            set((s) => ({
                past: [...s.past.slice(-99), { boards: s.boards }],
                future: [],
            }));
        },
        pushHistoryTagged: (tag) => {
            const now = Date.now();
            if (batchDepth > 0) {
                if (batchHistPushed)
                    return;
                batchHistPushed = true;
            }
            if (histTag === tag && now - histTagAt < HIST_MERGE_MS)
                return;
            histTag = tag;
            histTagAt = now;
            set((s) => ({
                past: [...s.past.slice(-99), { boards: s.boards }],
                future: [],
            }));
        },
        pruneAfterRepeats: () => {
            const s = get();
            const cleanup = disableDanglingAfterRepeats(s.boards, s.calendarTasks, new Set());
            if (cleanup.boards || cleanup.calendarTasks) {
                set({ boards: cleanup.boards ?? s.boards, calendarTasks: cleanup.calendarTasks ?? s.calendarTasks });
            }
        },
        undo: () => {
            const s = get();
            if (!s.past.length)
                return;
            // Черновые штрихи привязаны к прежнему состоянию доски — при undo
            // они протухают: сбрасываем черновик рисования.
            notifyDrawingDraftReset();
            histTag = null;
            const prev = s.past[s.past.length - 1];
            set({
                past: s.past.slice(0, -1),
                future: [...s.future, { boards: s.boards }],
                boards: prev.boards,
                selection: [],
                editingId: null,
            });
            applyContextTheme();
            scheduleSave(get);
        },
        redo: () => {
            const s = get();
            if (!s.future.length)
                return;
            notifyDrawingDraftReset();
            histTag = null;
            const next = s.future[s.future.length - 1];
            set({
                future: s.future.slice(0, -1),
                past: [...s.past, { boards: s.boards }],
                boards: next.boards,
                selection: [],
                editingId: null,
            });
            applyContextTheme();
            scheduleSave(get);
        },
        bumpLayout: () => set((s) => ({ layoutTick: s.layoutTick + 1 })),
        batchMutate: (fn) => {
            batchDepth++;
            try {
                fn();
            }
            finally {
                batchDepth--;
                if (batchDepth === 0)
                    batchHistPushed = false;
            }
        },
        createBoard: (title) => {
            const id = uid();
            const now = Date.now();
            const b: Board = {
                id,
                title,
                cards: [],
                connections: [],
                createdAt: now,
                updatedAt: now,
                theme: DEFAULT_THEME,
            };
            set((s) => ({ boards: { ...s.boards, [id]: b } }));
            scheduleSave(get);
            return id;
        },
        deleteBoardTree: (boardId) => {
            get().pushHistory();
            set((s) => {
                const ids = collectDescendants(s.boards, boardId);
                const boards = { ...s.boards };
                for (const id of ids)
                    delete boards[id];
                const breadcrumb = s.breadcrumb.filter((id) => boards[id]);
                return {
                    boards,
                    breadcrumb: breadcrumb.length ? breadcrumb : [],
                    view: breadcrumb.length ? s.view : 'home',
                    selection: [],
                    editingId: null,
                };
            });
            applyContextTheme();
            get().pruneAfterRepeats();
            scheduleSave(get);
        },
        duplicateBoardTree: (boardId) => {
            const s = get();
            if (!s.boards[boardId])
                return '';
            const { clones, rootCloneId } = cloneTree(s.boards, boardId);
            set((st) => {
                const boards = { ...st.boards };
                for (const b of clones)
                    boards[b.id] = b;
                return { boards };
            });
            scheduleSave(get);
            return rootCloneId;
        },
        makeDocument: (cardId, textOverride?) => {
            const s = get();
            const boardId = currentBoardId();
            if (!boardId)
                return '';
            const board = s.boards[boardId];
            const card = board?.cards.find((c) => c.id === cardId);
            if (!card || (card.data.kind !== 'note' && card.data.kind !== 'text'))
                return '';
            get().pushHistory();
            const id = uid();
            const text = textOverride ? appendPlainToText(card.data.text, textOverride) : card.data.text;
            let title = 'Документ';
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
                    if (line) {
                        title = line.slice(0, 120);
                        break;
                    }
                }
            }
            catch {
                const line = String(text ?? '').split('\n').map((s) => s.trim()).find(Boolean);
                if (line)
                    title = line.slice(0, 120);
            }
            const def = cardDefaultSize('document');
            mutBoard(boardId, (b) => {
                const idx = b.cards.findIndex((c) => c.id === cardId);
                const doc: Card = {
                    id,
                    type: 'document',
                    x: card.x,
                    y: card.y,
                    w: def.w,
                    h: def.h,
                    data: { kind: 'document', text, title },
                };
                if (idx >= 0)
                    b.cards[idx] = doc;
                else
                    b.cards.push(doc);
                for (const cn of b.connections) {
                    if (cn.from === cardId)
                        cn.from = id;
                    if (cn.to === cardId)
                        cn.to = id;
                }
            });
            scheduleSave(get);
            set({ docToOpen: id });
            return id;
        },
        renameBoard: (boardId, title) => {
            mutBoard(boardId, (b) => {
                b.title = title;
            }, false);
        },
        importBoards: async (json) => {
            try {
                const parsed = json as {
                    boards?: Record<string, Board>;
                };
                if (!parsed?.boards || typeof parsed.boards !== 'object')
                    return false;
                // Бракованные карточки выбрасываем поштучно, а не весь лист:
                // одна повреждённая карта не должна убивать импортируемый board.
                const incoming = Object.values(parsed.boards)
                    .map((b) => {
                    if (!b || typeof b.id !== 'string' || !Array.isArray(b.cards))
                        return null;
                    const good = b.cards
                        .filter((c) => !!c && typeof c.id === 'string' && isCardData(c.data))
                        .map((c) => sanitizeImportedCard(c as Card));
                    if (good.length < b.cards.length)
                        console.warn('import: отброшено карточек', b.cards.length - good.length, 'из листа', b.id);
                    // Лист без карточек валиден; лист, у которого все карточки
                    // битые, — нет: везти пустую оболочку не имеет смысла.
                    if (b.cards.length > 0 && good.length === 0)
                        return null;
                    return { ...b, cards: good };
                })
                    .filter((b) => b !== null);
                if (!incoming.length)
                    return false;
                const boards = { ...get().boards };
                const idMap = new Map<string, string>();
                for (const b of incoming)
                    idMap.set(b.id, uid());
                for (const b of incoming) {
                    const cardIdMap = new Map<string, string>();
                    for (const c of b.cards)
                        cardIdMap.set(c.id, uid());
                    const copy = clone(b);
                    copy.id = idMap.get(b.id)!;
                    copy.cards = copy.cards.map((c) => {
                        const nc = { ...c, id: cardIdMap.get(c.id)! };
                        if (nc.data.kind === 'column') {
                            nc.data = { ...nc.data, cardIds: nc.data.cardIds.map((cid) => cardIdMap.get(cid) ?? cid) };
                        }
                        if (nc.data.kind === 'board' && idMap.has(nc.data.boardId)) {
                            nc.data = { ...nc.data, boardId: idMap.get(nc.data.boardId)! };
                        }
                        return nc;
                    });
                    // Связи, ссылающиеся на отброшенные/чужие карточки, не тащим —
                    // иначе на листе появляются висячие линии.
                    copy.connections = (copy.connections ?? [])
                        .filter((cn: Connection) => cardIdMap.has(cn.from) && cardIdMap.has(cn.to))
                        .map((cn: Connection) => ({
                        id: uid(),
                        from: cardIdMap.get(cn.from)!,
                        to: cardIdMap.get(cn.to)!,
                    }));
                    boards[copy.id] = copy;
                }
                await extractImagesToVault(boards as unknown as Record<string, {
                    cards: Record<string, unknown>[];
                }>);
                repairColumnRefs(boards);
                useAppStore.getState().pushHistory();
                set({ boards });
                scheduleSave(get);
                return true;
            }
            catch {
                return false;
            }
        },
        addCard: (type, x, y) => {
            const boardId = currentBoardId();
            if (!boardId)
                return null;
            get().pushHistory();
            let subBoardId: string | undefined;
            if (type === 'board') {
                subBoardId = get().createBoard('Новый лист');
            }
            const card = makeCard(type, x, y, subBoardId, get().drawTool, get().defaultNoteColor);
            mutBoard(boardId, (b) => {
                b.cards.push(card);
            });
            // Софт-лимит по мотивам maxShapesPerPage в tldraw: не запрещаем,
            // но один раз подсказываем разбить большой лист на вложенные.
            const count = get().boards[boardId]?.cards.length ?? 0;
            if (count > BOARD_SOFT_LIMIT && !softLimitWarned.has(boardId)) {
                softLimitWarned.add(boardId);
                toast({
                    title: 'Лист стал очень большим',
                    description: 'На листе больше 1500 карточек — интерфейс может замедлиться. Часть содержимого удобно вынести на вложенный лист.',
                });
            }
            return card.id;
        },
        addDrawObject: (boardId, x, y, w, h, data) => {
            if (!get().boards[boardId])
                return null;
            get().pushHistory();
            const card = makeCard('draw', x, y, undefined, get().drawTool);
            card.w = w;
            card.h = h;
            card.data = data;
            mutBoard(boardId, (b) => {
                b.cards.push(card);
            });
            return card.id;
        },
        updateCardData: (cardId, data) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            set((s) => {
                const b = s.boards[boardId];
                if (!b)
                    return s;
                const idx = b.cards.findIndex((c) => c.id === cardId);
                if (idx < 0)
                    return s;
                const newCard = { ...b.cards[idx], data, type: data.kind };
                const nb = {
                    ...b,
                    cards: b.cards.map((c, i) => (i === idx ? newCard : c)),
                    updatedAt: Date.now(),
                };
                return { boards: { ...s.boards, [boardId]: nb } };
            });
            scheduleSave(get);
        },
        setCardMeta: (cardId, patch, push = true) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            if (push)
                get().pushHistory();
            mutBoard(boardId, (b) => {
                const card = b.cards.find((c) => c.id === cardId);
                if (!card)
                    return;
                Object.assign(card, patch);
                if (card.vote === null)
                    delete card.vote;
                if (card.alarmAt === null)
                    delete card.alarmAt;
                if (card.locked === false)
                    delete card.locked;
                if (card.icon === '')
                    delete card.icon;
            });
        },
        alignSelection: (side) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            const s = get();
            const board = s.boards[boardId];
            if (!board)
                return;
            const sel = board.cards.filter((c) => s.selection.includes(c.id) && !c.locked && c.data.kind !== 'column');
            if (sel.length < 2)
                return;
            const hOf = (c: Card) => measuredSizes.get(c.id)?.h ?? c.h;
            const minX = Math.min(...sel.map((c) => c.x));
            const maxX = Math.max(...sel.map((c) => c.x + c.w));
            const minY = Math.min(...sel.map((c) => c.y));
            const maxY = Math.max(...sel.map((c) => c.y + hOf(c)));
            const centerX = (minX + maxX) / 2;
            const centerY = (minY + maxY) / 2;
            get().pushHistory();
            const deltas = new Map<string, {
                x: number;
                y: number;
            }>();
            if (side === 'dist-h' || side === 'dist-v') {
                const horizontal = side === 'dist-h';
                const sorted = sel.slice().sort((a, b) => (horizontal ? a.x - b.x : a.y - b.y));
                const sizes = sorted.map((c) => (horizontal ? c.w : hOf(c)));
                const totalSize = sizes.reduce((a, b) => a + b, 0);
                const spanStart = horizontal ? Math.min(...sorted.map((c) => c.x)) : Math.min(...sorted.map((c) => c.y));
                const spanEnd = horizontal ? Math.max(...sorted.map((c) => c.x + c.w)) : Math.max(...sorted.map((c) => c.y + hOf(c)));
                const gap = sorted.length > 1 ? (spanEnd - spanStart - totalSize) / (sorted.length - 1) : 0;
                let cursor = spanStart;
                for (let i = 0; i < sorted.length; i++) {
                    const c = sorted[i];
                    const target = cursor;
                    const dx = horizontal ? target - c.x : 0;
                    const dy = horizontal ? 0 : target - c.y;
                    if (dx || dy)
                        deltas.set(c.id, { x: dx, y: dy });
                    cursor = target + sizes[i] + gap;
                }
            }
            else {
                for (const c of sel) {
                    const h = hOf(c);
                    const dx = side === 'left' ? minX - c.x
                        : side === 'right' ? maxX - (c.x + c.w)
                            : side === 'hcenter' ? centerX - (c.x + c.w / 2)
                                : 0;
                    const dy = side === 'top' ? minY - c.y
                        : side === 'bottom' ? maxY - (c.y + h)
                            : side === 'vcenter' ? centerY - (c.y + h / 2)
                                : 0;
                    if (dx || dy)
                        deltas.set(c.id, { x: dx, y: dy });
                }
            }
            if (!deltas.size)
                return;
            set((st) => {
                const b = st.boards[boardId];
                if (!b)
                    return st;
                const nb = {
                    ...b,
                    cards: b.cards.map((c) => {
                        const d = deltas.get(c.id);
                        return d ? { ...c, x: c.x + d.x, y: c.y + d.y } : c;
                    }),
                    updatedAt: Date.now(),
                };
                return { boards: { ...st.boards, [boardId]: nb } };
            });
            scheduleSave(get);
        },
        moveCards: (ids, dx, dy) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            const s = get();
            const board = s.boards[boardId];
            if (!board)
                return;
            const lockedIds = new Set(board.cards.filter((c) => c.locked).map((c) => c.id));
            const idSet = new Set(ids.filter((id) => !lockedIds.has(id)));
            if (!idSet.size)
                return;
            set((st) => {
                const b = st.boards[boardId];
                if (!b)
                    return st;
                const nb = {
                    ...b,
                    cards: b.cards.map((c) => (idSet.has(c.id) ? { ...c, x: c.x + dx, y: c.y + dy } : c)),
                    updatedAt: Date.now(),
                };
                return { boards: { ...st.boards, [boardId]: nb } };
            });
            scheduleSave(get);
        },
        resizeCard: (cardId, w, h) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            set((s) => {
                const b = s.boards[boardId];
                if (!b)
                    return s;
                const nb = {
                    ...b,
                    cards: b.cards.map((c) => c.id === cardId ? { ...c, w: Math.max(80, w), h: Math.max(40, h) } : c),
                    updatedAt: Date.now(),
                };
                return { boards: { ...s.boards, [boardId]: nb } };
            });
            scheduleSave(get);
        },
        setCardSize: (cardId, w, h) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            mutBoard(boardId, (b) => {
                const card = b.cards.find((c) => c.id === cardId);
                if (!card)
                    return;
                card.w = w;
                card.h = h;
            }, false);
        },
        deleteCards: (ids) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            const s = get();
            const board = s.boards[boardId];
            if (!board)
                return;
            get().pushHistory();
            const idSet = new Set(expandWithChildren(s.boards, ids));
            mutBoard(boardId, (b) => {
                for (const c of b.cards) {
                    if (c.data.kind === 'column') {
                        c.data = { ...c.data, cardIds: c.data.cardIds.filter((cid) => !idSet.has(cid)) };
                    }
                }
                b.cards = b.cards.filter((c) => !idSet.has(c.id));
                b.connections = b.connections.filter((cn) => !idSet.has(cn.from) && !idSet.has(cn.to));
            });
            set({ selection: [], editingId: null });
            // Измеренные высоты удалённых карточек больше не нужны — иначе
            // Map подтекает на длинных сессиях.
            for (const id of idSet)
                measuredSizes.delete(id);
            get().pruneAfterRepeats();
        },
        bringToFront: (cardId) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            mutBoard(boardId, (b) => {
                const idx = b.cards.findIndex((c) => c.id === cardId);
                if (idx >= 0) {
                    const [card] = b.cards.splice(idx, 1);
                    b.cards.push(card);
                }
            });
        },
        sendToBack: (cardId) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            mutBoard(boardId, (b) => {
                const idx = b.cards.findIndex((c) => c.id === cardId);
                if (idx >= 0) {
                    const [card] = b.cards.splice(idx, 1);
                    b.cards.unshift(card);
                }
            });
        },
        duplicateCards: (ids) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            const s = get();
            const board = s.boards[boardId];
            if (!board)
                return;
            const topIds = new Set(ids);
            const toCopy = board.cards.filter((c) => topIds.has(c.id));
            if (!toCopy.length)
                return;
            get().pushHistory();
            const idMap = new Map<string, string>();
            for (const c of toCopy) {
                idMap.set(c.id, uid());
                if (c.data.kind === 'column')
                    for (const cid of c.data.cardIds)
                        idMap.set(cid, uid());
            }
            const dupBoardIds = new Map<string, string>();
            for (const c of toCopy) {
                if (c.data.kind === 'board') {
                    const dup = get().duplicateBoardTree(c.data.boardId);
                    if (dup)
                        dupBoardIds.set(c.data.boardId, dup);
                }
            }
            mutBoard(boardId, (b) => {
                // Дети копируемых колонок дублируются веткой колонки; если ребёнок
                // выделен вместе с колонкой, он попадёт сюда дважды с одним id —
                // пропускаем таких в общем цикле.
                const copiedViaColumn = new Set<string>();
                for (const c of toCopy) {
                    if (c.data.kind === 'column')
                        for (const cid of c.data.cardIds)
                            copiedViaColumn.add(cid);
                }
                for (const c of toCopy) {
                    if (copiedViaColumn.has(c.id) && c.data.kind !== 'column')
                        continue;
                    const copy = clone(c);
                    copy.id = idMap.get(c.id)!;
                    copy.x += 24;
                    copy.y += 24;
                    if (copy.data.kind === 'column' && c.data.kind === 'column') {
                        copy.data = {
                            ...copy.data,
                            cardIds: copy.data.cardIds.map((cid) => idMap.get(cid) ?? cid),
                        };
                        for (const childId of c.data.cardIds) {
                            const child = b.cards.find((cc) => cc.id === childId);
                            if (child) {
                                const childCopy = clone(child);
                                childCopy.id = idMap.get(childId)!;
                                b.cards.push(childCopy);
                            }
                        }
                    }
                    if (copy.data.kind === 'board') {
                        const dup = dupBoardIds.get(copy.data.boardId);
                        if (dup)
                            copy.data = { ...copy.data, boardId: dup };
                    }
                    b.cards.push(copy);
                }
                b.connections = [
                    ...b.connections,
                    ...b.connections
                        .filter((cn) => idMap.has(cn.from) && idMap.has(cn.to))
                        .map((cn) => ({ id: uid(), from: idMap.get(cn.from)!, to: idMap.get(cn.to)! })),
                ];
            });
            const newIds = toCopy.map((c) => idMap.get(c.id)!);
            set({ selection: newIds });
        },
        mergeStrokes: (ids) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            const s = get();
            const board = s.boards[boardId];
            if (!board)
                return;
            const strokes = board.cards.filter((c) => c.type === 'draw' && c.data.kind === 'draw' && ids.includes(c.id) && !findColumnOf(board, c.id));
            if (strokes.length < 2)
                return;
            get().pushHistory();
            const target = strokes[0];
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;
            const absStrokes: DrawStroke[] = [];
            for (const st of strokes) {
                if (st.data.kind !== 'draw')
                    continue;
                const source = st.data.strokes?.length
                    ? st.data.strokes
                    : [{ id: uid(), width: st.data.width, style: st.data.style, color: st.data.color, points: st.data.points, pressures: undefined, baked: undefined }];
                for (const stroke of source) {
                    const points: number[] = [];
                    for (let i = 0; i < stroke.points.length; i += 2) {
                        const ax = st.x + stroke.points[i];
                        const ay = st.y + stroke.points[i + 1];
                        points.push(ax, ay);
                        minX = Math.min(minX, ax);
                        maxX = Math.max(maxX, ax);
                        minY = Math.min(minY, ay);
                        maxY = Math.max(maxY, ay);
                    }
                    if (points.length >= 2)
                        absStrokes.push({ ...stroke, id: stroke.id ?? uid(), points });
                }
            }
            if (!absStrokes.length)
                return;
            const pad = 8 + Math.max(...absStrokes.map((stroke) => stroke.width * (stroke.style === 'marker' || stroke.style === 'highlighter' ? 1.7 : 1)));
            const relativeStrokes = absStrokes.map((stroke) => ({
                ...stroke,
                id: stroke.id ?? uid(),
                points: stroke.points.map((v, i) => v - (i % 2 === 0 ? minX - pad : minY - pad)),
            }));
            const first = relativeStrokes[0];
            mutBoard(boardId, (b) => {
                const t = b.cards.find((c) => c.id === target.id);
                if (!t)
                    return;
                t.x = minX - pad;
                t.y = minY - pad;
                t.w = maxX - minX + pad * 2;
                t.h = maxY - minY + pad * 2;
                t.data = {
                    kind: 'draw',
                    width: first.width,
                    style: first.style ?? 'pen',
                    color: first.color ?? null,
                    points: first.points,
                    strokes: relativeStrokes,
                };
                const dropIds = new Set(strokes.filter((st) => st.id !== target.id).map((st) => st.id));
                b.cards = b.cards.filter((c) => !dropIds.has(c.id));
                b.connections = b.connections.filter((cn) => !dropIds.has(cn.from) && !dropIds.has(cn.to));
            });
            set({ selection: [target.id] });
        },
        setSelection: (ids) => set({ selection: ids }),
        toggleSelection: (id) => set((s) => ({
            selection: s.selection.includes(id) ? s.selection.filter((i) => i !== id) : [...s.selection, id],
        })),
        selectAll: () => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            set({ selection: get().boards[boardId]?.cards.map((c) => c.id) ?? [] });
        },
        clearSelection: () => set({ selection: [] }),
        setEditing: (id) => set({ editingId: id }),
        copySelection: () => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            const board = get().boards[boardId];
            // Колонку копируем вместе с содержимым: иначе вставка одинокой
            // колонки даст висячие cardIds на несуществующие карточки.
            const sel = new Set(expandWithChildren(get().boards, get().selection));
            if (!board || !sel.size)
                return;
            const cards = board.cards.filter((c) => sel.has(c.id));
            set({ clipboard: clone(cards) });
            // Маркер в системном буфере: «последним копировали карточки здесь».
            // Тогда Ctrl+V вставит карточки, а не текст поверх системного буфера.
            try {
                if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText)
                    void navigator.clipboard.writeText('klaster-cards-clipboard').catch(() => { });
            }
            catch {
            }
        },
        cutSelection: () => {
            get().copySelection();
            get().deleteCards(get().selection);
        },
        pasteClipboard: (x, y) => {
            const boardId = currentBoardId();
            const clip = get().clipboard;
            if (!boardId || !clip?.length)
                return;
            const idMap = new Map<string, string>();
            for (const c of clip) {
                idMap.set(c.id, uid());
                if (c.data.kind === 'column')
                    for (const cid of c.data.cardIds)
                        idMap.set(cid, uid());
            }
            let minX = Infinity;
            let minY = Infinity;
            for (const c of clip) {
                minX = Math.min(minX, c.x);
                minY = Math.min(minY, c.y);
            }
            get().pushHistory();
            mutBoard(boardId, (b) => {
                for (const c of clip) {
                    const copy = clone(c);
                    copy.id = idMap.get(c.id)!;
                    copy.x = x + (c.x - minX);
                    copy.y = y + (c.y - minY);
                    if (copy.data.kind === 'column') {
                        copy.data = { ...copy.data, cardIds: copy.data.cardIds.map((cid) => idMap.get(cid) ?? cid) };
                    }
                    b.cards.push(copy);
                }
            });
            set({ selection: clip.map((c) => idMap.get(c.id)!) });
        },
        mergeIntoColumn: (draggedIds, targetCardId) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            // Топологическая защита: сброс колонки на карточку из её же
            // поддерева (или в саму себя) разворачивает детей поверх цели —
            // карточки дублируются. Такой сброс игнорируем.
            const before = get().boards[boardId];
            if (before) {
                let anc: string | null = targetCardId;
                for (let guard = 0; guard < 64 && anc; guard++) {
                    if (draggedIds.includes(anc)) {
                        set({ dropPreview: null, extractGhost: null });
                        return;
                    }
                    anc = findColumnOf(before, anc);
                }
            }
            const board = get().boards[boardId];
            if (!board)
                return;
            const target = board.cards.find((c) => c.id === targetCardId);
            const dragged = draggedIds
                .map((id) => board.cards.find((c) => c.id === id))
                .filter((c): c is Card => !!c && c.id !== targetCardId);
            if (!target || !dragged.length)
                return;
            get().pushHistory();
            const flatIds: string[] = [];
            const flatCards: Card[] = [];
            const removedColumnIds: string[] = [];
            for (const d of dragged) {
                if (d.data.kind === 'column') {
                    removedColumnIds.push(d.id);
                    for (const cid of d.data.cardIds) {
                        const child = get().boards[boardId]?.cards.find((c) => c.id === cid);
                        if (child) {
                            flatIds.push(cid);
                            flatCards.push(child);
                        }
                    }
                }
                else {
                    flatIds.push(d.id);
                    flatCards.push(d);
                }
            }
            // Все переносимые id (карточки + удаляемые колонки-источники):
            // их нужно вынуть из любых колонок, иначе карта останется сразу
            // в двух колонках, а удалённая колонка — висячей ссылкой.
            const movedIds = new Set([...flatIds, ...removedColumnIds]);
            if (target.data.kind === 'column') {
                mutBoard(boardId, (b) => {
                    const col = b.cards.find((c) => c.id === targetCardId);
                    if (col && col.data.kind === 'column') {
                        for (const c of b.cards) {
                            if (c.data.kind === 'column') {
                                c.data = { ...c.data, cardIds: c.data.cardIds.filter((cid) => !movedIds.has(cid)) };
                            }
                        }
                        col.data = { ...col.data, cardIds: [...col.data.cardIds, ...flatIds] };
                        col.w = Math.max(col.w, ...flatCards.map((d) => d.w + 20), 160);
                        const removed = new Set(removedColumnIds);
                        b.cards = b.cards.filter((c) => !removed.has(c.id));
                    }
                });
                set({ dropPreview: null });
                return;
            }
            const parentId = findColumnOf(get().boards[boardId], targetCardId);
            const newColId = uid();
            const newW = Math.max(target.w, ...flatCards.map((d) => d.w), 160) + 20;
            mutBoard(boardId, (b) => {
                // Переносимые карты вынимаем из их исходных колонок заранее:
                // раньше удалялся только draggedIds[0] из колонки цели, и карта
                // оставалась продублированной в старой колонке.
                for (const c of b.cards) {
                    if (c.data.kind === 'column') {
                        c.data = { ...c.data, cardIds: c.data.cardIds.filter((cid) => !movedIds.has(cid)) };
                    }
                }
                const targetIn = b.cards.find((c) => c.id === targetCardId);
                const colCard: Card = {
                    id: newColId,
                    type: 'column',
                    x: targetIn?.x ?? target.x,
                    y: targetIn?.y ?? target.y,
                    w: newW,
                    h: 0,
                    data: { kind: 'column', title: '', cardIds: [targetCardId, ...flatIds] },
                };
                if (parentId) {
                    const parent = b.cards.find((c) => c.id === parentId);
                    if (parent && parent.data.kind === 'column') {
                        parent.data = {
                            ...parent.data,
                            cardIds: parent.data.cardIds.flatMap((cid) => cid === targetCardId ? [newColId] : [cid]),
                        };
                    }
                }
                for (const fid of flatIds) {
                    const d = b.cards.find((c) => c.id === fid);
                    if (d)
                        d.w = Math.min(d.w, newW - 20);
                }
                if (targetIn)
                    targetIn.w = Math.min(targetIn.w, newW - 20);
                const removed = new Set<string>(removedColumnIds);
                b.cards = b.cards.filter((c) => !removed.has(c.id));
                b.cards.push(colCard);
            });
            set({ dropPreview: null, selection: [newColId] });
        },
        moveCardToColumn: (cardId, columnId, index) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            // В колонку-собственного потомка нельзя — получится цикл в дереве.
            const b0 = get().boards[boardId];
            if (b0) {
                let anc: string | null = columnId;
                for (let guard = 0; guard < 64 && anc; guard++) {
                    if (anc === cardId) {
                        set({ dropPreview: null });
                        return;
                    }
                    anc = findColumnOf(b0, anc);
                }
            }
            get().pushHistory();
            mutBoard(boardId, (b) => {
                const col = b.cards.find((c) => c.id === columnId);
                if (!col || col.data.kind !== 'column')
                    return;
                for (const c of b.cards) {
                    if (c.data.kind === 'column' && c.data.cardIds.includes(cardId)) {
                        c.data = { ...c.data, cardIds: c.data.cardIds.filter((cid) => cid !== cardId) };
                    }
                }
                const ids = [...col.data.cardIds];
                const idx = Math.max(0, Math.min(index, ids.length));
                ids.splice(idx, 0, cardId);
                col.data = { ...col.data, cardIds: ids };
                col.w = Math.max(col.w, (b.cards.find((c) => c.id === cardId)?.w ?? 0) + 20);
            });
            set({ dropPreview: null });
        },
        reorderInColumn: (cardId, columnId, index) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            mutBoard(boardId, (b) => {
                const col = b.cards.find((c) => c.id === columnId);
                if (!col || col.data.kind !== 'column')
                    return;
                const ids = col.data.cardIds.filter((cid) => cid !== cardId);
                const idx = Math.max(0, Math.min(index, ids.length));
                ids.splice(idx, 0, cardId);
                col.data = { ...col.data, cardIds: ids };
            });
            set({ dropPreview: null });
        },
        extractFromColumn: (cardId, x, y) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            get().pushHistory();
            mutBoard(boardId, (b) => {
                const card = b.cards.find((c) => c.id === cardId);
                for (const c of b.cards) {
                    if (c.data.kind === 'column' && c.data.cardIds.includes(cardId)) {
                        c.data = { ...c.data, cardIds: c.data.cardIds.filter((cid) => cid !== cardId) };
                    }
                }
                if (card) {
                    card.x = x - card.w / 2;
                    card.y = y - 20;
                }
            });
        },
        unstackColumn: (columnId) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            get().pushHistory();
            mutBoard(boardId, (b) => {
                const col = b.cards.find((c) => c.id === columnId);
                if (!col || col.data.kind !== 'column')
                    return;
                let y = col.y;
                for (const cid of col.data.cardIds) {
                    const child = b.cards.find((c) => c.id === cid);
                    if (child) {
                        child.x = col.x + 10;
                        child.y = y;
                        y += (measuredSizes.get(child.id)?.h ?? child.h) + 14;
                        child.w = Math.max(child.w, col.w - 20);
                    }
                }
                b.cards = b.cards.filter((c) => c.id !== columnId);
            });
            set({ selection: [] });
        },
        addConnection: (from, to) => {
            const boardId = currentBoardId();
            if (!boardId || from === to)
                return;
            const board = get().boards[boardId];
            if (!board)
                return;
            get().pushHistory();
            mutBoard(boardId, (b) => {
                b.connections = [...b.connections, { id: uid(), from, to }];
            });
        },
        deleteConnection: (connectionId) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            get().pushHistory();
            mutBoard(boardId, (b) => {
                b.connections = b.connections.filter((cn) => cn.id !== connectionId);
            });
        },
        cycleConnectionArrow: (connectionId) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            get().pushHistory();
            mutBoard(boardId, (b) => {
                b.connections = b.connections.map((cn) => cn.id === connectionId ? { ...cn, arrow: nextArrow(cn.arrow) } : cn);
            });
        },
        setConnectionArrow: (connectionId, arrow) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            get().pushHistory();
            mutBoard(boardId, (b) => {
                b.connections = b.connections.map((cn) => (cn.id === connectionId ? { ...cn, arrow } : cn));
            });
        },
        setConnectionControlPoint: (connectionId, pt) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            mutBoard(boardId, (b) => {
                b.connections = b.connections.map((cn) => (cn.id === connectionId ? { ...cn, controlPoint: pt } : cn));
            });
        },
        setConnectionLabel: (connectionId, label) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            get().pushHistory();
            mutBoard(boardId, (b) => {
                b.connections = b.connections.map((cn) => (cn.id === connectionId ? { ...cn, label } : cn));
            });
        },
        setBoardTag: (ids, label) => {
            const boardId = currentBoardId();
            if (!boardId || !ids.length)
                return;
            get().pushHistory();
            mutBoard(boardId, (b) => {
                b.cards = b.cards.map((c) => ids.includes(c.id)
                    ? {
                        ...c,
                        tags: label
                            ? [...(c.tags ?? []).filter((t) => t !== label), label]
                            : [],
                    }
                    : c);
            });
        },
        setConnecting: (connecting) => set({ connecting }),
        setDragNewType: (t) => set({ dragNewType: t }),
        setDocToOpen: (id) => set({ docToOpen: id }),
        setDragging: (dragging) => set({ dragging }),
        setDropPreview: (p) => set((s) => {
            const prev = s.dropPreview;
            if ((!!prev === !!p) &&
                (!p || (prev!.cardId === p.cardId && prev!.columnId === p.columnId && prev!.index === p.index)))
                return s;
            return { dropPreview: p };
        }),
        setExtractGhost: (g) => set({ extractGhost: g }),
        openContextMenu: (m) => set({ contextMenu: m }),
        setDrawMode: (on) => set(on ? { drawMode: true, drawCancelled: false, selection: [], drawEditCardId: null } : { drawMode: false, drawCancelled: false, drawEditCardId: null }),
        cancelDrawMode: () => set({ drawMode: false, drawCancelled: true, drawEditCardId: null }),
        setDrawTool: (patch) => set((s) => {
            const tool = { ...s.drawTool, ...patch };
            if (!DRAW_STYLES.includes(tool.style))
                tool.style = 'ink';
            if (tool.mode !== 'draw' && tool.mode !== 'select' && tool.mode !== 'erase')
                tool.mode = 'draw';
            return { drawTool: tool };
        }),
        enterEditDraw: (cardId) => {
            const s = get();
            const boardId = currentBoardId();
            if (!boardId)
                return;
            const board = s.boards[boardId];
            const card = board?.cards.find((c) => c.id === cardId && c.type === 'draw');
            const d = card?.data;
            if (!card || !d || d.kind !== 'draw')
                return;
            const tool: DrawTool = {
                width: d.width ?? s.drawTool.width,
                style: d.style ?? s.drawTool.style,
                color: d.color ?? s.drawTool.color,
                mode: 'draw',
            };
            set({ drawMode: true, drawCancelled: false, selection: [], drawEditCardId: cardId, drawTool: tool });
        },
        commitEditDraw: (cardId, strokes) => {
            const boardId = currentBoardId();
            if (!boardId)
                return;
            const s = get();
            const board = s.boards[boardId];
            const card = board?.cards.find((c) => c.id === cardId && c.type === 'draw' && c.data.kind === 'draw');
            if (!card)
                return;
            const valid = strokes.filter((st) => st.points.length >= 2);
            if (!valid.length) {
                get().deleteCards([cardId]);
                return;
            }
            // bbox/паддинг/relative/baked — общий хелпер с commitDrawingSession.
            const norm = normalizeDrawStrokes(valid);
            if (!norm)
                return;
            const first = norm.strokes[0];
            get().pushHistory();
            mutBoard(boardId, (b) => {
                const c = b.cards.find((cc) => cc.id === cardId);
                if (!c)
                    return;
                c.x = norm.x;
                c.y = norm.y;
                c.w = norm.w;
                c.h = norm.h;
                c.data = {
                    kind: 'draw',
                    width: first.width,
                    style: first.style ?? 'ink',
                    color: first.color ?? null,
                    points: first.points,
                    strokes: norm.strokes,
                };
                b.updatedAt = Date.now();
            });
            scheduleSave(get);
        },
        setSearchOpen: (open) => set({ searchOpen: open }),
        setSearchDraft: (q) => set({ searchDraft: q }),
        setStatusFilter: (f) => set({ statusFilter: f }),
        setTagFilter: (t) => set({ tagFilter: t }),
        setBacklinksOpen: (cardId) => set({ backlinksOpen: cardId }),
        setBottomPanel: (p) => set({ bottomPanel: p }),
        toggleCommentsOpen: (cardId) => set((s) => ({
            commentsOpenIds: s.commentsOpenIds.includes(cardId)
                ? s.commentsOpenIds.filter((i) => i !== cardId)
                : [...s.commentsOpenIds, cardId],
        })),
        closeComments: () => set({ commentsOpenIds: [] }),
        addComment: (cardId, text) => {
            const comment = { id: uid(), text, ts: Date.now() };
            const s = get();
            const boardId = Object.keys(s.boards).find((bid) => s.boards[bid].cards.some((c) => c.id === cardId));
            if (!boardId)
                return;
            get().pushHistory();
            mutBoard(boardId, (b) => {
                const c = b.cards.find((cc) => cc.id === cardId);
                if (c)
                    c.comments = [...(c.comments ?? []), comment];
            });
        },
        deleteComment: (cardId, commentId) => {
            const s = get();
            const boardId = Object.keys(s.boards).find((bid) => s.boards[bid].cards.some((c) => c.id === cardId));
            if (!boardId)
                return;
            get().pushHistory();
            mutBoard(boardId, (b) => {
                const c = b.cards.find((cc) => cc.id === cardId);
                if (c)
                    c.comments = (c.comments ?? []).filter((k) => k.id !== commentId);
            });
        },
        addCalendarTask: (text, repeat) => {
            const task: CalendarTask = { id: uid(), text, createdAt: Date.now(), repeat, doneDates: [], done: false };
            set((s) => ({ calendarTasks: [...s.calendarTasks, task] }));
            scheduleSave(get);
            return task.id;
        },
        toggleCalendarTaskDone: (taskId, dateKey) => {
            set((s) => ({
                calendarTasks: s.calendarTasks.map((t) => {
                    if (t.id !== taskId)
                        return t;
                    if (t.repeat.kind === 'once')
                        return { ...t, done: !t.done };
                    return t.doneDates.includes(dateKey)
                        ? { ...t, doneDates: t.doneDates.filter((d) => d !== dateKey) }
                        : { ...t, doneDates: [...t.doneDates, dateKey] };
                }),
            }));
            scheduleSave(get);
        },
        deleteCalendarTask: (taskId) => {
            set((s) => ({ calendarTasks: s.calendarTasks.filter((t) => t.id !== taskId) }));
            scheduleSave(get);
        },
        setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
        setExportOpen: (open) => set({ exportOpen: open }),
    };
});
export function findColumnOf(board: Board, cardId: string): string | null {
    for (const c of board.cards) {
        if (c.data.kind === 'column' && c.data.cardIds.includes(cardId))
            return c.id;
    }
    return null;
}
export function getCard(board: Board | undefined, cardId: string): Card | undefined {
    return board?.cards.find((c) => c.id === cardId);
}
