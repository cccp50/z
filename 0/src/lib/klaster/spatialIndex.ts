'use client';
// Пространственный индекс доски — по мотивам quadtree в tldraw
// (@tldraw/editor spatial-indexing): запрос «что в прямоугольнике» за O(k)
// вместо полного прохода по карточкам на каждый кадр рамки выделения.
//
// Реализация — uniform grid (ячейка 512 мировых единиц): проще и устойчивее
// квадродерева, а после порога ~сотен карточек разница с O(log n) незаметна.
//
// Инвалидация бесплатна благодаря clone-мутациям store: mutBoard создаёт
// новый объект доски при любом изменении, WeakMap автоматически считает
// старый индекс мусором; ленивая перестройка происходит при следующем
// запросе. Ключ WeakMap — сам объект доски.
import type { Board, Card } from './types';
import { measuredSizes } from './types';
const CELL = 512;
type Entry = {
    card: Card;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
};
class GridIndex {
    cells = new Map<string, Entry[]>();
    constructor(board: Board) {
        for (const c of board.cards) {
            const h = measuredSizes.get(c.id)?.h ?? c.h;
            const e: Entry = {
                card: c,
                x0: c.x,
                y0: c.y,
                x1: c.x + c.w,
                y1: c.y + h,
            };
            const cx0 = Math.floor(e.x0 / CELL);
            const cx1 = Math.floor(e.x1 / CELL);
            const cy0 = Math.floor(e.y0 / CELL);
            const cy1 = Math.floor(e.y1 / CELL);
            // Крупные объекты ложатся во все пересекаемые ячейки.
            for (let cx = cx0; cx <= cx1; cx++) {
                for (let cy = cy0; cy <= cy1; cy++) {
                    const key = cx + ':' + cy;
                    const list = this.cells.get(key);
                    if (list)
                        list.push(e);
                    else
                        this.cells.set(key, [e]);
                }
            }
        }
    }
    query(x0: number, y0: number, x1: number, y1: number): Card[] {
        // Нормализация: принимаем любой порядок углов (рамка тянется в любую
        // сторону). Нормализация: x0<=x1, y0<=y1.
        const ax = Math.min(x0, x1);
        const bx = Math.max(x0, x1);
        const ay = Math.min(y0, y1);
        const by = Math.max(y0, y1);
        const cx0 = Math.floor(ax / CELL);
        const cx1 = Math.floor(bx / CELL);
        const cy0 = Math.floor(ay / CELL);
        const cy1 = Math.floor(by / CELL);
        const seen = new Set<Card>();
        const out: Card[] = [];
        for (let cx = cx0; cx <= cx1; cx++) {
            for (let cy = cy0; cy <= cy1; cy++) {
                const list = this.cells.get(cx + ':' + cy);
                if (!list)
                    continue;
                for (const e of list) {
                    if (seen.has(e.card))
                        continue;
                    seen.add(e.card);
                    if (e.x0 < bx && e.x1 > ax && e.y0 < by && e.y1 > ay)
                        out.push(e.card);
                }
            }
        }
        return out;
    }
}
const indexes = new WeakMap<Board, GridIndex>();
function indexFor(board: Board): GridIndex {
    let idx = indexes.get(board);
    if (!idx) {
        idx = new GridIndex(board);
        indexes.set(board, idx);
    }
    return idx;
}
/** Карточки доски, чьи bbox пересекают прямоугольник (мировые координаты). */
export function queryCardsInRect(board: Board, x0: number, y0: number, x1: number, y1: number): Card[] {
    return indexFor(board).query(x0, y0, x1, y1);
}
