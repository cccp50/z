import { useEffect, useState } from 'react';
export const IMAGE_REF_PREFIX = 'vkv1:';
const DB_NAME = 'klaster-images';
const DB_VERSION = 1;
const STORE_IMAGES = 'images';
const STORE_META = 'meta';
const KEY_SALT = 'key-salt';
const PBKDF2_ROUNDS = 210000;
const CACHE_LIMIT = 120;
const THUMB_CACHE_LIMIT = 240;
const THUMB_SUFFIX = '.t';
const THUMB_SIDE = 512;
type ImageRecord = {
    id: string;
    iv: number[];
    data: ArrayBuffer;
    mime: string;
    createdAt: number;
};
let dbPromise: Promise<IDBDatabase> | null = null;
let cryptoKey: CryptoKey | null = null;
let keyMode: 'none' | 'local' | 'password' = 'none';
const cache = new Map<string, string>();
const thumbCache = new Map<string, string>();
const thumbPending = new Map<string, Promise<string | null>>();
const pending = new Map<string, Promise<string | null>>();
const listeners = new Set<(ref: string) => void>();
function isRef(src: unknown): src is string {
    return typeof src === 'string' && src.startsWith(IMAGE_REF_PREFIX) && src.length > IMAGE_REF_PREFIX.length;
}
function refId(ref: string): string {
    return ref.slice(IMAGE_REF_PREFIX.length);
}
// LRU по порядку вставки Map: свежие записи в конце, старшие вытесняем.
function lruPut(map: Map<string, string>, key: string, value: string, limit: number): void {
    map.delete(key);
    map.set(key, value);
    while (map.size > limit) {
        const oldest = map.keys().next().value;
        if (oldest === undefined)
            break;
        map.delete(oldest);
    }
}
function lruGet(map: Map<string, string>, key: string): string | undefined {
    const hit = map.get(key);
    if (hit !== undefined) {
        map.delete(key);
        map.set(key, hit);
    }
    return hit;
}
function openDb(): Promise<IDBDatabase> {
    dbPromise ??= new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_IMAGES))
                db.createObjectStore(STORE_IMAGES, { keyPath: 'id' });
            if (!db.objectStoreNames.contains(STORE_META))
                db.createObjectStore(STORE_META);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
            dbPromise = null;
            reject(req.error ?? new Error('IndexedDB недоступен'));
        };
    });
    return dbPromise;
}
function tx<T>(store: string, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return openDb().then((db) => new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('Ошибка хранилища картинок'));
    }));
}
export async function setImageKeyFromPassword(pass: string): Promise<void> {
    if (typeof crypto?.subtle === 'undefined' || typeof indexedDB === 'undefined')
        return;
    const raw = new TextEncoder().encode(pass);
    const base = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
    let salt: number[] | undefined;
    salt = (await tx<number[]>(STORE_META, 'readonly', (s) => s.get(KEY_SALT))) as number[] | undefined;
    if (!salt || !salt.length) {
        salt = [...crypto.getRandomValues(new Uint8Array(16))];
        await tx(STORE_META, 'readwrite', (s) => s.put(salt, KEY_SALT));
    }
    cryptoKey = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: new Uint8Array(salt), iterations: PBKDF2_ROUNDS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    keyMode = 'password';
    cache.clear();
    thumbCache.clear();
    pending.clear();
    thumbPending.clear();
}
// ── Локальный ключ (браузер без пароля) ──
// Раньше в демо-режиме картинки оставались data:URL прямо в JSON состояния:
// localStorage (~5 МБ) быстро переполнялся, и после перезайхода карточка
// выживала, а изображение — нет. Теперь и без пароля картинки уходят в
// IndexedDB (сотни МБ квоты), зашифрованные локальным случайным ключом:
// блок и картинка переживают перезапуск вместе.
const KEY_LOCAL_SEED = 'local-key-seed';
export async function ensureLocalImageKey(): Promise<void> {
    if (cryptoKey !== null)
        return;
    if (typeof crypto?.subtle === 'undefined' || typeof indexedDB === 'undefined')
        return;
    try {
        let seedHex = await tx<string | undefined>(STORE_META, 'readonly', (s) => s.get(KEY_LOCAL_SEED));
        if (typeof seedHex !== 'string' || seedHex.length !== 64) {
            const bytes = crypto.getRandomValues(new Uint8Array(32));
            seedHex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
            await tx(STORE_META, 'readwrite', (s) => s.put(seedHex, KEY_LOCAL_SEED));
        }
        const raw = new Uint8Array(32);
        for (let i = 0; i < 32; i++)
            raw[i] = parseInt(seedHex.slice(i * 2, i * 2 + 2), 16);
        cryptoKey = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        keyMode = 'local';
    }
    catch (e) {
        // IndexedDB недоступен (приватный режим и т.п.): остаёмся на inline data:URL.
        console.warn('imageVault: локальный ключ не создан', e);
    }
}
export function imageVaultMode(): 'none' | 'local' | 'password' {
    return keyMode;
}
export function imageVaultActive(): boolean {
    return cryptoKey !== null;
}
function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return `data:${mime};base64,${btoa(bin)}`;
}
export async function putImage(dataUrl: string): Promise<string> {
    if (!imageVaultActive() || !dataUrl.startsWith('data:image/'))
        return dataUrl;
    // Ошибки крипто/IndexedDB НЕ глотаем: тихий фолбэк на dataUrl положил бы
    // картинку прямо в JSON состояния (а значит в vault) — вызывающий код
    // решает сам, как деградировать (toast для загрузки, warn для импорта).
    const comma = dataUrl.indexOf(',');
    const header = dataUrl.slice(0, comma);
    const mime = header.slice(5, header.indexOf(';')) || 'image/png';
    const bin = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++)
        bytes[i] = bin.charCodeAt(i);
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    const id = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const ref = IMAGE_REF_PREFIX + id;
    const existing = await tx<ImageRecord | undefined>(STORE_IMAGES, 'readonly', (s) => s.get(id));
    if (existing) {
        lruPut(cache, ref, dataUrl, CACHE_LIMIT);
        return ref;
    }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const enc = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey!, bytes);
    const rec: ImageRecord = { id, iv: [...iv], data: enc, mime, createdAt: Date.now() };
    await tx(STORE_IMAGES, 'readwrite', (s) => s.put(rec));
    lruPut(cache, ref, dataUrl, CACHE_LIMIT);
    void generateThumb(id, dataUrl);
    return ref;
}
async function generateThumb(id: string, dataUrl: string): Promise<void> {
    try {
        if (thumbCache.has(IMAGE_REF_PREFIX + id))
            return;
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.decoding = 'async';
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Не удалось прочитать изображение'));
            el.src = dataUrl;
        });
        const nw = img.naturalWidth || img.width;
        const nh = img.naturalHeight || img.height;
        if (!nw || !nh)
            return;
        const scale = Math.min(1, THUMB_SIDE / Math.max(nw, nh));
        const w = Math.max(1, Math.round(nw * scale));
        const h = Math.max(1, Math.round(nh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx)
            return;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        const out = canvas.toDataURL('image/webp', 0.8);
        const comma = out.indexOf(',');
        const mime = out.slice(5, out.indexOf(';')) || 'image/png';
        const bin = atob(out.slice(comma + 1));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++)
            bytes[i] = bin.charCodeAt(i);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const enc = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey!, bytes);
        const rec: ImageRecord = { id: id + THUMB_SUFFIX, iv: [...iv], data: enc, mime, createdAt: Date.now() };
        await tx(STORE_IMAGES, 'readwrite', (s) => s.put(rec));
        lruPut(thumbCache, IMAGE_REF_PREFIX + id, out, THUMB_CACHE_LIMIT);
    }
    catch (e) {
        console.warn('imageVault: миниатюра не создана', id, e);
    }
}
export async function getThumb(ref: string): Promise<string | null> {
    const hit = lruGet(thumbCache, ref);
    if (hit)
        return hit;
    if (!isRef(ref) || !imageVaultActive())
        return null;
    const id = refId(ref);
    const inflight = thumbPending.get(id);
    if (inflight)
        return inflight;
    const job = (async () => {
        try {
            const rec = await tx<ImageRecord | undefined>(STORE_IMAGES, 'readonly', (s) => s.get(id + THUMB_SUFFIX));
            if (rec) {
                const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(rec.iv) }, cryptoKey!, rec.data);
                const url = bytesToDataUrl(new Uint8Array(plain), rec.mime || 'image/png');
                lruPut(thumbCache, ref, url, THUMB_CACHE_LIMIT);
                return url;
            }
            const full = await getImage(ref);
            if (!full)
                return null;
            await generateThumb(id, full);
            return thumbCache.get(ref) ?? null;
        }
        catch (e) {
            console.warn('imageVault: миниатюра не прочитана', ref, e);
            return null;
        }
        finally {
            thumbPending.delete(id);
        }
    })();
    thumbPending.set(id, job);
    return job;
}
export function useVaultThumb(src: string | undefined | null): string | undefined {
    // skipFetch: полный битмап не тащим, пока не понадобился сам —
    // иначе LOD-миниатюры не экономят ничего.
    const full = useVaultImage(src, { skipFetch: true });
    const isThumbable = isRef(src ?? '');
    const [thumb, setThumb] = useState<string | null>(null);
    useEffect(() => {
        if (!isThumbable)
            return;
        let alive = true;
        void getThumb(src as string).then((url) => {
            if (alive)
                setThumb(url);
        });
        return () => {
            alive = false;
        };
    }, [isThumbable, src]);
    if (!isThumbable)
        return full;
    return thumb ?? full;
}
export async function getImage(ref: string): Promise<string | null> {
    if (!isRef(ref))
        return ref || null;
    const hit = lruGet(cache, ref);
    if (hit)
        return hit;
    if (!imageVaultActive())
        return null;
    const id = refId(ref);
    const inflight = pending.get(id);
    if (inflight)
        return inflight;
    const job = (async () => {
        try {
            const rec = await tx<ImageRecord | undefined>(STORE_IMAGES, 'readonly', (s) => s.get(id));
            if (!rec)
                return null;
            const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(rec.iv) }, cryptoKey!, rec.data);
            const url = bytesToDataUrl(new Uint8Array(plain), rec.mime || 'image/png');
            lruPut(cache, ref, url, CACHE_LIMIT);
            for (const fn of listeners)
                fn(ref);
            return url;
        }
        catch (e) {
            console.warn('imageVault: картинка не прочитана', ref, e);
            return null;
        }
        finally {
            pending.delete(id);
        }
    })();
    pending.set(id, job);
    return job;
}
export function onImageResolved(fn: (ref: string) => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
}
type AnyCard = {
    data?: Record<string, unknown>;
};
function imageDataFields(card: unknown): Record<string, unknown> | null {
    const d = (card as AnyCard | undefined)?.data;
    if (!d || typeof d !== 'object')
        return null;
    if (d.kind !== 'image' && d.kind !== 'subject' && d.kind !== 'object')
        return null;
    return d;
}
export async function extractImagesToVault(boards: Record<string, {
    cards?: unknown[];
}>): Promise<boolean> {
    if (!imageVaultActive())
        return false;
    let changed = false;
    for (const b of Object.values(boards)) {
        for (const c of b.cards ?? []) {
            const d = imageDataFields(c);
            if (!d)
                continue;
            for (const field of ['src', 'srcOriginal', 'photo'] as const) {
                const v = d[field];
                if (typeof v === 'string' && v.startsWith('data:image/')) {
                    try {
                        d[field] = await putImage(v);
                    }
                    catch (e) {
                        // Хранилище недоступно: оставляем dataUrl в JSON (данные
                        // не теряются), но сигнализируем — файл может вырасти.
                        console.warn('imageVault: картинка не перенесена в vault', e);
                    }
                    if (d[field] !== v)
                        changed = true;
                }
            }
        }
    }
    return changed;
}
export async function restoreImagesForExport(boards: Record<string, {
    cards?: unknown[];
}>): Promise<boolean> {
    let restored = false;
    for (const b of Object.values(boards)) {
        for (const c of b.cards ?? []) {
            const d = imageDataFields(c);
            if (!d)
                continue;
            for (const field of ['src', 'srcOriginal', 'photo'] as const) {
                const v = d[field];
                if (typeof v === 'string' && isRef(v)) {
                    const url = await getImage(v);
                    if (url) {
                        d[field] = url;
                        restored = true;
                    }
                    else {
                        delete d[field];
                    }
                }
            }
        }
    }
    return restored;
}
export async function pruneImages(referenced: Set<string>): Promise<void> {
    if (!imageVaultActive())
        return;
    try {
        const db = await openDb();
        const all = await new Promise<IDBValidKey[]>((resolve, reject) => {
            const t = db.transaction(STORE_IMAGES, 'readonly');
            const req = t.objectStore(STORE_IMAGES).getAllKeys();
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error ?? new Error('Ошибка хранилища картинок'));
        });
        const stale = all
            .map((k) => String(k))
            .filter((id) => !referenced.has(IMAGE_REF_PREFIX + id) && !referenced.has(IMAGE_REF_PREFIX + id.replace(/\.t$/, '')));
        if (!stale.length)
            return;
        const t = db.transaction(STORE_IMAGES, 'readwrite');
        const store = t.objectStore(STORE_IMAGES);
        for (const id of stale)
            store.delete(id);
    }
    catch (e) {
        console.warn('imageVault: очистка неактуальных картинок не удалась', e);
    }
}
export function useVaultImage(src: string | undefined | null, opts?: {
    skipFetch?: boolean;
}): string | undefined {
    const ref = isRef(src) ? src : null;
    const resolved = ref ? cache.get(ref) : (src ?? undefined);
    const [tick, setTick] = useState(0);
    useEffect(() => {
        if (!ref)
            return;
        let alive = true;
        const off = onImageResolved((r) => {
            if (alive && r === ref)
                setTick((t) => t + 1);
        });
        // skipFetch: подписка на кэш без запуска расшифровки полного битмапа —
        // так миниатюра не тянет за собой полный размер.
        if (!opts?.skipFetch)
            void getImage(ref);
        return () => {
            alive = false;
            off();
        };
    }, [ref, opts?.skipFetch, tick]);
    void tick;
    return resolved;
}
