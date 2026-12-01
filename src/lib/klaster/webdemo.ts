// Флаг демо-сборки для веба (GitHub Pages). Включается переменной
// NEXT_PUBLIC_DEMO=1 при сборке: демо показывает баннер и прячет функции,
// которые работают только в оболочке для Windows.
export const IS_DEMO = process.env.NEXT_PUBLIC_DEMO === '1';
// Ссылка на скачивание полной версии для Windows. Обязательна при релизах;
// задаётся переменной NEXT_PUBLIC_DOWNLOAD_URL при сборке.
export const DOWNLOAD_URL = process.env.NEXT_PUBLIC_DOWNLOAD_URL || 'https://github.com/cccp50/z/releases';
