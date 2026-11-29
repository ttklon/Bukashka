# Архитектура BUBS DROP

Документ отвечает на три вопроса: на чём строим, как это живёт на одном Linux VPS и что помешает нам
масштабироваться/закрыться. Всё, что описано как «прод», отличается от прототипа в этой ветке — различия собраны в
последнем разделе.

---

## 1. Рамки задачи

Кейс-сайт CS2 — это три продукта в одном:

1. **Витрина**: каталог кейсов и предметов, карточки, цены, шансы, лента дропов, SEO-страницы.
2. **Игра**: серверный розыгрыш, рулетка, инвентарь, история, мультиоткрытия и будущие режимы (апгрейд, баттлы).
3. **Деньги**: баланс, депозиты, выводы, бонусы, лимиты, налоги, KYC/AML, антифрод.

Каждый слой предъявляет разные требования. Витрина — кэш и картинки. Игра — консистентность и латентность.
Деньги — транзакции, аудит и юридическая чистота. Из этого следует архитектура, а не наоборот.

---

## 2. Выбор стека

Критерии (в порядке важности для этого проекта): скорость разработки одним человеком, экосистема для гемблинг-фич
(кошельки, вебхуки, Steam OpenID, трейд-боты), предсказуемость под нагрузкой, найм, стоимость VPS.

| Вариант | Сильные стороны | Почему не основной |
| --- | --- | --- |
| **TypeScript: Fastify + React (Vite) + Postgres + Redis** | Один язык на клиенте и сервере, общие типы контракта, огромная экосистема под платежи и Steam, быстрый найм, Node 22 держит десятки тысяч SSE-соединений | GC и однопоточность требуют аккуратности в горячих местах |
| Go + SvelteKit | Отличная пропускная способность, статический бинарь, простой деплой | Два языка, меньше готовых SDK для эквайринга/Steam в РФ-регионе, медленнее в итерациях UI |
| Rust (Axum) + React | Максимальная производительность и безопасность памяти | Скорость разработки в 2–3 раза ниже; для сайта на 1–5k онлайн это избыточно |
| PHP/Laravel | Зрелые платёжные пакеты, дешёвый хостинг, знаком многим | Слабее в realtime и анимациях, хуже типизация на клиенте |
| Python (FastAPI) + React | Быстрый старт, удобные интеграции | GIL и async-дисциплина, медленнее сериализация; тяжелее держать много SSE |

**Вердикт: TypeScript end-to-end.** Fastify 5 на сервере (схемы, hooks, низкий оверхед), React 19 + Vite 7 на
клиенте (SPA с серверным рендером SEO-страниц на этапе 5), PostgreSQL 16 как источник истины, Redis 7 для сессий,
rate-limit, pub/sub и очередей, S3-совместимое хранилище (Hetzner Object Storage / Cloudflare R2) под картинки и
выгрузки. Горячие узлы (расчёт рулетки, массовые цены) выносятся в отдельный воркер на том же Node, а при
необходимости — в Rust-модуль через napi-rs, но только по факту профилирования.

Почему **не** Next.js целиком: основной продукт — интерактивное приложение с постоянными перерисовками и SSE. SPA
даёт предсказуемую гидрацию и простой кэш статики. SSR добавляем точечно (страницы кейсов/предметов для SEO) через
отдельный рендер-сервис или `@fastify/ssr` — это дешевле, чем тащить фреймворк в ядро.

### Ключевые библиотеки (не «на всякий случай», а под задачу)

| Задача | Решение |
| --- | --- |
| Валидация входа | JSON Schema / TypeBox на уровне роутов Fastify |
| Сессии | Подписанная httpOnly cookie + Redis, без JWT в localStorage |
| Деньги | `decimal.js`/целочисленные копейки, никогда `float` |
| Роутинг клиента | History API + собственный матчер (в прототипе), TanStack Router в проде |
| Данные клиента | TanStack Query (кэш, инвалидация после открытия/продажи) |
| Стейт UI | Zustand, только для локального (звук, модалки, черновики) |
| Анимации | Web Animations API для рулетки (без библиотеки), Motion для микроанимаций |
| Иконки | Phosphor или собственный SVG-набор (в прототипе — Lucide, единый штрих) |
| Шрифты | Unbounded + Manrope (кириллица), self-host через Fontsource |
| Наблюдаемость | pino → Loki, Prometheus, Sentry, Uptime Kuma |
| Тесты | Vitest (юнит), Playwright (e2e), autocannon/k6 (нагрузка) |

