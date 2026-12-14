// Чистые операции над досками: миграции, клонирование дерева, хлебные
// крошки. Без DOM и без store — тестируются напрямую (boardOps.test.ts).
import type { Board, Card, CalendarRepeat, CalendarTask, DrawStroke, ItemRepeat } from './types';
import { ENTITY_ICON_NAMES } from './icons';
import { isPiconRef } from './picon';
import { IMAGE_REF_PREFIX } from './imageVault';
import { dateKey } from './repeat';
import { uid } from './id';
import { renderStroke } from './stroke';

/// <summary>Общая геометрия штрихов для commitDrawingSession (новый объект)
/// и commitEditDraw (правка существующего): bbox, паддинг, относительные
/// координаты и запечённый SVG-path. Единственный источник правды.</summary>
export function normalizeDrawStrokes(valid: DrawStroke[]): {
    x: number;
    y: number;
    w: number;
    h: number;
    strokes: DrawStroke[];
} | null {
    if (!valid.length)
        return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const st of valid) {
        for (let i = 0; i < st.points.length; i += 2) {
            minX = Math.min(minX, st.points[i]);
            maxX = Math.max(maxX, st.points[i]);
            minY = Math.min(minY, st.points[i + 1]);
            maxY = Math.max(maxY, st.points[i + 1]);
        }
    }
    const maxWidth = Math.max(...valid.map((st) => st.width * (st.style === 'marker' || st.style === 'highlighter' ? 1.7 : 1)));
    const pad = 8 + maxWidth;
    const x = minX - pad;
    const y = minY - pad;
    const strokes = valid.map((st) => {
        const rel = st.points.map((v, i) => v - (i % 2 === 0 ? x : y));
        return {
            id: st.id ?? uid(),
            width: st.width,
            style: st.style,
            color: st.color,
            points: rel,
            pressures: st.pressures,
            baked: JSON.stringify(renderStroke(rel, st.width, st.style ?? 'ink', st.pressures, true)),
        };
    });
    return { x, y, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2, strokes };
}

