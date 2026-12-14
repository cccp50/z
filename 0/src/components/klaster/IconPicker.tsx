'use client';
// Единая палитра иконок карточки. Picon — основной набор (заявка: «сделай их
// основным выбором»), смайлы и Lucide — дополнительные вкладки.
import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { EMOJI_GROUPS } from '@/lib/klaster/emojis';
import { DOC_ICON_GROUPS, ENTITY_ICON_GROUPS, EntityIconGlyph } from '@/lib/klaster/icons';
import { buildPiconGroups, isPiconRef, loadPicons, PICON_REF_PREFIX, piconName, usePicons, PiconGlyph } from '@/lib/klaster/picon';
import { Hint } from './Hint';
export type IconTab = 'picon' | 'emoji' | 'lucide' | 'docs';
const TAB_LABELS: Record<IconTab, string> = {
    picon: 'PICON',
    emoji: 'СМАЙЛЫ',
    lucide: 'LUCIDE',
    docs: 'ДОКИ',
};
/** Глиф по card.icon: picon-ссылка, эмодзи или имя Lucide. */
export function CardIconGlyph({ icon, size = 16, className, style, kind, }: {
    icon?: string;
    size?: number;
    className?: string;
    style?: React.CSSProperties;
    kind?: 'subject' | 'object' | 'organization';
}) {
    if (!icon)
        return null;
    if (isPiconRef(icon))
        return <PiconGlyph name={piconName(icon)} size={size} className={className} style={style}/>;
    const looksLikeLucideName = /^[\w-]{2,}$/.test(icon) && icon === icon.toLowerCase() ? false : /^[A-Za-z][\w-]*$/.test(icon);
    if (looksLikeLucideName)
        return <EntityIconGlyph name={icon} size={size} className={className} style={style} kind={kind}/>;
    // эмодзи / прочие символы
    return <span className={className} style={{ fontSize: size, lineHeight: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', ...style }}>{icon}</span>;
}
function useOutsideClose(ref: React.RefObject<HTMLDivElement | null>, onClose: () => void) {
    useEffect(() => {
        const onDown = (ev: PointerEvent) => {
            const t = ev.target;
            if (!(t instanceof Node))
                return;
            if (ref.current?.contains(t))
                return;
            if (t instanceof Element && t.closest('[data-icon-chip]'))
                return;
            onClose();
        };
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key === 'Escape')
                onClose();
        };
        window.addEventListener('pointerdown', onDown, true);
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('pointerdown', onDown, true);
            window.removeEventListener('keydown', onKey);
        };
    }, [ref, onClose]);
}
function PiconTab({ icon, onPick }: {
    icon?: string;
    onPick: (ref: string) => void;
}) {
    const set = usePicons();
    const [query, setQuery] = useState('');
    const groups = useMemo(() => (set ? buildPiconGroups(set, query) : []), [set, query]);
    if (!set) {
        // Пока JSON грузится — дергаем загрузку и показываем статус.
        void loadPicons();
        return (<div style={{ padding: '18px 6px', fontSize: 11.5, color: 'var(--text-muted)', textAlign: 'center' }}>
        Набор picon загружается…
      </div>);
    }
    const activeName = icon !== undefined && isPiconRef(icon) ? piconName(icon) : undefined;
    return (<div className="flex flex-col gap-1.5">
      <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск: file, house, car…" aria-label="Поиск иконки picon" className="w-full border-0 bg-transparent p-0 outline-none" style={{
            fontSize: 11.5,
            color: 'var(--text-main)',
            background: 'var(--hover-bg)',
            borderRadius: 6,
            padding: '4px 8px',
        }} onKeyDown={(e) => e.stopPropagation()}/>
      {!groups.length ? (<div style={{ padding: '12px 2px', fontSize: 11, color: 'var(--text-muted)' }}>
          Ничего не найдено
        </div>) : null}
      {groups.map((group) => (<div key={group.label}>
          <div className="emoji-group-label">{group.label}</div>
          <div className="icon-grid">
            {group.names.map((name) => (<Hint key={name} label={name} side="top">
                <button className={'icon-cell' + (activeName === name ? ' is-active' : '')} aria-label={`Иконка ${name}`} onClick={(e) => {
                    e.stopPropagation();
                    onPick(PICON_REF_PREFIX + name);
                }}>
                  <PiconGlyph name={name} size={16}/>
                </button>
              </Hint>))}
          </div>
        </div>))}
    </div>);
}
function EmojiTab({ icon, onPick }: {
    icon?: string;
    onPick: (emoji: string) => void;
}) {
    return (<div className="flex flex-col gap-1.5">
      {EMOJI_GROUPS.map((group) => (<div key={group.label}>
          <div className="emoji-group-label">{group.label}</div>
          <div className="emoji-grid">
            {group.emojis.map((em) => (<button key={em} className={'emoji-cell' + (icon === em ? ' is-active' : '')} aria-label={`Иконка ${em}`} onClick={(e) => {
                    e.stopPropagation();
                    onPick(em);
                }}>
                {em}
              </button>))}
          </div>
        </div>))}
    </div>);
}
function LucideTab({ icon, kind, onPick }: {
    icon?: string;
    kind?: 'subject' | 'object' | 'organization';
    onPick: (name: string) => void;
}) {
    return (<div className="flex flex-col gap-1.5">
      {ENTITY_ICON_GROUPS.map((group) => (<div key={group.label}>
          <div className="emoji-group-label">{group.label}</div>
          <div className="icon-grid">
            {group.icons.map((def) => (<Hint key={def.name} label={def.label} side="top">
                <button className={'icon-cell' + (icon === def.name ? ' is-active' : '')} aria-label={def.label} onClick={(e) => {
                    e.stopPropagation();
                    onPick(def.name);
                }}>
                  <EntityIconGlyph kind={kind} name={def.name} size={16} strokeWidth={1.6}/>
                </button>
              </Hint>))}
          </div>
        </div>))}
    </div>);
}
/** Классический «офисный» набор: типы файлов и деловые атрибуты. */
function DocsTab({ icon, onPick }: {
    icon?: string;
    onPick: (name: string) => void;
}) {
    return (<div className="flex flex-col gap-1.5">
      {DOC_ICON_GROUPS.map((group) => (<div key={group.label}>
          <div className="emoji-group-label">{group.label}</div>
          <div className="icon-grid">
            {group.icons.map((def) => (<Hint key={def.name} label={def.label} side="top">
                <button className={'icon-cell' + (icon === def.name ? ' is-active' : '')} aria-label={def.label} onClick={(e) => {
                    e.stopPropagation();
                    onPick(def.name);
                }}>
                  <EntityIconGlyph name={def.name} size={16} strokeWidth={1.6}/>
                </button>
              </Hint>))}
          </div>
        </div>))}
    </div>);
}
export function CardIconPickerPanel({ icon, onPick, onClear, onClose, kind, defaultTab = 'picon', }: {
    icon?: string;
    onPick: (ref: string) => void;
    onClear: () => void;
    onClose: () => void;
    kind?: 'subject' | 'object' | 'organization';
    defaultTab?: IconTab;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const [tab, setTab] = useState<IconTab>(defaultTab);
    useOutsideClose(ref, onClose);
    const tabs: IconTab[] = ['picon', 'docs', 'emoji', 'lucide'];
    return (<div ref={ref} data-nodrag className="icon-picker" style={{ width: 232 }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div className="icon-tabs" role="tablist">
        {tabs.map((t) => (<button key={t} role="tab" aria-selected={tab === t} className={'icon-tab' + (tab === t ? ' is-active' : '')} onClick={(e) => {
                e.stopPropagation();
                setTab(t);
            }}>
            {TAB_LABELS[t]}
          </button>))}
      </div>
      <div className="emoji-picker-scroll">
        {tab === 'picon' ? <PiconTab icon={icon} onPick={onPick}/> : null}
        {tab === 'emoji' ? <EmojiTab icon={icon} onPick={onPick}/> : null}
        {tab === 'lucide' ? <LucideTab icon={icon} kind={kind} onPick={onPick}/> : null}
        {tab === 'docs' ? <DocsTab icon={icon} onPick={onPick}/> : null}
      </div>
      <div className="emoji-picker-footer">
        {icon ? (<button className="emoji-clear" onClick={(e) => {
                e.stopPropagation();
                onClear();
            }}>
            Убрать иконку
          </button>) : (<span style={{ fontSize: 10.5, color: 'var(--text-faint)' }}>Выберите иконку</span>)}
        <button className="emoji-close" aria-label="Закрыть палитру" onClick={(e) => {
                e.stopPropagation();
                onClose();
            }}>
          <X size={12}/>
        </button>
      </div>
    </div>);
}
