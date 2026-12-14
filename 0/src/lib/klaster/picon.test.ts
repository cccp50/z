import { describe, expect, test } from 'bun:test';
// Проверка ассета picon (public/picons.json) — его формат кормит
// палитру иконок и DocumentGlyph; тихая поломка файла лишила бы
// приложение основной иконки.
import { isPiconRef, makePiconRef, piconName, PICON_DEFAULT } from './picon';

describe('picon-ассет и хелперы', () => {
    test('picons.json валиден: viewBox 8×8, все иконки с непустыми путями', async () => {
        const raw = await Bun.file('public/picons.json').text();
        const data = JSON.parse(raw) as {
            version: string;
            viewBox: string;
            icons: Record<string, { t?: string[]; p: string[] }>;
        };
        expect(data.viewBox).toBe('0 0 8 8');
        expect(data.version).toBe('21.12.05');
        const names = Object.keys(data.icons);
        expect(names.length).toBeGreaterThanOrEqual(700);
        for (const name of names) {
            const rec = data.icons[name];
            expect(Array.isArray(rec.p)).toBe(true);
            expect(rec.p.length).toBeGreaterThan(0);
            for (const d of rec.p) {
                expect(typeof d).toBe('string');
                expect(d.startsWith('M')).toBe(true);
            }
        }
    });
    test('дефолтная иконка документа присутствует в наборе', async () => {
        const data = await Bun.file('public/picons.json').json();
        expect(data.icons[PICON_DEFAULT]).toBeDefined();
    });
    test('хелперы ссылок round-trip', () => {
        expect(isPiconRef('picon:house')).toBe(true);
        expect(isPiconRef('picon:')).toBe(false);
        expect(isPiconRef('house')).toBe(false);
        expect(isPiconRef(undefined)).toBe(false);
        expect(piconName(makePiconRef('anchor'))).toBe('anchor');
    });
});
