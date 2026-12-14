'use client';
// Чистые операции над данными карточки «Данные» (kind: 'data'):
// дерево строк, колонки, нормализация. Без DOM и store — тестируются
// напрямую (dataTable.test.ts).
import type { DataColumn, DataRow } from './types';
import { uid } from './id';

/** Стартовые колонки для режима «Аккаунты» (пароль — секретный). */
export function accountsColumns(): DataColumn[] {
    return [
        { id: uid(), name: 'Сервис' },
        { id: uid(), name: 'Логин' },
        { id: uid(), name: 'Пароль', secret: true },
        { id: uid(), name: 'Заметка' },
    ];
}
/** Стартовые колонки для своей таблицы. */
export function customColumns(): DataColumn[] {
    return [
        { id: uid(), name: 'Название' },
        { id: uid(), name: 'Значение' },
    ];
}
/** Обе моды начинаются пустыми — строки добавляет пользователь. */
export function initialRows(_mode: 'accounts' | 'custom'): DataRow[] {
    return [];
}
/** Прямые потомки строки (в порядке массива). */
function childrenOf(rows: DataRow[], parentId: string): DataRow[] {
    return rows.filter((r) => r.parentId === parentId);
}
/** Все потомки (включая косвенные) в виде множества id. */
export function descendantsOf(rows: DataRow[], id: string): Set<string> {
    const out = new Set<string>();
    const walk = (pid: string): void => {
        for (const kid of childrenOf(rows, pid)) {
            if (out.has(kid.id))
                continue;
            out.add(kid.id);
            walk(kid.id);
        }
    };
    walk(id);
    return out;
}
export interface FlatRow {
    row: DataRow;
    depth: number;
    hasChildren: boolean;
    /** Скрытых свёрнутой веткой потомков (для бейджа «+N»). */
    childCount: number;
    /**
     * guides[j] = «у предка на глубине j-1 есть дети ниже этой строки» —
     * значит, на уровне j-1 рисуется вертикальная направляющая.
     * DataTable.tsx читает guides[lvl + 1] для lvl < depth - 1.
     */
    guides: boolean[];
    /** Последний среди братьев — локоть без продолжения вниз. */
    isLast: boolean;
    /** Индекс корневого предка — цвет группы. */
    group: number;
}
/**
 * Разворачивает дерево строк в порядок документа (DFS). Свернутые ветки
 * (collapsed) не проходят; их потомки учтены в childCount.
 */
