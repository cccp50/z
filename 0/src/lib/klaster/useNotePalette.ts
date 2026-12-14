'use client';
import { selectContextTheme, useAppStore } from './store';
import { notePalette } from './theme';
import type { NotePalette, ThemeId } from './theme';
export function useNotePalette(): NotePalette {
    const theme = useAppStore(selectContextTheme);
    const mixCards = useAppStore((s) => s.simpleMix?.cards ?? null);
    return notePalette(theme, mixCards);
}
export function notePaletteWithMix(theme: ThemeId, mix: {
    cards: ThemeId | null;
} | null): NotePalette {
    return notePalette(theme, mix?.cards ?? null);
}
