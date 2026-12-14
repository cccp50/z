'use client';
// Вставка внешнего содержимого в холст: Ctrl+V и drag-and-drop.
// Картинка → карточка изображения; текст < 1000 символов → стикер,
// длиннее → документ; ссылка → карточка ссылки; файл .txt/.md → документ
// с текстом файла. Пустое место холста получает карточку по позиции.
import { useAppStore } from './store';
import { cardDefaultSize } from './types';
import { optimizeImageDataUrl } from './imageData';
import { putImage } from './imageVault';
import { toast } from '@/hooks/use-toast';

/** Порог «короткий текст = стикер, длинный = документ». */
export const NOTE_TEXT_LIMIT = 1000;
/** Маркер в системном буфере: «последним копировали карточки этого приложения». */
export const CARDS_CLIP_MARKER = 'klaster-cards-clipboard';
const MAX_TXT_BYTES = 1024 * 1024;
const MAX_IMAGE_MB = 10;

export function looksLikeUrl(text: string): boolean {
    return /^https?:\/\/\S+$/i.test(text.trim()) || /^www\.\S+$/i.test(text.trim());
}
/** Plain-текст → JSON документа (ProseMirror doc). */
export function plainTextToDoc(plain: string): string {
    const lines = plain.replace(/\r\n?/g, '\n').split('\n');
    while (lines.length && !lines[0].trim())
        lines.shift();
    while (lines.length && !lines[lines.length - 1].trim())
        lines.pop();
    const content = (lines.length ? lines : ['']).map((line) => {
        const t = line.trim();
        return t ? { type: 'paragraph', content: [{ type: 'text', text: t }] } : { type: 'paragraph' };
    });
    return JSON.stringify({ type: 'doc', content });
}
function addCard(type: 'note' | 'document' | 'link' | 'image', x: number, y: number): string | null {
    return useAppStore.getState().addCard(type, x, y);
}
/** Пропорции стикера по умолчанию (cardDefaultSize('note') = 210×150). */
const NOTE_ASPECT = 210 / 150;
const NOTE_MAX_W = 680;
const NOTE_PAD_X = 34; // паддинги 16+16 + рамка 2
const NOTE_PAD_Y = 34;
const NOTE_LINE_H = 14 * 1.45; // 14px текст, line-height 1.45
const NOTE_CHAR_W = 8.6; // средняя ширина символа при 14px (шрифт стикера моноширинный)
/** Оценка числа строк текста при переносе по заданной ширине. */
function estimateNoteLines(text: string, innerW: number): number {
    let lines = 0;
    for (const para of text.split('\n')) {
        let cur = 0;
        let n = 1;
        for (const word of para.split(/\s+/).filter(Boolean)) {
            const ww = word.length * NOTE_CHAR_W;
            if (cur > 0 && cur + NOTE_CHAR_W + ww > innerW) {
                n++;
                cur = ww;
            }
            else {
                cur += (cur > 0 ? NOTE_CHAR_W : 0) + ww;
            }
        }
        lines += n;
    }
    return lines;
}
/** Размеры стикера под текст: пропорция близка к стандартной, а не узкий столбик.
    Стикер авто-высотный, поэтому достаточно выбрать ширину; высота — оценка. */