export function flattenRows(rows: DataRow[]): FlatRow[] {
    const kidsOf = new Map<string, DataRow[]>();
    for (const r of rows) {
        if (!r.parentId)
            continue;
        let list = kidsOf.get(r.parentId);
        if (!list) {
            list = [];
            kidsOf.set(r.parentId, list);
        }
        list.push(r);
    }
    const idxOf = new Map<string, number>();
    const depthOf = new Map<string, number>();
    const groupOf = new Map<string, number>();
    const parentOf = new Map<string, string>();
    const lastKidIdx = new Map<string, number>();
    const order: DataRow[] = [];
    let rootN = 0;
    const walk = (list: DataRow[], depth: number, group: number): void => {
        for (const r of list) {
            const g = depth === 0 ? rootN++ : group;
            const p = order.length;
            if (r.parentId) {
                parentOf.set(r.id, r.parentId);
                lastKidIdx.set(r.parentId, p);
            }
            idxOf.set(r.id, p);
            depthOf.set(r.id, depth);
            groupOf.set(r.id, g);
            order.push(r);
            const kids = kidsOf.get(r.id) ?? [];
            if (kids.length && r.collapsed !== true)
                walk(kids, depth + 1, g);
        }
    };
    const roots = rows.filter((r) => !r.parentId);
    walk(roots, 0, -1);
    const lastRootIdx = roots.length ? idxOf.get(roots[roots.length - 1].id) ?? -1 : -1;
    const countDesc = (id: string): number => {
        const kids = kidsOf.get(id) ?? [];
        let n = kids.length;
        for (const k of kids)
            n += countDesc(k.id);
        return n;
    };
    const out: FlatRow[] = [];
    for (const r of order) {
        const p = idxOf.get(r.id) ?? 0;
        const d = depthOf.get(r.id) ?? 0;
        // Предки от корня к родителю: A_0 … A_{d-1}
        const ancestors: DataRow[] = [];
        let cur: DataRow | undefined = r;
        while (cur?.parentId) {
            cur = rows.find((x) => x.id === cur!.parentId);
            if (!cur)
                break;
            ancestors.unshift(cur);
        }
        const guides: boolean[] = [false];
        for (let j = 1; j <= d - 1; j++) {
            const a = ancestors[j - 1];
            // линия под A_{j-1}: ниже текущей строки есть его дети
            guides.push(a ? p < (lastKidIdx.get(a.id) ?? -1) : false);
        }
        const isLast = r.parentId
            ? (lastKidIdx.get(r.parentId) ?? -1) === p
            : p === lastRootIdx;
        const kids = kidsOf.get(r.id) ?? [];
        out.push({
            row: r,
            depth: d,
            hasChildren: kids.length > 0,
            childCount: r.collapsed === true ? countDesc(r.id) : 0,
            guides,
            isLast,
            group: Math.max(0, groupOf.get(r.id) ?? 0),
        });
    }
    return out;
}
/** Добавляет строку под родителя (null — корневую); возвращает новые rows и id. */
export function addRowTo(rows: DataRow[], parentId: string | null): { rows: DataRow[]; id: string } {
    const row: DataRow = { id: uid(), cells: {}, parentId: parentId ?? undefined };
    return { rows: [...rows, row], id: row.id };
}
/** Сдвиг строки среди братьев (рендер идёт по карте детей, порядок — по массиву). */
export function moveRowAmongSiblings(rows: DataRow[], id: string, dir: -1 | 1): DataRow[] {
    const row = rows.find((r) => r.id === id);
    if (!row)
        return rows;
    const parent = row.parentId ?? null;
    const sibIdx: number[] = [];
    rows.forEach((r, i) => {
        if ((r.parentId ?? null) === parent)
            sibIdx.push(i);
    });
    const me = sibIdx.findIndex((i) => rows[i].id === id);
    const other = sibIdx[me + dir];
    if (me < 0 || other === undefined)
        return rows;
    const out = [...rows];
    out[sibIdx[me]] = rows[other];
    out[other] = rows[sibIdx[me]];
    return out;
}
/** Сдвиг колонки влево/вправо. */
export function moveColumn(columns: DataColumn[], id: string, dir: -1 | 1): DataColumn[] {
    const i = columns.findIndex((c) => c.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= columns.length)
        return columns;
    const out = [...columns];
    out[i] = columns[j];
    out[j] = columns[i];
    return out;
}
/** Удаляет строку; дети поднимаются на её родителя. */
export function removeRowKeepChildren(rows: DataRow[], id: string): DataRow[] {
    const row = rows.find((r) => r.id === id);
    if (!row)
        return rows;
    return rows
        .filter((r) => r.id !== id)
        .map((r) => (r.parentId === id ? { ...r, parentId: row.parentId } : r));
}
/** Удаляет строку со всем поддеревом. */
export function removeRowTree(rows: DataRow[], id: string): DataRow[] {
    const desc = descendantsOf(rows, id);
    return rows.filter((r) => r.id !== id && !desc.has(r.id));
}
/** Перепривязка строки к другому родителю (с защитой от циклов). */
export function setRowParent(rows: DataRow[], id: string, parentId: string | null): DataRow[] {
    if (id === parentId)
        return rows;
    if (parentId) {
        if (descendantsOf(rows, id).has(parentId))
            return rows;
        if (!rows.some((r) => r.id === parentId))
            return rows;
    }
    return rows.map((r) => (r.id === id ? { ...r, parentId: parentId ?? undefined } : r));
}
// ── Нормализация при загрузке/импорте ────────────────────────────────
export function normalizeColumns(raw: unknown): DataColumn[] {
    if (!Array.isArray(raw))
        return [];
    const out: DataColumn[] = [];
    for (const v of raw) {
        if (!v || typeof v !== 'object')
            continue;
        const c = v as Record<string, unknown>;
        if (typeof c.id !== 'string' || !c.id)
            continue;
        const col: DataColumn = { id: c.id, name: typeof c.name === 'string' ? c.name : '' };
        if (typeof c.w === 'number' && Number.isFinite(c.w) && c.w >= 40 && c.w <= 800)
            col.w = Math.round(c.w);
        if (c.secret === true)
            col.secret = true;
        out.push(col);
    }
    return out;
}
export function normalizeRows(raw: unknown): DataRow[] {
    if (!Array.isArray(raw))
        return [];
    const tmp: DataRow[] = [];
    for (const v of raw) {
        if (!v || typeof v !== 'object')
            continue;
        const r = v as Record<string, unknown>;
        if (typeof r.id !== 'string' || !r.id)
            continue;
        const cells: Record<string, string> = {};
        if (r.cells && typeof r.cells === 'object') {
            for (const [k, val] of Object.entries(r.cells as Record<string, unknown>)) {
                if (typeof val === 'string' && k)
                    cells[k] = val;
            }
        }
        const row: DataRow = { id: r.id, cells };
        if (typeof r.parentId === 'string' && r.parentId && r.parentId !== r.id)
            row.parentId = r.parentId;
        if (r.collapsed === true)
            row.collapsed = true;
        tmp.push(row);
    }
    const ids = new Set(tmp.map((r) => r.id));
    return tmp.map((r) => {
        if (!r.parentId || !ids.has(r.parentId))
            return { ...r, parentId: undefined };
        // Цикл в родителях режем на месте обнаружения — строка становится корнем.
        const seen = new Set<string>([r.id]);
        let cur: string | undefined = r.parentId;
        let cyclic = false;
        while (cur) {
            if (seen.has(cur)) {
                cyclic = true;
                break;
            }
            seen.add(cur);
            cur = tmp.find((x) => x.id === cur)?.parentId;
        }
        return cyclic ? { ...r, parentId: undefined } : r;
    });
}
