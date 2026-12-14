'use client';
// Подписи-тултипы у иконок убраны: Hint теперь просто отдаёт детей,
// никакие всплывающие плашки не показываются.
export function Hint({ children, }: {
    label?: string;
    desc?: string;
    children: React.ReactNode;
    side?: 'top' | 'bottom' | 'left' | 'right';
}) {
    return <>{children}</>;
}
