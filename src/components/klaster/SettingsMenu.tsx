'use client';
import { Fragment, useEffect } from 'react';
import { Palette, Settings2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { selectContextTheme, useAppStore } from '@/lib/klaster/store';
import { NOTE_LABELS, NOTE_ORDER, THEME_META } from '@/lib/klaster/theme';
import { Hint } from './Hint';
import { useNotePalette } from '@/lib/klaster/useNotePalette';
import type { FontId, ThemeId } from '@/lib/klaster/store';
const FONTS: {
    id: FontId;
    name: string;
    stack: string;
    size: number;
}[] = [
    { id: 'inter', name: 'Интер', stack: "var(--font-inter), 'Inter', system-ui, sans-serif", size: 17.5 },
    { id: 'golos', name: 'голосовой', stack: "var(--font-golos), 'Segoe UI', system-ui, sans-serif", size: 17.5 },
    { id: 'jbmono', name: 'резкомозглый', stack: "var(--font-jbmono), ui-monospace, monospace", size: 16.5 },
    { id: 'plex', name: 'симбиотический', stack: "var(--font-plex), system-ui, sans-serif", size: 17.5 },
    { id: 'piazzolla', name: 'пьяццоллы', stack: "var(--font-piazzolla), Georgia, serif", size: 17.5 },
    { id: 'spectral', name: 'спектральный', stack: "var(--font-spectral), Georgia, serif", size: 17.5 },
    { id: 'literata', name: 'литературный', stack: "var(--font-literata), Georgia, serif", size: 17.5 },
    { id: 'pattaya', name: 'патайский', stack: "var(--font-pattaya), cursive", size: 17 },
    { id: 'vibes', name: 'вайбовый', stack: "var(--font-vibes), cursive", size: 19.5 },
    { id: 'caveat', name: 'бдительный', stack: "var(--font-caveat), cursive", size: 19.5 },
    { id: 'shantell', name: 'рукописный', stack: "var(--font-shantell), system-ui, sans-serif", size: 17 },
];
const SIZES: {
    v: number;
    name: string;
}[] = [
    { v: 0.85, name: 'Мелкий' },
    { v: 1, name: 'обычный' },
    { v: 1.15, name: 'крупный' },
    { v: 1.3, name: 'крупнее' },
    { v: 1.5, name: 'очень крупный' },
    { v: 1.75, name: 'огромный' },
    { v: 2, name: 'максимальный' },
];
const FAMILIES: {
    name: string;
    day: ThemeId;
    night: ThemeId;
}[] = [
    { name: 'Тетрадная', day: 'tetrad', night: 'tetrad-dark' },
    { name: 'Академическая', day: 'academic-light', night: 'academic' },
    { name: 'Линь', day: 'lin', night: 'lin-dark' },
    { name: 'Шаоми', day: 'shaomi', night: 'shaomi-dark' },
    { name: 'Яблоневая', day: 'apple', night: 'apple-night' },
    { name: 'Миюай', day: 'miuay', night: 'miuay-dark' },
    { name: 'Персональная', day: 'simple', night: 'simple-dark' },
    { name: 'Кинопио', day: 'kinopio', night: 'kinopio-dark' },
];
const THEMES: {
    id: ThemeId;
    name: string;
    hint: string;
}[] = ([
    'tetrad',
    'tetrad-dark',
    'academic-light',
    'academic',
    'lin',
    'lin-dark',
    'shaomi',
    'shaomi-dark',
    'apple',
    'apple-night',
    'miuay',
    'miuay-dark',
    'simple',
    'simple-dark',
    'kinopio',
    'kinopio-dark',
] as ThemeId[]).map((id) => ({ id, ...THEME_META[id] }));
const UNDERLINE = {
    textDecorationLine: 'underline',
    textDecorationThickness: '1px',
    textUnderlineOffset: '4px',
} as const;
function SectionTitle({ children }: {
    children: string;
}) {
    return (<div>
      <span className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-main)]" style={{
            background: 'color-mix(in srgb, var(--accent) 30%, transparent)',
            padding: '2px 7px 3px',
            borderRadius: 3,
            boxDecorationBreak: 'clone',
        }}>
        {children}.
      </span>
    </div>);
}
export function SettingsMenu({ align = 'end', textMode = false }: {
    align?: 'start' | 'end';
    textMode?: boolean;
}) {
    return (<Popover>
      <PopoverTrigger asChild>
        {textMode ? (<button aria-label="Внешний вид" className="word-btn select-none px-0.5 text-[12.5px] font-medium leading-none tracking-[0.06em]" style={{ color: 'var(--text-secondary)', cursor: 'pointer', background: 'transparent' }}>
            ОФОРМЛЕНИЕ
          </button>) : (<Hint label="Внешний вид" side="bottom">
            <button aria-label="Внешний вид" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--hover-bg)]">
              <Palette size={16}/>
            </button>
          </Hint>)}
      </PopoverTrigger>
      <PopoverContent align={align} className="flex max-h-[82vh] w-[520px] flex-col p-0">
        <SettingsBody />
      </PopoverContent>
    </Popover>);
}
function SettingsBody(_props: {
    onClose?: () => void;
}) {
    const font = useAppStore((s) => s.font);
    const theme = useAppStore(selectContextTheme);
    const simpleMix = useAppStore((s) => s.simpleMix);
    const contentScale = useAppStore((s) => s.contentScale);
    const hideHelp = useAppStore((s) => s.hideHelp);
    const defaultNoteColor = useAppStore((s) => s.defaultNoteColor);
    const lowPower = useAppStore((s) => s.lowPower);
    const notePalette = useNotePalette();
    const mixable = theme === 'simple' || theme === 'simple-dark';
    return (<div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto">

      <div className="px-4 pb-2 pt-4">
        <SectionTitle>Шрифты</SectionTitle>
      </div>
      <div className="px-4 pb-4 text-[var(--text-main)]" style={{ lineHeight: 2.15 }}>
        {FONTS.map((f, i) => (<Fragment key={f.id}>

            <span className="inline-block whitespace-nowrap align-baseline">
              <button className="cursor-pointer select-none" style={{
                fontFamily: f.stack,
                fontSize: f.size,
                color: 'var(--text-main)',
                ...(font === f.id ? UNDERLINE : null),
            }} onClick={() => useAppStore.getState().setFont(f.id)}>
                {f.name}
              </button>
              <span style={{ color: 'var(--text-muted)' }}>{i < FONTS.length - 1 ? ',' : '.'}</span>
            </span>
            {i < FONTS.length - 1 ? ' ' : ''}
          </Fragment>))}
      </div>

      <div className="px-4 pb-2 pt-3">
        <SectionTitle>Кегль</SectionTitle>
      </div>
      <div className="px-4 pb-4 text-[var(--text-main)]" style={{ lineHeight: 2.1 }}>
        {SIZES.map((s, i) => {
            const active = Math.abs(contentScale - s.v) < 0.001;
            return (<Fragment key={s.v}>
              <span className="inline-block whitespace-nowrap align-baseline">
                <button className="cursor-pointer select-none" style={{
                    fontSize: 16 * s.v,
                    color: 'var(--text-main)',
                    ...(active ? UNDERLINE : null),
                }} onClick={() => useAppStore.getState().setContentScale(s.v)}>
                  {s.name}
                </button>
                <span style={{ color: 'var(--text-muted)' }}>{i < SIZES.length - 1 ? ',' : '.'}</span>
              </span>
              {i < SIZES.length - 1 ? ' ' : ''}
            </Fragment>);
        })}
      </div>

      <div className="px-4 pb-2 pt-3">
        <SectionTitle>Темы</SectionTitle>
      </div>
      <div className="px-4 pb-5">
        {FAMILIES.map((fam, i) => {
            const selected = theme === fam.day || theme === fam.night;
            return (<div key={fam.name} className={'flex flex-col gap-2.5 py-4 ' + (i > 0 ? 'border-t border-[var(--border)]' : '')}>
              <span className="cursor-default text-[12px] font-semibold uppercase tracking-[0.08em]" style={{
                    color: selected ? 'var(--text-main)' : 'var(--text-muted)',
                    ...(selected ? UNDERLINE : null),
                }}>
                {fam.name}
              </span>
              <div className="grid grid-cols-2 gap-x-6">
                <button className="cursor-pointer select-none text-left" onClick={() => useAppStore.getState().setTheme(fam.day)}>
                  <span className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {THEME_META[fam.day].hint}
                  </span>
                </button>
                <button className="cursor-pointer select-none text-left" onClick={() => useAppStore.getState().setTheme(fam.night)}>
                  <span className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {THEME_META[fam.night].hint}
                  </span>
                </button>
              </div>
            </div>);
        })}
      </div>

      {mixable ? (<>
          <div className="shrink-0 border-t border-[var(--border)] px-4 pb-1 pt-4 text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1.5">
            <Settings2 size={12}/>
            <span>Сборка «Персональной»</span>
          </div>
          <div className="px-4 pb-3 pt-1 text-[11.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
            Собери свою тему: возьми фон, карточки и акцент из любых других тем. Пусто — обычная «Персональная».
          </div>
          <MixRow label="Фон холста" value={simpleMix?.canvas ?? null} onChange={(v) => useAppStore.getState().setSimpleMix({ ...(simpleMix ?? { canvas: null, cards: null, accent: null }), canvas: v })}/>
          <MixRow label="Плашки и карточки" value={simpleMix?.cards ?? null} onChange={(v) => useAppStore.getState().setSimpleMix({ ...(simpleMix ?? { canvas: null, cards: null, accent: null }), cards: v })}/>
          <MixRow label="Акцент" value={simpleMix?.accent ?? null} onChange={(v) => useAppStore.getState().setSimpleMix({ ...(simpleMix ?? { canvas: null, cards: null, accent: null }), accent: v })}/>
        </>) : null}

      <div className="flex shrink-0 items-start justify-between gap-4 border-t border-[var(--border)] px-4 pb-3 pt-3">
        <div className="flex flex-col gap-2">
          <SectionTitle>Цвет стикера</SectionTitle>
          <div className="flex flex-wrap items-start gap-2">
            {NOTE_ORDER.map((color) => {
            const c = notePalette[color];
            const selected = defaultNoteColor === color;
            return (<button key={color} className="flex cursor-pointer flex-col items-center gap-1" aria-label={NOTE_LABELS[color]} aria-pressed={selected} onClick={() => useAppStore.getState().setDefaultNoteColor(color)}>
                  <span className="block h-[13px] w-[20px] rounded-[3px] border" style={{ background: c.bg, borderColor: c.border }}/>
                  <span className="block h-[2px] w-[20px] rounded-full" style={{ background: selected ? c.border : 'transparent' }}/>
                </button>);
        })}
          </div>
        </div>
        <button className="cursor-pointer select-none pt-0.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-main)]" style={lowPower ? UNDERLINE : undefined} onClick={() => useAppStore.getState().setLowPower(!lowPower)} aria-pressed={lowPower}>
          Убрать нагрузку.
        </button>
        <button className="cursor-pointer select-none pt-0.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-main)]" style={hideHelp ? UNDERLINE : undefined} onClick={() => useAppStore.getState().setHideHelp(!hideHelp)} aria-pressed={hideHelp}>
          Убрать контакт.
        </button>
      </div>

    </div>);
}
export function SettingsDialog({ open, onClose }: {
    open: boolean;
    onClose: () => void;
}) {
    useEffect(() => {
        if (!open)
            return;
        const h = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
            }
        };
        window.addEventListener('keydown', h, true);
        return () => window.removeEventListener('keydown', h, true);
    }, [open, onClose]);
    if (!open)
        return null;
    return (<div className="fixed inset-0 z-[120]" onPointerDown={onClose}>
      <div className="absolute inset-0" style={{ background: 'rgba(0, 0, 0, 0.32)' }}/>
      <div className="settings-drawer absolute right-0 top-0 flex h-full flex-col border-l" style={{
            width: 'max(420px, 50vw)',
            background: 'var(--panel-bg)',
            borderColor: 'var(--panel-border)',
            boxShadow: 'var(--menu-shadow)',
        }} onPointerDown={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between border-b px-4 py-3" style={{ borderColor: 'var(--panel-border)' }}>
          <span className="text-[19px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--text-main)', fontFamily: 'var(--font-plex), system-ui, sans-serif' }}>
            ОФОРМЛЕНИЕ.
          </span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col">
          <SettingsBody onClose={onClose}/>
        </div>
      </div>
    </div>);
}
const MIX_OPTIONS: {
    value: ThemeId | null;
    label: string;
}[] = [
    { value: null, label: '— из Персональной —' },
    ...THEMES.filter((t) => t.id !== 'simple' && t.id !== 'simple-dark').map((t) => ({ value: t.id as ThemeId | null, label: t.name })),
];
function MixRow({ label, value, onChange }: {
    label: string;
    value: ThemeId | null;
    onChange: (v: ThemeId | null) => void;
}) {
    return (<div className="flex items-center gap-2 px-4 pb-2">
      <span className="w-36 shrink-0 text-[12.5px]" style={{ color: 'var(--text-main)' }}>
        {label}
      </span>
      <select className="phys-btn h-7 flex-1 px-2 text-[12.5px] outline-none" style={{
            background: 'var(--panel-bg)',
            borderColor: 'var(--panel-border)',
            color: 'var(--text-main)',
        }} value={value ?? ''} onChange={(e) => {
            const v = e.target.value;
            onChange(v === '' ? null : (v as ThemeId));
        }}>
        {MIX_OPTIONS.map((o) => (<option key={o.label} value={o.value ?? ''}>
            {o.label}
          </option>))}
      </select>
    </div>);
}
