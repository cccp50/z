'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, CornerDownRight, Copy, Eye, EyeOff, KeyRound, MoreHorizontal, Plus, Table, X } from 'lucide-react';
import { useAppStore } from '@/lib/klaster/store';
import type { CardData, DataColumn, DataMode, DataRow } from '@/lib/klaster/types';
import { canvasHandle } from '@/lib/klaster/canvasHandle';
import { toast } from '@/hooks/use-toast';
import { Hint } from './Hint';
import {
    accountsColumns,
    addRowTo,
    customColumns,
    flattenRows,
    initialRows,
    moveColumn,
    moveRowAmongSiblings,
    normalizeColumns,
    normalizeRows,
    removeRowKeepChildren,
    removeRowTree,
    setRowParent,
    descendantsOf,
} from '@/lib/klaster/dataTable';
import { uid } from '@/lib/klaster/id';

type DataPayload = Extract<CardData, { kind: 'data' }>;

const GROUP_COLORS = ['#4C84F7', '#22C57E', '#E0A23F', '#7C6FD9', '#D25454', '#2FA3A3', '#C0709A', '#8A9099'];
const DEFAULT_COL_W = 160;
const TREE_COL_W = 240;
const ACTIONS_W = 64;
const MIN_COL_W = 70;

const GUIDE = 16;
const TREE_PAD = 8;

function stop(e: { stopPropagation: () => void }) {
    e.stopPropagation();
}

type MenuState =
    | { kind: 'row'; id: string; x: number; y: number }
    | { kind: 'col'; id: string; x: number; y: number }
    | null;

/** Читает актуальные данные блока из стора — безопасно для долгоживущих замыканий (ресайз колонки). */
function readData(boardId: string, cardId: string): DataPayload | null {
    const card = useAppStore.getState().boards[boardId]?.cards.find((c) => c.id === cardId);
    return card && card.data.kind === 'data' ? card.data : null;
}

function rowLabel(row: DataRow, firstCol: DataColumn | undefined): string {
    const v = firstCol ? row.cells[firstCol.id] : '';
    return v?.trim() || 'Без названия';
}