---

## 3. Топология

```
                    ┌──────────────────────────────────────────┐
   .fan DNS ───────▶│ Caddy 2: TLS, HTTP/3, gzip+zstd, security │
                    └───────┬───────────────────────┬──────────┘
                            │ /                     │ /api, /auth
                    ┌───────▼────────┐      ┌───────▼─────────────┐
                    │ static/dist    │      │ Fastify (2 инстанса)│
                    │ (immutable)    │      │  REST + SSE         │
                    └────────────────┘      └───┬───────────┬─────┘
                                                │           │
                                        ┌───────▼───┐  ┌────▼─────┐
                                        │ Postgres  │  │ Redis    │
                                        │ 16 + bkp  │  │ cache/RL │
                                        └───────────┘  └──────────┘
                                                ▲
                                    ┌───────────┴───────────┐
                                    │ workers: цены, боты,  │
                                    │ выплаты, антифрод     │
                                    └───────────────────────┘
```

На одном VPS (8 vCPU / 16 ГБ NVMe) это укладывается в Docker Compose:

```
services: caddy, api (x2), worker, postgres, redis, minio (опционально), umami, uptime-kuma
```

- Caddy — единственная точка входа, TLS автоматически, HTTP/3, `zstd` для статики, HSTS.
- API — stateless: сессии в Redis, картинки в S3/CDN, файлы не пишем локально.
- Worker — отдельный процесс для задач, которые нельзя делать в запросе: синк цен, рассылки, пересчёт статистики,
  антифрод-проверки, ретраи вебхуков.
- Postgres — бэкап `pg_dump` каждые 6 часов + WAL-архив раз в сутки на внешний бакет. Восстановление проверяется
  раз в месяц (без проверки бэкапа его нет).

Рост: горизонтально масштабируются только `api` и `caddy`; SSE-подписки живут через Redis pub/sub, поэтому
добавление инстанса не ломает ленту. Postgres переезжает на managed-инстанс, когда p95 запросов превысит 80 мс или
база перестанет влезать в RAM вместе с индексами.

---

## 4. Модель данных (Postgres)

Деньги и предметы — две разные вселенные, связанные только записями в леджере и `opens`.

```sql
create table users (
  id            uuid primary key default gen_random_uuid(),
  steam_id      text unique,
  nickname      text not null,
  avatar_url    text,
  role          text not null default 'player',      -- player | support | admin
  country       text,
  birth_date    date,                                 -- для 18+ и лимитов
  created_at    timestamptz not null default now(),
  banned_until  timestamptz,
  self_excluded_until timestamptz
);

create table wallets (
  user_id       uuid primary key references users(id),
  currency      text not null default 'RUB',
  balance_minor bigint not null default 0,            -- копейки, только целые
  locked_minor  bigint not null default 0,
  updated_at    timestamptz not null default now()
);

create table ledger_entries (                          -- двойная запись, неизменяемая
  id            bigserial primary key,
  user_id       uuid references users(id),
  account       text not null,                         -- user:balance | house:revenue | provider:hold
  direction     text not null,                         -- debit | credit
  amount_minor  bigint not null check (amount_minor > 0),
  currency      text not null,
  reason        text not null,                         -- deposit | open | sale | withdraw | bonus | refund
  ref_type      text, ref_id text,
  idempotency_key text unique,
  created_at    timestamptz not null default now()
);

create table cases (
  id            text primary key,
  name          text not null,
  image_url     text not null,
  price_minor   bigint not null,
  released_at   date,
  active        boolean default true,
  margin_bp     int not null default 1000                   -- 10.00% базисных пунктов
);

create table case_items (
  case_id       text references cases(id),
  item_id       text not null,
  rarity        text not null,
  weight_bp     int not null,                               -- вес внутри кейса
  primary key (case_id, item_id)
);

create table items (
  id            text primary key,
  name          text not null,
  category      text not null,
  rarity        text not null,
  image_url     text not null,
  market_minor  bigint,                                     -- последняя известная цена
  market_source text,
  market_at     timestamptz
);

create table opens (                                        -- аудит каждого открытия
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users(id),
  case_id       text not null references cases(id),
  item_id       text not null references items(id),
  price_minor   bigint not null,
  item_value_minor bigint not null,
  server_seed_hash text not null,
  client_seed   text not null,
  nonce         bigint not null,
  roll          text not null,
  created_at    timestamptz not null default now()
);

create table inventory (
  uid           uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users(id),
  item_id       text not null references items(id),
  wear          text not null,
  float_value   numeric(8,6) not null,
  value_minor   bigint not null,
  status        text not null default 'owned',              -- owned | listed | sold | withdrawn
  obtained_at   timestamptz not null default now()
);

create table payments (
  id            text primary key,                           -- id провайдера
  user_id       uuid not null,
  provider      text not null,
  amount_minor  bigint not null,
  fee_minor     bigint not null default 0,
  status        text not null,                              -- pending | paid | failed | refunded
  payload       jsonb not null,
  created_at    timestamptz not null default now()
);
```

