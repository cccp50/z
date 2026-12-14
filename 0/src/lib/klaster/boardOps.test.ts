import { describe, expect, test } from 'bun:test';
import type { Board, CalendarTask, Card, TodoItem } from './types';
import {
    appendPlainToText,
    buildBreadcrumbPath,
    clone,
    cloneTree,
    compactImageCards,
    disableDanglingAfterRepeats,
    migrateEntityCards,
} from './boardOps';

function noteCard(id: string, overrides: Partial<Card> = {}): Card {
    return {
        id,
        type: 'note',
        x: 0,
        y: 0,
        w: 200,
        h: 120,
        data: { kind: 'note', text: 'текст', color: 'yellow' },
        ...overrides,
    };
}
function board(id: string, cards: Card[], connections: Board['connections'] = []): Board {
    return { id, title: 'Лист ' + id, cards, connections, createdAt: 1, updatedAt: 1 };
}
function todoCard(id: string, items: TodoItem[]): Card {
    return {
        id,
        type: 'todo',
        x: 0,
        y: 0,
        w: 200,
        h: 120,
        data: { kind: 'todo', title: '', items },
    };
}
function calendarTask(id: string, repeat: CalendarTask['repeat']): CalendarTask {
    return { id, text: 'Задача', createdAt: 1, done: false, doneDates: [], repeat };
}

describe('migrateEntityCards', () => {
    test('добавляет пустое photo сущностям и чистит неизвестные иконки', () => {
        const boards = { b1: board('b1', [
            noteCard('s1', {
                type: 'subject',
                data: { kind: 'subject', name: 'Иван', role: '', contacts: '', about: '' } as Card['data'],
                icon: 'нет-такой-иконки',
            }),
        ]) };
        expect(migrateEntityCards(boards)).toBe(true);
        const card = boards.b1.cards[0];
        expect((card.data as { photo?: string }).photo).toBe('');
        expect(card.icon).toBeUndefined();
    });
    test('сохраняет иконки picon и эмодзи у сущностей', () => {
        const boards = { b1: board('b1', [
            noteCard('s1', {
                type: 'subject',
                data: { kind: 'subject', name: 'Иван', role: '', contacts: '', about: '', photo: '' } as Card['data'],
                icon: 'picon:aircraft',
            }),
            noteCard('s2', {
                type: 'subject',
                data: { kind: 'subject', name: 'Пётр', role: '', contacts: '', about: '', photo: '' } as Card['data'],
                icon: '🚀',
            }),
        ]) };
        expect(migrateEntityCards(boards)).toBe(false);
        expect(boards.b1.cards[0].icon).toBe('picon:aircraft');
        expect(boards.b1.cards[1].icon).toBe('🚀');
    });
    test('мигрирует легаси-цвета карточек, тегов и заметок', () => {
        const boards = { b1: board('b1', [
            noteCard('n1', { color: 'blue' as Card['color'], tags: ['blue', 'peri', 'свой'] }),
            noteCard('n2', { data: { kind: 'note', text: '', color: 'pink' as never } }),
        ]) };
        expect(migrateEntityCards(boards)).toBe(true);
        expect(boards.b1.cards[0].color).toBe('classic-blue');
        expect(boards.b1.cards[0].tags).toEqual(['classic-blue', 'magenta', 'свой']);
        expect((boards.b1.cards[1].data as { color: string }).color).toBe('magenta');
    });
    test('повторный прогон идемпотентен', () => {
        const boards = { b1: board('b1', [
            noteCard('s1', { type: 'subject', data: { kind: 'subject', name: '', role: '', contacts: '', about: '' } as Card['data'] }),
        ]) };
        migrateEntityCards(boards);
        expect(migrateEntityCards(boards)).toBe(false);
    });
});

describe('compactImageCards', () => {
    test('убирает srcOriginal без фильтра, оставляет с фильтром', () => {
        const withOrig = { kind: 'image', src: 'vkv1:aa', alt: '', srcOriginal: 'vkv1:bb' } as unknown as Card['data'];
        const withFilter = { kind: 'image', src: 'vkv1:aa', alt: '', srcOriginal: 'vkv1:bb', filter: 'mono' } as unknown as Card['data'];
        const boards = { b1: board('b1', [
            noteCard('i1', { type: 'image', data: withOrig }),
            noteCard('i2', { type: 'image', data: withFilter }),
        ]) };
        expect(compactImageCards(boards)).toBe(true);
        expect((boards.b1.cards[0].data as { srcOriginal?: string }).srcOriginal).toBeUndefined();
        expect((boards.b1.cards[1].data as { srcOriginal?: string }).srcOriginal).toBe('vkv1:bb');
    });
});