export function DataBody({ cardId, boardId, d }: { cardId: string; boardId: string; d: DataPayload }) {
    const columns = useMemo(() => normalizeColumns(d.columns), [d.columns]);
    const rows = useMemo(() => normalizeRows(d.rows), [d.rows]);
    const [menu, setMenu] = useState<MenuState>(null);
    const [revealAll, setRevealAll] = useState(false);
    const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
    const flat = useMemo(() => flattenRows(rows), [rows]);

    const apply = (patch: Partial<Omit<DataPayload, 'kind'>>, tag?: string) => {
        const st = useAppStore.getState();
        const cur = readData(boardId, cardId) ?? d;
        if (tag)
            st.pushHistoryTagged(tag);
        else
            st.pushHistory();
        st.updateCardData(cardId, {
            kind: 'data',
            mode: cur.mode,
            title: cur.title,
            columns: cur.columns,
            rows: cur.rows,
            ...patch,
        });
    };

    if (!d.mode) {
        return <DataStart onPick={(mode, title) => {
            apply({
                mode,
                title,
                columns: mode === 'accounts' ? accountsColumns() : customColumns(),
                rows: initialRows(mode),
            });
        }}/>;
    }

    const mode: DataMode = d.mode;
    const tableW = (columns.length ? columns.reduce((n, c, i) => n + (c.w ?? (i === 0 ? TREE_COL_W : DEFAULT_COL_W)), 0) : TREE_COL_W) + ACTIONS_W;

    const setCell = (rowId: string, colId: string, value: string) => {
        apply({ rows: rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [colId]: value } } : r)) }, `data:${cardId}:${rowId}:${colId}`);
    };
    const addRow = (parentId: string | null) => {
        apply({ rows: addRowTo(rows, parentId).rows });
    };
    const toggleCollapsed = (rowId: string) => {
        apply({ rows: rows.map((r) => (r.id === rowId ? { ...r, collapsed: !r.collapsed } : r)) }, `data:${cardId}:collapse`);
    };
    const setColName = (colId: string, name: string) => {
        apply({ columns: columns.map((c) => (c.id === colId ? { ...c, name } : c)) }, `data:${cardId}:colname:${colId}`);
    };
    const addColumn = () => {
        apply({ columns: [...columns, { id: uid(), name: `Колонка ${columns.length + 1}` }] });
    };
    const startResize = (e: React.PointerEvent, col: DataColumn, idx: number) => {
        e.stopPropagation();
        e.preventDefault();
        const startX = e.clientX;
        const startW = col.w ?? (idx === 0 ? TREE_COL_W : DEFAULT_COL_W);
        let pushed = false;
        const onMove = (ev: PointerEvent) => {
            const zoom = canvasHandle.zoom || 1;
            const w = Math.round(Math.max(MIN_COL_W, Math.min(800, startW + (ev.clientX - startX) / zoom)));
            const st = useAppStore.getState();
            const cur = readData(boardId, cardId);
            if (!cur)
                return;
            if (!pushed) {
                pushed = true;
                st.pushHistory();
            }
            st.updateCardData(cardId, { ...cur, columns: normalizeColumns(cur.columns).map((c) => (c.id === col.id ? { ...c, w } : c)) });
        };
        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    };

    const isRevealed = (rowId: string, colId: string) => revealAll || revealed.has(`${rowId}:${colId}`);
    const toggleReveal = (rowId: string, colId: string) => {
        setRevealed((prev) => {
            const next = new Set(prev);
            const k = `${rowId}:${colId}`;
            if (next.has(k))
                next.delete(k);
            else
                next.add(k);
            return next;
        });
    };
    const hasSecret = columns.some((c) => c.secret);
    const addRootLabel = mode === 'accounts' ? 'Аккаунт' : 'Строка';
    const childLabel = mode === 'accounts' ? 'Привязать сервис' : 'Вложенная строка';

    return (<div className="dt-card" data-data-card={cardId}>
      <div className="dt-head">
        <span className="dt-mode-ico" aria-hidden>
          {mode === 'accounts' ? <KeyRound size={14} strokeWidth={1.8}/> : <Table size={14} strokeWidth={1.8}/>}
        </span>
        <input data-nodrag aria-label="Название таблицы" className="dt-title" value={d.title} placeholder={mode === 'accounts' ? 'Аккаунты' : 'Название таблицы'} onChange={(e) => apply({ title: e.target.value }, `data:${cardId}:title`)} onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' || e.key === 'Escape')
                e.currentTarget.blur();
        }} onPointerDown={stop} onDoubleClick={stop}/>
        {hasSecret ? (<Hint label={revealAll ? 'Скрыть секретные значения' : 'Показать секретные значения'} side="top">
            <button data-nodrag className="dt-tool" aria-label="Показать или скрыть секретные значения" aria-pressed={revealAll} onClick={(e) => {
                e.stopPropagation();
                setRevealAll(!revealAll);
            }} onPointerDown={stop} onDoubleClick={stop}>
              {revealAll ? <EyeOff size={13}/> : <Eye size={13}/>}
            </button>
          </Hint>) : null}
        <button data-nodrag className="dt-tool dt-tool-text" onClick={(e) => {
            e.stopPropagation();
            addRow(null);
        }} onPointerDown={stop} onDoubleClick={stop}>
          <Plus size={13}/>
          {addRootLabel}
        </button>
      </div>

      <div data-nodrag className="dt-scroll" onPointerDown={stop} onDoubleClick={stop}>
        <table className="dt-table" style={{ width: tableW, minWidth: '100%' }}>
          <colgroup>
            {columns.map((c, i) => (<col key={c.id} style={{ width: c.w ?? (i === 0 ? TREE_COL_W : DEFAULT_COL_W) }}/>))}
            <col style={{ width: ACTIONS_W }}/>
          </colgroup>
          <thead>
            <tr>
              {columns.map((c, i) => (<th key={c.id} className={'dt-th' + (c.secret ? ' is-secret' : '')}>
                  <div className="dt-th-in">
                    <input className="dt-th-input" aria-label="Название колонки" value={c.name} placeholder="Колонка" onChange={(e) => setColName(c.id, e.target.value)} onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter' || e.key === 'Escape')
                            e.currentTarget.blur();
                    }} onPointerDown={stop} onDoubleClick={stop}/>
                    {c.secret ? <EyeOff size={11} className="dt-th-lock" aria-label="Значения скрыты"/> : null}
                    <button data-dt-menu-btn className="dt-th-menu" aria-label="Настройки колонки" onClick={(e) => {
                        e.stopPropagation();
                        const r = e.currentTarget.getBoundingClientRect();
                        setMenu(menu?.kind === 'col' && menu.id === c.id ? null : { kind: 'col', id: c.id, x: r.left, y: r.bottom + 4 });
                    }} onPointerDown={stop}>
                      <MoreHorizontal size={13}/>
                    </button>
                  </div>
                  <span className="dt-resize" role="separator" aria-label="Изменить ширину колонки" onPointerDown={(e) => startResize(e, c, i)}/>
                </th>))}
              <th className="dt-th dt-th-add">
                <Hint label="Добавить колонку" side="top">
                  <button className="dt-add-col" aria-label="Добавить колонку" onClick={(e) => {
                    e.stopPropagation();
                    addColumn();
                }} onPointerDown={stop}>
                    <Plus size={13}/>
                  </button>
                </Hint>
              </th>
            </tr>
          </thead>
          <tbody>
            {flat.map((f) => {
                const color = GROUP_COLORS[f.group % GROUP_COLORS.length];
                const isRoot = f.depth === 0;
                const inGroup = f.hasChildren || f.depth > 0;
                return (<tr key={f.row.id} className={'dt-row' + (isRoot ? ' is-root' : ' is-child') + (inGroup ? ' in-group' : '')} style={{ '--g': color } as React.CSSProperties}>
                  {columns.map((c, ci) => {
                        const val = f.row.cells[c.id] ?? '';
                        const secret = !!c.secret;
                        const shown = !secret || isRevealed(f.row.id, c.id);
                        if (ci === 0) {
                            return (<td key={c.id} className="dt-td dt-tree" style={{ paddingLeft: TREE_PAD + f.depth * GUIDE }}>
                          {f.depth > 0 ? Array.from({ length: f.depth }).map((_, lvl) => {
                                    const isElbow = lvl === f.depth - 1;
                                    if (isElbow) {
                                        return <span key={lvl} className={'dt-guide elbow' + (f.isLast ? ' last' : '')} style={{ left: TREE_PAD + lvl * GUIDE + 9 }}/>;
                                    }
                                    return f.guides[lvl + 1]
                                        ? <span key={lvl} className="dt-guide line" style={{ left: TREE_PAD + lvl * GUIDE + 9 }}/>
                                        : null;
                                }) : null}
                          <div className="dt-tree-in">
                            {f.hasChildren ? (<button className="dt-chev" aria-label={f.row.collapsed ? 'Развернуть ветку' : 'Свернуть ветку'} onClick={(e) => {
                                    e.stopPropagation();
                                    toggleCollapsed(f.row.id);
                                }} onPointerDown={stop}>
                                {f.row.collapsed ? <ChevronRight size={13}/> : <ChevronDown size={13}/>}
                              </button>) : <span className="dt-chev-spacer"/>}
                            <DataCell value={val} secret={secret} shown={shown} strong={isRoot && f.hasChildren} placeholder={isRoot ? (mode === 'accounts' ? 'Google, почта…' : '') : ''} onChange={(v) => setCell(f.row.id, c.id, v)} onToggle={() => toggleReveal(f.row.id, c.id)}/>
                            {f.hasChildren && f.row.collapsed ? (<span className="dt-count">+{f.childCount}</span>) : null}
                          </div>
                        </td>);
                        }
                        return (<td key={c.id} className="dt-td">
                        <DataCell value={val} secret={secret} shown={shown} onChange={(v) => setCell(f.row.id, c.id, v)} onToggle={() => toggleReveal(f.row.id, c.id)}/>
                      </td>);
                    })}
                  <td className="dt-td dt-actions">
                    <Hint label={childLabel} side="top">
                      <button className="dt-act" aria-label={childLabel} onClick={(e) => {
                        e.stopPropagation();
                        addRow(f.row.id);
                      }} onPointerDown={stop}>
                        <CornerDownRight size={13}/>
                      </button>
                    </Hint>
                    <button data-dt-menu-btn className="dt-act" aria-label="Действия со строкой" onClick={(e) => {
                        e.stopPropagation();
                        const r = e.currentTarget.getBoundingClientRect();
                        setMenu(menu?.kind === 'row' && menu.id === f.row.id ? null : { kind: 'row', id: f.row.id, x: r.right, y: r.bottom + 4 });
                    }} onPointerDown={stop}>
                      <MoreHorizontal size={13}/>
                    </button>
                  </td>
                </tr>);
            })}
            {rows.length === 0 ? (<tr>
                <td className="dt-empty" colSpan={columns.length + 1}>
                  Пока пусто — нажмите «+ {addRootLabel}».
                </td>
              </tr>) : null}
          </tbody>
        </table>
      </div>

      {mode === 'accounts' && rows.length > 0 && !rows.some((r) => r.parentId) ? (<div className="dt-hint">
          Чтобы показать, что сервис привязан к почте или другому аккаунту, нажмите <CornerDownRight size={11} style={{ display: 'inline', verticalAlign: '-1px' }}/> у родительской строки — или «⋯ → Привязать к…».
        </div>) : null}

      {menu ? (<DataMenu menu={menu} onClose={() => setMenu(null)} columns={columns} rows={rows} mode={mode} onRowAction={(a) => {
                setMenu(null);
                if (menu.kind !== 'row')
                    return;
                const id = menu.id;
                if (a.type === 'child')
                    addRow(id);
                else if (a.type === 'sibling') {
                    const row = rows.find((r) => r.id === id);
                    addRow(row?.parentId ?? null);
                }
                else if (a.type === 'parent')
                    apply({ rows: setRowParent(rows, id, a.parentId) });
                else if (a.type === 'up')
                    apply({ rows: moveRowAmongSiblings(rows, id, -1) });
                else if (a.type === 'down')
                    apply({ rows: moveRowAmongSiblings(rows, id, 1) });
                else if (a.type === 'delete')
                    apply({ rows: removeRowKeepChildren(rows, id) });
                else if (a.type === 'deleteTree')
                    apply({ rows: removeRowTree(rows, id) });
            }} onColAction={(a) => {
                setMenu(null);
                if (menu.kind !== 'col')
                    return;
                const id = menu.id;
                if (a === 'secret')
                    apply({ columns: columns.map((c) => (c.id === id ? { ...c, secret: c.secret ? undefined : true } : c)) });
                else if (a === 'left')
                    apply({ columns: moveColumn(columns, id, -1) });
                else if (a === 'right')
                    apply({ columns: moveColumn(columns, id, 1) });
                else if (a === 'delete' && columns.length > 1) {
                    apply({
                        columns: columns.filter((c) => c.id !== id),
                        rows: rows.map((r) => {
                            const cells = { ...r.cells };
                            delete cells[id];
                            return { ...r, cells };
                        }),
                    });
                }
            }}/>) : null}
    </div>);
}

