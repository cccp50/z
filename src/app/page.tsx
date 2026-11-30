import { DOWNLOAD_URL } from '@/lib/klaster/webdemo';

const GREETINGS: { from: number; to: number; text: string }[] = [
    { from: 5, to: 11.5, text: 'Доброе утро!' },
    { from: 11.5, to: 17.5, text: 'Добрый день!' },
    { from: 17.5, to: 23.5, text: 'Добрый вечер!' },
    { from: 23.5, to: 29, text: 'Доброй ночи!' },
];

function currentGreeting(): string {
    const now = new Date();
    const hours = now.getHours() + now.getMinutes() / 60;
    for (const g of GREETINGS) {
        if (hours >= g.from && hours < g.to) return g.text;
    }
    return 'Доброго времени суток!';
}

export default function DemoPage() {
    const greeting = currentGreeting();

    return (
        <main className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] font-sans antialiased selection:bg-[#0071e3] selection:text-white">
            <section className="max-w-6xl mx-auto px-6 py-32 text-center">
                <h1 className="text-7xl md:text-9xl font-medium tracking-tight mb-12 text-[#1d1d1f]">
                    {greeting}
                </h1>
                <div className="flex flex-col items-center gap-8">
                    <a
                        href="./app/"
                        className="text-4xl md:text-5xl text-[#0071e3] underline underline-offset-4 hover:text-[#0071e3] transition-colors"
                    >
                        Демо в браузере
                    </a>
                    <a
                        href={DOWNLOAD_URL}
                        className="text-4xl md:text-5xl text-[#1d1d1f] underline underline-offset-4 hover:text-[#1d1d1f] transition-colors"
                    >
                        Скачать приложение
                    </a>
                </div>
            </section>
        </main>
    );
}