Индексы по умолчанию: `opens(user_id, created_at desc)`, `ledger_entries(user_id, created_at desc)`,
`inventory(user_id, status)`, `case_items(case_id)`. Партиционирование `ledger_entries` по месяцам — когда строк
станет больше 50 млн.

**Почему леджер, а не «поле balance»:** любые деньги в системе должны сходиться. `balance` — это кэш, который
можно пересчитать из леджера. Каждая операция пишет две строки (списание/зачисление) в одной транзакции
`SERIALIZABLE` и обновляет `wallets.balance_minor`. Раз в сутки воркер сверяет сумму леджера с балансами и с
выпиской провайдера; расхождение — алерт.

---

## 5. Деньги

**Модель продукта (выбрана):** пополнение реальными деньгами, внутренняя валюта «капли» по курсу 1:1 к рублю,
вывод — только скинами в Steam. Обратного обмена капель в деньги нет, поэтому сайт не становится «обменником»;
это важно и юридически, и для платёжных провайдеров. Курс и округление фиксированы в `src/shared/currency.ts`,
менять их можно только релизом с записью в аудит-лог.

- Баланс хранится в целых «каплях» (1 капля = 1 ₽), поэтому в API нет плавающих сумм.
- Депозит: рубли → капли, комиссия провайдера не вычитается из баланса игрока, а относится на расходы.
- Продажа скина: 90% цены в капли. Вывод: только предмет, никаких выплат на карту.


- **Только целые минорные единицы.** Никаких `number` с плавающей точкой в API для сумм.
- **Идемпотентность.** Клиент передаёт `Idempotency-Key`; уникальный индекс в БД гарантирует один эффект при
  ретраях. В прототипе это уже работает для открытия кейса.
- **Депозит:** провайдер → вебхук (телу не доверяем) → запрос статуса платежа в API провайдера → сверка суммы и
  валюты → `INSERT payments ... ON CONFLICT DO NOTHING` → начисление в леджере. Ответ 200 всегда, кроме случая,
  когда провайдер недоступен: тогда 500, чтобы он повторил запрос.
- **Вывод:** заявка → проверка лимитов/KYC → резерв `locked_minor` → выплата → списание. Отдельный статус-конечный
  автомат, каждая смена статуса — строка аудита.
- **Маржа:** задаётся в `cases.margin_bp` и не меняется на лету. Цена кейса = EV × (1 − маржа). Изменение маржи —
  миграция с записью в `audit_log` и датой вступления в силу.
- **Лимиты:** дневной/недельный депозит, максимальная ставка, cool-down после крупного проигрыша. Хранятся в
  `limits`, проверяются до транзакции, а не после.
- **Возвраты/чарджбеки:** отдельный сценарий — блокировка аккаунта до разбора, отрицательный баланс допустим только
  в служебном поле, игроку показывается «разбор платежа».

---

## 6. Честность розыгрыша

```ts
roll = HMAC_SHA256(serverSeed, `${clientSeed}:${nonce}:${caseId}`)
u    = int(roll[0..8], 16) / 2^32              // 0..1
tier = первый порог из [79.92, 95.90, 99.10, 99.74, 100.00] %
item = weight-выбор внутри редкости по второму блоку байт
float = третий блок → wear
```

