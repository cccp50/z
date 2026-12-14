import { describe, expect, test } from 'bun:test';
import type { DataColumn, DataRow } from './types';
import {
    addRowTo,
    flattenRows,
    moveColumn,
    moveRowAmongSiblings,
    normalizeColumns,
    normalizeRows,
    removeRowKeepChildren,
    removeRowTree,
    setRowParent,
    descendantsOf,
} from './dataTable';

function row(id: string, parentId?: string, cells: Record<string, string> = {}, collapsed = false): DataRow {
    return { id, cells, parentId: parentId ?? undefined, collapsed };
}
function col(id: string, name: string, w?: number, secret?: boolean): DataColumn {
    return { id, name, w, secret };
}

describe('flattenRows', () => {
    test('порядок документа: корень → дети → внуки (DFS)', () => {
        const flat = flattenRows([
            row('a'),
            row('b'),
            row('a1', 'a'),
            row('a1x', 'a1'),
            row('a2', 'a'),
        ]);
        expect(flat.map((f) => f.row.id)).toEqual(['a', 'a1', 'a1x', 'a2', 'b']);
        expect(flat.map((f) => f.depth)).toEqual([0, 1, 2, 1, 0]);
        expect(flat.map((f) => f.hasChildren)).toEqual([true, true, false, false, false]);
    });
    test('направляющие: линия под предком есть пока ниже есть его дети', () => {
        // a → a1 → x, a2: под «a» линия на уровне 0 у x (ниже идёт a2),
        // но под «a1» на уровне 1 у x линии нет (a1 — последний родитель x? нет, единственный).
        const flat = flattenRows([
            row('a'),
            row('a1', 'a'),
            row('x', 'a1'),
            row('a2', 'a'),
        ]);
        const x = flat.find((f) => f.row.id === 'x')!;
        // guides[1]: под «a» (уровень 0) — a2 ниже → линия есть
        expect(x.guides[1]).toBe(true);
        // x — единственный ребёнок a1, локоть «последний»
        expect(x.isLast).toBe(true);
        const a1 = flat.find((f) => f.row.id === 'a1')!;
        expect(a1.isLast).toBe(false);
        const a2 = flat.find((f) => f.row.id === 'a2')!;
        // a2 — глубина 1: только локоть, линий нет вовсе (guides[1] не задаётся)
        expect(a2.guides.length).toBe(1);
        expect(a2.isLast).toBe(true);
    });
    test('цепочка единственных детей не рисует линий под корнем', () => {
        const flat = flattenRows([
            row('r'),
            row('a', 'r'),
            row('b', 'a'),
            row('c', 'b'),
        ]);
        const c = flat.find((f) => f.row.id === 'c')!;
        expect(c.depth).toBe(3);
        expect(c.guides[1]).toBe(false);
        expect(c.guides[2]).toBe(false);
    });
    test('collapsed скрывает ветку и считает childCount', () => {
        const flat = flattenRows([
            row('a', undefined, {}, true),
            row('a1', 'a'),
            row('a2', 'a'),
            row('a2x', 'a2'),
        ]);
        expect(flat.map((f) => f.row.id)).toEqual(['a']);
        expect(flat[0].childCount).toBe(3);
        expect(flat[0].hasChildren).toBe(true);
    });
    test('цвет группы: у корня свой, у потомков — корневой', () => {
        const flat = flattenRows([
            row('a'),
            row('a1', 'a'),
            row('b'),
            row('b1', 'b'),
        ]);
        expect(flat.map((f) => f.group)).toEqual([0, 0, 1, 1]);
    });
});
describe('структура строк', () => {
    test('addRowTo добавляет строку и возвращает её id', () => {
        const { rows, id } = addRowTo([row('a')], 'a');
        expect(rows).toHaveLength(2);
        expect(rows[1].parentId).toBe('a');
        expect(id).toBe(rows[1].id);
    });
    test('moveRowAmongSiblings меняет порядок братьев', () => {
        let rows = [row('a'), row('x', 'a'), row('y', 'a'), row('z', 'a')];
        rows = moveRowAmongSiblings(rows, 'y', -1);
        expect(flattenRows(rows).map((f) => f.row.id)).toEqual(['a', 'y', 'x', 'z']);
        rows = moveRowAmongSiblings(rows, 'y', 1);
        expect(flattenRows(rows).map((f) => f.row.id)).toEqual(['a', 'x', 'y', 'z']);
        // на границе — без изменений
        expect(moveRowAmongSiblings(rows, 'x', -1)).toBe(rows);
        expect(moveRowAmongSiblings(rows, 'z', 1)).toBe(rows);
    });
    test('removeRowKeepChildren поднимает детей на родителя удалённого', () => {
        const rows = removeRowKeepChildren([row('a'), row('b', 'a'), row('bx', 'b')], 'b');
        expect(rows.map((r) => r.id)).toEqual(['a', 'bx']);
        expect(rows[1].parentId).toBe('a');
        // удаление корня — дети становятся корнями
        const rootGone = removeRowKeepChildren([row('r'), row('k', 'r')], 'r');
        expect(rootGone[0].parentId).toBeUndefined();
    });
    test('removeRowTree удаляет поддерево целиком', () => {
        const rows = removeRowTree([row('a'), row('b', 'a'), row('bx', 'b'), row('c', 'a')], 'b');
        expect(rows.map((r) => r.id)).toEqual(['a', 'c']);
    });
    test('setRowParent защищает от циклов и битых родителей', () => {
        const rows = [row('a'), row('b', 'a'), row('c', 'b')];
        // c → a: допустимо
        expect(setRowParent(rows, 'c', 'a').find((r) => r.id === 'c')!.parentId).toBe('a');
        // a → c: цикл, отказ
        expect(setRowParent(rows, 'a', 'c')).toBe(rows);
        // битый родитель: отказ
        expect(setRowParent(rows, 'c', 'нет-такого')).toBe(rows);
        // в корень
        expect(setRowParent(rows, 'c', null).find((r) => r.id === 'c')!.parentId).toBeUndefined();
    });
    test('descendantsOf собирает всех потомков', () => {
        const rows = [row('a'), row('b', 'a'), row('c', 'b'), row('d', 'a')];
        expect([...descendantsOf(rows, 'a')].sort()).toEqual(['b', 'c', 'd']);
        expect(descendantsOf(rows, 'c').size).toBe(0);
    });
    test('moveColumn сдвигает колонку', () => {
        const cols = [col('n', 'Название'), col('v', 'Значение'), col('z', 'Заметка')];
        expect(moveColumn(cols, 'v', 1).map((c) => c.id)).toEqual(['n', 'z', 'v']);
        expect(moveColumn(cols, 'n', -1)).toBe(cols);
    });
});
describe('нормализация', () => {
    test('normalizeColumns чистит мусор', () => {
        const cols = normalizeColumns([
            { id: 'n', name: 'Название', w: 200, secret: true },
            { id: '', name: 'битая' },
            'мусор',
            { id: 'v', name: 42, w: 10 },
            null,
        ]);
        expect(cols).toHaveLength(2);
        expect(cols[0]).toEqual({ id: 'n', name: 'Название', w: 200, secret: true });
        expect(cols[1].name).toBe('');
        expect(cols[1].w).toBeUndefined();
    });
    test('normalizeRows чистит висячих родителей и циклы', () => {
        const rows = normalizeRows([
            row('a'),
            { id: 'b', parentId: 'нет-такого', cells: { n: 'текст' } },
            { id: 'c', parentId: 'd', cells: {} },
            { id: 'd', parentId: 'c', cells: {} },
            { id: 'e', cells: 'не объект' },
            'мусор',
        ]);
        const b = rows.find((r) => r.id === 'b')!;
        expect(b.parentId).toBeUndefined();
        // цикл c ↔ d разорван: хотя бы один стал корнем
        const c = rows.find((r) => r.id === 'c')!;
        const d = rows.find((r) => r.id === 'd')!;
        expect(c.parentId === undefined || d.parentId === undefined).toBe(true);
        // e: cells не объект → пустые
        expect(rows.find((r) => r.id === 'e')!.cells).toEqual({});
    });
    test('normalizeRows непустые строки с их текстом', () => {
        const rows = normalizeRows([{ id: 'a', cells: { n: 'привет', v: 12 }, parentId: 'x' }]);
        expect(rows[0].cells).toEqual({ n: 'привет' });
    });
});