function DataStart({ onPick }: { onPick: (mode: DataMode, title: string) => void }) {
    const [naming, setNaming] = useState(false);
    const [name, setName] = useState('');
    const create = () => onPick('custom', name.trim() || 'Таблица');
    return (<div className="dt-card dt-start" data-nodrag onPointerDown={stop} onDoubleClick={stop}>
      <div className="dt-start-label">Данные</div>
      <div className="dt-start-row">
        <button className="dt-start-btn" onClick={(e) => {
            e.stopPropagation();
            onPick('accounts', 'Аккаунты');
        }}>
          <KeyRound size={18} strokeWidth={1.6}/>
          <span className="dt-start-name">Аккаунты</span>
          <span className="dt-start-desc">Логины, пароли, API и привязка сервисов к почтам</span>
        </button>
        {naming ? (<div className="dt-start-btn is-naming">
            <Table size={18} strokeWidth={1.6}/>
            <input autoFocus className="dt-start-input" placeholder="Название таблицы" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter')
                    create();
                else if (e.key === 'Escape')
                    setNaming(false);
            }}/>
            <span className="dt-start-actions">
              <button className="dt-start-ok" onClick={(e) => {
                e.stopPropagation();
                create();
            }}>
                Создать
              </button>
              <button className="dt-start-cancel" aria-label="Отмена" onClick={(e) => {
                e.stopPropagation();
                setNaming(false);
            }}>
                <X size={12}/>
              </button>
            </span>
          </div>) : (<button className="dt-start-btn" onClick={(e) => {
                e.stopPropagation();
                setNaming(true);
            }}>
            <Table size={18} strokeWidth={1.6}/>
            <span className="dt-start-name">Своя таблица</span>
            <span className="dt-start-desc">Свободная таблица со своим названием и колонками</span>
          </button>)}
      </div>
    </div>);
}

