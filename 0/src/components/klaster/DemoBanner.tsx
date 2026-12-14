'use client';
import { useEffect } from 'react';
import { DOWNLOAD_URL, IS_DEMO } from '@/lib/klaster/webdemo';

// Верхний баннер демо-версии: предупреждение + ссылка на полную версию.
// Ставит класс is-demo на <html>: под него сдвигается шапка и холст.
// В полной сборке (NEXT_PUBLIC_DEMO!=1) не рендерится ничего.
export function DemoBanner() {
    useEffect(() => {
        if (!IS_DEMO)
            return;
        document.documentElement.classList.add('is-demo');
        return () => document.documentElement.classList.remove('is-demo');
    }, []);
    if (!IS_DEMO)
        return null;
    return (<div className="demo-banner" role="note">
      <span className="demo-banner-text">
        ЭТО ДЕМО — данные хранятся только в этом браузере. Полная версия для Windows:{' '}
        <a className="demo-banner-link" href={DOWNLOAD_URL}>СКАЧАТЬ</a>
      </span>
      <style>{`
        .demo-banner {
          position: fixed; left: 0; right: 0; top: 0; z-index: 2147483000;
          display: flex; justify-content: center; align-items: center;
          padding: 5px 12px; text-align: center;
          background: #1c1a16; color: #e9e2d3;
          font: 500 12px/1.35 var(--font-plex), system-ui, sans-serif;
          letter-spacing: 0.02em;
        }
        .demo-banner-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .demo-banner-link {
          color: #ffd66e; font-weight: 700; text-decoration: underline;
          text-underline-offset: 2px;
        }
        .demo-banner-link:hover { color: #ffe9b0; }
        html.is-demo .demo-app-h { height: calc(100vh - 26px); }
        html.is-demo .app-header { top: 26px; }
      `}</style>
    </div>);
}
