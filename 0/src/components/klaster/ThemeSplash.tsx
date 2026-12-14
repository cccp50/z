'use client';
import { useEffect, useRef, useState } from 'react';
import { selectContextTheme, useAppStore } from '@/lib/klaster/store';
import { THEME_META } from '@/lib/klaster/theme';
import type { ThemeId } from '@/lib/klaster/theme';
const SIMPLE_DOTS = { interval: 400, frames: ['.  ', '.. ', '...', '   '] };
const DOTS12 = {
    interval: 80,
    frames: [
        '⢀⠀', '⡀⠀', '⠄⠀', '⢂⠀', '⡂⠀', '⠅⠀', '⢃⠀', '⡃⠀', '⠍⠀', '⢋⠀', '⡋⠀', '⠍⠁',
        '⢋⠁', '⡋⠁', '⠍⠉', '⠋⠉', '⠋⠉', '⠉⠙', '⠉⠙', '⠉⠩', '⠈⢙', '⠈⡙', '⢈⠩', '⡀⢙',
        '⠄⡙', '⢂⠩', '⡂⢘', '⠅⡘', '⢃⠨', '⡃⢐', '⠍⡐', '⢋⠠', '⡋⢀', '⠍⡁', '⢋⠁', '⡋⠁',
        '⠍⠉', '⠋⠉', '⠋⠉', '⠉⠙', '⠉⠙', '⠉⠩', '⠈⢙', '⠈⡙', '⠈⠩', '⠀⢙', '⠀⡙', '⠀⠩',
        '⠀⢘', '⠀⡘', '⠀⠨', '⠀⢐', '⠀⡐', '⠀⠠', '⠀⢀', '⠀⡀',
    ],
};
const BOUNCING_BAR = {
    interval: 80,
    frames: ['[    ]', '[=   ]', '[==  ]', '[=== ]', '[====]', '[ ===]', '[  ==]', '[   =]', '[    ]', '[   =]', '[  ==]', '[ ===]', '[====]', '[=== ]', '[==  ]', '[=   ]'],
};
const SLIDING_DOT = { interval: 220, frames: ['·  ', ' · ', '  ·', ' · '] };
const SCAN_SHADES = { interval: 180, frames: ['░░░', '▒▒▒', '▓▓▓', '███', '▓▓▓', '▒▒▒'] };
const BLOCK_BAR = {
    interval: 120,
    frames: ['▰▱▱▱', '▰▰▱▱', '▰▰▰▱', '▰▰▰▰', '▱▰▰▰', '▱▱▰▰', '▱▱▱▰'],
};
const SPINNERS: Partial<Record<ThemeId, {
    interval: number;
    frames: string[];
}>> = {
    tetrad: { interval: 180, frames: ['·', '•', '·'] },
    'tetrad-dark': { interval: 180, frames: ['·', '•', '·'] },
    academic: SIMPLE_DOTS,
    'academic-light': SIMPLE_DOTS,
    kinopio: SLIDING_DOT,
    'kinopio-dark': SLIDING_DOT,
    lin: SCAN_SHADES,
    'lin-dark': BOUNCING_BAR,
    shaomi: DOTS12,
    'shaomi-dark': DOTS12,
    miuay: BLOCK_BAR,
    'miuay-dark': BLOCK_BAR,
    simple: { interval: 100000, frames: ['•'] },
    'simple-dark': { interval: 100000, frames: ['•'] },
};
const LEAVE_MS = 220;
export function ThemeSplash() {
    const boot = useAppStore((s) => s.themeBoot);
    const theme = useAppStore(selectContextTheme);
    const [visible, setVisible] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const [frame, setFrame] = useState(0);
    const visibleRef = useRef(visible);
    useEffect(() => {
        visibleRef.current = visible;
    }, [visible]);
    useEffect(() => {
        if (boot) {
            // Синхронизация сплэша с внешним состоянием store (themeBoot).
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setLeaving(false);
            setVisible(true);
            setFrame(0);
            return;
        }
        if (!visibleRef.current)
            return;
        setLeaving(true);
        const t = setTimeout(() => {
            setVisible(false);
            setLeaving(false);
        }, LEAVE_MS);
        return () => clearTimeout(t);
    }, [boot]);
    useEffect(() => {
        if (!visible)
            return;
        const sp = SPINNERS[theme] ?? SIMPLE_DOTS;
        const id = setInterval(() => setFrame((f) => (f + 1) % sp.frames.length), sp.interval);
        return () => clearInterval(id);
    }, [visible, theme]);
    if (!visible)
        return null;
    const sp = SPINNERS[theme] ?? SIMPLE_DOTS;
    const meta = THEME_META[theme];
    return (<div className={leaving ? 'theme-splash leaving' : 'theme-splash'} role="status" aria-live="polite">
      <div className="theme-splash-card">
        <div className="splash-spinner">{sp.frames[frame % sp.frames.length]}</div>
        <div className="splash-title">
          ВКЛЮЧАЮ {(meta?.name ?? '').toUpperCase()}
          {theme === 'kinopio' || theme === 'kinopio-dark' ? <span className="splash-dot"/> : null}
        </div>
        <div className="splash-bar"/>
      </div>
    </div>);
}
