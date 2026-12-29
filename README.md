# 🧠 EMDR Bilateral Platform

Профессиональная платформа для EMDR-терапии с билатеральной стимуляцией в реальном времени.

[![Version](https://img.shields.io/github/package-json/v/davidbugayov/bilateralbound)](package.json)
[![License](https://img.shields.io/badge/license-ISC-green.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.0.0-brightgreen.svg)](https://nodejs.org/)

## Настройка перед первой сессией

- [ДПДГ-тренажёр](https://emdrbilateral.ru/) · [Как проверить шарик на экране клиента](https://emdrbilateral.ru/dpdg-sharik)
- [Free EMDR tool](https://emdrbilateral.online/) · [Virtual light bar](https://emdrbilateral.online/emdr-light-bar) · [Check the client connection and audio](https://emdrbilateral.online/bilateral-stimulation-online)
- [Pelota EMDR](https://emdrbilateral.online/pelota-emdr) · [Guía de estimulación bilateral](https://emdrbilateral.online/estimulacion-bilateral-online)

## Обзор

Терапевт (controller) управляет движением шара через bilateral stimulation; пациент (viewer) наблюдает в реальном времени через WebSocket. Движение шара синхронизируется детерминированно — оба клиента запускают одинаковую физику локально, сервер передаёт только параметры (скорость, направление, цвет).

Если 15 минут подряд подключена только одна сторона, сервер закрывает её соединения. Отсчёт начинается с первого подключения или с ухода последней вкладки второй стороны. Возвращение второй стороны отменяет таймер. После тайм-аута для нового подключения нужно перезагрузить страницу. Пока обе стороны подключены, длительность сеанса и частота изменения настроек не ограничены этим таймером.

[Дыхательный тренажёр](https://emdrbilateral.ru/breathing) работает бесплатно без регистрации. Его можно открыть и [в Telegram](https://t.me/emdrbilateral_bot?start=breathe).

[Дизайн интерфейса и палитра](docs/design.md) — обе темы, состояния элементов, экран сессии и проверка на телефоне.

## 📡 Архитектура синхронизации

```
┌─────────────┐   WebSocket    ┌─────────────┐   WebSocket    ┌─────────────┐
│   Viewer    │ ◄───────────► │   Server    │ ◄───────────► │ Controller  │
│  (пациент)  │   state_update │  (Node.js)  │  bounce_sync  │  (терапевт) │
└─────────────┘   + bounce     └─────────────┘   (direction)  └─────────────┘
```

**Ключевой принцип**: обе стороны запускают детерминированную физику на 60Hz локально. Сервер транслирует только изменившиеся параметры (speed, direction, radius, colors, paused) 15 раз/сек. Отскоки синхронизируются через WebSocket события.

## 📁 Структура проекта

```
bilateral_bound/
├── packages/
│   ├── server-core/              # Backend (Node.js + Express + WebSocket)
│   │   └── src/
│   │       ├── controllers/      # REST API handlers
│   │       ├── network/          # WebSocket server, middleware
│   │       ├── services/         # Session, Physics, Broadcast, Subscription, Telegram bot
│   │       └── repositories/     # In-memory session storage (LRU)
│   ├── web-client/               # Frontend (Vanilla JS + webpack)
│   │   ├── src/                  # Исходники (viewer, controller, renderer, network)
│   │   └── public/               # Статика (HTML, CSS, locales, Service Worker)
│   └── shared/                   # Shared physics engine (детерминированный)
├── scripts/e2e/                  # E2E тесты (Puppeteer)
└── docs/                         # Документация
```

## 🚀 Быстрый старт

```bash
# Предварительные требования: Node.js v22+
git clone https://github.com/davidbugaev/bilateral_bound.git
cd bilateral_bound
npm install

# Запустить dev сервер (сервер + webpack watch одновременно)
npm run dev
```

Приложение: `http://localhost:3000`

## 🛠 Основные команды

```bash
npm run dev              # Dev сервер (hot-reload)
npm start                # Production сборка + запуск
npm test                 # E2E тесты
npm run lint             # ESLint
npm run format           # Prettier

# Деплой (SSH key auth)
npm run deploy:dev       # На dev.emdrbilateral.online
npm run deploy:prod      # На emdrbilateral.online + emdrbilateral.ru
```

## 🌐 Окружения

| Environment | URL                              | Branch   | Service                | Port |
| ----------- | -------------------------------- | -------- | ---------------------- | ---- |
| Development | https://dev.emdrbilateral.online | `main`   | `emdrbilateral-dev`    | 3003 |
| Production  | https://emdrbilateral.online     | `stable` | `emdrbilateral-online` | 8080 |
| Production  | https://emdrbilateral.ru         | `stable` | `emdrbilateral-ru`     | 8081 |

**Сервер**: 144.31.254.153 (u1host, Ubuntu 24.04), домены emdrbilateral.online / emdrbilateral.ru
**SSH**: `ssh -i ~/.ssh/id_rsa_emdr root@144.31.254.153`
**VPN**: StrongSwan IKEv2 (Wi-Fi) + VLESS/Xray (мобильная сеть, порт 443, маскировка кинопоиск)

## SEO и аналитика

[Как открыть отчёты в Chrome, проверить восемь языков и сравнить конверсию обоих доменов](docs/seo.md)

## Дыхание на телефоне

На главной нажмите **Дыхание** или откройте [4–7–8](https://emdrbilateral.ru/breathing?technique=478). Выберите длительность, при желании включите звук и нажмите **Начать**. При темпе в одну секунду четыре цикла 4–7–8 занимают 1 минуту 16 секунд.

Также доступны квадратное дыхание 4–4–4–4, ровное дыхание 5–5 и длинный выдох 4–6. Нажмите на круг с временем или на «•••», чтобы прокруткой выбрать от 1 до 60 минут. Кнопки на 1, 3, 5 и 10 минут доступны сразу. Таймер округляет время вверх до полного цикла. Например, для 4–7–8 при секундном счёте выбор 10 минут даёт 32 цикла за 10:08. Трёхсекундная подготовка в это время не входит. При скрытии вкладки упражнение ставится на паузу.

Кнопка **На главную** находится под логотипом BilateralBound. Из инструкций под таймером можно **вернуться к дыханию**. Техника, длительность для каждой техники, темп и звук сохраняются локально. В браузере и Telegram настройки могут различаться.

Для собственного ритма нажмите **Свой ритм** и укажите четыре фазы в счётах. Ноль пропускает задержку. В меню ☰ доступны число циклов, тема, язык и вибрация Telegram. Звезда сохраняет технику, ↻ повторяет последнюю практику. Если становится некомфортно, остановитесь и дышите как обычно.

На главном экране доступны «Перед сном» (4–7–8), «Успокоиться» (4–6) и «Сосредоточиться» (квадрат). В **Моей статистике** выберите день на графике или в календаре. История по умолчанию локальная. В Telegram включите синхронизацию на каждом устройстве. Отключение оставляет копию на сервере. Чтобы удалить общую историю, очистите её до отключения синхронизации. Избранное остаётся на устройстве. В Telegram откройте **Напоминания**, включите утро или вечер, выберите время, дни, часовой пояс, технику и нажмите **Сохранить**. Для отключения снимите обе галочки и сохраните. Раздел **Создать EMDR-сессию** выдаёт две ссылки. Отправляйте участнику только ссылку зрителя.

В меню **Звук** выберите фоновую дорожку и отдельно настройте громкость фона и сигналов дыхания. Нулевое значение выключает соответствующий канал. До старта можно послушать 15 секунд выбранной дорожки. Во время практики фон повторяется и плавно затихает в конце. Язык, выбранный в настройках Mini App, сохраняется на устройстве. В русском интерфейсе часы и минуты напоминаний выбираются в формате 00–23 и 00–59. [Источники аудио и лицензии](docs/breathing-audio.md).

См. [устройство Mini App, источники и проверку](docs/telegram-practice.md).

### SEO страницы дыхания

Для [русской](https://emdrbilateral.ru/breathing) и [английской](https://emdrbilateral.online/breathing) страниц и ещё шести языковых версий SEO уже настроено. Сервер отдаёт заголовки, описание и инструкции в HTML до запуска JavaScript.

- В `packages/web-client/public/locales/<язык>/common.json` раздел `breathing` задаёт заголовок вкладки и превью (`metaTitle`), описание (`metaDescription`), H1 (`title`) и инструкции по техникам. При изменении упражнений проверьте тексты во всех восьми локалях.
- В `packages/web-client/public/breathing.html` находятся шаблон страницы и JSON-LD. Файл `packages/server-core/src/services/LocalizationService.js` подставляет переводы, адрес основной страницы (`canonical`), языковые ссылки (`hreflang`) и данные для Open Graph, Twitter и Schema.org.
- В `packages/server-core/src/controllers/seoController.js` формируются `sitemap.xml`, `robots.txt` и `llms.txt`. В [карту сайта .ru](https://emdrbilateral.ru/sitemap.xml) входит русская версия, в [карту сайта .online](https://emdrbilateral.online/sitemap.xml) — остальные семь. Ссылки с параметрами запуска `technique`, `mini` и `go` ведут на тот же тренажёр и не требуют отдельных записей.

После изменений проверьте dev, а после публикации оба домена. Эти команды проверяют разметку и карту сайта. Фактическую индексацию проверяйте отдельно в Google Search Console и Яндекс Вебмастере.

```sh
node scripts/e2e/test-localized-home.js https://dev.emdrbilateral.online
node scripts/e2e/test-localized-home.js https://emdrbilateral.online
node scripts/e2e/test-localized-home.js https://emdrbilateral.ru
```

## Telegram-бот

В личном чате с [@emdrbilateral_bot](https://t.me/emdrbilateral_bot) отправьте `/breathe`. Кнопка **BilateralBound** рядом с полем ввода открывает Mini App. Кнопка **Быстрый старт 4–7–8** открывает упражнение со скрытым меню. Чтобы начать, нажмите **Старт**. [Ссылка на дыхание](https://t.me/emdrbilateral_bot?start=breathe) открывает то же меню без счёта на оплату.

| Команда      | Что делает бот                                                                                                             |
| ------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `/breathe`   | Предлагает открыть 4–7–8, тренажёр с сохранёнными настройками или сайт.                                                    |
| `/start`     | Открывает меню. Счёт приходит только после выбора поддержки или через платёжную ссылку.                                    |
| `/lang`      | Меняет язык бота. Доступны восемь языков. Также работает `/language`.                                                      |
| `/status`    | Показывает статус подписки. Для активной подписки указывает срок действия, число привязанных ссылок и настройку продления. |
| `/renew`     | Присылает счёт на продление действующей подписки.                                                                          |
| `/autorenew` | Включает или выключает отправку счёта в последние 24 часа подписки. Оплату нужно подтвердить вручную.                      |
| `/myid`      | Показывает ваш Telegram ID для привязки подписки на сайте.                                                                 |

### Настройка и проверка бота

По умолчанию подписка стоит 75 Telegram Stars за 30 дней. Цена задаётся через `PRICE_STARS`. Для дыхательных упражнений подписка не нужна.

- Задайте `STARS_BOT_TOKEN`, `WEBHOOK_SECRET` и `WEBHOOK_URL` в окружении сервера. В `WEBHOOK_URL` укажите базовый HTTPS-адрес без завершающего слеша. Сервер сам добавляет `/api/subscription/webhook`.
- В продакшене бот работает на `.online`. Для второго домена см. [схему общей проверки подписок](docs/shared-subscriptions.md). Dev не регистрирует webhook. Для локальных тестов используйте имитацию Bot API.
- Запустите `node packages/server-core/test/breathing-bot.test.js` для проверки кнопок и переходов без отправки сообщений в Telegram. Тест таймера запускается командой `node packages/web-client/test/breathing.test.js`.

## 🔧 Технологии

**Backend**: Node.js, Express, WebSocket (ws)
**Frontend**: Vanilla JS (ES6+), webpack, Canvas API, CSS3, Service Worker
**i18n**: 8 языков (EN, RU, DE, ES, FR, PT, JA, ZH)
**Quality**: ESLint 9, Stylelint, Prettier, E2E (Puppeteer)
**DevOps**: systemd, Nginx, Let's Encrypt, GitHub
**Payments**: Telegram Stars (XTR)
**VPN**: StrongSwan IKEv2/IPsec

## 📄 Лицензия

[ISC](LICENSE)

## 👤 Автор

**Bugaev David** — [@davidbugaev](https://github.com/davidbugaev)

---

<div align="center">
⚡ <b>BilateralBound</b> — Made with ❤️ for EMDR therapists
</div>
