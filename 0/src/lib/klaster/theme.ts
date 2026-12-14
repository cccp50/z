import type { NoteColor } from './types';
export type ThemeId = 'tetrad' | 'tetrad-dark' | 'academic' | 'academic-light' | 'kinopio' | 'kinopio-dark' | 'apple' | 'apple-night' | 'lin' | 'lin-dark' | 'simple' | 'simple-dark' | 'shaomi' | 'shaomi-dark' | 'miuay' | 'miuay-dark';
export const THEME_IDS: ThemeId[] = [
    'tetrad',
    'tetrad-dark',
    'academic',
    'academic-light',
    'kinopio',
    'kinopio-dark',
    'apple',
    'apple-night',
    'lin',
    'lin-dark',
    'simple',
    'simple-dark',
    'shaomi',
    'shaomi-dark',
    'miuay',
    'miuay-dark',
];
export function isThemeId(v: unknown): v is ThemeId {
    return typeof v === 'string' && THEME_IDS.includes(v as ThemeId);
}
export interface ThemeMeta {
    name: string;
    hint: string;
}
export const THEME_META: Record<ThemeId, ThemeMeta> = {
    tetrad: { name: 'Тетрадная', hint: 'Тетрадный лист в клеточку с красной линией полей — тёплая бумага для живых записей.' },
    'tetrad-dark': { name: 'Тетрадная ночью', hint: 'Чёрная обложка общей тетради: плотно, тепло и совсем не по-школьному. Линия полей тихо светится.' },
    'academic-light': { name: 'Академическая днём', hint: 'Серый холст и белоснежные карточки: дневной свет, стальной порядок, ясная голова.' },
    academic: { name: 'Академическая ночью', hint: 'Серый камень и фиолетовые дорожки платы — карточки парят над ночной схемой.' },
    lin: { name: 'Линь днём', hint: 'Плоский цвет, острый угол, ни одной лишней линии — рабочая лошадка для быстрых мыслей.' },
    'lin-dark': { name: 'Линь ночью', hint: 'Полночный терминал: чёрный фон и синий акцент — для тех, кто думает командами.' },
    shaomi: { name: 'Шаоми днём', hint: 'Белый пластик, крупные скругления и фирменный оранжевый — дружелюбный и живой, как свежий смартфон.' },
    'shaomi-dark': { name: 'Шаоми ночью', hint: 'Тёплый графит с оранжевым огоньком: ночной режим, в котором приятно докопаться до всего.' },
    apple: { name: 'Яблоневая днём', hint: 'Матовое стекло на рассветных пастельных обоях — лёгкость первого утреннего глотка.' },
    'apple-night': { name: 'Яблоневая ночью', hint: 'Чёрное стекло и мягкое свечение обоев — ночная витрина, за которой работа видна чётче.' },
    miuay: { name: 'Миюай днём', hint: 'Пастельные градиенты и сочный синий: воздушные карточки, которые двигаются как по маслу.' },
    'miuay-dark': { name: 'Миюай ночью', hint: 'Глубокий ионный синий со светящимися акцентами — карточки плывут в темноте, не спотыкаясь.' },
    simple: { name: 'Персональная днём', hint: 'Сборка под себя.' },
    'simple-dark': { name: 'Персональная ночью', hint: 'Сборка под себя.' },
    kinopio: { name: 'Кинопио', hint: 'Белый холст в листиках и резиновые карточки: потяни — пружинисто потянется за курсором.' },
    'kinopio-dark': { name: 'Кинопио ночь', hint: 'Тот же лес вечером: тёмно-коричневый холст, тёплые карточки и светлячок между листьями.' },
};
export const THEME_BOOT_MS = 900;
export interface NoteColorSpec {
    bg: string;
    border: string;
    fg?: string;
}
export type NotePalette = Record<NoteColor, NoteColorSpec>;
export const NOTE_PALETTES: Record<ThemeId, NotePalette> = {
    tetrad: {
        notebook: { bg: '#6DD4B9', border: '#3FA98C', fg: '#10312A' },
        coral: { bg: '#BC3F44', border: '#8E2B30', fg: '#FDF3EA' },
        greenery: { bg: '#22C57E', border: '#12845A', fg: '#083019' },
        'classic-blue': { bg: '#0F66D4', border: '#0A4AA0', fg: '#EAF2FF' },
        yellow: { bg: '#f2e27c', border: '#b3a03a', fg: '#423a0c' },
        mocha: { bg: '#E8DBC4', border: '#B49B6C', fg: '#3A2E1C' },
        magenta: { bg: '#F3CFD6', border: '#C98A9A', fg: '#4A2A32' },
        peach: { bg: '#E3C99A', border: '#B08D55', fg: '#3E2F16' },
    },
    'tetrad-dark': {
        notebook: { bg: '#16443C', border: '#6DD4B9', fg: '#DFF6EE' },
        coral: { bg: '#3E1E20', border: '#E06A6E', fg: '#F6D9D7' },
        greenery: { bg: '#123828', border: '#2FCF86', fg: '#CDEEDD' },
        'classic-blue': { bg: '#12233E', border: '#4E8BE0', fg: '#D5E4FA' },
        yellow: { bg: '#403816', border: '#d0bb5e', fg: '#f4e7bd' },
        mocha: { bg: '#33291C', border: '#C4A876', fg: '#EFE4CC' },
        magenta: { bg: '#3B2429', border: '#EBA9B6', fg: '#F7DBE1' },
        peach: { bg: '#362A16', border: '#D2B06A', fg: '#F4E7C6' },
    },
    academic: {
        notebook: { bg: '#3A3325', border: '#BFA26E', fg: '#EFE8D6' },
        magenta: { bg: '#422840', border: '#B5659F', fg: '#ECD0E6' },
        peach: { bg: '#422F1C', border: '#CF9156', fg: '#F4DDC2' },
        mocha: { bg: '#322A20', border: '#AB8560', fg: '#E8D9C4' },
        'classic-blue': { bg: '#262C48', border: '#7B86C9', fg: '#D5DAF2' },
        coral: { bg: '#42272A', border: '#CF6F76', fg: '#F2CDC8' },
        yellow: { bg: '#3A3216', border: '#C2AB52', fg: '#F0E6BA' },
        greenery: { bg: '#24331E', border: '#82A651', fg: '#D8E8C4' },
    },
    'academic-light': {
        notebook: { bg: '#D6BFA3', border: '#8F7358', fg: '#2B2A26' },
        magenta: { bg: '#F7D5DE', border: '#BB2649', fg: '#4A1F2A' },
        peach: { bg: '#FFE8D9', border: '#E8996B', fg: '#4A2C1B' },
        mocha: { bg: '#EDDFD5', border: '#A47864', fg: '#3E2E24' },
        'classic-blue': { bg: '#D5E2F2', border: '#0F4C81', fg: '#1B2E45' },
        coral: { bg: '#FFD9D3', border: '#FF6F61', fg: '#4A2520' },
        yellow: { bg: '#FAF3CF', border: '#D6B656', fg: '#3B3620' },
        greenery: { bg: '#DFEBCB', border: '#88B04B', fg: '#2C3A1C' },
    },
    kinopio: {
        notebook: { bg: '#D6BFA3', border: '#8F7358' },
        magenta: { bg: '#FAD0DD', border: 'rgba(0,0,0,0.30)' },
        peach: { bg: '#FFE3D0', border: 'rgba(0,0,0,0.30)' },
        mocha: { bg: '#E8D8CB', border: 'rgba(0,0,0,0.30)' },
        'classic-blue': { bg: '#C7DCF5', border: 'rgba(0,0,0,0.30)' },
        coral: { bg: '#FFC9C1', border: 'rgba(0,0,0,0.30)' },
        yellow: { bg: '#FDDD88', border: 'rgba(0,0,0,0.30)' },
        greenery: { bg: '#D8EF7C', border: 'rgba(0,0,0,0.30)' },
    },
    'kinopio-dark': {
        notebook: { bg: '#3d3220', border: '#8a744c', fg: '#e8dcc0' },
        magenta: { bg: '#4a2430', border: '#c4607f', fg: '#f0cdd8' },
        peach: { bg: '#3d2817', border: '#d08b57', fg: '#f0d9c4' },
        mocha: { bg: '#2f241a', border: '#a47864', fg: '#e0d4c8' },
        'classic-blue': { bg: '#1a2a3d', border: '#5b8bc4', fg: '#cfe0f0' },
        coral: { bg: '#3d1f1c', border: '#f08a7f', fg: '#f0cfc9' },
        yellow: { bg: '#3d3317', border: '#b39b4a', fg: '#f0e6b8' },
        greenery: { bg: '#223018', border: '#88b04b', fg: '#cfe6c0' },
    },
    apple: {
        notebook: { bg: '#e3d9c8', border: '#a9967b', fg: '#3a3228' },
        magenta: { bg: '#fcdfec', border: '#ff2d55', fg: '#4a1f30' },
        peach: { bg: '#ffe4d1', border: '#ff9500', fg: '#4a2c12' },
        mocha: { bg: '#e8e0d5', border: '#a2845e', fg: '#3a3228' },
        'classic-blue': { bg: '#dceafc', border: '#3579c7', fg: '#1d3a5c' },
        coral: { bg: '#fdd8d3', border: '#ff3b30', fg: '#4a1d19' },
        yellow: { bg: '#fdf2c5', border: '#ccbe00', fg: '#4a431a' },
        greenery: { bg: '#d9f2e3', border: '#34c759', fg: '#1d3d26' },
    },
    'apple-night': {
        notebook: { bg: '#3d372b', border: '#a9967b', fg: '#ece4d3' },
        magenta: { bg: '#4a2737', border: '#ff6489', fg: '#fcd5e4' },
        peach: { bg: '#4a2d1c', border: '#ffab4a', fg: '#ffe6cd' },
        mocha: { bg: '#3d3428', border: '#a2845e', fg: '#e3dbc9' },
        'classic-blue': { bg: '#274257', border: '#64a8ff', fg: '#d6eafc' },
        coral: { bg: '#4a2724', border: '#ff6961', fg: '#fcd6d3' },
        yellow: { bg: '#4a401f', border: '#d9c94a', fg: '#f5eeb8' },
        greenery: { bg: '#274234', border: '#5ad38a', fg: '#d6f2e1' },
    },
    lin: {
        notebook: { bg: '#d9d3c7', border: '#8a8375', fg: '#2a2a2a' },
        magenta: { bg: '#e0d0da', border: '#9a5b7d', fg: '#33222b' },
        peach: { bg: '#e6d6c8', border: '#a0714a', fg: '#33261a' },
        mocha: { bg: '#ddd3c8', border: '#8a6d52', fg: '#2e261d' },
        'classic-blue': { bg: '#d2dfe9', border: '#3a6ea5', fg: '#1e2e3d' },
        coral: { bg: '#e2cfc9', border: '#a5503f', fg: '#331f1c' },
        yellow: { bg: '#e6dfc0', border: '#8a7d3a', fg: '#2e2a18' },
        greenery: { bg: '#cfdbbf', border: '#5a7a3a', fg: '#1f2c16' },
    },
    'lin-dark': {
        notebook: { bg: '#332f28', border: '#8a8375', fg: '#d8d2c5' },
        magenta: { bg: '#3a2830', border: '#9a5b7d', fg: '#e0c5d5' },
        peach: { bg: '#33281c', border: '#a0714a', fg: '#e6d2b8' },
        mocha: { bg: '#2e2820', border: '#8a6d52', fg: '#d8cfc2' },
        'classic-blue': { bg: '#1f2e3d', border: '#3a6ea5', fg: '#c5d8e8' },
        coral: { bg: '#33211e', border: '#a5503f', fg: '#e2c4bd' },
        yellow: { bg: '#33301c', border: '#8a7d3a', fg: '#e3dcc0' },
        greenery: { bg: '#232c1c', border: '#5a7a3a', fg: '#cfdbc0' },
    },
    simple: {
        notebook: { bg: '#D6BFA3', border: '#8F7358' },
        magenta: { bg: '#EFAFC1', border: '#BB2649' },
        peach: { bg: '#FFDCC7', border: '#E8996B' },
        mocha: { bg: '#DCC7B8', border: '#A47864' },
        'classic-blue': { bg: '#B3CBEA', border: '#0F4C81' },
        coral: { bg: '#FFB8AE', border: '#FF6F61' },
        yellow: { bg: '#F9E880', border: '#D9BE1E' },
        greenery: { bg: '#BCD493', border: '#88B04B' },
    },
    'simple-dark': {
        notebook: { bg: '#D6BFA3', border: '#8F7358' },
        magenta: { bg: '#6B2B40', border: '#C4607F' },
        peach: { bg: '#6B4329', border: '#D08B57' },
        mocha: { bg: '#543A2B', border: '#A47864' },
        'classic-blue': { bg: '#1F3A5C', border: '#5B8BC4' },
        coral: { bg: '#6B3630', border: '#F08A7F' },
        yellow: { bg: '#5C5118', border: '#D3BC45' },
        greenery: { bg: '#3C5222', border: '#88B04B' },
    },
    shaomi: {
        notebook: { bg: '#f2e8d5', border: '#c9b382', fg: '#4a3a1e' },
        magenta: { bg: '#fde3ec', border: '#d9436f', fg: '#5a1f30' },
        peach: { bg: '#ffe9d9', border: '#ff9424', fg: '#5a3210' },
        mocha: { bg: '#efe4d8', border: '#b98a5e', fg: '#402c1c' },
        'classic-blue': { bg: '#e3edfb', border: '#2f6fb8', fg: '#1c3552' },
        coral: { bg: '#ffe1da', border: '#d0712e', fg: '#5a2508' },
        yellow: { bg: '#fff4cf', border: '#e2b60a', fg: '#4a3c08' },
        greenery: { bg: '#e3f2d9', border: '#5ab840', fg: '#1f3d14' },
    },
    'shaomi-dark': {
        notebook: { bg: '#3d3524', border: '#c9a95e', fg: '#f2e8d0' },
        magenta: { bg: '#3d2230', border: '#e05a85', fg: '#f5cede' },
        peach: { bg: '#3d2a18', border: '#ff9424', fg: '#f5ddc2' },
        mocha: { bg: '#33281e', border: '#b98a5e', fg: '#e8dccd' },
        'classic-blue': { bg: '#1e2c3d', border: '#4a8ad0', fg: '#cde0f5' },
        coral: { bg: '#3d2517', border: '#d0712e', fg: '#f5d5bc' },
        yellow: { bg: '#3d3315', border: '#e2b60a', fg: '#f5eab8' },
        greenery: { bg: '#22331a', border: '#5ab840', fg: '#cde8bb' },
    },
    miuay: {
        notebook: { bg: '#fdf3e0', border: '#d8b878', fg: '#4a3818' },
        magenta: { bg: '#ffe4f0', border: '#ff4d94', fg: '#5c1e35' },
        peach: { bg: '#ffeadb', border: '#ff8f4d', fg: '#5c3010' },
        mocha: { bg: '#f3e9df', border: '#c09068', fg: '#42301e' },
        'classic-blue': { bg: '#e5eeff', border: '#5080cb', fg: '#1f2e5c' },
        coral: { bg: '#ffe3e0', border: '#ff5f55', fg: '#5c1e1a' },
        yellow: { bg: '#fff6cf', border: '#f0c020', fg: '#4a3e08' },
        greenery: { bg: '#e6f5df', border: '#43c94d', fg: '#1e4218' },
    },
    'miuay-dark': {
        notebook: { bg: '#3a3020', border: '#d0b070', fg: '#f5ecd5' },
        magenta: { bg: '#3d2030', border: '#ff6da8', fg: '#fbd3e4' },
        peach: { bg: '#3d2617', border: '#ff9455', fg: '#fde0c5' },
        mocha: { bg: '#302620', border: '#c09068', fg: '#ecdcca' },
        'classic-blue': { bg: '#1d2840', border: '#6a94ff', fg: '#d5e2ff' },
        coral: { bg: '#3d1f1e', border: '#ff6a60', fg: '#fbd4d0' },
        yellow: { bg: '#3a3115', border: '#f0c020', fg: '#f8eec0' },
        greenery: { bg: '#1d3220', border: '#43c94d', fg: '#cceccf' },
    },
};
export const NOTE_ORDER: NoteColor[] = [
    'notebook',
    'yellow',
    'mocha',
    'greenery',
    'coral',
    'magenta',
    'peach',
];
export function notePalette(theme: ThemeId, cardsTheme?: ThemeId | null): NotePalette {
    return NOTE_PALETTES[cardsTheme ?? theme] ?? NOTE_PALETTES.tetrad;
}
export const NOTE_LABELS: Record<NoteColor, string> = {
    notebook: 'Мятная обложка',
    coral: 'Красная обложка',
    greenery: 'Зелёная обложка',
    'classic-blue': 'Синяя обложка',
    yellow: 'Жёлтый',
    mocha: 'Бежевый',
    magenta: 'Нежно-розовый',
    peach: 'Песочный',
};
export function isDrawioTheme(theme: ThemeId): boolean {
    return theme === 'academic' || theme === 'academic-light';
}
