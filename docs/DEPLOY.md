# Установка на Linux VPS

Два пути: **Docker Compose** (рекомендую) и **systemd + Caddy на хосте**. Первый ставится одной командой,
второй удобен, если на сервере уже есть свой Caddy/nginx и хочется видеть процесс в системном списке.

Что нужно до начала:

- VPS на Ubuntu 22.04/24.04 или Debian 12, от 2 ГБ RAM (хватит и 1 ГБ с swap);
- домен `.fan`, у которого A-запись уже смотрит на IP сервера;
- открытые порты 80 и 443;
- 15 минут времени.

Проверка DNS до установки:

```bash
dig +short bubsdrop.fan
# должен вернуть IP вашего сервера
```

---

## Путь 1. Docker Compose

### 1. Подготовка сервера

```bash
ssh root@your-server-ip
apt update && apt upgrade -y
apt install -y curl git ufw ca-certificates

# Docker + compose plugin
curl -fsSL https://get.docker.com | sh

# файрвол: ssh, http, https
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
```

### 2. Код и переменные

```bash
mkdir -p /opt && cd /opt
git clone https://github.com/<ваш-аккаунт>/Bukashka.git bubs-drop
cd bubs-drop

cp deploy/.env.example deploy/.env
nano deploy/.env
```

Обязательно поменяйте:

| Переменная | Значение |
| --- | --- |
| `SITE_DOMAIN` | `bubsdrop.fan` |
| `STEAM_REALM` | `https://bubsdrop.fan` |
| `ADMIN_TOKEN` | вывод `openssl rand -hex 24` |
| `PUBLIC_URL` | `https://<домен>` — return_url после оплаты |
| `YOOKASSA_SHOP_ID`, `YOOKASSA_SECRET_KEY` | ключи магазина ЮKassa |
| `ADMIN_TOTP_SECRET` | Base32-секрет для 2FA админки (рекомендуется) |
| `METRICS_TOKEN` | токен для `/metrics` (без него агрегаты открыты) |
| `KYC_THRESHOLD` | с этой суммы вывод требует проверки личности (0 — выключено) |
| `DEV_LOGIN` | `off`: на проде роут всё равно не существует |
| `DEV_AUTO_LOGIN` | `off`: предпросмотр сразу входит профилем `bubs_preview` (только вместе с `DEV_LOGIN`); `DEV_AUTO_LOGIN_BALANCE`, `DEV_AUTO_LOGIN_DEPOSITS` |

Ключ для админки:

```bash
openssl rand -hex 24
```

### 3. Запуск

```bash
cd /opt/bubs-drop
docker compose -f deploy/docker-compose.yml --profile db --profile redis up -d --build
docker compose -f deploy/docker-compose.yml ps
docker compose -f deploy/docker-compose.yml logs -f app
```

Caddy сам получит сертификат Let's Encrypt — это видно в логах (`certificate obtained successfully`).
Через минуту открывайте `https://bubsdrop.fan`.

Проверка изнутри:

```bash
curl -s https://bubsdrop.fan/api/health
# {"ok":true,"uptime":…,"cases":42}
```

### 4. Обновление

```bash
cd /opt/bubs-drop
git pull
docker compose -f deploy/docker-compose.yml up -d --build
```

Состояние живёт в docker-volume `bubs-drop_state`, поэтому обновление его не затирает.

### 5. Бэкап и восстановление

```bash
# бэкап (пример cron: каждый день в 4 утра)
0 4 * * * cd /opt/bubs-drop && docker compose -f deploy/docker-compose.yml exec -T app \
  tar -czf - -C /app var/state.json var/state-ledger.jsonl > /var/backups/bubs-state-$(date +\%F).tar.gz
```

Восстановление:

```bash
docker compose -f deploy/docker-compose.yml stop app
docker run --rm -v bubs-drop_state:/data -v /var/backups:/backup alpine \
  sh -c 'cd /data && tar -xzf /backup/bubs-state-2026-11-29.tar.gz'
docker compose -f deploy/docker-compose.yml start app
```

---

## Путь 2. systemd + Caddy на хосте

### 1. Node 22 и пользователь

```bash
apt install -y curl git caddy
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
node -v   # v22.x

useradd --system --create-home --shell /usr/sbin/nologin bubs || true
mkdir -p /opt/bubs-drop/var
chown -R bubs:bubs /opt/bubs-drop
```

