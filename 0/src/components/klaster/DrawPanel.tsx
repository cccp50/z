'use client';
import { useSyncExternalStore } from 'react';
import { useAppStore } from '@/lib/klaster/store';
import { DRAW_SIZES, DRAW_STYLES, DRAW_COLORS, DRAW_STYLE_META, } from '@/lib/klaster/types';
import type { DrawStyle, DrawToolMode } from '@/lib/klaster/types';
import { StrokeShape } from '@/lib/klaster/stroke';
import { drawingDraft, confirmDiscardDrawing, undoDrawingDraft, redoDrawingDraft } from './Canvas';
import { subscribeDrawRibbon, getDrawRibbonVersion } from '@/lib/klaster/drawBus';
const SIZE_LABELS = ['Тонкий', 'Обычный', 'Толстый', 'Очень толстый'];
const MODE_META: { id: DrawToolMode; aria: string; icon: React.ReactNode }[] = [
    { id: 'draw', aria: 'Рисовать', icon: (<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="2"/></svg>) },
    { id: 'select', aria: 'Выбрать и переместить штрих', icon: (<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3l7 19 2-8 8-2L3 3z"/></svg>) },
    { id: 'erase', aria: 'Стереть штрих', icon: (<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 20H7l-4-4a2 2 0 010-3l9-9a2 2 0 013 0l6 6a2 2 0 010 3l-6 7z"/><path d="M16 16L9 9"/></svg>) },
];
export function DrawRibbon({ boardId }: {
    boardId: string;
}) {
    const drawMode = useAppStore((s) => s.drawMode);
    const tool = useAppStore((s) => s.drawTool);
    const selection = useAppStore((s) => s.selection);
    const board = useAppStore((s) => s.boards[boardId]);
    useSyncExternalStore(subscribeDrawRibbon, getDrawRibbonVersion);
    const strokeId = !drawMode && selection.length === 1
        ? (board?.cards.find((c) => c.id === selection[0] && c.type === 'draw')?.id ?? null)
        : null;
    const stroke = strokeId && board ? board.cards.find((c) => c.id === strokeId) : null;
    const strokeData = stroke && stroke.data.kind === 'draw' ? stroke.data : null;
    if (!drawMode && !strokeData)
        return null;
    const width = drawMode ? tool.width : strokeData!.width;
    const style = drawMode ? tool.style : strokeData!.style ?? 'pen';
    const color = drawMode ? tool.color : strokeData!.color ?? null;
    const apply = (patch: {
        width?: number;
        style?: DrawStyle;
        color?: string | null;
    }) => {
        const st = useAppStore.getState();
        if (drawMode) {
            st.setDrawTool(patch);
        }
        else if (strokeId) {
            st.pushHistory();
            st.updateCardData(strokeId, {
                kind: 'draw',
                width: patch.width ?? width,
                style: patch.style ?? style,
                color: patch.color !== undefined ? patch.color : color,
                points: strokeData!.points,
                strokes: strokeData!.strokes?.map((stroke) => ({
                    ...stroke,
                    width: patch.width ?? stroke.width,
                    style: patch.style ?? stroke.style,
                    color: patch.color !== undefined ? patch.color : stroke.color,
                })),
            });
        }
    };
    return (<div className="flex items-center whitespace-nowrap leading-none" style={{ gap: 5, fontFamily: 'var(--font-plex), system-ui, sans-serif', fontSize: '12.5px' }} onPointerDown={(e) => e.stopPropagation()}>
      {drawMode ? (<>
          <Option aria="Отменить штрих" disabled={!drawingDraft.canUndo} onClick={() => undoDrawingDraft()}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5m0 0 6 6M5 12l6-6"/>
            </svg>
          </Option>
          <Option aria="Вернуть штрих" disabled={!drawingDraft.canRedo} onClick={() => redoDrawingDraft()}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12h14m0 0-6-6m6 6-6 6"/>
            </svg>
          </Option>
          <Sep />
          {MODE_META.map((m) => (<Option key={m.id} active={tool.mode === m.id} aria={m.aria} onClick={() => useAppStore.getState().setDrawTool({ mode: m.id })}>
              {m.icon}
            </Option>))}
          <Sep />
        </>) : null}

      {drawMode && tool.mode === 'draw' ? (<>
      {DRAW_SIZES.map((s, i) => (<Option key={s} active={width === s} aria={`Толщина ${SIZE_LABELS[i] ?? s}`} onClick={() => apply({ width: s })}>
          <span className="rounded-full" style={{ width: 3 + i * 2.2, height: 3 + i * 2.2, background: 'var(--text-main)', display: 'block' }}/>
        </Option>))}

      <Sep />

      {DRAW_STYLES.map((st) => (<Option key={st} active={style === st} aria={DRAW_STYLE_META[st].label} onClick={() => apply({ style: st })}>
          <svg width="20" height="9" viewBox="0 0 26 12">
            {strokeSample(st)}
          </svg>
        </Option>))}

      <Sep />

      {DRAW_COLORS.map((c) => (<Option key={c.id} active={color === c.hex} aria={c.label} onClick={() => apply({ color: c.hex })}>
          <span className="rounded-full" style={{
                width: 12,
                height: 12,
                background: c.hex ?? 'var(--text-main)',
                border: '1px solid var(--panel-border)',
                display: 'block',
            }}/>
        </Option>))}
      <Sep />
      </>) : (drawMode && (tool.mode === 'select' || tool.mode === 'erase') ? <span style={{ color: 'var(--text-faint)' }}>{tool.mode === 'select' ? 'Перетаскивайте штрихи' : 'Нажмите на штрих, чтобы стереть'}</span> : null)}

      {drawMode ? (<>
          {word('СОХРАНИТЬ;', 'Сохранить рисунок', () => {
                const st = useAppStore.getState();
                st.setDrawMode(false);
                st.clearSelection();
            })}
          {word('ВЫЙТИ.', 'Выйти из рисования', async () => {
                if (drawingDraft.count > 0) {
                    const discard = await confirmDiscardDrawing();
                    if (!discard)
                        return;
                }
                useAppStore.getState().cancelDrawMode();
            })}
        </>) : null}
    </div>);
}
function word(label: string, aria: string, onClick: () => void) {
    return (<button type="button" aria-label={aria} className="word-btn select-none px-0.5 text-[12.5px] font-medium leading-none tracking-[0.06em]" style={{ color: 'var(--text-secondary)', cursor: 'pointer', background: 'transparent' }} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {label}
    </button>);
}
function Option({ active = false, aria, disabled = false, onClick, children, }: {
    active?: boolean;
    aria: string;
    disabled?: boolean;
    onClick: () => void;
    children: React.ReactNode;
}) {
    return (<button type="button" aria-label={aria} aria-pressed={active} disabled={disabled} className="flex select-none items-end justify-center" style={{
            background: 'transparent',
            color: disabled ? 'var(--text-faint)' : 'var(--text-secondary)',
            cursor: disabled ? 'default' : 'pointer',
            borderBottom: active ? '2px solid var(--text-main)' : '2px solid transparent',
            padding: '0 1px',
        }} onClick={onClick}>
      {children}
    </button>);
}
function Sep() {
    return <span className="select-none" style={{ color: 'var(--text-faint)' }}>|</span>;
}
function strokeSample(style: DrawStyle) {
    const points = [2, 10, 5, 2, 8, 10, 11, 2, 14, 10, 17, 2, 20, 10, 24, 2];
    const pressures = [0.25, 0.45, 0.8, 0.5, 0.95, 0.3, 0.75, 0.35];
    return (<StrokeShape points={points} width={style === 'marker' ? 4 : 3.5} style={style} color="var(--text-secondary)" pressures={pressures}/>);
}