describe('cloneTree', () => {
    test('переназначает все id: доски, карточки, колонки, вложенные листы, связи', () => {
        const sub = board('sub', [noteCard('sub-card')]);
        const root = board('root', [
            noteCard('root-card'),
            { ...noteCard('col', { type: 'column', data: { kind: 'column', title: '', cardIds: ['root-card'] } }) },
            { ...noteCard('link', { type: 'board', data: { kind: 'board', boardId: 'sub' } }) },
        ], [{ id: 'cn1', from: 'root-card', to: 'col' }]);
        const boards = { root, sub };
        const { clones, rootCloneId } = cloneTree(boards, 'root');
        expect(clones.length).toBe(2);
        const rootClone = clones.find((b) => b.id === rootCloneId)!;
        expect(rootClone).toBeDefined();
        expect(rootCloneId).not.toBe('root');
        // id карточек уникальны и не пересекаются с исходными
        const newIds = clones.flatMap((b) => b.cards.map((c) => c.id));
        expect(new Set(newIds).size).toBe(newIds.length);
        for (const old of ['root-card', 'col', 'link', 'sub-card'])
            expect(newIds).not.toContain(old);
        // колонка ссылается на новую карточку
        const colClone = rootClone.cards.find((c) => c.data.kind === 'column')!;
        expect((colClone.data as { cardIds: string[] }).cardIds[0]).not.toBe('root-card');
        expect(rootClone.cards.some((c) => c.id === (colClone.data as { cardIds: string[] }).cardIds[0])).toBe(true);
        // ссылка на вложенный лист указывает на его клон, без __pending
        const linkClone = rootClone.cards.find((c) => c.data.kind === 'board')!;
        const newSubId = (linkClone.data as { boardId: string }).boardId;
        expect(newSubId).not.toContain('__pending');
        expect(clones.some((b) => b.id === newSubId)).toBe(true);
        // связи переназначены на новые карточки
        expect(rootClone.connections[0].from).not.toBe('root-card');
        expect(rootClone.connections[0].to).not.toBe('col');
    });
    test('несуществующий корень даёт пустой результат', () => {
        expect(cloneTree({}, 'nope')).toEqual({ clones: [], rootCloneId: '' });
    });
});

describe('buildBreadcrumbPath', () => {
    test('строит цепочку root → mid → leaf', () => {
        const boards = {
            root: board('root', [{ ...noteCard('m', { type: 'board', data: { kind: 'board', boardId: 'mid' } }) }]),
            mid: board('mid', [{ ...noteCard('l', { type: 'board', data: { kind: 'board', boardId: 'leaf' } }) }]),
            leaf: board('leaf', []),
        };
        expect(buildBreadcrumbPath(boards, 'leaf')).toEqual(['root', 'mid', 'leaf']);
        expect(buildBreadcrumbPath(boards, 'root')).toEqual(['root']);
    });
    test('цикл в родителях не зависает', () => {
        const boards = {
            a: board('a', [{ ...noteCard('to-b', { type: 'board', data: { kind: 'board', boardId: 'b' } }) }]),
            b: board('b', [{ ...noteCard('to-a', { type: 'board', data: { kind: 'board', boardId: 'a' } }) }]),
        };
        // Главное — terminate и ограниченная длина; в цикле путь может
        // начинаться с родителя цели, а не с неё самой.
        const path = buildBreadcrumbPath(boards, 'a');
        expect(path.length).toBeGreaterThan(0);
        expect(path.length).toBeLessThanOrEqual(3);
        expect(path).toContain('a');
    });
});

describe('disableDanglingAfterRepeats', () => {
    test('повтор «после» с мёртвой базой сбрасывается, живая база остаётся', () => {
        const aliveTodo = todoCard('alive', [{ id: 'it1', text: 'задача', done: false }]);
        const dependent = todoCard('dep', [{
            id: 'it2',
            text: 'потом',
            done: false,
            repeat: { kind: 'after', base: 'item:dead:x', delayMinutes: 30 },
        }, {
            id: 'it3',
            text: 'норма',
            done: false,
            repeat: { kind: 'after', base: `item:alive:it1`, delayMinutes: 30 },
        }]);
        const boards = { b1: board('b1', [aliveTodo, dependent]) };
        const res = disableDanglingAfterRepeats(boards, [], new Set(['dead']));
        const items = (res.boards!.b1.cards.find((c) => c.id === 'dep')!.data as { items: { id: string; repeat: { kind: string } }[] }).items;
        expect(items[0].repeat.kind).toBe('none');
        expect(items[1].repeat.kind).toBe('after');
    });
    test('календарная задача с мёртвой базой переезжает на once/сегодня', () => {
        const res = disableDanglingAfterRepeats({ b1: board('b1', []) }, [
            calendarTask('t1', { kind: 'after', afterTaskId: 'gone:1', delayMinutes: 0 } as CalendarTask['repeat']),
        ], new Set(['gone']));
        expect(res.calendarTasks![0].repeat.kind).toBe('once');
    });
    test('alarm-база на живую карточку не трогается', () => {
        const boards = { b1: board('b1', [todoCard('ok', [{ id: 'it', text: '', done: false }])]) };
        const res = disableDanglingAfterRepeats(boards, [], new Set());
        expect(res.boards).toBeUndefined();
        expect(res.calendarTasks).toBeUndefined();
    });
});

describe('appendPlainToText', () => {
    test('дописывает абзацы в ProseMirror JSON', () => {
        const prev = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'старое' }] }] });
        const out = appendPlainToText(prev, 'новое');
        const j = JSON.parse(out) as { content: { type: string; content?: { type: string; text?: string }[] }[] };
        expect(j.content.length).toBe(2);
        expect(j.content[1].content![0].text).toBe('новое');
    });
    test('plain-текст без PM-JSON деградирует в конкатенацию', () => {
        expect(appendPlainToText('было', 'стало')).toBe('было\n\nстало');
        expect(appendPlainToText('', 'первое\nвторое')).toBe('первое\n\nвторое');
        expect(appendPlainToText('было', '   ')).toBe('было');
    });
});

describe('clone', () => {
    test('глубокая копия независима', () => {
        const src = { a: { b: [1, 2] } };
        const copy = clone(src);
        copy.a.b.push(3);
        expect(src.a.b).toEqual([1, 2]);
    });
});
