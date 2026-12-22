# BilateralBound в Telegram

## Решения для телефона

[Huawei](https://consumer.huawei.com/en/support/content/en-us00737155/) показывает итог после упражнения. [Apple Mindfulness](https://support.apple.com/en-ae/guide/watch/apd371dfe3d7/watchos) связывает увеличение фигуры со вдохом, [Calm](https://support.calm.com/hc/en-us/articles/360000069973-Calm-Breathing-Exercises-How-to-Adjust-Speed-Timers-Haptics-Vibrations) позволяет менять темп и подсказки. У [Breathwrk](https://www.breathwrk.com/generalfaqs) и [Headspace](https://www.headspace.com/content/topics/videos-and-more/3) изучены короткие практики. Поэтому начало расположено над настройками, подсказки включаются отдельно, а на экране результата остаются длительность и циклы. Пульс и лечебный эффект приложение не оценивает.

Схема 4–7–8 и четыре начальных цикла сверены с [Cleveland Clinic](https://health.clevelandclinic.org/4-7-8-breathing). Принцип комфортного дыхания без усилий приведён в [рекомендациях NHS](https://www.nhs.uk/mental-health/self-help/guides-tools-and-activities/breathing-exercises-for-stress/). Свободный ритм задаёт пользователь.

## Потоки

- Единая страница /breathing и BreathingEngine. Параметр technique выбирает 478, box, equal, long или custom. При выбранной технике go=1 скрывает меню. Чтобы начать упражнение, нажмите «Старт». Пользовательский ритм берётся с текущего устройства. Кнопка меню использует mini=1. Если WebView блокирует аудио, нажмите «Звук». После ухода в фон нужно нажать «Продолжить».
- [Mini Apps](https://core.telegram.org/bots/webapps) и [Bot API](https://core.telegram.org/bots/api#setchatmenubutton). Только процесс с WEBHOOK_URL=https://emdrbilateral.online и выключенным тестовым режимом управляет ботом. Один webhook обслуживает платежи и напоминания. /lang обновляет кнопку личного чата и язык расписания. Локализация меню и таймера берётся из одного раздела breathing в восьми common.json. В Telegram сначала применяется выбор пользователя в настройках тренажёра на этом устройстве, затем lang из ссылки и локаль Telegram. Смена языка в браузере сохраняется для открытий без lang. Ссылки breathe\_\_lang_XX обрабатываются до платёжных ссылок.
- В BotFather выберите /mybots → @emdrbilateral_bot → Bot Settings → Configure Mini App → Enable Mini App. Укажите https://emdrbilateral.online/breathing?mini=1 и выберите обычную высоту. Это добавляет запуск из профиля. Кнопку чата настраивает сервер через setChatMenuButton.
- POST /api/practice/reminders принимает initData в JSON с CSRF-заголовком. Без prefs читает настройки. При записи нужны zone (IANA), lang и два slots с enabled, time (HH:mm), days (0 = воскресенье), method. Идентификатор берётся из проверенной подписи через TelegramAuthService. initDataUnsafe используется только для интерфейса и разделения локальных настроек. История агрегирована по локальной дате и технике. Время подготовки исключено. Неделя начинается в понедельник.
- Бесплатные ссылки создаёт POST /api/session. Для отправки через Telegram используется только /s/. Существующие проверки подписок и WebSocket остаются прежними.

## Эксплуатация

При согласии на синхронизацию POST /api/practice/history использует ту же проверку Telegram и CSRF. В reminders.sqlite таблица practice_days содержит суммы по устройству, дате и технике. Клиент отправляет только свои счётчики при запуске, завершении занятия и открытии статистики. Ответ содержит суммы остальных устройств. После очистки practice_epochs меняет поколение, и при следующей синхронизации устройства сбрасывают старую историю, включая ещё не отправленные занятия. Архивные копии удаляются по графику ниже.

Для node:sqlite используйте Node 22.13+ или современную LTS. Один процесс проверяет расписания каждые 15 секунд. В DATA_DIR/reminders.sqlite хранятся Telegram ID, расписание, язык и по одной записи доставки на слот. Миграция использует PRAGMA user_version. Дата фиксируется до обращения к Telegram, повторные callback отклоняются. При сбое сети возможен пропуск, догоняющих рассылок нет. При отключении обоих слотов записи удаляются.

Запускайте ежедневно от владельца сервиса:

```sh
python3 scripts/backup-reminders.py packages/server-core/data/reminders.sqlite /var/backups/bilateral-reminders
```

Скрипт проверяет целостность и оставляет семь копий. Для восстановления остановите сервис, когда оба счётчика currentWsViewers и currentWsControllers равны нулю, сохраните текущую БД, восстановите копию с правами 0600 владельца сервиса и проверьте /health. Учитывайте изменения согласий после даты копии до включения отправки.

## Проверки

```sh
npm run test:unit
node scripts/e2e/test-reminder-api.js
node scripts/e2e/test-shared-subscriptions.js
SDK_TEST=1 node scripts/e2e/practice.js http://localhost:3000
```

SDK_TEST загружает официальный SDK с синтетическим запуском, перехватывает API расписания в браузере и проверяет BackButton и уход в фон. SHOTS задаёт существующий каталог снимков. Тест авторизации запускает изолированный процесс с временным ключом и отключёнными исходящими вызовами Bot API.
