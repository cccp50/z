'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
export interface OrbitItem {
    label: string;
    action: () => void;
    active?: boolean;
    title?: string;
}
interface OrbitMenuProps {
    x: number;
    y: number;
    items: OrbitItem[];
    onClose: () => void;
    chain?: boolean;
    ariaLabel?: string;
}
const CORE_R = 26;
const GAP = 10;
export function OrbitMenu({ x, y, items, onClose, chain = false, ariaLabel = 'Меню' }: OrbitMenuProps) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState({ x, y });
    const [sizes, setSizes] = useState<{
        w: number;
        h: number;
    }[]>([]);
    const n = Math.max(1, items.length);
    const radius = useMemo(() => {
        const vh = window.innerHeight;
        const base = Math.min(205, Math.max(140, vh * 0.17));
        const grow = Math.max(0, n - 4) * 10;
        const capHeight = vh * 0.28;
        const capScreen = Math.min(window.innerWidth, window.innerHeight) / 2 - CORE_R - 70;
        return Math.max(100, Math.min(base + grow, capHeight, Math.max(capScreen, 100)));
    }, [n]);
    const angles = useMemo(() => {
        if (n === 1)
            return [-90];
        return items.map((_, i) => -90 + (360 / n) * i);
    }, [items, n]);
    const placed = useMemo(() => items.map((item, i) => {
        const a = (angles[i] * Math.PI) / 180;
        return { item, tx: Math.cos(a) * radius, ty: Math.sin(a) * radius, ang: angles[i] };
    }), [items, angles, radius]);
    useLayoutEffect(() => {
        const el = wrapRef.current;
        if (!el)
            return;
        const nodes = [...el.querySelectorAll<HTMLElement>('.orbit-item')];
        const next = nodes.map((node) => ({ w: node.offsetWidth || 110, h: node.offsetHeight || 22 }));
        setSizes((prev) => {
            const same = prev.length === next.length && prev.every((p, i) => p.w === next[i].w && p.h === next[i].h);
            return same ? prev : next;
        });
        const pad = 8;
        let minX = -CORE_R;
        let maxX = CORE_R;
        let minY = -CORE_R;
        let maxY = CORE_R;
        next.forEach((s, i) => {
            const p = placed[i];
            if (!p)
                return;
            minX = Math.min(minX, p.tx - s.w / 2);
            maxX = Math.max(maxX, p.tx + s.w / 2);
            minY = Math.min(minY, p.ty - s.h / 2);
            maxY = Math.max(maxY, p.ty + s.h / 2);
        });
        let dx = 0;
        let dy = 0;
        if (x + minX < pad)
            dx = pad - (x + minX);
        if (x + maxX > window.innerWidth - pad)
            dx = window.innerWidth - pad - (x + maxX);
        if (y + minY < pad)
            dy = pad - (y + minY);
        if (y + maxY > window.innerHeight - pad)
            dy = window.innerHeight - pad - (y + maxY);
        if (dx || dy)
            setPos({ x: x + dx, y: y + dy });
    }, [placed, x, y]);
    useEffect(() => {
        const raf = requestAnimationFrame(() => requestAnimationFrame(() => setOpen(true)));
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
            }
        };
        window.addEventListener('keydown', onKey, true);
        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener('keydown', onKey, true);
        };
    }, [onClose]);
    const lines = useMemo(() => {
        if (!placed.length)
            return [];
        const sizeOf = (i: number) => sizes[i] ?? { w: 110, h: 22 };
        const halfAlong = (i: number, ux: number, uy: number) => {
            const s = sizeOf(i);
            return Math.abs(ux) * (s.w / 2) + Math.abs(uy) * (s.h / 2);
        };
        if (!chain) {
            return placed.map((p, i) => {
                const a = (p.ang * Math.PI) / 180;
                const ux = Math.cos(a);
                const uy = Math.sin(a);
                const start = CORE_R + 4;
                const end = Math.max(start + 12, radius - halfAlong(i, ux, uy) - GAP);
                return { x: ux * start, y: uy * start, len: Math.max(12, end - start), ang: p.ang, i };
            });
        }
        return placed.map((p, i) => {
            if (i === 0) {
                const a = (p.ang * Math.PI) / 180;
                const ux = Math.cos(a);
                const uy = Math.sin(a);
                const start = CORE_R + 4;
                const end = Math.max(start + 12, radius - halfAlong(0, ux, uy) - GAP);
                return { x: ux * start, y: uy * start, len: Math.max(12, end - start), ang: p.ang, i };
            }
            const prev = placed[i - 1];
            const ax = prev.tx;
            const ay = prev.ty;
            const bx = p.tx;
            const by = p.ty;
            const dx = bx - ax;
            const dy = by - ay;
            const L = Math.hypot(dx, dy);
            if (L < 2)
                return null;
            const ux = dx / L;
            const uy = dy / L;
            const t0 = halfAlong(i - 1, ux, uy) + GAP;
            const t1 = L - halfAlong(i, ux, uy) - GAP;
            if (t1 - t0 < 10)
                return null;
            const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
            return { x: ax + ux * t0, y: ay + uy * t0, len: t1 - t0, ang, i };
        });
    }, [chain, placed, radius, sizes]);
    return (<>
      <div className={'orbit-backdrop' + (open ? ' open' : '')} style={{ '--cx': `${pos.x}px`, '--cy': `${pos.y}px` } as React.CSSProperties} onPointerDown={(e) => {
            e.preventDefault();
            onClose();
        }}/>
      <div ref={wrapRef} className={'orbit-wrap' + (open ? ' open' : '')} role="menu" aria-label={ariaLabel} style={{ left: pos.x, top: pos.y }}>
        {lines.map((l, i) => l ? (<span key={'l' + i} aria-hidden className="orbit-line" style={{
                '--x': `${l.x}px`,
                '--y': `${l.y}px`,
                '--len': `${Math.max(0, l.len)}px`,
                '--ang': `${l.ang}deg`,
                '--i': i,
            } as React.CSSProperties}/>) : null)}
        {placed.map((p, i) => (<button key={i} role="menuitem" className="orbit-item" title={p.item.title} style={{ '--tx': `${p.tx}px`, '--ty': `${p.ty}px`, '--i': i } as React.CSSProperties} onPointerDown={(e) => e.stopPropagation()} onClick={() => {
                p.item.action();
                onClose();
            }}>
            {p.item.active ? <span className="orbit-dot" aria-hidden/> : null}
            <span className="orbit-item-label">{p.item.label}</span>
          </button>))}
        <button className="orbit-core" aria-label="Закрыть меню" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}>
          <span>+</span>
        </button>
      </div>
    </>);
}
