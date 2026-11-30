import { DOWNLOAD_URL } from '@/lib/klaster/webdemo';

const FEATURES: { icon: string; title: string; text: string }[] = [
    { icon: '🗂️', title: 'Листы и вложенные листы', text: 'Каждый лист — бесконечный холст. Внутри листа можно открыть вложенный лист: адресная цепочка всегда показывает, где вы находитесь.' },
    { icon: '📝', title: 'Восемь типов карточек', text: 'Стикеры, документы с форматированием, списки задач, изображения с фильтрами, каталоги ссылок, объекты, субъекты и организации.' },
    { icon: '🔗', title: 'Связи между карточками', text: 'Линии со стрелками и подписи: видно, что на что ссылается, — обратные ссылки показываются в панели выбранной карточки.' },
    { icon: '✍️', title: 'Рисование от руки', text: 'Кисть с настройками толщины и цвета прямо на холсте — наброски, подчёркивания, схемы.' },
    { icon: '🧭', title: 'Орбитальное меню', text: 'Меню действий раскрывается вокруг точки нажатия: создание, навигация и адрес листа — как в играх, только для заметок.' },
    { icon: '📅', title: 'Задачи и сроки', text: 'Календарь на главном экране, повторяющиеся задачи и напоминания. Клик по задаче открывает её прямо на листе.' },
    { icon: '🎨', title: 'Темы и оформление', text: 'Множество тем, палитры карточек, выбор шрифта и кегля, масштаб интерфейса, анимации переходов.' },
    { icon: '🔎', title: 'Поиск и фильтры', text: 'Полнотекстовый поиск по всем листам и карточкам, фильтры по статусам и тегам.' },
    { icon: '↩️', title: 'Отмена и повтор', text: 'Полная история изменений листа: «Вернуть» и «Повторить» работают как в текстовом редакторе.' },
    { icon: '📦', title: 'Импорт и экспорт', text: 'Листы выгружаются в JSON-файл и загружаются обратно — перенос между браузером и полной версией.' },
    { icon: '🖼️', title: 'Миниатюры листов', text: 'Главная страница показывает живые превью листов с карточками.' },
    { icon: '⌨️', title: 'Горячие клавиши', text: 'Быстрое создание карточек, отмена, поиск — всё с клавиатуры.' },
];

const WINDOWS_ONLY: { title: string; text: string }[] = [
    { title: 'Данные на диске', text: 'Всё хранится в папке рядом с приложением, а не в браузере.' },
    { title: 'Пароль и шифрование', text: 'Приложение закрывается паролем, картинки хранятся зашифрованными.' },
    { title: 'Резервирование', text: 'Автоматическая резервная копия данных при каждом выходе.' },
    { title: 'Полная приватность', text: 'Работает полностью офлайн, ничего не уходит в сеть.' },
];

export default function DemoPage() {
    return (<main className="demo-landing">
      <style>{`
        .demo-landing {
          min-height: 100vh; background: #14120e; color: #e9e2d3;
          font: 400 16px/1.6 var(--font-golos), system-ui, sans-serif;
        }
        .demo-hero { max-width: 880px; margin: 0 auto; padding: 72px 24px 32px; text-align: center; }
        .demo-note {
          display: inline-block; margin-bottom: 24px; padding: 6px 14px;
          border: 1px solid #ffd66e55; border-radius: 999px;
          color: #ffd66e; font-size: 13px; font-weight: 600; letter-spacing: 0.06em;
        }
        .demo-title { font-size: clamp(34px, 5vw, 56px); font-weight: 700; line-height: 1.1; margin: 0 0 14px; }
        .demo-sub { font-size: 17px; color: #b9b0a0; max-width: 620px; margin: 0 auto 32px; }
        .demo-cta { display: flex; gap: 14px; justify-content: center; flex-wrap: wrap; }
        .demo-btn {
          display: inline-block; padding: 13px 26px; border-radius: 10px;
          font-weight: 600; font-size: 15px; text-decoration: none;
        }
        .demo-btn-primary { background: #e9e2d3; color: #14120e; }
        .demo-btn-primary:hover { background: #fff6e0; }
        .demo-btn-secondary { border: 1px solid #e9e2d366; color: #e9e2d3; }
        .demo-btn-secondary:hover { border-color: #e9e2d3; }
        .demo-section { max-width: 980px; margin: 0 auto; padding: 36px 24px; }
        .demo-h2 { font-size: 26px; font-weight: 700; margin: 0 0 20px; }
        .demo-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; }
        .demo-card { background: #1c1a16; border: 1px solid #ffffff14; border-radius: 12px; padding: 18px; }
        .demo-card-icon { font-size: 22px; }
        .demo-card-title { font-weight: 600; font-size: 15px; margin: 8px 0 6px; }
        .demo-card-text { font-size: 13.5px; color: #b9b0a0; margin: 0; }
        .demo-win { background: #101e14; border: 1px solid #3f7a4a55; border-radius: 12px; padding: 20px; }
        .demo-win-title { font-weight: 700; font-size: 17px; color: #8fd694; margin: 0 0 12px; }
        .demo-footer { text-align: center; color: #8a8274; font-size: 13px; padding: 40px 24px 48px; }
      `}</style>

      <section className="demo-hero">
        <div className="demo-note">ЭТО ДЕМО-ВЕРСИЯ — РАБОТАЕТ ПРЯМО В БРАУЗЕРЕ</div>
        <h1 className="demo-title">Замечательно</h1>
        <p className="demo-sub">Заметки на бесконечных холстах: карточки, списки, задачи, рисунки и связи — всё на одном листе, а листы вложены друг в друга. Ниже — что умеет приложение. Демо полностью рабочее, но данные хранятся только в вашем браузере.</p>
        <div className="demo-cta">
          <a className="demo-btn demo-btn-primary" href="./app/">Открыть демо</a>
          <a className="demo-btn demo-btn-secondary" href={DOWNLOAD_URL}>Скачать для Windows</a>
        </div>
      </section>

      <section className="demo-section">
        <h2 className="demo-h2">Что умеет</h2>
        <div className="demo-grid">
          {FEATURES.map((f) => (<div className="demo-card" key={f.title}>
            <div className="demo-card-icon">{f.icon}</div>
            <div className="demo-card-title">{f.title}</div>
            <p className="demo-card-text">{f.text}</p>
          </div>))}
        </div>
      </section>

      <section className="demo-section">
        <div className="demo-win">
          <h2 className="demo-win-title">Полная версия для Windows — дополнительно к демо</h2>
          <div className="demo-grid">
            {WINDOWS_ONLY.map((f) => (<div key={f.title}>
              <div className="demo-card-title">{f.title}</div>
              <p className="demo-card-text">{f.text}</p>
            </div>))}
          </div>
          <p style={{ color: '#b9b0a0', fontSize: 13.5, marginBottom: 0 }}>
            В демо недоступны функции оболочки: резервирование на диск, пароль и хранение данных вне браузера.
          </p>
        </div>
      </section>

      <footer className="demo-footer">
        Это демо. Полное приложение для Windows доступно по кнопке «Скачать для Windows».
      </footer>
    </main>);
}