- `serverSeed` — 32 случайных байта, генерируется на сервере и **не покидает сервер** до ротации.
- Игроку показывается `sha256(serverSeed)` — до первого открытия. После ротации раскрывается старый сид, и все
  прошлые роллы проверяемы.
- `clientSeed` меняется игроком и сбрасывает `nonce`. Это исключает «подгонку» последовательности.
- Каждое открытие пишется в `opens` с сидом-хешем, nonce и roll — история не перезаписывается.
- Отдельный публичный эндпоинт `/verify` принимает (serverSeed, clientSeed, nonce, caseId) и возвращает расчёт.
- Тест: property-based проверка, что распределение 10 млн роллов соответствует весам ±0.05%, и что один и тот же
  вход даёт один и тот же выход.

Важно: честность RNG не делает продукт законным. Юридическая часть — раздел 11.

---

## 7. Аутентификация и сессии

1. **Steam OpenID 2.0** — единственный «настоящий» вход. Сервер редиректит на
   `https://steamcommunity.com/openid/login` с `return_to`, затем проверяет ответ обратным POST с
   `openid.mode=check_authentication` и сверяет `claimed_id` с `https://steamcommunity.com/openid/id/<steamid64>`.
   Никаких паролей и API-ключей Steam.
2. **Сессия** — 256-битный токен в httpOnly `Secure` `SameSite=Lax` cookie, в Redis: `sess:<token>` → `{userId,
   ua, ip, createdAt}` с TTL 30 дней и ротацией при логине. Logout удаляет запись.
3. **CSRF** — для мутирующих запросов required header `X-Requested-With: fetch` + `Origin`/`Referer` проверка;
   cookie SameSite не является единственной защитой.
4. **Роли** — `player | support | admin`; доступ к админке только через отдельный домен/IP-allowlist + TOTP.
5. **Dev-вход** (`POST /api/auth/dev`) существует только при `NODE_ENV!=production && DEV_LOGIN=on`; в production
   роут отвечает 404, а `/api/stats.devLogin` = false — интерфейс даже не рисует кнопку.

---

## 8. API (контракт)

| Метод | Путь | Назначение |
| --- | --- | --- |
| GET | `/api/cases?q=&sort=` | каталог с фильтрами |
| GET | `/api/cases/:id` | содержимое, шансы, EV, маржа |
| POST | `/api/cases/:id/open` | открытие; `Idempotency-Key` обязателен в проде |
| GET | `/api/me` | профиль, баланс, инвентарь, статистика |
| POST | `/api/inventory/:uid/sell` | продажа за 90% (ставка настраивается) |
| POST | `/api/inventory/:uid/withdraw` | вывод в Steam (этап 4) |
| GET | `/api/fair` | хеш сида, клиентский сид, nonce |
| POST | `/api/fair/rotate` | ротация сида и раскрытие |
| GET | `/api/battles`, `/api/battles/:id` | открытые лобби, недавние баттлы, сид (после финала) |
| POST | `/api/battles`, `/api/battles/:id/join`, `/leave` | создать, войти, выйти; ставка и возврат |
| GET | `/api/feed`, `/api/feed/stream` | лента дропов и события баттлов, SSE |
| POST | `/api/payments/webhook/:provider` | вебхук провайдера (без сессии, с подписью) |
| GET | `/api/health` | liveness для монитора |

Ответы — JSON, ошибки `{ error, code }` с машинным `code`. Версионирование: `/api/v1` появится, когда к API
подключится мобильное приложение; до этого контракт живёт в `src/shared/types.ts` и ломается только вместе с
клиентом.

---

## 9. Производительность

Бюджеты, которые проверяются в CI:

| Метрика | Бюджет |
| --- | --- |
| JS-бандл первой страницы | ≤ 120 КБ gzip |
| CSS | ≤ 20 КБ gzip |
| LCP на 4G | ≤ 2.0 с |
| INP | ≤ 150 мс |
| CLS | ≤ 0.02 |
| Ответ API p95 | ≤ 80 мс (без внешних вызовов) |
| Открытие кейса p99 | ≤ 120 мс |

