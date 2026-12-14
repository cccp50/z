'use client';
import { useEffect, useState } from 'react';
export function OrbitWarmup() {
    const [on, setOn] = useState(false);
    useEffect(() => {
        const raf = requestAnimationFrame(() => requestAnimationFrame(() => setOn(true)));
        return () => cancelAnimationFrame(raf);
    }, []);
    return (<div className="orbit-warmup" aria-hidden>
      <div className={'orbit-backdrop' + (on ? ' open' : '')} style={{ '--cx': '50%', '--cy': '50%' } as React.CSSProperties}/>
      <div className={'orbit-wrap' + (on ? ' open' : '')} role="presentation" style={{ left: '50%', top: '50%' }}>
        <span aria-hidden className="orbit-line" style={{ '--x': '0px', '--y': '0px', '--len': '110px', '--ang': '-38deg', '--i': 0 } as React.CSSProperties}/>
        <span aria-hidden className="orbit-line" style={{ '--x': '0px', '--y': '0px', '--len': '110px', '--ang': '52deg', '--i': 1 } as React.CSSProperties}/>
        <button tabIndex={-1} className="orbit-item" style={{ '--tx': '96px', '--ty': '-74px', '--i': 0 } as React.CSSProperties}>
          <span className="orbit-item-label">Стикер</span>
        </button>
        <button tabIndex={-1} className="orbit-item" style={{ '--tx': '68px', '--ty': '90px', '--i': 1 } as React.CSSProperties}>
          <span className="orbit-item-label">Центрировать</span>
        </button>
        <button tabIndex={-1} className="orbit-core">
          <span>+</span>
        </button>
      </div>

      <div className="orbit-warmup-glass"/>
    </div>);
}
