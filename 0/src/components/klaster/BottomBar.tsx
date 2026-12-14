'use client';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Redo2, Undo2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAppStore } from '@/lib/klaster/store';
import type { CardStatus, CardType } from '@/lib/klaster/types';
import { zoomTo } from './Canvas';
import { stepKegl } from './CardView';
import { getActiveTextEditor, getTextFormatVersion, subscribeTextFormat } from '@/lib/klaster/textFormat';
import type { ChainedCommands } from '@tiptap/react';
import type { CSSProperties } from 'react';
import { SettingsDialog } from './SettingsMenu';
import { BailOutDialog } from './Dialogs';
import { OrbitMenu, type OrbitItem } from './OrbitMenu';
import { DrawRibbon } from './DrawPanel';
import { Hint } from './Hint';
const TOOLS: {
    type: CardType;
    label: string;
    aria: string;
}[] = [
    { type: 'note', label: 'СТИКЕР,', aria: 'Стикер' },
    { type: 'document', label: 'ДОКУМЕНТ,', aria: 'Документ' },
    { type: 'todo', label: 'СПИСОК,', aria: 'Список' },
    { type: 'image', label: 'ИЗОБРАЖЕНИЕ,', aria: 'Изображение' },
    { type: 'catalog', label: 'ССЫЛКИ,', aria: 'Каталог ссылок' },
    { type: 'data', label: 'ДАННЫЕ,', aria: 'Данные' },
    { type: 'object', label: 'ОБЪЕКТ,', aria: 'Объект' },
    { type: 'subject', label: 'СУБЪЕКТ,', aria: 'Субъект' },
    { type: 'organization', label: 'ОРГАНИЗАЦИЯ;', aria: 'Организация' },
    { type: 'board', label: 'ЛИСТ.', aria: 'Вложенный лист' },
];
function TachtsiWord({ label, ariaLabel, dragging, onPointerDown, onClick, }: {
    label: string;
    ariaLabel?: string;
    dragging?: boolean;
    onPointerDown?: (e: React.PointerEvent) => void;
    onClick?: () => void;
}) {
    const [pos, setPos] = useState<{
        x: number;
        y: number;
    } | null>(null);
    return (<span className="relative inline-flex items-center" style={{ cursor: 'default' }} onPointerEnter={(e) => setPos({ x: e.clientX, y: e.clientY })} onPointerMove={(e) => setPos({ x: e.clientX, y: e.clientY })} onPointerLeave={() => setPos(null)}>
      <button type="button" aria-label={ariaLabel ?? label} data-nodrag className="word-btn select-none px-0.5 text-[12.5px] font-medium leading-none tracking-[0.06em]" style={{
            color: 'var(--text-secondary)',
            cursor: 'default',
            background: 'transparent',
        }} onPointerDown={onPointerDown} onClick={onClick}>
        {label}
      </button>
      {pos && !dragging
            ? createPortal(<span className="select-none" style={{
                    position: 'fixed',
                    left: pos.x + 8,
                    top: pos.y - 20,
                    zIndex: 90,
                    pointerEvents: 'none',
                    fontSize: 10,
                    lineHeight: 1,
                    padding: '1px 2px 2px',
                    color: 'var(--text-muted)',
                    borderBottom: '1px dashed var(--text-muted)',
                    whiteSpace: 'nowrap',
                }}>
              ТЯНИ
            </span>, document.body)
            : null}
    </span>);
}
function WordButton({ label, onClick, disabled, ariaLabel, }: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    ariaLabel: string;
}) {
    return (<button type="button" aria-label={ariaLabel} disabled={disabled} className="word-btn select-none px-0.5 text-[12.5px] font-medium leading-none tracking-[0.06em]" style={{
            color: disabled ? 'var(--text-faint)' : 'var(--text-secondary)',
            cursor: disabled ? 'default' : 'pointer',
            background: 'transparent',
        }} onClick={onClick}>
      {label}
    </button>);
}
function AddressMenu() {
    const breadcrumb = useAppStore((s) => s.breadcrumb);
    const boards = useAppStore((s) => s.boards);
    const savingDisk = useAppStore((s) => s.savingDisk);
    const [pulse, setPulse] = useState(false);
    const [open, setOpen] = useState(false);
    const [anchor, setAnchor] = useState({ x: 0, y: 0 });
    const st = useAppStore.getState();
    useEffect(() => {
        if (savingDisk) {
            // Пульс «Сохраняется…» — реакция на внешнее событие из store.
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setPulse(true);
            return;
        }
        const t = window.setTimeout(() => setPulse(false), 1500);
        return () => window.clearTimeout(t);
    }, [savingDisk]);
    const openOrbit = () => {
        setAnchor({ x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 2) });
        setOpen(true);
    };
    const items: OrbitItem[] = [
        { label: 'Главная страница', action: () => st.setView('home') },
        ...breadcrumb.map((bid, i) => {
            const isCurrent = i === breadcrumb.length - 1;
            const title = boards[bid]?.title || 'Без названия';
            return {
                label: title,
                title,
                active: isCurrent,
                action: () => {
                    if (!isCurrent)
                        st.navigateTo(i);
                },
            };
        }),
    ];
    return (<>
      <button className="word-btn select-none px-0.5 text-[12.5px] font-medium leading-none tracking-[0.06em]" style={{ color: 'var(--text-secondary)', cursor: 'pointer', background: 'transparent' }} aria-label="Адрес листа" aria-expanded={open} onClick={openOrbit}>
        <span className={'save-dots' + (pulse ? ' run' : '')} aria-hidden>
          <i />
          <i />
          <i />
        </span>
      </button>
      {open ? createPortal(<OrbitMenu x={anchor.x} y={anchor.y} chain ariaLabel="Адрес листа" onClose={() => setOpen(false)} items={items}/>, document.body) : null}
    </>);
}
function StatusFilterMenu() {
    const statusFilter = useAppStore((s) => s.statusFilter);
    const tagFilter = useAppStore((s) => s.tagFilter);
    const setStatusFilter = useAppStore((s) => s.setStatusFilter);
    const setTagFilter = useAppStore((s) => s.setTagFilter);
    const [tagDraft, setTagDraft] = useState(tagFilter ?? '');
    const [open, setOpen] = useState(false);
    const active = statusFilter !== null || tagFilter !== null;
    const statuses: {
        id: CardStatus;
        label: string;
    }[] = [
        { id: 'urgent', label: 'Срочно' },
        { id: 'actual', label: 'Актуально' },
        { id: 'done', label: 'Выполнено' },
    ];
    return (<Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button aria-label="Фильтр" className="word-btn select-none px-0.5 text-[12.5px] font-medium leading-none tracking-[0.06em]" style={{
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            background: 'transparent',
        }}>
          ФИЛЬТР,
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[240px] p-3">
        <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
          Состояние
        </div>
        <div className="flex flex-col gap-0.5">
          {statuses.map((st) => (<button key={st.id} className={'flex items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] transition-colors ' +
                (statusFilter === st.id
                    ? 'bg-[var(--accent-soft)] text-[var(--text-main)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--hover-bg)]')} onClick={() => setStatusFilter(statusFilter === st.id ? null : st.id)}>
              {st.id === 'urgent' ? <span className="state-badge status-urgent">!</span> : null}
              {st.id === 'actual' ? (<span className="state-badge status-actual"><span className="diode diode-glow"/></span>) : null}
              {st.id === 'done' ? (<span className="state-badge status-done"><span className="diode"/></span>) : null}
              {st.label}
            </button>))}
        </div>
        <div className="mt-2 mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
          Тег (можно вложенный #цитаты/Сталин)
        </div>
        <div className="flex items-center gap-1.5">
          <input className="min-w-0 flex-1 rounded-md border border-[var(--panel-border)] bg-[var(--panel-bg)] px-2 py-1.5 text-[12.5px] text-[var(--text-main)] outline-none focus:border-[var(--accent)]" placeholder="#цитаты…" value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
                const t = tagDraft.trim().replace(/^#/, '');
                setTagFilter(t || null);
                setOpen(false);
            }
        }}/>
          {tagFilter ? (<button className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--hover-bg)]" aria-label="Сбросить тег" onClick={() => {
                setTagFilter(null);
                setTagDraft('');
            }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 6 6 18M6 6l12 12"/>
              </svg>
            </button>) : null}
        </div>
        {tagFilter ? (<div className="mt-1.5 text-[11.5px] text-[var(--text-muted)]">
            Фильтр: <span style={{ color: 'var(--accent)' }}>#{tagFilter}</span> — включая вложенные
          </div>) : null}
        {active ? (<button className="mt-2 w-full rounded-md border border-[var(--panel-border)] px-2 py-1 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--hover-bg)]" onClick={() => {
                setStatusFilter(null);
                setTagFilter(null);
                setTagDraft('');
            }}>
            Сбросить фильтр
          </button>) : null}
      </PopoverContent>
    </Popover>);
}
const FMT_WORD = 'word-btn select-none px-0.5 text-[12.5px] font-medium leading-none tracking-[0.06em]';
function fmtWord(label: string, active: boolean, tail: string, aria: string, onClick: () => void, glyph?: CSSProperties) {
    return (<span className="inline-block whitespace-nowrap align-baseline">
      <button type="button" aria-label={aria} aria-pressed={active} className={FMT_WORD} style={{
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            background: 'transparent',
            ...glyph,
        }} onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => e.preventDefault()} onClick={onClick}>
        {label}
      </button>
      <span style={{ color: 'var(--text-muted)' }}>{tail}</span>
    </span>);
}
function fmtSep() {
    return <span className="px-1.5 select-none" style={{ color: 'var(--text-faint)' }}>|</span>;
}
function FormatRibbon({ ribbonRef }: {
    ribbonRef: React.RefObject<HTMLDivElement | null>;
}) {
    useSyncExternalStore(subscribeTextFormat, getTextFormatVersion);
    const ed = getActiveTextEditor();
    const run = (fn: (c: ChainedCommands) => ChainedCommands) => {
        if (!ed || ed.isDestroyed)
            return;
        fn(ed.chain().focus()).run();
    };
    const kegl = (dir: -1 | 0 | 1) => {
        if (!ed || ed.isDestroyed)
            return;
        stepKegl(ed.view, dir);
    };
    const align = (side: 'left' | 'center' | 'right') => ed?.isActive({ textAlign: side }) ?? false;
    const heading = ed?.isActive('heading', { level: 1 }) ?? false;
    return (<div ref={ribbonRef} className="inline-flex items-center whitespace-nowrap leading-none" style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-plex), system-ui, sans-serif', fontSize: '12.5px', gap: 3 }}>
      {fmtWord('−', false, '', 'Кегль меньше', () => kegl(-1))}
      {' '}
      {fmtWord('КЕГЛЬ', false, '', 'Обычный кегль', () => kegl(0))}
      {' '}
      {fmtWord('+', false, '', 'Кегль больше', () => kegl(1))}
      {fmtSep()}
      {fmtWord('ЖИРНЫЙ', ed?.isActive('bold') ?? false, ',', 'Жирный', () => run((c) => c.toggleBold()), { fontWeight: 700 })}
      {' '}
      {fmtWord('КУРСИВНЫЙ', ed?.isActive('italic') ?? false, ',', 'Курсив', () => run((c) => c.toggleItalic()), { fontStyle: 'italic' })}
      {' '}
      {fmtWord('ПОДЧЁРКНУТЫЙ', ed?.isActive('underline') ?? false, ',', 'Подчёркивание', () => run((c) => c.toggleUnderline()), { textDecorationLine: 'underline' })}
      {' '}
      {fmtWord('ЗАЧЁРКНУТЫЙ', ed?.isActive('strike') ?? false, '.', 'Зачёркнутый', () => run((c) => c.toggleStrike()), { textDecorationLine: 'line-through' })}
      {fmtSep()}
      {fmtWord('СЛЕВА', align('left'), '', 'По левому краю', () => run((c) => c.setTextAlign('left')))}
      <span className="select-none px-1" style={{ color: 'var(--text-muted)' }}>—</span>
      {fmtWord('ЦЕНТР', align('center'), '', 'По центру', () => run((c) => c.setTextAlign('center')))}
      <span className="select-none px-1" style={{ color: 'var(--text-muted)' }}>—</span>
      {fmtWord('СПРАВА', align('right'), '', 'По правому краю', () => run((c) => c.setTextAlign('right')))}
      {fmtSep()}
      {fmtWord('ОЧИСТИТЬ', false, ',', 'Очистить форматирование', () => run((c) => c.unsetAllMarks().unsetLink().setParagraph()))}
      {' '}
      {fmtWord('ПОДЗАГОЛОВОК', heading, '', 'Подзаголовок', () => run((c) => c.toggleHeading({ level: 1 })))}
      {fmtSep()}
      {fmtWord('СПИСОК', ed?.isActive('bulletList') ?? false, '', 'Список', () => run((c) => c.toggleBulletList()))}
    </div>);
}
export function BottomBar({ boardId }: {
    boardId: string;
}) {
    const pastLen = useAppStore((s) => s.past.length);
    useSyncExternalStore(subscribeTextFormat, getTextFormatVersion);
    const textEditor = getActiveTextEditor();
    const [fmtShown, setFmtShown] = useState(false);
    const [fmtClass, setFmtClass] = useState('');
    const fmtTimers = useRef<number[]>([]);
    useEffect(() => {
        const want = !!textEditor;
        if (want === fmtShown)
            return;
        for (const t of fmtTimers.current)
            window.clearTimeout(t);
        // Плавная смена панели форматирования при появлении/скрытии редактора.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setFmtClass('fmt-swap-out');
        fmtTimers.current = [
            window.setTimeout(() => {
                setFmtShown(want);
                setFmtClass('fmt-swap-in');
            }, 180),
            window.setTimeout(() => {
                setFmtClass('');
                fmtTimers.current = [];
            }, 640),
        ];
        return () => {
            for (const t of fmtTimers.current)
                window.clearTimeout(t);
        };
    }, [textEditor, fmtShown]);
    const futureLen = useAppStore((s) => s.future.length);
    const dragNewType = useAppStore((s) => s.dragNewType);
    const drawMode = useAppStore((s) => s.drawMode);
    const hideHelp = useAppStore((s) => s.hideHelp);
    const selection = useAppStore((s) => s.selection);
    const drawBoard = useAppStore((s) => s.boards[boardId]);
    const strokeSelected = !drawMode && selection.length === 1
        ? !!drawBoard?.cards.find((c) => c.id === selection[0] && c.type === 'draw')
        : false;
    const drawShown = (drawMode || strokeSelected) && !textEditor;
    const zoom = useAppStore((s) => s.viewports[boardId]?.zoom ?? 1);
    const percent = Math.round(zoom * 100);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [bailOut, setBailOut] = useState(false);
    const fitZoomRef = useRef(1);
    const st = useAppStore.getState();
    const panelRef = useRef<HTMLDivElement | null>(null);
    const contentRef = useRef<HTMLDivElement | null>(null);
    const fmtRef = useRef<HTMLDivElement | null>(null);
    const drawRef = useRef<HTMLDivElement | null>(null);
    const [fitZoom, setFitZoom] = useState(1);
    useLayoutEffect(() => {
        const recompute = () => {
            const zoom = fitZoomRef.current || 1;
            const el = (drawShown ? drawRef : fmtShown ? fmtRef : contentRef).current;
            if (!el)
                return;
            const scaled = el.getBoundingClientRect().width;
            const base = scaled / zoom;
            if (base <= 0)
                return;
            const next = Math.min(1, Math.max(0.55, (window.innerWidth - 8) / base));
            try {
                localStorage.setItem('klaster-menu-zoom', String(next));
            }
            catch {
            }
            if (Math.abs(next - fitZoomRef.current) > 0.005) {
                fitZoomRef.current = next;
                setFitZoom(next);
            }
        };
        recompute();
        if (typeof document !== 'undefined' && (document as unknown as {
            fonts?: {
                ready: Promise<unknown>;
            };
        }).fonts?.ready) {
            void (document as unknown as {
                fonts: {
                    ready: Promise<unknown>;
                };
            }).fonts.ready.then(recompute);
        }
        const ro = new ResizeObserver(recompute);
        if (drawRef.current)
            ro.observe(drawRef.current);
        if (fmtRef.current)
            ro.observe(fmtRef.current);
        if (contentRef.current)
            ro.observe(contentRef.current);
        window.addEventListener('resize', recompute);
        return () => {
            ro.disconnect();
            window.removeEventListener('resize', recompute);
        };
    }, [fmtShown, drawShown]);
    return (<div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center">
      <div ref={panelRef} className="bottombar-panel pointer-events-auto flex w-full items-center overflow-hidden" style={{
            fontFamily: 'var(--font-plex), system-ui, sans-serif',
            // Как лента главной: тонкая, высота масштабируется вместе с меню.
            height: Math.round(25.5 * Math.max(fitZoom, 0.4)),
        }}>
        <div className="flex w-full" style={{ zoom: fitZoom, padding: '0 8px' }}>
        <div className={(fmtClass ? fmtClass + ' ' : '') + 'flex w-full'}>
        {drawShown ? (<div ref={drawRef} className="flex w-full justify-center">
            <DrawRibbon boardId={boardId}/>
          </div>) : textEditor ? (<FormatRibbon ribbonRef={fmtRef}/>) : (<div ref={contentRef} className="inline-flex items-center gap-[6px] whitespace-nowrap">
            <AddressMenu />

            {TOOLS.map((t) => (<TachtsiWord key={t.type} label={t.label} ariaLabel={t.aria} dragging={dragNewType === t.type} onPointerDown={(e) => {
                    e.preventDefault();
                    useAppStore.getState().setDragNewType(t.type);
                }}/>))}

            <span className="inline-flex items-center" style={{ color: drawMode ? 'var(--accent-strong)' : undefined }}>
              <WordButton label="РИСОВАНИЕ." ariaLabel="Рисование" onClick={() => {
                const store = useAppStore.getState();
                store.setDragNewType(null);
                if (!store.drawMode && store.selection.length === 1) {
                    const card = store.boards[boardId]?.cards.find((c) => c.id === store.selection[0] && c.type === 'draw');
                    if (card) {
                        store.enterEditDraw(card.id);
                        return;
                    }
                }
                store.setDrawMode(!store.drawMode);
            }}/>
            </span>

            <Hint label="Вернуть (отменить) — Ctrl+Z" side="top">
              <button type="button" aria-label="Вернуть (отменить)" disabled={!pastLen} className="word-btn select-none" style={{
                    color: !pastLen ? 'var(--text-faint)' : 'var(--text-secondary)',
                    cursor: !pastLen ? 'default' : 'pointer',
                    background: 'transparent',
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '1px 2px',
                }} onClick={() => st.undo()}>
                <Undo2 size={14} strokeWidth={1.8}/>
              </button>
            </Hint>
            <span className="select-none" style={{ color: 'var(--text-faint)' }}>·</span>
            <Hint label="Повторить — Ctrl+Shift+Z" side="top">
              <button type="button" aria-label="Повторить" disabled={!futureLen} className="word-btn select-none" style={{
                    color: !futureLen ? 'var(--text-faint)' : 'var(--text-secondary)',
                    cursor: !futureLen ? 'default' : 'pointer',
                    background: 'transparent',
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '1px 2px',
                }} onClick={() => st.redo()}>
                <Redo2 size={14} strokeWidth={1.8}/>
              </button>
            </Hint>

            <WordButton label="ВИД;" ariaLabel="Оформление" onClick={() => setSettingsOpen(true)}/>

            <StatusFilterMenu />
            <WordButton label="ПОИСК;" ariaLabel="Поиск" onClick={() => st.setSearchOpen(true)}/>

            <WordButton label={percent + '%'} ariaLabel="Сбросить масштаб" onClick={() => zoomTo(boardId, 1)}/>

            {!hideHelp ? (<WordButton label="ПОДМОГНУТЬ." ariaLabel="Связаться с автором" onClick={() => setBailOut(true)}/>) : null}

        </div>)}
        </div>
        </div>
        <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)}/>
        <BailOutDialog open={bailOut} onClose={() => setBailOut(false)}/>
      </div>
    </div>);
}