function DataCell({ value, secret, shown, strong, placeholder, onChange, onToggle, }: {
    value: string;
    secret: boolean;
    shown: boolean;
    strong?: boolean;
    placeholder?: string;
    onChange: (v: string) => void;
    onToggle: () => void;
}) {
    const areaRef = useRef<HTMLTextAreaElement>(null);
    useLayoutEffect(() => {
        const el = areaRef.current;
        if (!el)
            return;
        el.style.height = 'auto';
        el.style.height = el.scrollHeight + 'px';
    }, [value, secret, shown]);
    const keys = (e: React.KeyboardEvent<HTMLElement>) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
            e.preventDefault();
            (e.currentTarget as HTMLElement).blur();
        }
    };
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(value);
            toast({ title: 'Скопировано' });
        }
        catch {
            toast({ title: 'Не удалось скопировать', description: 'Браузер не дал доступ к буферу обмена.' });
        }
    };
    return (<div className={'dt-cell' + (secret ? ' is-secret' : '') + (strong ? ' is-strong' : '')}>
      {secret && !shown ? (<input type="password" autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" className="dt-input" value={value} placeholder="••••" onChange={(e) => onChange(e.target.value)} onKeyDown={keys} onPointerDown={stop} onDoubleClick={stop}/>) : (<textarea ref={areaRef} rows={1} spellCheck={false} autoComplete="off" className="dt-input" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))} onKeyDown={keys} onPointerDown={stop} onDoubleClick={stop}/>)}
      <span className="dt-cell-tools">
        {secret ? (<button className="dt-mini" aria-label={shown ? 'Скрыть значение' : 'Показать значение'} onClick={(e) => {
                e.stopPropagation();
                onToggle();
            }} onPointerDown={stop}>
            {shown ? <EyeOff size={12}/> : <Eye size={12}/>}
          </button>) : null}
        {value ? (<button className="dt-mini" aria-label="Скопировать" onClick={(e) => {
                e.stopPropagation();
                void copy();
            }} onPointerDown={stop}>
            <Copy size={12}/>
          </button>) : null}
      </span>
    </div>);
}

type RowAction = { type: 'child' } | { type: 'sibling' } | { type: 'parent'; parentId: string | null } | { type: 'up' } | { type: 'down' } | { type: 'delete' } | { type: 'deleteTree' };

function DataMenu({ menu, onClose, columns, rows, mode, onRowAction, onColAction, }: {
    menu: NonNullable<MenuState>;
    onClose: () => void;
    columns: DataColumn[];
    rows: DataRow[];
    mode: DataMode;
    onRowAction: (a: RowAction) => void;
    onColAction: (a: 'secret' | 'left' | 'right' | 'delete') => void;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const [picking, setPicking] = useState(false);
    useEffect(() => {
        const onDown = (e: PointerEvent) => {
            const t = e.target;
            if (t instanceof Node && ref.current?.contains(t))
                return;
            if (t instanceof Element && t.closest('[data-dt-menu-btn]'))
                return;
            onClose();
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape')
                onClose();
        };
        window.addEventListener('pointerdown', onDown, true);
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('pointerdown', onDown, true);
            window.removeEventListener('keydown', onKey);
        };
    }, [onClose]);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el)
            return;
        const r = el.getBoundingClientRect();
        const pad = 8;
        const base = menu.kind === 'row' ? menu.x - r.width : menu.x;
        el.style.left = `${Math.max(pad, Math.min(base, window.innerWidth - r.width - pad))}px`;
        el.style.top = `${Math.max(pad, Math.min(menu.y, window.innerHeight - r.height - pad))}px`;
        el.style.visibility = 'visible';
    }, [menu, picking]);
    const item = (label: string, onClick: () => void, opts?: { danger?: boolean; disabled?: boolean }) => (<button key={label} className="dt-menu-item" disabled={opts?.disabled} style={opts?.danger ? { color: 'var(--danger, #D25454)' } : undefined} onClick={(e) => {
            e.stopPropagation();
            onClick();
        }}>
      {label}
    </button>);
    let body: React.ReactNode = null;
    if (menu.kind === 'col') {
        const col = columns.find((c) => c.id === menu.id);
        const idx = columns.findIndex((c) => c.id === menu.id);
        body = (<>
        {item(col?.secret ? 'Показывать значения' : 'Скрывать значения (пароли, ключи)', () => onColAction('secret'))}
        {item('Сдвинуть влево', () => onColAction('left'), { disabled: idx <= 0 })}
        {item('Сдвинуть вправо', () => onColAction('right'), { disabled: idx < 0 || idx >= columns.length - 1 })}
        {item('Удалить колонку', () => onColAction('delete'), { danger: true, disabled: columns.length <= 1 })}
      </>);
    }
    else {
        const row = rows.find((r) => r.id === menu.id);
        const banned = row ? descendantsOf(rows, row.id) : new Set<string>();
        const hasKids = rows.some((r) => r.parentId === menu.id);
        const candidates = rows.filter((r) => r.id !== menu.id && !banned.has(r.id));
        if (picking) {
            body = (<>
          <div className="dt-menu-label">Привязать к…</div>
          <div className="dt-menu-list">
            {row?.parentId ? item('— Без родителя (главный)', () => onRowAction({ type: 'parent', parentId: null })) : null}
            {candidates.map((r) => (<button key={r.id} className={'dt-menu-item' + (row?.parentId === r.id ? ' is-active' : '')} onClick={(e) => {
                        e.stopPropagation();
                        onRowAction({ type: 'parent', parentId: r.id });
                    }}>
                {rowLabel(r, columns[0])}
              </button>))}
            {candidates.length === 0 ? <div className="dt-menu-empty">Нет других строк</div> : null}
          </div>
        </>);
        }
        else {
            body = (<>
          {item(mode === 'accounts' ? 'Привязать сервис под этим' : 'Добавить вложенную строку', () => onRowAction({ type: 'child' }))}
          {item('Добавить строку рядом', () => onRowAction({ type: 'sibling' }))}
          {item('Привязать к…', () => setPicking(true), { disabled: candidates.length === 0 && !row?.parentId })}
          {item('Выше', () => onRowAction({ type: 'up' }))}
          {item('Ниже', () => onRowAction({ type: 'down' }))}
          {item(hasKids ? 'Удалить строку (привязанные поднимутся)' : 'Удалить строку', () => onRowAction({ type: 'delete' }), { danger: true })}
          {hasKids ? item('Удалить вместе с привязанными', () => onRowAction({ type: 'deleteTree' }), { danger: true }) : null}
        </>);
        }
    }
    return createPortal(<div ref={ref} className="dt-menu" style={{ left: menu.x, top: menu.y, visibility: 'hidden' }} onContextMenu={(e) => e.preventDefault()} onPointerDown={stop}>
      {body}
    </div>, document.body);
}