### 2. Код, зависимости, сборка

```bash
cd /opt/bubs-drop
git clone https://github.com/<ваш-аккаунт>/Bukashka.git .
npm ci
npm run build
npm prune --omit=dev
chown -R bubs:bubs /opt/bubs-drop
```

Сборка делается **до** смены прав и от root: `dist/` должен быть читаемым, `var/` — записываемым для `bubs`.

### 3. Переменные и systemd

```bash
cp deploy/.env.example .env
nano .env          # STATE_PATH=/opt/bubs-drop/var/state.json

cp deploy/bubs-drop.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now bubs-drop
systemctl status bubs-drop --no-pager
journalctl -u bubs-drop -f
```

### 4. Caddy

```bash
cp deploy/Caddyfile.host /etc/caddy/Caddyfile
nano /etc/caddy/Caddyfile     # заменить {$SITE_DOMAIN} на bubsdrop.fan, либо задать переменную окружения
systemctl reload caddy
```

Если Caddy запускается как сервис, переменная `SITE_DOMAIN` берётся из его окружения. Проще заменить
`{$SITE_DOMAIN}` на домен прямо в файле и убрать `www`-блок, если он не нужен.

### 5. Бэкап

```bash
crontab -e
# 0 4 * * * STATE_PATH=/opt/bubs-drop/var/state.json /opt/bubs-drop/deploy/backup.sh >> /var/log/bubs-backup.log 2>&1
```

---

## Steam-вход

1. В `deploy/.env` (или `/opt/bubs-drop/.env`) задайте `STEAM_REALM=https://bubsdrop.fan`.
2. Убедитесь, что домен открывается по HTTPS: Steam проверяет reachable-домен, а не IP.
3. Опционально добавьте `STEAM_API_KEY` (Steam Web API → `ISteamUser/GetPlayerSummaries`), чтобы подтягивались
   ник и аватар. Без ключа имя будет `Steam 1234`.
4. Первый вход создаёт аккаунт **с нулевым балансом** — это правильно: капли появляются только после пополнения
   или бонуса.

Callback: `https://<домен>/auth/steam/callback`. Отдельно регистрировать его нигде не нужно — это часть OpenID.

---

## Админка

`https://bubsdrop.fan/admin`, токен — значение `ADMIN_TOKEN` из `.env`. Хранится только в sessionStorage вкладки,
уходит в заголовке `x-admin-token`, в cookie и логи не попадает. Без переменной раздел отвечает 503.

Что умеет: сводка, поиск пользователей, начисление/списание капель с аудитом, блокировка, очередь вывода со
статусами `pending → sent → done/failed`, очередь депозитов скинов, обращения поддержки, история счетов.

Двухфакторка: задайте `ADMIN_TOTP_SECRET` (Base32 из Google Authenticator/1Password/Aegis) и перезапустите
сервер. Вход в админку попросит шестизначный код; после проверки ставится httpOnly-cookie на 8 часов, чтобы не
вводить код на каждый запрос. Без секрета работает только токен.

### Дайджест владельцу

Раздел «Автопилот» показывает превью утреннего сообщения и кнопку тестовой отправки. В 09:00 UTC
(меняется `OWNER_DIGEST_HOUR`) задача `digest` отправляет цифры за сутки один раз, без повторов;
если сервер спал, отправит при первом запуске после этого часа.

