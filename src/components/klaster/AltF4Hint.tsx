'use client';
import { hostAvailable, hostCall } from '@/lib/klaster/host';
import { useSyncExternalStore } from 'react';
const noopSubscribe = () => () => { };
export function AltF4Hint() {
    // Режим «под обёрткой» — константа окружения: читаем её как external store,
    // чтобы не звать hostAvailable() во время render-фазы и не расходиться с пререндером.
    const host = useSyncExternalStore(noopSubscribe, hostAvailable, () => false);
    if (!host)
        return null;
    return (<button type="button" aria-label="Закрыть приложение (Альт+Ф4)" className="altf4-hint fixed right-2 top-1.5 z-[130] select-none" style={{
            fontSize: 11,
            lineHeight: 1,
            letterSpacing: '0.08em',
            padding: '4px 6px',
            borderRadius: 6,
            color: 'var(--text-secondary)',
            opacity: 0.12,
            cursor: 'pointer',
            background: 'transparent',
            transition: 'opacity 180ms ease',
        }} onMouseEnter={(e) => (e.currentTarget.style.opacity = '0.95')} onMouseLeave={(e) => (e.currentTarget.style.opacity = '0.12')} onClick={() => {
            void hostCall('close').catch(() => { });
        }}>
      АЛЬТ+Ф4
    </button>);
}