Приёмы: `immutable`-кеш для хешированных ассетов, `no-cache` для HTML; `<img>` с фиксированными размерами и
`loading="lazy"` ниже фолда; Steam-картинки через прокси-кэш на своём CDN (иначе зависим от akamai и рефереров);
webp/avif для собственной графики; шрифты `woff2` с `unicode-range` (кириллица отдельно); никаких тяжёлых
анимационных библиотек в критическом пути; рулетка — CSS transform, а не перерисовка React на каждом кадре.

---

## 10. Наблюдаемость и эксплуатация

- Логи — pino JSON, ` reqId` на запрос, выгрузка в Loki, алерты по 5xx и по `insufficient_funds` (всплеск = фрод
  или баг).
- Метрики — Prometheus: RPS, p95, ошибки, размер очереди, лаг синка цен, расхождение леджера.
- Трейсы — OpenTelemetry, только для медленных запросов.
- Sentry — клиент и сервер; фильтрация PII (не отправлять сиды, cookie, суммы).
- Бэкапы — см. раздел 3; раз в месяц restore-drill в staging.
- Деплой: `git push` → GitHub Actions (typecheck, тесты, сборка образа) → `docker compose pull && up -d` на VPS,
  миграции отдельным шагом с откатом. Ноль простоя: два инстанса API за Caddy, healthcheck, `drain` перед stop.

---

## 11. Юридические и продуктовые риски (читать до запуска)

1. **Лицензия.** Кейсы с реальными деньгами в большинстве юрисдикций ЕС — азартная игра. В Латвии регулируется
   Законом об азартных играх и лицензией IAUI; в РФ — деятельность по организации азартных игр. Без лицензии
   запуск = риск уголовной ответственности, блокировки домена и платёжных шлюзов. Это решается юристом до
   написания кода денежной части.
2. **Steam/Valve.** торговля скинами через трейд-ботов нарушает пользовательское соглашение Steam, аккаунты и
   боты банятся; Valve блокирует подобные проекты. Альтернативы: продажа только «кредитов» без вывода скинов,
   партнёрство с лицензированным маркетплейсом, отказ от трейд-ботов.
3. **Домен `.fan`.** Это новый gTLD, он не запрещён для гемблинга, но ICANN и регистратор требуют соблюдения
   локальных законов; часть платёжных провайдеров и рекламных сетей блокирует гемблинг-домены. Проверить
   допустимость использования до покупки.
4. **Возраст и ответственная игра.** 18+, проверка даты рождения при регистрации, самоисключение, лимиты,
   отображение времени сессии, ссылки на помощь. Это не «милый блок в футере», а обязательные механики.
5. **AML/KYC.** Пороги по депозитам/выводам, проверка личности, санкционные списки, хранение документов.
6. **Реклама.** Гемблинг-реклама ограничена в ЕС и почти запрещена в РФ; инфлюенсеры с CS2-аудиторией —
   отдельный правовой риск.
7. **Маржа и математика.** Отрицательное EV не «баг», но обязано быть раскрыто: шансы и маржа видны в интерфейсе.
   Скрывать их — и юридический, и репутационный риск.

Этот раздел — не юридическая консультация, а список того, что нужно закрыть до этапа 6.

---

## 12. Что в прототипе отличается от прода

| Прототип (эта ветка) | Прод |
| --- | --- |
| JSON-файл `var/state.json` | PostgreSQL + миграции (Drizzle/Prisma) + пул соединений |
| `Map` в памяти для rate-limit и идемпотентности | Redis с TTL |
| Dev-вход без Steam | остаётся инструментом локальной разработки |
| Приём скинов | публичный инвентарь + очередь подтверждений в админке |
| Вывод | трейд-бот вместо ручной отправки оффера |
| Боты в ленте | Реальные дропы + Redis pub/sub |
| Цены считаются формулой из редкости | Снимок Steam Market: синк раз в 15 минут, история цен, просадки и аномалии |
| Один инстанс Node | Docker Compose, Caddy, два API, воркеры |
| Нет тестов | Vitest + Playwright + property-based на RNG + нагрузочные |

Миграционный путь: сначала репозиторий `Store` превращается в интерфейс с двумя реализациями (`JsonStore`,
`PgStore`), затем включается `PgStore` по `DATABASE_URL`. Домен и деньги можно подключать независимо: сначала
Steam-вход, потом платежи.