export function noteSizeForText(text: string): { w: number; h: number } {
    const def = cardDefaultSize('note');
    const lines = estimateNoteLines(text, def.w - NOTE_PAD_X);
    if (lines <= 5)
        return def;
    // Подбираем ширину: сначала тянем её, чтобы высота соответствовала пропорции,
    // до предела NOTE_MAX_W; дальше стикер растёт вниз (это уже очень длинный текст).
    // Бисекцией ищем минимальную ширину, при которой высота текста укладывается
    // в пропорцию; шире NOTE_MAX_W не растём — дальше стикер растёт вниз.
    const heightAt = (w: number) => NOTE_PAD_Y + estimateNoteLines(text, w - NOTE_PAD_X) * NOTE_LINE_H;
    let lo = def.w;
    let hi = NOTE_MAX_W;
    if (heightAt(hi) <= hi / NOTE_ASPECT) {
        for (let i = 0; i < 18; i++) {
            const mid = (lo + hi) / 2;
            if (heightAt(mid) <= mid / NOTE_ASPECT)
                hi = mid;
            else
                lo = mid;
        }
    }
    let w = hi;
    let h = heightAt(w);
    w = Math.round(w);
    h = Math.round(Math.max(def.h, h));
    return { w, h };
}
/** Стикер с текстом. */
export function addNoteFromText(text: string, x: number, y: number): string | null {
    const st = useAppStore.getState();
    const def = cardDefaultSize('note');
    let id: string | null = null;
    // addCard + resize + move + updateData — одна транзакция (один undo-шаг).
    st.batchMutate(() => {
        id = addCard('note', x - def.w / 2, y - def.h / 2);
        if (!id)
            return;
        const size = noteSizeForText(text);
        if (size.w !== def.w || size.h !== def.h) {
            st.resizeCard(id, size.w, size.h);
            // Оставляем центр стикера в точке вставки.
            st.moveCards([id], (def.w - size.w) / 2, (def.h - size.h) / 2);
        }
        st.updateCardData(id, { kind: 'note', text, color: st.defaultNoteColor ?? 'notebook' });
    });
    return id;
}
/** Документ с текстом (ProseMirror JSON) и заголовком из первой строки. */
export function addDocumentFromText(text: string, x: number, y: number, title?: string): string | null {
    const st = useAppStore.getState();
    const def = cardDefaultSize('document');
    let id: string | null = null;
    st.batchMutate(() => {
        id = addCard('document', x - def.w / 2, y - def.h / 2);
        if (!id)
            return;
        const firstLine = title?.trim() || text.split('\n').map((s) => s.trim()).find(Boolean)?.slice(0, 60) || 'Документ';
        st.updateCardData(id, { kind: 'document', text: plainTextToDoc(text), title: firstLine });
    });
    return id;
}
/** Карточка ссылки. */
export function addLinkFromUrl(url: string, x: number, y: number): string | null {
    const st = useAppStore.getState();
    const safe = /^https?:/i.test(url) ? url : `https://${url}`;
    let host = safe;
    try {
        host = new URL(safe).hostname.replace(/^www\./, '');
    }
    catch {
        host = safe.replace(/^https?:\/\//, '');
    }
    const def = cardDefaultSize('link');
    let id: string | null = null;
    st.batchMutate(() => {
        id = addCard('link', x - def.w / 2, y - def.h / 2);
        if (!id)
            return;
        st.updateCardData(id, { kind: 'link', url: safe, title: host, description: '' });
    });
    return id;
}
/** Карточка изображения из файла/данных. */
export async function addImageFromDataUrl(dataUrl: string, x: number, y: number, alt = ''): Promise<string | null> {
    const st = useAppStore.getState();
    const src = await optimizeImageDataUrl(dataUrl);
    const ref = await putImage(src);
    const def = cardDefaultSize('image');
    let id: string | null = null;
    st.batchMutate(() => {
        id = addCard('image', x - def.w / 2, y - def.h / 2);
        if (!id)
            return;
        st.updateCardData(id, { kind: 'image', src: ref, alt, filter: null });
    });
    return id;
}
export async function addImageFromFile(file: File, x: number, y: number): Promise<string | null> {
    if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
        toast({ title: 'Изображение слишком большое', description: `Выберите файл до ${MAX_IMAGE_MB} МБ.` });
        return null;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('read'));
        reader.readAsDataURL(file);
    });
    return addImageFromDataUrl(dataUrl, x, y, file.name);
}
/** Файл .txt/.md → документ с текстом файла. */
export async function addDocumentFromFile(file: File, x: number, y: number): Promise<string | null> {
    if (file.size > MAX_TXT_BYTES) {
        toast({ title: 'Файл слишком большой', description: 'Текстовые файлы — до 1 МБ.' });
        return null;
    }
    const text = await file.text();
    const base = file.name.replace(/\.(txt|md|markdown)$/i, '');
    return addDocumentFromText(text, x, y, base || undefined);
}
/** Текст по правилам: ссылка → карточка ссылки; короткий → стикер; длинный → документ. */
export function addCardFromText(text: string, x: number, y: number): string | null {
    const t = text.replace(/\r\n?/g, '\n');
    if (looksLikeUrl(t)) {
        return addLinkFromUrl(t.trim(), x, y);
    }
    if (t.trim().length <= NOTE_TEXT_LIMIT) {
        return addNoteFromText(t, x, y);
    }
    return addDocumentFromText(t, x, y);
}
/** Ссылки из text/uri-list (может быть несколько — раскладываем лесенкой). */
export function addCardsFromUriList(list: string, x: number, y: number): number {
    const urls = list.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
    let n = 0;
    // Все ссылки из одной вставки — одна транзакция (один undo-шаг).
    useAppStore.getState().batchMutate(() => {
        urls.forEach((u, i) => {
            if (addLinkFromUrl(u, x + i * 24, y + i * 20))
                n++;
        });
    });
    return n;
}
export function isTextFile(file: File): boolean {
    return /\.(txt|md|markdown)$/i.test(file.name);
}
export function isImageFile(file: File): boolean {
    return file.type.startsWith('image/');
}
