'use client';

import { useEffect, useState } from 'react';
import { DOWNLOAD_URL } from '@/lib/klaster/webdemo';
import './landing.css';

const GREETINGS: { from: number; to: number; text: string }[] = [
    { from: 5, to: 11.5, text: 'Доброе утро!' },
    { from: 11.5, to: 17.5, text: 'Добрый день!' },
    { from: 17.5, to: 23.5, text: 'Добрый вечер!' },
    { from: 23.5, to: 29, text: 'Доброй ночи!' },
];

function currentGreeting(date: Date): string {
    const hours = date.getHours() + date.getMinutes() / 60;
    for (const g of GREETINGS) {
        if (hours >= g.from && hours < g.to) return g.text;
    }
    return 'Доброго времени суток!';
}

export default function DemoPage() {
    // Страница статическая: приветствие считаем на клиенте по часам посетителя,
    // иначе в экспорт попадёт время сборки.
    const [greeting, setGreeting] = useState('');

    useEffect(() => {
        const update = () => setGreeting(currentGreeting(new Date()));
        update();
        const id = window.setInterval(update, 60_000);
        return () => window.clearInterval(id);
    }, []);

    return (
        <main className="landing">
            <section className="landing-inner">
                <h1 className="landing-title">{greeting}</h1>

                <div className="landing-body">
                    <p className="landing-lead">
                        Предлагаю вниманию цифровые заметки: база данных из ссылок
                        и записей на бесконечных листах.
                    </p>

                    <div className="landing-principles">
                        <span className="landing-label">Принципы</span>
                        <ul className="landing-list">
                            <li>локальность,</li>
                            <li>переносимость на флешке,</li>
                            <li>удобство визуализирования самой базы.</li>
                        </ul>
                    </div>

                    <p>
                        Заметки, ссылки, какие-то схемки, списки, важные тексты,
                        картинки — всё организовано, локализовано и зашифровано
                        в одном месте без интернета, аккаунтов, регистраций, облаков.
                    </p>

                    <p className="landing-motto">Ваше цифровое убежище.</p>

                    <p>
                        Для начала посмотрите{' '}
                        <a className="landing-link" href="./app/">демо в браузере</a>.
                    </p>

                    <p>
                        Полная версия —{' '}
                        <a className="landing-link" href={DOWNLOAD_URL}>
                            портативное приложение для винды
                        </a>.
                    </p>
                </div>
            </section>
        </main>
    );
}
