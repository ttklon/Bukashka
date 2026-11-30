# BUBS DROP

Кейсы Counter-Strike 2: каталог, открытие с рулеткой, апгрейд, раскладки, баттлы 2–4 игроков, бонусы, профиль
с историей, продажа,
приём скинов из Steam, вывод и проверяемая честность. Вход — Steam OpenID, деньги — ЮKassa, лента — только
реальные дропы. Без ключей провайдера касса честно говорит «оплата недоступна», а не имитирует зачисление.

```
Сайт (preview)      → порт 3000  · Fastify + React
Приёмка видео       → порт 4000  · http://<host>:4000
```

## Что уже работает

- 42 кейса и 2 508 предметов из игры, картинки — Steam CDN, шансы — официальные Valve (79,92 / 15,98 / 3,20 / 0,64 / 0,26%).
- Открытие кейса: серверный ролл по HMAC-SHA256, рулетка на 62 слота, тактильный звук на каждом слоте, экран результата.
- Мультиоткрытие ×2/×3/×5 одной кнопкой: сетка дропов, суммарная стоимость, «продать всё».
- Валюта «капли»: пополнение рублями 1:1 через ЮKassa, обратного обмена нет — вывести можно только скины.
- **Апгрейд** (`/upgrade`): набор до 4 предметов, цель из каталога или множители ×1.5…×50, шанс = набор ÷ цена
  цели (1–90%), кольцевой индикатор, серверный HMAC-ролл с контекстом `upgrade:targetId`, идемпотентность по ключу.
- **Раскладки** (`/contract`): от 3 до 10 предметов в один, вилка 60–120 % от суммы (в среднем 90 %), ролл через
  HMAC с контекстом `contract:stakeValue`, результат сразу в инвентаре.
- **Баттлы** (`/battles`): лобби на 2–4 игрока, ставка = цена кейса, победитель забирает все скины. Сид создаётся
  при открытии лобби, его хеш виден до финала, списки и результаты обновляются по SSE; отмена возвращает ставку.
- **Бонусы** (`/bonus`): капля дня 150 с живым таймером, промокоды `BUBS150 / DROP500 / KAPLYA1000`, список
  использованных; бонусы к депозиту честно помечены «после подключения платежей».
- **Админка** (`/admin`): сводка, воронка «профили → пополнили → играли → вывели», деньги (ставки/выдача/маржа),
  график ставок за 14 дней, поиск пользователей, корректировка баланса с аудитом, блокировки, KYC, очереди.
  Для бухгалтерии — выгрузки CSV: леджер за период и все заявки на вывод (BOM + `;`, открываются в Excel). Доступ по
  заголовку `x-admin-token`, сверка с `ADMIN_TOKEN` через timing-safe compare; без переменной раздел выключен.
  На preview токен — `bubs-admin-demo`, на VPS задайте свой.
- **Пополнение** (`/deposit`): реальный счёт ЮKassa (СБП и карты РФ), возврат на сайт, вебхук с перепроверкой
  платежа через API провайдера, идемпотентное зачисление и леджер операций. Без ключей магазина кнопка
  отключена и объясняет почему.
- **Скины из Steam** (`/deposit` → «Скины»): чтение публичного инвентаря CS2, оценка по каталогу, заявка до 20
  предметов и подтверждение обмена в админке — предметы попадают в инвентарь только после проверки.
- **Ответственная игра**: дневной лимит трат и отдельный лимит проигрыша (траты минус продажи, по UTC),
  пауза 24 ч / 7 / 30 дней / 6 месяцев без досрочного снятия, блокировка игры и пополнений на время паузы.
- **Проверка реальности**: раз в 30/60/120 минут (настройка в профиле) окно показывает время на сайте, траты и
  проигрыш за день и предлагает паузу на сутки; отказы по лимитам считаются в `/metrics`.
- **KYC-порог**: вывод предметов дороже `KYC_THRESHOLD` требует ручной проверки личности — заявка из профиля,
  решение в админке, уведомление и аудит; мелкие предметы по-прежнему продаются на баланс.
- **Леджер**: каждая операция с балансом пишется строкой с остатком — видно в профиле и в истории.
- **Уведомления**: колокольчик с пополнениями, выводами, ответами поддержки и реферальными бонусами.
- **Поддержка**: обращения с перепиской прямо в профиле, очередь и ответы в админке.
- **Рефералка**: `/?ref=код`, 5% от первого пополнения приглашённого в леджер.
- **2FA админки**: `ADMIN_TOTP_SECRET` (RFC 6238), cookie-сессия на 8 часов.
- **Антифрод-флаги**: общие IP, депозиты/выводы за 24 часа, очередь — в карточке пользователя.
- **Метрики**: `/metrics` в формате Prometheus — запросы, ошибки, игры, баттлы, очереди и баланс; с `METRICS_TOKEN`
  только по токену, без него — открытые агрегаты без персональных данных.
