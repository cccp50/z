import type { ThemeId } from './theme';
export type CardType = 'document' | 'note' | 'text' | 'todo' | 'image' | 'link' | 'board' | 'column' | 'draw' | 'catalog' | 'subject' | 'organization' | 'object' | 'shape' | 'data';
// ── Карточка «Данные»: табличная база ──────────────────────────────
export type DataMode = 'accounts' | 'custom';
export interface DataColumn {
    id: string;
    name: string;
    w?: number;
    secret?: boolean;
}
export interface DataRow {
    id: string;
    cells: Record<string, string>;
    parentId?: string;
    collapsed?: boolean;
}
export type ShapeKind = 'circle' | 'square' | 'triangle' | 'star';
export type DrawStyle = 'pen' | 'brush' | 'edge' | 'marker' | 'ink' | 'pencil' | 'calligraphy' | 'neon' | 'crayon' | 'highlighter' | 'charcoal';
export type DrawToolMode = 'draw' | 'select' | 'erase';
export interface DrawStroke {
    id: string;
    width: number;
    style?: DrawStyle;
    color?: string | null;
    points: number[];
    pressures?: number[];
    baked?: string;
}
export type CatalogCategory = 'theme' | 'tool' | 'direction' | 'sphere';
export interface CatalogLink {
    id: string;
    url: string;
    title: string;
    task?: string;
}
export type NoteColor = 'notebook' | 'magenta' | 'peach' | 'mocha' | 'classic-blue' | 'coral' | 'yellow' | 'greenery';
export type CardStatus = 'urgent' | 'actual' | 'done';
export interface CardComment {
    id: string;
    text: string;
    ts: number;
}
export type CalendarRepeat = {
    kind: 'once';
    date: string;
} | {
    kind: 'everyMonthDay';
    everyN: number;
    day: number;
} | {
    kind: 'nthWeekday';
    nth: number;
    weekday: number;
} | {
    kind: 'after';
    afterTaskId: string;
    delayMinutes: number;
};
export interface CalendarTask {
    id: string;
    text: string;
    createdAt: number;
    repeat: CalendarRepeat;
    doneDates: string[];
    done: boolean;
}
export interface TodoItem {
    id: string;
    text: string;
    done: boolean;
    due?: string;
    repeat?: ItemRepeat;
    doneDates?: string[];
}
export type ItemRepeat = {
    kind: 'none';
} | {
    kind: 'daily';
    everyN: number;
} | {
    kind: 'weekly';
    everyNWeeks: number;
    weekday: number;
} | {
    kind: 'nthWeekday';
    everyNMonths: number;
    nth: number;
    weekday: number;
} | {
    kind: 'monthlyDay';
    everyNMonths: number;
    day: number;
} | {
    kind: 'yearly';
    month: number;
    day: number;
} | {
    kind: 'after';
    base: string;
    delayMinutes: number;
};
export type CardData = {
    kind: 'document';
    text: string;
    title?: string;
} | {
    kind: 'note';
    text: string;
    color: NoteColor;
} | {
    kind: 'text';
    text: string;
} | {
    kind: 'todo';
    title?: string;
    items: TodoItem[];
} | {
    kind: 'image';
    src: string;
    alt: string;
    srcOriginal?: string;
    filter?: ImageFilterId | null;
} | {
    kind: 'link';
    url: string;
    title: string;
    description?: string;
} | {
    kind: 'board';
    boardId: string;
} | {
    kind: 'column';
    title: string;
    cardIds: string[];
} | {
    kind: 'draw';
    width: number;
    style?: DrawStyle;
    color?: string | null;
    points: number[];
    strokes?: DrawStroke[];
} | {
    kind: 'catalog';
    category: CatalogCategory;
    title: string;
    links: CatalogLink[];
} | {
    kind: 'subject';
    name: string;
    role: string;
    contacts: string;
    about: string;
    photo?: string;
} | {
    kind: 'organization';
    name: string;
    orgType: string;
    sphere: string;
    contacts: string;
    address: string;
} | {
    kind: 'object';
    name: string;
    objType: string;
    status: string;
    about: string;
    photo?: string;
} | {
    kind: 'shape';
    shape: ShapeKind;
    color: NoteColor;
} | {
    kind: 'data';
    mode?: DataMode;
    title?: string;
    columns?: DataColumn[];
    rows?: DataRow[];
};
export interface Card {
    id: string;
    type: CardType;
    x: number;
    y: number;
    w: number;
    h: number;
    data: CardData;
    icon?: string;
    locked?: boolean;
    hManual?: boolean;
    status?: CardStatus | null;
    comments?: CardComment[];
    vote?: 'like' | 'dislike' | null;
    alarmAt?: string | null;
    color?: NoteColor | null;
    tags?: string[];
}
export type CardMetaPatch = Partial<Pick<Card, 'icon' | 'locked' | 'vote' | 'alarmAt' | 'color' | 'hManual' | 'status' | 'comments'>>;
export type ConnectionArrow = 'end' | 'start' | 'both' | 'none';
export interface Connection {
    id: string;
    from: string;
    to: string;
    arrow?: ConnectionArrow;
    controlPoint?: {
        x: number;
        y: number;
    } | null;
    label?: string | null;
}
export interface TagSpec {
    label: string;
    color: NoteColor;
}
export interface Viewport {
    x: number;
    y: number;
    zoom: number;
}
export interface Board {
    id: string;
    title: string;
    cards: Card[];
    connections: Connection[];
    createdAt: number;
    updatedAt: number;
    theme?: ThemeId;
}
export const NOTE_COLORS: Record<NoteColor, {
    bg: string;
    border: string;
    label: string;
}> = {
    notebook: { bg: '#6DD4B9', border: '#3FA98C', label: 'Мятная обложка' },
    magenta: { bg: '#F3CFD6', border: '#C98A9A', label: 'Нежно-розовый' },
    peach: { bg: '#E3C99A', border: '#B08D55', label: 'Песочный' },
    mocha: { bg: '#E8DBC4', border: '#B49B6C', label: 'Бежевый' },
    'classic-blue': { bg: '#0F66D4', border: '#0A4AA0', label: 'Синяя обложка' },
    coral: { bg: '#BC3F44', border: '#8E2B30', label: 'Красная обложка' },
    yellow: { bg: '#F2E27C', border: '#B3A03A', label: 'Жёлтый' },
    greenery: { bg: '#22C57E', border: '#12845A', label: 'Зелёная обложка' },
};
export const CARD_BG = '#FFFFFF';
export const CARD_BORDER = '#E3E4E0';
export const SELECTION_COLOR = '#4C84F7';
export const TEXT_MAIN = '#28313B';
export const TEXT_MUTED = '#8A9099';
export type ImageFilterId = 'original' | 'halftone' | 'halftone-vintage' | 'dither-retro' | 'dither-natural';
export const AUTO_HEIGHT: CardType[] = ['note', 'text', 'todo', 'link', 'column', 'catalog', 'subject', 'organization', 'object'];
export function isAutoHeight(type: CardType): boolean {
    return AUTO_HEIGHT.includes(type);
}
export function cardDefaultSize(type: CardType): {
    w: number;
    h: number;
} {
    switch (type) {
        case 'document': return { w: 152, h: 190 };
        case 'note': return { w: 210, h: 150 };
        case 'text': return { w: 270, h: 120 };
        case 'todo': return { w: 250, h: 160 };
        case 'image': return { w: 300, h: 210 };
        case 'link': return { w: 260, h: 80 };
        case 'board': return { w: 230, h: 170 };
        case 'column': return { w: 240, h: 300 };
        case 'draw': return { w: 160, h: 120 };
        case 'catalog': return { w: 280, h: 260 };
        case 'subject': return { w: 210, h: 210 };
        case 'organization': return { w: 260, h: 220 };
        case 'object': return { w: 210, h: 210 };
        case 'shape': return { w: 150, h: 150 };
        case 'data': return { w: 620, h: 330 };
    }
}
export const ICON_TYPES: CardType[] = ['subject', 'organization', 'object', 'board'];
export function hasIconUI(type: CardType): boolean {
    return ICON_TYPES.includes(type);
}
export const ENTITY_TAG: Partial<Record<CardType, {
    label: string;
    dot: string;
}>> = {
    subject: { label: 'Субъект', dot: '#3aa981' },
    organization: { label: 'Организация', dot: '#7c6fd9' },
    object: { label: 'Объект', dot: '#e0a23f' },
};
export interface EntityFieldDef {
    key: string;
    label: string;
    placeholder: string;
    area?: boolean;
}
export const ENTITY_FIELDS: Partial<Record<CardType, EntityFieldDef[]>> = {
    subject: [
        { key: 'role', label: 'Роль / должность', placeholder: '' },
        { key: 'contacts', label: 'Контакты', placeholder: '' },
        { key: 'about', label: 'Краткое описание', placeholder: '', area: true },
    ],
    organization: [
        { key: 'orgType', label: 'Тип / форма', placeholder: '' },
        { key: 'sphere', label: 'Сфера деятельности', placeholder: '' },
        { key: 'contacts', label: 'Контакты', placeholder: '' },
        { key: 'address', label: 'Адрес', placeholder: '' },
    ],
    object: [
        { key: 'about', label: 'Комментарий', placeholder: '', area: true },
    ],
};
export function cardDisplayName(card: Card, boards?: Record<string, Board>): string {
    const d = card.data;
    switch (d.kind) {
        case 'subject': return d.name || 'Субъект';
        case 'organization': return d.name || 'Организация';
        case 'object': return d.name || 'Объект';
        case 'board': return (boards && boards[d.boardId]?.title) || 'Лист';
        case 'document': return d.title || 'Документ';
        case 'note':
        case 'text':
            return d.text.slice(0, 40) || (d.kind === 'note' ? 'Заметка' : 'Текст');
        case 'todo': return d.title || 'Список';
        case 'link': return d.title || d.url || 'Ссылка';
        case 'column': return d.title || 'Колонка';
        case 'catalog': return d.title || 'Каталог';
        case 'image': return d.alt || 'Изображение';
        case 'draw': return 'Штрих';
        case 'shape': return 'Фигура';
        case 'data': return d.title || (d.mode === 'accounts' ? 'Аккаунты' : 'Данные');
    }
}
export const DRAW_SIZES: number[] = [4, 8, 16, 32];
export const DRAW_WIDTH = 8;
export const DRAW_STYLES: DrawStyle[] = [
    'ink',
    'pencil',
    'brush',
    'calligraphy',
    'marker',
    'crayon',
    'neon',
    'edge',
    'pen',
    'highlighter',
    'charcoal',
];
export const DRAW_STYLE_META: Record<DrawStyle, {
    label: string;
    desc: string;
}> = {
    pencil: { label: 'Карандаш', desc: 'тонкая светлая линия с зернистым следом' },
    ink: { label: 'Чернила', desc: 'уверенная ровная линия с переменной толщиной от скорости' },
    brush: { label: 'Кисть', desc: 'живой штрих: широкий, с напором и мягким началом' },
    calligraphy: { label: 'Перо', desc: 'каллиграфический штрих — острые концы, контрастная толщина' },
    marker: { label: 'Маркер', desc: 'широкий полупрозрачный след с ровными краями' },
    crayon: { label: 'Мел', desc: 'шершавая зернистая линия, как восковой мелок' },
    neon: { label: 'Неон', desc: 'светящаяся линия с мягким ореолом' },
    pen: { label: 'Графит', desc: 'двойной графитовый след' },
    edge: { label: 'Скошенное перо', desc: 'угловые широкие и тонкие участки — перо в 45°' },
    highlighter: { label: 'Маркер-текст', desc: 'широкий мягкий полупрозрачный мазок для выделения' },
    charcoal: { label: 'Уголь', desc: 'густой матовый штрих с выраженным нажимом' },
};
export interface DrawColorSpec {
    id: string;
    hex: string | null;
    label: string;
}
export const DRAW_COLORS: DrawColorSpec[] = [
    { id: 'auto', hex: null, label: 'Авто — цвет темы' },
    { id: 'ink', hex: '#23282E', label: 'Чёрный' },
    { id: 'illuminating', hex: '#F5DF4D', label: 'Освещающий жёлтый · Pantone 2021' },
    { id: 'ultimate-gray', hex: '#939597', label: 'Абсолютный серый · Pantone 2021' },
    { id: 'very-peri', hex: '#6667AB', label: 'Пери · Pantone 2022' },
    { id: 'viva-magenta', hex: '#BB2649', label: 'Маджента · Pantone 2023' },
    { id: 'peach-fuzz', hex: '#FFBE98', label: 'Персик · Pantone 2024' },
    { id: 'mocha-mousse', hex: '#A47864', label: 'Мокко · Pantone 2025' },
];
export const CATALOG_CATEGORIES: Record<CatalogCategory, string> = {
    theme: 'Тема',
    tool: 'Инструмент',
    direction: 'Направление',
    sphere: 'Сфера',
};
export function formatAlarm(alarmAt: string): string {
    const d = new Date(alarmAt);
    if (isNaN(d.getTime()))
        return alarmAt;
    return new Intl.DateTimeFormat('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
    }).format(d);
}
export function isAlarmDue(alarmAt: string | null | undefined, now: number = Date.now()): boolean {
    if (!alarmAt)
        return false;
    const t = new Date(alarmAt).getTime();
    return !isNaN(t) && now >= t;
}
export function nowToLocalInput(offsetMs = 0): string {
    const d = new Date(Date.now() + offsetMs);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const measuredSizes = new Map<string, {
    w: number;
    h: number;
}>();