export function clone<T>(v: T): T {
    return typeof structuredClone === 'function' ? structuredClone(v) : (JSON.parse(JSON.stringify(v)) as T);
}
export function appendPlainToText(prev: string, plain: string): string {
    const paras = plain.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    if (!paras.length)
        return prev;
    try {
        const j = JSON.parse(prev) as {
            content?: unknown[];
        } | null;
        if (!j || typeof j !== 'object' || !Array.isArray(j.content))
            throw new Error('not pm json');
        j.content = [
            ...j.content,
            ...paras.map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })),
        ];
        return JSON.stringify(j);
    }
    catch {
        return prev ? `${prev}\n\n${paras.join('\n\n')}` : paras.join('\n\n');
    }
}
export function disableDanglingAfterRepeats(boards: Record<string, Board>, calendarTasks: CalendarTask[], removed: Set<string>): {
    boards?: Record<string, Board>;
    calendarTasks?: CalendarTask[];
} {
    const alive = new Set<string>();
    for (const b of Object.values(boards))
        for (const c of b.cards)
            alive.add(c.id);
    const deadBase = (base: string): boolean => {
        const parts = base.split(':');
        if (parts[0] !== 'item' && parts[0] !== 'alarm')
            return true;
        const cardId = parts[1];
        if (!cardId || removed.has(cardId) || !alive.has(cardId))
            return true;
        if (parts[0] === 'item') {
            const itemId = parts[2];
            if (!itemId)
                return true;
            for (const b of Object.values(boards)) {
                const card = b.cards.find((c) => c.id === cardId);
                if (card && card.data.kind === 'todo')
                    return !card.data.items.some((it) => it.id === itemId);
            }
            return true;
        }
        return false;
    };
    const outBoards: Record<string, Board> = {};
    for (const [bid, b] of Object.entries(boards)) {
        let boardChanged = false;
        const cards = b.cards.map((c) => {
            if (c.data.kind !== 'todo' || !c.data.items.some((it) => it.repeat?.kind === 'after'))
                return c;
            let cardChanged = false;
            const items = c.data.items.map((it) => {
                if (it.repeat?.kind === 'after' && deadBase(it.repeat.base)) {
                    cardChanged = true;
                    return { ...it, repeat: { kind: 'none' } as ItemRepeat };
                }
                return it;
            });
            if (!cardChanged)
                return c;
            boardChanged = true;
            return { ...c, data: { ...c.data, items } };
        });
        if (boardChanged)
            outBoards[bid] = { ...b, cards };
    }
    let tasksChanged = false;
    const outTasks = calendarTasks.map((t) => {
        if (t.repeat.kind === 'after' && deadBase(t.repeat.afterTaskId)) {
            tasksChanged = true;
            return { ...t, repeat: { kind: 'once', date: dateKey(new Date()) } as CalendarRepeat };
        }
        return t;
    });
    const res: {
        boards?: Record<string, Board>;
        calendarTasks?: CalendarTask[];
    } = {};
    if (Object.keys(outBoards).length)
        res.boards = { ...boards, ...outBoards };
    if (tasksChanged)
        res.calendarTasks = outTasks;
    return res;
}
export function cloneTree(boards: Record<string, Board>, rootId: string, idMap: Map<string, string> = new Map()): {
    clones: Board[];
    rootCloneId: string;
} {
    const src = boards[rootId];
    if (!src)
        return { clones: [], rootCloneId: '' };
    const newId = uid();
    idMap.set(rootId, newId);
    const cardIdMap = new Map<string, string>();
    for (const c of src.cards)
        cardIdMap.set(c.id, uid());
    const cloned: Board = {
        ...clone(src),
        id: newId,
        cards: src.cards.map((c) => {
            const copy = clone(c);
            copy.id = cardIdMap.get(c.id)!;
            if (copy.data.kind === 'column') {
                copy.data = {
                    ...copy.data,
                    cardIds: copy.data.cardIds.map((cid) => cardIdMap.get(cid) ?? cid),
                };
            }
            if (copy.data.kind === 'board' && boards[copy.data.boardId]) {
                copy.data = { ...copy.data, boardId: copy.data.boardId + '__pending' };
            }
            return copy;
        }),
        connections: src.connections.map((cn) => ({
            id: uid(),
            from: cardIdMap.get(cn.from) ?? cn.from,
            to: cardIdMap.get(cn.to) ?? cn.to,
        })),
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
    const clones: Board[] = [cloned];
    for (let i = 0; i < src.cards.length; i++) {
        const c = src.cards[i];
        if (c.data.kind === 'board' && boards[c.data.boardId]) {
            if (!idMap.has(c.data.boardId)) {
                const sub = cloneTree(boards, c.data.boardId, idMap);
                clones.push(...sub.clones);
            }
            const pendingCard = cloned.cards[i];
            if (pendingCard && pendingCard.data.kind === 'board') {
                pendingCard.data = { ...pendingCard.data, boardId: idMap.get(c.data.boardId)! };
            }
        }
    }
    return { clones, rootCloneId: newId };
}
export function collectDescendants(boards: Record<string, Board>, rootId: string, acc: string[] = []): string[] {
    acc.push(rootId);
    const b = boards[rootId];
    if (!b)
        return acc;
    for (const c of b.cards) {
        if (c.data.kind === 'board' && boards[c.data.boardId] && !acc.includes(c.data.boardId)) {
            collectDescendants(boards, c.data.boardId, acc);
        }
    }
    return acc;
}
export function findCardInBoards(boards: Record<string, Board>, cardId: string): {
    boardId: string;
    card: Card;
} | null {
    for (const b of Object.values(boards)) {
        const card = b.cards.find((c) => c.id === cardId);
        if (card)
            return { boardId: b.id, card };
    }
    return null;
}
export function buildBreadcrumbPath(boards: Record<string, Board>, targetId: string): string[] {
    const parentOf = new Map<string, string>();
    for (const b of Object.values(boards)) {
        for (const c of b.cards) {
            if (c.data.kind === 'board' && boards[c.data.boardId]) {
                parentOf.set(c.data.boardId, b.id);
            }
        }
    }
    // Цикл в родительской карте (маловероятен, но испорченный import возможен):
    // ограничиваем глубину числом досок, чтобы не зависнуть.
    const chain: string[] = [targetId];
    let cur = targetId;
    const limit = Object.keys(boards).length + 1;
    while (parentOf.has(cur) && chain.length <= limit) {
        const p = parentOf.get(cur)!;
        if (chain.includes(p))
            break;
        chain.unshift(p);
        cur = p;
    }
    return chain;
}
const COLOR_MIGRATION: Record<string, string> = {
    yellow: 'yellow',
    green: 'greenery',
    blue: 'classic-blue',
    pink: 'magenta',
    orange: 'coral',
    purple: 'magenta',
    peri: 'magenta',
    gray: 'mocha',
    marsala: 'coral',
};
export function migrateEntityCards(boards: Record<string, Board>): boolean {
    let changed = false;
    for (const b of Object.values(boards)) {
        for (const c of b.cards) {
            if (c.type !== 'subject' && c.type !== 'object' && c.type !== 'organization')
                continue;
            const d = c.data as {
                kind: string;
                photo?: string;
            };
            if (d.photo === undefined) {
                d.photo = '';
                changed = true;
            }
            // Валидны имена Lucide, ссылки picon:… и символьно-эмодзи-иконки;
            // «слово» из букв/цифр без известного имени — мусор, сбрасываем.
            if (c.icon && !ENTITY_ICON_NAMES.has(c.icon) && !isPiconRef(c.icon) && /^[\p{L}\p{N}\p{M}\s_-]+$/u.test(c.icon)) {
                c.icon = undefined;
                changed = true;
            }
        }
        for (const c of b.cards) {
            if (c.color && COLOR_MIGRATION[c.color]) {
                c.color = COLOR_MIGRATION[c.color] as Card['color'];
                changed = true;
            }
            if (c.tags) {
                const next = c.tags.map((t) => (COLOR_MIGRATION[t] ?? t));
                if (next.some((t, i) => t !== c.tags![i])) {
                    c.tags = next;
                    changed = true;
                }
            }
            if (c.type === 'note' && c.data.kind === 'note' && COLOR_MIGRATION[c.data.color]) {
                c.data.color = COLOR_MIGRATION[c.data.color] as typeof c.data.color;
                changed = true;
            }
            if (c.type === 'shape' && c.data.kind === 'shape' && COLOR_MIGRATION[c.data.color]) {
                c.data.color = COLOR_MIGRATION[c.data.color] as typeof c.data.color;
                changed = true;
            }
        }
    }
    return changed;
}
export function compactImageCards(boards: Record<string, Board>): boolean {
    let changed = false;
    for (const b of Object.values(boards)) {
        for (const c of b.cards) {
            if (c.data.kind !== 'image')
                continue;
            if (c.data.srcOriginal && !c.data.filter) {
                delete c.data.srcOriginal;
                changed = true;
            }
        }
    }
    return changed;
}
export function collectImageRefs(boards: Record<string, Board>): Set<string> {
    const refs = new Set<string>();
    for (const b of Object.values(boards)) {
        for (const c of b.cards) {
            const d = c.data as Record<string, unknown>;
            if (!d)
                continue;
            for (const field of ['src', 'srcOriginal', 'photo'] as const) {
                const v = d[field];
                if (typeof v === 'string' && v.startsWith(IMAGE_REF_PREFIX))
                    refs.add(v);
            }
        }
    }
    return refs;
}
/** Ремонт ссылок колонок после сбоя драга: у каждой карточки — не больше
    одного родителя, битые ссылки (на удалённые карточки) выкидываются,
    дубли id внутри одной колонки схлопываются. Возвращает true, если
    что-то поправлено (надо пересохранить). */
export function repairColumnRefs(boards: Record<string, Board>): boolean {
    const alive = new Set<string>();
    for (const b of Object.values(boards))
        for (const c of b.cards)
            alive.add(c.id);
    let changed = false;
    for (const b of Object.values(boards)) {
        for (const c of b.cards) {
            if (c.data.kind !== 'column')
                continue;
            const ids = c.data.cardIds;
            const seen = new Set<string>();
            const next = ids.filter((cid) => {
                if (!alive.has(cid) || seen.has(cid))
                    return false;
                seen.add(cid);
                return true;
            });
            if (next.length !== ids.length) {
                c.data = { ...c.data, cardIds: next };
                changed = true;
            }
        }
    }
    // Карточка, ссылающаяся сразу в нескольких колонках, остаётся в первой
    // (порядок обхода досок стабилен по Object.values — порядок вставки).
    const owned = new Set<string>();
    for (const b of Object.values(boards)) {
        for (const c of b.cards) {
            if (c.data.kind !== 'column')
                continue;
            const next: string[] = [];
            let cardChanged = false;
            for (const cid of c.data.cardIds) {
                if (owned.has(cid)) {
                    cardChanged = true;
                    continue;
                }
                owned.add(cid);
                next.push(cid);
            }
            if (cardChanged) {
                c.data = { ...c.data, cardIds: next };
                changed = true;
            }
        }
    }
    return changed;
}