- **Поиск**: `Ctrl/Cmd+K` или `/` — кейсы и скины с переходом в кейс или на апгрейд с целью.
- **Топ дропов** (`/top`): сутки / неделя / месяц, только скины, которые ещё в инвентаре; каждая строка ведёт
  на публичную страницу предмета.
- **Публичный дроп** (`/drop/<uid>`): постоянная ссылка на выбитый предмет с OG-картинкой для соцсетей, кнопка
  «Поделиться» в окне результата; страница живёт, пока предмет в инвентаре.
- **Данные**: экспорт операций в CSV, удаление персональных данных (имя, аватар, Steam ID, Trade URL) с сохранением
  финансовых записей; напоминание о часовой сессии.
- **PWA**: `manifest.webmanifest`, иконки 192/512, standalone-режим и safe-area на iOS — сайт ставится на домашний
  экран без отдельного приложения.
- **Правила** (`/legal`): капли и курс, вывод скинами, 18+, трейд-лок, отношение к Valve, данные и
  самоисключение — без «юридического тумана».
- **Профиль** (`/inventory`): статистические плитки, Trade URL с проверкой формата, история операций с фильтрами
  по типу, бейджи износа, продажа за 90% зелёной кнопкой.
- SEO: серверные title/description/OG для кейсов, канонические ссылки, `sitemap.xml` и `robots.txt`.
- Проверяемая честность: хеш серверного сида до игры, клиентский сид, nonce, ротация с раскрытием, страница с формулой.
- Live-лента реальных дропов через SSE (без ботов и накруток), идемпотентные открытие/апгрейд/раскладка, баттлы на общем SSE,
  rate-limit, CSP, безопасные cookies, graceful shutdown.
- Безопасность: CSP с `frame-ancestors 'none'`, HSTS в проде, `X-Frame-Options`, COOP, проверка Origin и
  `Sec-Fetch-Site` на всех изменяющих запросах (вебхуки без Origin проходят отдельную проверку платежа).
- Цена предмета = снимок рынка × коэффициент износа; `npm run sync-prices` обновляет `data/prices.json` из
  Steam Market (последовательно, с resume), без снимка работает честная оценка по редкости с пометкой `estimate`.

## Установка на VPS

Пошагово — [`docs/DEPLOY.md`](docs/DEPLOY.md): DNS, Docker Compose с Caddy и HTTPS, альтернатива systemd, бэкапы,
Steam-вход, админка и чек-лист приёмки. Всё, что нужно, лежит в `deploy/`.

```bash
cd /opt && git clone <repo> bubs-drop && cd bubs-drop
cp deploy/.env.example deploy/.env && nano deploy/.env     # домен, ADMIN_TOKEN
docker compose -f deploy/docker-compose.yml up -d --build
```

## Быстрый старт

```bash
npm install
npm run build          # web → dist
npm start              # http://localhost:3000
npm run ingest         # http://localhost:4000 — приёмка видео референса
npm run typecheck
npm test               # node:test: ролл, каталог, леджер
npm run verify         # typecheck + тесты + production build
SMOKE_URL=http://127.0.0.1:3000 SMOKE_ADMIN_TOKEN=... npm run smoke  # сквозной сценарий на живом сервере
npm run loadtest -- --url http://localhost:3000 --seconds 10 --concurrency 20
npm run loadtest -- --play --users 24 --seconds 10   # открытия кейсов, нужен DEV_LOGIN=on
```

Переменные окружения: `PORT`,`HOST`,`STATE_PATH`,`LOG_LEVEL`,`PUBLIC_URL`,`STEAM_REALM`,`STEAM_API_KEY`,
`YOOKASSA_SHOP_ID`,`YOOKASSA_SECRET_KEY`,`ADMIN_TOKEN`,`ADMIN_NAME`,`UPGRADE_EDGE`,`WITHDRAW_MIN`,
`WITHDRAW_MAX_ACTIVE`,`WITHDRAW_HOLD_HOURS`,`WITHDRAW_MIN_DEPOSIT`,`INGEST_PORT`,`ADMIN_TOTP_SECRET`,
`DEPOSIT_BONUS_PERCENT`,`DEPOSIT_BONUS_MAX`,`YOOKASSA_WEBHOOK_IPS`,`YOOKASSA_WEBHOOK_UA`,`TRUST_PROXY`,`BATTLE_COUNTDOWN_MS`,`BATTLE_STEP_MS`,`COMPRESSION`,`STORE_DRIVER`,`DATABASE_URL`,`DATABASE_POOL`,`DATABASE_SSL`,`REDIS_URL`,`REDIS_CHANNEL`,`SSE_MAX_CLIENTS`,`SSE_MAX_PER_IP`,`SSE_MAX_BUFFERED`.
`DEV_LOGIN=on` включает тестовый вход только при `NODE_ENV!=production`.