1. Создайте бота у [@BotFather](https://t.me/BotFather), возьмите токен.
2. Напишите боту `/start`, затем откройте `https://api.telegram.org/bot<токен>/getUpdates` и найдите `chat.id`.
3. Заполните `TELEGRAM_BOT_TOKEN` и `TELEGRAM_CHAT_ID` в `.env` и перезапустите контейнер.
4. Нажмите «Тест» в админке — сообщение должно прийти в чат; токен в логи не попадает.

Вместо Telegram можно указать `OWNER_WEBHOOK_URL` (Slack, Discord, n8n): сервер сделает POST с
`{"text": "...", "source": "bubs-drop", "at": "..."}`. Без обеих настроек задача ничего не шлёт,
а превью остаётся доступным в админке.

---

## Платежи (ЮKassa)

1. Создайте магазин на [yookassa.ru](https://yookassa.ru), возьмите `shopId` и секретный ключ.
2. Заполните `YOOKASSA_SHOP_ID`, `YOOKASSA_SECRET_KEY`, `PUBLIC_URL=https://<домен>` и перезапустите контейнер.
3. В личном кабинете укажите вебхук `https://<домен>/api/wallet/webhook` на события `payment.succeeded` и
   `payment.canceled`.
4. Проведите тестовый платёж на 100 ₽ и убедитесь, что в `GET /api/wallet/invoices` счёт стал `paid`, а в
   леджере появилась строка `deposit` с остатком.

Как устроено:

- `POST /api/wallet/invoices` создаёт счёт с `Idempotence-Key` и возвращает `payUrl` — ссылку на кассу.
- После оплаты браузер возвращается на `/deposit?invoice=<id>`; страница опрашивает счёт, а сервер перепроверяет
  платёж запросом к API провайдера. Зачисление не зависит от того, дошёл ли вебхук.
- `POST /api/wallet/webhook` не доверяет телу: находит счёт по `providerId`, заново запрашивает платёж и сверяет
  сумму и валюту. Несовпадение — счёт отменяется, деньги не начисляются.
- Повторный вебхук или повторное открытие страницы возвращают `already: true`: баланс меняется ровно один раз.
- Без ключей эндпоинт отвечает `503 payments_unavailable`, а касса в интерфейсе отключена и объясняет причину.

### Фильтр вебхука по источнику

ЮKassa не подписывает уведомления, поэтому в `.env` стоит задать оба ограничения:

```bash
# IP/CIDR из документации ЮKassa (список меняется — сверяйтесь с кабинетом)
YOOKASSA_WEBHOOK_IPS=185.71.76.0/27,185.71.77.0/27,2a02:5180::/32
# Подстрока User-Agent; `*` = требовать любой непустой
YOOKASSA_WEBHOOK_UA=yookassa
```

Отклонённые запросы получают `403` и считаются в `bubs_webhook_rejected_total{reason}` (алерт
`BubsWebhookRejected`). Пустые значения выключают фильтр — так сайт работает в разработке; в production
без `YOOKASSA_WEBHOOK_IPS` сервер пишет предупреждение в лог при старте.

Фильтр опирается на `req.ip`, а он берётся из `X-Forwarded-For` только для доверенных прокси. По умолчанию
доверяются loopback и приватные сети (`10/8`, `172.16/12`, `192.168/16`) — этого достаточно для Caddy на хосте
и в docker-сети. Если перед приложением стоит внешний балансировщик, задайте `TRUST_PROXY` числом хопов или
списком CIDR. При `trustProxy: true` любой клиент подделал бы IP и обошёл фильтр — так делать нельзя.

Возвраты: делаются в кабинете ЮKassa; после возврата вручную отметьте счёт (в плане — авто-обработка
`refund.succeeded` и списание капель, если они ещё не потрачены).

## Метрики и мониторинг

`GET /metrics` отдаёт Prometheus-формат: запросы, ошибки 5xx, логины, открытия, апгрейды, счета, депозиты,
отклонённые вебхуки и ошибки провайдера по кодам,`bubs_store_pending_writes`,
очереди, баланс, баттлы, KYC и отказы по лимитам. Без `METRICS_TOKEN` эндпоинт открыт (в метриках нет персональных данных), с
токеном — требует `Authorization: Bearer <token>` или `?token=`. Для публичного VPS токен лучше задать, а
скрейп из docker-сети настраивать через внутренний адрес `app:3000`.

### Prometheus, Alertmanager и Grafana

В репозитории лежит готовый стек (профиль `monitoring`, наружу не публикуется):

```bash
cd deploy
printf '%s' "$(grep '^METRICS_TOKEN=' .env | cut -d= -f2-)" > monitoring/metrics_token
docker compose --profile monitoring up -d
docker compose ps                     # app, caddy, prometheus, alertmanager, grafana
```

Что внутри:

- `monitoring/prometheus.yml` — скрейп `app:3000/metrics` с Bearer-токеном из `monitoring/metrics_token`;
  файл в `.gitignore`. Если токен пуст, положите пустую строку или уберите блок `authorization`.
- `monitoring/alerts.yml` — 10 правил: недоступность, доля 5xx > 2 %, средний ответ > 400 мс, отсутствие трафика,
  очереди депозитов/выводов/тикетов, отрицательный баланс, скачок баланса. Правила живут в Prometheus, алерты
  уходят в Alertmanager.
- `monitoring/alertmanager.yml` — по умолчанию алерты видны только в UI. Для Telegram раскомментируйте receiver и
  вставьте `bot_token`/`chat_id`.
- `monitoring/grafana/` — datasource и дашборд «BUBS DROP» (13 панелей: rps, 5xx, средний ответ, пользователи,
  баланс, сессии, очереди, игры, платежи, лобби, uptime). Логин — `GRAFANA_USER` / `GRAFANA_PASSWORD` из `.env`.

Доступ наружу сознательно закрыт. Смотрите с ноутбука через туннель:

```bash
ssh -L 9090:127.0.0.1:9090 -L 3001:127.0.0.1:3000 -L 9093:127.0.0.1:9093 root@<vps>
# Prometheus http://127.0.0.1:9090 · Grafana http://127.0.0.1:3001 · Alertmanager http://127.0.0.1:9093
```

Проверка правил без ожидания:

```bash
docker compose exec prometheus promtool check rules /etc/prometheus/alerts.yml
curl -s localhost:9090/api/v1/rules | head -c 400     # через туннель
```

### Проверка личности (KYC)

Порог задаётся в `KYC_THRESHOLD` (капли, 0 — выключено). Логика намеренно простая и ручная — без внешнего
провайдера документов:

1. Пользователь с предметом дороже порога видит в профиле блок «Проверка личности» и кнопку «Пройти проверку».
2. `POST /api/me/kyc` переводит статус в `pending`, пользователь получает уведомление; в админке появляется
   метка `KYC`, в `/metrics` — `bubs_kyc_pending`.
3. Поддержка связывается через тикеты, проверяет владение аккаунтом и подтверждает или отклоняет в карточке
   пользователя (кнопки «Подтвердить»/«Отклонить»). Решение пишется в аудит, причина отказа видна пользователю.
4. До подтверждения такие предметы можно продать на баланс, но не вывести (`403 kyc_required`).

Порог разумно ставить на уровне 30 000–50 000 ₽: ниже — предметов слишком много, выше — регуляторные ожидания
не выполняются. При подключении внешнего KYC-провайдера заменяется только шаг 3, статусы остаются те же.

### Цены Steam Market

Каталог умеет читать снимок цен `data/prices.json`: тогда `/api/stats` отдаёт `prices.kind = "steam"`, а цены
кейсов и маржа считаются от реального рынка. Снимок обновляет отдельный скрипт — сервис на него не завязан:

```bash
npm run sync-prices -- --limit 2000 --delay 2500      # первый прогон ~1 час, ~1300 предметов
npm run sync-prices -- --limit 100 --dry              # проверить парсинг без записи
CRON: 20 4 * * * cd /opt/bubs-drop && npm run sync-prices -- --limit 2000 --delay 3000 >> /var/log/bubs-prices.log 2>&1
```

Скрипт идёт последовательно с паузой, уважает 429/503 (backoff до 2 минут), сохраняет результат каждые 25
предметов и при повторном запуске продолжает с необработанных (`--force` — переписать всё). После обновления
файла перезапустите приложение (каталог читается на старте) — либо дождитесь ночного рестарта.

Средняя цена берётся для канонического износа каждого скина и приводится к базе делением на коэффициент износа,
поэтому все пять износов остаются согласованными. Если Steam недоступен, скрипт завершится с кодом 1 при доле
ошибок выше 20 % и не тронет прежние цены.

Нагрузочный тест витрины (без игр и балансов):

```bash
npm run loadtest -- --url http://127.0.0.1:3000 --seconds 10 --concurrency 20
```

На dev-машине это даёт ~3 400 rps и p95 около 8 мс на каталоге; на VPS цифры зависят от ядра и Caddy.

Пример скрейпа:

```yaml
scrape_configs:
  - job_name: bubs-drop
    static_configs:
      - targets: ['app:3000']
    metrics_path: /metrics
```

Алерты, которые имеет смысл повесить сразу: `rate(bubs_errors_5xx_total[5m]) > 0.05`, рост
`bubs_errors_5xx_total` за 10 минут, отсутствие `bubs_invoices_paid_total` при активных счетах.

## Бонусы и рефералка

- Первое успешное пополнение даёт бонус `DEPOSIT_BONUS_PERCENT` (по умолчанию 10%) с потолком
  `DEPOSIT_BONUS_MAX` (5 000 капель). Бонус начисляется один раз и пишется в леджер как `bonus`.
- Рефералка: у каждого профиля есть код (`/?ref=код`). Приглашённый получает свой профиль, а пригласивший — 5%
  от **первого** пополнения приглашённого (от 500 ₽), не больше 5 000 капель. Начисление идёт в леджер с видом
  `referral` и видно в профиле обоих.

## Экономика: что покрутить в `.env`

| Переменная | По умолчанию | Смысл |
| --- | --- | --- |
| `UPGRADE_EDGE` | `0.05` | Маржа апгрейда. 5% — норма рынка; 0 делает режим безрейковым |
| `WITHDRAW_MIN` | `100` | Минимальная сумма предметов в заявке (один предмет или набор) |
| `WITHDRAW_MAX_ACTIVE` | `3` | Сколько заявок держит один игрок |
| `WITHDRAW_HOLD_HOURS` | `0` | Удержание новых предметов; на проде логично `24` |
| `WITHDRAW_ETA_HOURS` | `48` | Ориентир после очереди; `0` — «срок не обещаем» |
| `WITHDRAW_ETA_MODE` | `auto` | `rule` — только правило, `auto` — медиана после 10 выдач, `observed` — факт с трёх |
| `WITHDRAW_MIN_DEPOSIT` | `0` | Порог пополнения для доступа к выводу |
| `WITHDRAW_BUNDLE_ENABLED` | `on` | Вывод набором; `off` — откат без миграции |
| `WITHDRAW_BUNDLE_MAX` | `10` | Максимум предметов в одной заявке (1–10) |
| `CRYPTO_PAY_WEBHOOK_SECRET` | — | Секрет заголовка `X-Crypto-Pay-Secret` |
| `CRYPTO_PAY_WEBHOOK_LEGACY_PATH` | `off` | `on` — временно принимать секрет и в пути URL |

Цены кейсов считаются из ожидаемой стоимости содержимого с маржой 10% (`src/shared/catalog.ts`), продажа
предмета — 90% цены рынка. Маржа кейса, маржа апгрейда и спред продажи — три источника дохода.

---

## Сжатие и кэш

`@fastify/compress` включён по умолчанию (gzip, порог 1 КБ): JS/CSS/HTML отдаются сжатыми. Публичные
JSON-эндпоинты отдают `ETag` и `Cache-Control` (`max-age` 120–300 с, `stale-while-revalidate`), а gzip-версия
считается один раз на тег. Статика с хешем в имени кэшируется на год (`immutable`), HTML — `no-cache`.
`COMPRESSION=off` отключает сжатие, если замеряете чистую пропускную способность.

## Нагрузочный тест

```bash
# публичные чтения
npm run loadtest -- --url https://<домен> --seconds 10 --concurrency 20
# открытия кейсов (только на staging с DEV_LOGIN=on)
npm run loadtest -- --play --url http://127.0.0.1:3000 --users 24 --seconds 10 --concurrency 24
```

`--play` создаёт dev-профили, открывает самый дешёвый кейс и в конце печатает статусы и очередь записи из
`/api/health`. Лимит частоты — 8 открытий за 3 секунды на игрока, поэтому для 50+ открытий/с нужно ≥ 20
профилей (`--users`). На прод-сервере никогда не запускайте `--play`: он тратит баланс и пишет ленту.

## Что проверить после установки

```bash
curl -s https://<домен>/api/health
curl -sI https://<домен>/ | grep -i strict-transport   # HSTS есть
curl -s https://<домен>/api/stats | head -c 300
```

Чек-лист руками:

1. Открывается главная, кейс, апгрейд, бонусы, профиль, пополнение, правила.
2. Демо-вход (если включён) → баланс 5000, открытие кейса списывает цену.
3. Апгрейд: сборка набора, шанс, результат, запись в истории.
4. Профиль: сохранение Trade-ссылки, заявка на вывод, отмена заявки.
5. Админка: вход по токену, начисление, очередь вывода.
6. Мобильный: 360 px, нижний таббар, ничего не обрезано.

---

## Хранилище: Postgres

По умолчанию сайт пишет в JSON-файл (`STORE_DRIVER=json`, `STATE_PATH`). Этого достаточно для одного процесса,
но Postgres включается одной переменной и уже покрыт миграциями.

### Вариант A. Контейнер в общем compose

```bash
cd /opt/bubs-drop
nano deploy/.env
# STORE_DRIVER=postgres
# DATABASE_URL=postgres://bubs:<пароль>@postgres:5432/bubs
# POSTGRES_PASSWORD=<тот же пароль>

docker compose -f deploy/docker-compose.yml --profile db up -d postgres
docker compose -f deploy/docker-compose.yml run --rm app npm run db:migrate
docker compose -f deploy/docker-compose.yml up -d app
docker compose -f deploy/docker-compose.yml exec -T app wget -qO- http://127.0.0.1:3000/api/health
```

Ожидаемый ответ: `{"ok":true,...,"store":"postgres","pendingWrites":0}`. Профиль `db` не запускается сам —
без него compose работает как раньше, на файле.

### Вариант B. Внешний managed-Postgres

```bash
export DATABASE_URL='postgres://user:pass@host:6432/bubs?sslmode=require'
DATABASE_SSL=require npm run db:migrate      # идемпотентно, можно в CI/деплой-скрипте
```

`DATABASE_SSL=require` включает TLS без проверки цепочки (managed-инстансы часто с самоподписанным корнем);
`DATABASE_POOL=5` — размер пула на процесс. Мигратор берёт advisory lock `727272`, поэтому безопасно гонять
его из нескольких деплоев одновременно; применённые файлы фиксируются в `schema_migrations`.
Проверить без изменений: `npm run db:migrate -- --dry`.

### Переезд с JSON на Postgres

1. Остановите приложение (на SIGTERM оно дописывает очередь и закрывает пул).
2. Накатите схему: `npm run db:migrate`.
3. Перенесите данные одноразовым импортом из `var/state.json` (структура документов совпадает с таблицами;
   импорт пишет по строке на пользователя/инвойс/…).
4. Включите `STORE_DRIVER=postgres`, поднимите приложение, проверьте `/api/health` и выборочно — профиль,
   леджер, заявки на вывод.
5. Файл `var/state.json` оставьте как снимок на неделю: это дешёвая страховка.

### Сессии

Срок жизни сессии хранится в БД (`sessions.expires_at`, миграция 005) и совпадает с cookie — 14 дней.
«Выйти везде» в настройках закрывает все токены профиля. Ничего чистить вручную не нужно: истёкшие строки
удаляются при обращении к ним.

### Замки депозитов (миграция 008)

Заявка на скины создаётся одной транзакцией: документ `skin_deposits` + строки
`deposit_claims` с уникальным `asset_id`. Это защищает от двух реплик, которые
приняли один и тот же Steam-предмет. Миграция аддитивная:

```bash
npm run db:migrate -- --dry   # проверить список
npm run db:migrate
```

После старта приложение идемпотентно бэкфиллит замки из `doc->items` старых
заявок; отклонённые не блокируются. В логе будет
`[store] замки депозитов: добавлено N`. Если миграции нет, создание заявки
вернёт ошибку — лучше, чем принять скин без замка.

Проверка после деплоя:

```sql
select count(*) from deposit_claims;                                  -- замки
select asset_id, count(*) from deposit_claims group by asset_id having count(*) > 1; -- должно быть 0
```

Откат кода безопасен: таблицы `deposit_claims` и `deposit_intents` можно
оставить, старый сервер их игнорирует. Не удаляйте таблицы, пока есть активные
заявки: это единственный межрепликовый арбитр по предметам.

### Леджер

Каждое изменение баланса пишется в append-only леджер: в Postgres — таблица `ledger_entries` (миграция 003,
накатывается тем же `npm run db:migrate`), в json-драйвере — файл `state-ledger.jsonl` рядом с `STATE_PATH`.
В `/api/health` поле `ledgerPending` показывает, сколько строк ещё не дописано (на штатном выключении очередь
дописывается, `flushNow`). В Postgres баланс пользователя и строка леджера уходят в одной транзакции; в
json-драйвере леджер дописывается до состояния, а дубли схлопываются по `id` при чтении — поэтому сбой посреди
записи лечится повтором, а не ручной правкой.

```bash
# сверка: сумма операций vs балансы
curl -s -H "x-admin-token: $ADMIN_TOKEN" https://<домен>/api/admin/ledger/reconcile | jq
# если профили созданы до включения леджера — записать вступительные остатки (идемпотентно)
curl -s -X POST -H "x-admin-token: $ADMIN_TOKEN" https://<домен>/api/admin/ledger/backfill | jq
```

Обе кнопки есть в админке в блоке «Сверка леджера». Расхождение после backfill — повод разбираться вручную:
это либо ошибка начисления, либо потерянная строка при отказе записи (тогда `ledgerPending` не ноль).

### Бэкап Postgres

```bash
# каждый день в 3:30, хранение 14 дней
30 3 * * * docker compose -f /opt/bubs-drop/deploy/docker-compose.yml --profile db exec -T postgres \
  pg_dump -U bubs -Fc bubs > /var/backups/bubs-$(date +\%F).dump
# проверка восстановления на отдельной базе
createdb bubs_restore && pg_restore -d bubs_restore /var/backups/bubs-2026-11-30.dump
```

WAL-архив и PITR — на managed-инстансе или через `archive_command`; целиться в RPO ≤ 5 минут имеет смысл
после включения реальных платежей.

---

## Ограничения текущей сборки

- Хранилище: JSON-файл (по умолчанию) или Postgres с jsonb-документами (`STORE_DRIVER=postgres`). Запись идёт
  только по изменённым строкам одной транзакцией, но модель пока не нормализована: несколько реплик API
  одновременно писать одно состояние не должны. Нормализация леджера — этап 2 в `docs/ARCHITECTURE.md`.
- Трейд-бота нет: и вывод, и приём скинов подтверждаются вручную в админке. Очередь депозитов и поле
  «ссылка на обмен» для вывода уже есть, статусы размечены под автоматизацию.
- Steam-вход работает; трейд-лок проверяется глазами администратора при подтверждении обмена.
- Приём скинов требует открытого инвентаря и публичного профиля Steam.
- Rate-limit в памяти процесса: при нескольких инстансах нужен Redis. SSE-шина уже умеет Redis
  (`docker compose --profile redis up -d`, `REDIS_URL=redis://redis:6379/0`), но лимиты и сессии пока живут
  в процессе — при двух репликах лимиты считаются на каждой отдельно. Подробный разбор стенда и ограничений —
  `docs/MULTI-INSTANCE.md`.

---

## Проверка после деплоя

Короткий сквозной сценарий на staging (создаёт профили и крутит баланс — не на боевой базе):

```bash
SMOKE_URL=https://staging.example.com SMOKE_ADMIN_TOKEN=... npm run smoke
```

Проверяет health, каталог, вход и 18+, открытие, продажу, раскладку 3→1, апгрейд,
каплю дня, промокод (если задан токен админки), тикет, баттл на двоих, «Выйти везде»,
сводку и аудит. При первом расхождении выходит с кодом 1; тот же сценарий гоняется в CI.

## Диагностика

| Симптом | Причина | Что делать |
| --- | --- | --- |
| Caddy отдаёт 502 | app не поднялся | `docker compose logs app`, проверить `.env` |
| `/auth/steam` → страница «не настроен» | пустой `STEAM_REALM` | задать домен и перезапустить |
| Steam возвращает `invalid_openid` | `STEAM_REALM` не совпадает с реальным доменом/схемой | привести к `https://<домен>` |
| 403 `blocked` у игрока | блокировка в админке | снять блокировку |
| Пустая лента | ещё нет реальных открытий | это нормально |
| Лента не обновляется между репликами | Redis недоступен | `/api/health` → `pubsubOk:false`, `bubs_pubsub_up 0`; сайт работает, шина переподключится сама |
| `/api/health` отдаёт 503 | база недоступна (`storeOk:false`) | проверить Postgres; процесс сам подключится, когда база вернётся |
| Касса пишет «оплата недоступна» | нет ключей ЮKassa или `PUBLIC_URL` | заполнить `.env`, перезапустить |
| Сертификат не выдаётся | A-запись не на этот сервер / порт 80 закрыт | проверить DNS и `ufw` |

Логи: `docker compose logs -f app` или `journalctl -u bubs-drop -f`. Состояние — `var/state.json`
(в Docker — volume `bubs-drop_state`).
