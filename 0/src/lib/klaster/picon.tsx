'use client';
// Picon — минималистичные 8×8 иконки (https://github.com/yne/picon, OFL).
// Данные лежат в public/picons.json (784 семантические иконки релиза v21.12.05)
// и грузятся один раз, дальше — синхронный доступ из памяти.
import { useEffect, useState } from 'react';
export const PICON_REF_PREFIX = 'picon:';
export const PICON_VIEWBOX = '0 0 8 8';
export const PICON_DEFAULT = 'file';
export interface PiconSet {
    version: string;
    viewBox: string;
    icons: Record<string, { t?: string[]; p: string[] }>;
}
export function isPiconRef(v: string | undefined | null): boolean {
    return typeof v === 'string' && v.startsWith(PICON_REF_PREFIX) && v.length > PICON_REF_PREFIX.length;
}
export function piconName(ref: string): string {
    return ref.slice(PICON_REF_PREFIX.length);
}
export function makePiconRef(name: string): string {
    return PICON_REF_PREFIX + name;
}
// ── Кэш и подписка ──────────────────────────────────────────────────────
let cache: PiconSet | null = null;
let loading: Promise<PiconSet | null> | null = null;
const listeners = new Set<() => void>();
function notify(): void {
    listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
}
function assetUrl(): string {
    const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
    return `${base}/picons.json`;
}
export function loadPicons(): Promise<PiconSet | null> {
    if (cache)
        return Promise.resolve(cache);
    loading ??= fetch(assetUrl())
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('picons.json недоступен'))))
        .then((data: PiconSet) => {
        if (!data || typeof data !== 'object' || !data.icons || typeof data.icons !== 'object') {
            console.warn('picon: неожиданный формат данных');
            return null;
        }
        cache = data;
        notify();
        return data;
    })
        .catch((e) => {
        console.warn('picon: набор не загружен', e);
        loading = null;
        return null;
    });
    return loading;
}
/** Предзагрузка в фоне: вызывается один раз после старта приложения. */
export function prefetchPicons(): void {
    if (typeof window === 'undefined')
        return;
    const kick = () => void loadPicons();
    if (typeof requestIdleCallback === 'function')
        requestIdleCallback(kick, { timeout: 4000 });
    else
        window.setTimeout(kick, 1200);
}
/** Реактивный доступ к набору: null, пока грузится. */
export function usePicons(): PiconSet | null {
    const [, setV] = useState(0);
    const [set, setSet] = useState<PiconSet | null>(cache);
    useEffect(() => {
        let alive = true;
        if (!cache)
            void loadPicons().then((s) => {
                if (alive)
                    setSet(s);
            });
        const off = subscribe(() => setV((v) => v + 1));
        return () => {
            alive = false;
            off();
        };
    }, []);
    return set ?? cache;
}
export function getPiconPaths(name: string): string[] | null {
    const rec = cache?.icons[name];
    return rec ? rec.p : null;
}
export function hasPicons(): boolean {
    return cache !== null;
}
// ── Рендер ──────────────────────────────────────────────────────────────
interface PiconGlyphProps {
    name: string;
    size?: number;
    className?: string;
    style?: React.CSSProperties;
}
/** Глиф picon. Пока набор не загружен — ничего не рендерит (fallback у вызывающего). */
export function PiconGlyph({ name, size = 16, className, style }: PiconGlyphProps) {
    const set = usePicons();
    const rec = set?.icons[name];
    if (!rec)
        return null;
    return (<svg width={size} height={size} viewBox={PICON_VIEWBOX} fill="currentColor" className={className} style={{ display: 'block', flexShrink: 0, ...style }} aria-hidden>
      {rec.p.map((d, i) => <path key={i} d={d}/>)}
    </svg>);
}
// ── Категории для палитры ───────────────────────────────────────────────
const TAG_LABELS: Record<string, string> = {
    person: 'Люди',
    parent: 'Люди',
    child: 'Люди',
    face: 'Люди',
    hand: 'Люди',
    gender: 'Люди',
    device: 'Техника',
    media: 'Медиа',
    signal: 'Связь',
    phone: 'Связь',
    computer: 'Техника',
    battery: 'Техника',
    transport: 'Транспорт',
    car: 'Транспорт',
    navigation: 'Навигация',
    arrow: 'Стрелки',
    chevron: 'Стрелки',
    food: 'Еда',
    drink: 'Еда',
    glass: 'Напитки',
    tool: 'Инструменты',
    instrument: 'Музыка',
    sport: 'Спорт',
    animal: 'Животные',
    nature: 'Природа',
    weather: 'Погода',
    tree: 'Природа',
    building: 'Здания',
    furniture: 'Дом и мебель',
    cloth: 'Одежда',
    game: 'Игры',
    security: 'Безопасность',
    file: 'Документы',
    book: 'Документы',
    edit: 'Редактирование',
    text: 'Текст',
    layout: 'Макеты',
    gui: 'Интерфейс',
    image: 'Изображения',
    camera: 'Фотография',
    video: 'Видео',
    audio: 'Аудио',
    mail: 'Почта',
    commerce: 'Покупки',
    money: 'Деньги',
    currency: 'Деньги',
    finance: 'Деньги',
    medical: 'Медицина',
    health: 'Здоровье',
    science: 'Наука',
    math: 'Математика',
    geometry: 'Геометрия',
    time: 'Время',
    calendar: 'Календарь',
    organization: 'Организации',
    communication: 'Общение',
    alert: 'Знаки',
    sign: 'Знаки',
    weather5: 'Погода',
    globe: 'Мир',
    logo: 'Логотипы',
    band: 'Связь',
    quality: 'Медиа',
    spinner: 'Загрузка',
    boat: 'Транспорт',
    keyboard: 'Техника',
    keyboard5: 'Техника',
    education: 'Учёба',
    office: 'Работа',
    business: 'Работа',
};
const GROUP_ORDER = [
    'Люди', 'Техника', 'Медиа', 'Связь', 'Транспорт', 'Навигация', 'Стрелки',
    'Дом и мебель', 'Здания', 'Еда', 'Напитки', 'Одежда', 'Инструменты',
    'Документы', 'Текст', 'Редактирование', 'Макеты', 'Интерфейс', 'Изображения',
    'Фотография', 'Видео', 'Аудио', 'Музыка', 'Игры', 'Спорт', 'Животные',
    'Природа', 'Погода', 'Мир', 'Наука', 'Математика', 'Геометрия', 'Медицина',
    'Здоровье', 'Деньги', 'Покупки', 'Работа', 'Учёба', 'Время', 'Календарь',
    'Почта', 'Общение', 'Организации', 'Безопасность', 'Знаки', 'Загрузка',
    'Логотипы', 'Разное',
];
export interface PiconGroup {
    label: string;
    names: string[];
}
/** Группирует иконки по тегам (как палитры tldraw: категории + поиск). */
export function buildPiconGroups(set: PiconSet, query = ''): PiconGroup[] {
    const q = query.trim().toLowerCase();
    const groups = new Map<string, string[]>();
    for (const [name, rec] of Object.entries(set.icons)) {
        if (q && !name.toLowerCase().includes(q) && !(rec.t ?? []).some((t) => t.includes(q)))
            continue;
        const tags = rec.t ?? [];
        let label = 'Разное';
        for (const t of tags) {
            const mapped = TAG_LABELS[t];
            if (mapped) {
                label = mapped;
                break;
            }
        }
        const arr = groups.get(label);
        if (arr)
            arr.push(name);
        else
            groups.set(label, [name]);
    }
    const out: PiconGroup[] = [];
    for (const label of GROUP_ORDER) {
        const names = groups.get(label);
        if (names?.length)
            out.push({ label, names });
    }
    return out;
}