Хранилище: по умолчанию JSON-файл (`STATE_PATH`). Postgres включается `STORE_DRIVER=postgres` +
`DATABASE_URL`, схема накатывается `npm run db:migrate` (идемпотентно, `--dry` для проверки). Подробности —
[`docs/DEPLOY.md`](docs/DEPLOY.md#хранилище-postgres).

Маршруты приложения: `/` каталог · `/case/:id` кейс · `/upgrade` · `/contract` · `/bonus` · `/inventory` · `/deposit` · `/battles` · `/battle/:id` · `/fair` (проверка ролла в браузере) · `/how` · `/legal` · `/admin`.

API: `/api/cases`, `/api/cases/:id`, `/api/cases/:id/open`, `/api/upgrade`, `/api/items`, `/api/items/nearest`,
`/api/bonus`, `/api/bonus/daily`, `/api/bonus/promo`, `/api/me`, `/api/me/trade-url`, `/api/fair`,
`/api/withdrawals`, `/api/withdrawals/:id/cancel`, `/api/inventory/:uid/withdraw`, `/api/contract`,
`/api/cases/:id/open-batch`,
`/api/wallet/invoices`, `/api/wallet/webhook`, `/api/steam/inventory`, `/api/deposits`,
`/api/me/limits`, `/api/me/self-exclusion`, `/api/notifications`, `/api/support/tickets`, `/api/items/:id`, `/metrics`,
`/api/me/referral`, `/api/referral/track`, `/api/auth/dev` (только dev),
`/api/admin/overview`, `/api/admin/users`, `/api/admin/users/:id/{adjust,block}`, `/api/admin/audit`,
`/api/admin/deposits`, `/api/admin/deposits/:id/{accept,reject}`, `/api/admin/invoices`,
`/api/admin/tickets`, `/api/admin/session` (2FA),
`/api/inventory/:uid/sell`, `/api/inventory/sell-batch`, `/api/battles/join` (по коду приватного лобби), `/api/admin/ledger/{reconcile,backfill}`, `/api/admin/promos`, `/api/admin/users/:id/sessions/revoke`, `/api/feed`, `/api/feed/stream` (SSE), `/api/stats`.

## Структура

```
src/shared/      типы контракта, каталог, экономика, provably-fair RNG
src/server/      Fastify API, статика, SSE, сессии, хранилище (JSON или Postgres)
src/web/         React-приложение: шапка, страницы, рулетка, дизайн-система
data/            каталог skins/cases (снимок ByMykel/CSGO-API)
tools/video-ingest/  отдельный сервер приёмки видео + сториборд + расшифровка
docs/            архитектура, план работ, чек-лист анти-слопа, дизайн
```

## Документы

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — выбор стека, схема данных, деньги, безопасность, деплой на VPS.
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — план на 7 дней, 30 и 90 дней с критериями приёмки.
- [`docs/ANTI-SLOP.md`](docs/ANTI-SLOP.md) — 230 паттернов «нейрослопа», источники и что мы сделали иначе.
- [`docs/REFERENCE.md`](docs/REFERENCE.md) — разбор присланного видео: экраны, навигация, что переносим.
- [`docs/DESIGN.md`](docs/DESIGN.md) — токены, правила, анимации, откуда брать референсы.
- [`docs/VIDEO-INGEST.md`](docs/VIDEO-INGEST.md) — как загрузить видео референса и что я с ним делаю.
- [`docs/DEPLOY.md`](docs/DEPLOY.md) — установка на VPS: Compose, systemd, HTTPS, бэкапы, диагностика.

## Демо и ограничения

Реальных платежей, выводов и ставок нет: баланс пополняется виртуальными кредитами. 18+, проект не связан с Valve.
Перед запуском на реальные деньги нужны лицензия/юридическая проверка, KYC/AML, лимиты и трейд-бот — это этапы 4–6
в роадмапе, а не «допилим на проде».
