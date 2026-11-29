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
| `AUTH_DEMO`, `DEMO_TOPUP` | `off`, если сайт уже с реальными деньгами |
| `PAYMENT_SECRET` | вывод `openssl rand -hex 24` (подпись вебхуков) |
| `PAYMENT_PROVIDER` | `mock` для демо; свой адаптер для реального провайдера |
| `FEED_BOTS` | `off` |

Ключ для админки:

```bash
openssl rand -hex 24
```

### 3. Запуск

```bash
cd /opt/bubs-drop
docker compose -f deploy/docker-compose.yml up -d --build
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
  tar -czf - -C /app var/state.json > /var/backups/bubs-state-$(date +\%F).tar.gz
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
статусами `pending → sent → done/failed`.

---

## Платежи

Сейчас работает полный путь счёта с кассой-заглушкой:

1. Клиент создаёт счёт: `POST /api/wallet/invoices` → `{ invoice, payUrl }`.
2. Открывается `/api/wallet/invoices/:id/checkout` — страница «провайдера» (в демо зелёная кнопка «Оплатить»).
3. Оплата закрывает счёт; баланс и леджер меняются ровно один раз, повторный вебхук возвращает `already: true`.
4. Вебхук `POST /api/wallet/webhook` проверяет `x-signature = HMAC_SHA256(PAYMENT_SECRET, "<id>:<amount>")`.

Чтобы подключить реального провайдера (СБП/карта/крипта), замените две вещи: создание счёта (вместо `mock`
подставляйте ссылку провайдера) и проверку подписи в вебхуке (по его документации). Остальной код — леджер,
идемпотентность, история — уже готов и менять его не нужно.

## Экономика: что покрутить в `.env`

| Переменная | По умолчанию | Смысл |
| --- | --- | --- |
| `UPGRADE_EDGE` | `0.05` | Маржа апгрейда. 5% — норма рынка; 0 делает режим безрейковым |
| `WITHDRAW_MIN` | `100` | Минимальная цена предмета для вывода |
| `WITHDRAW_MAX_ACTIVE` | `3` | Сколько заявок держит один игрок |
| `WITHDRAW_HOLD_HOURS` | `0` | Удержание новых предметов; на проде логично `24` |
| `UPGRADE_EDGE` | `0.05` | Маржа апгрейда; раскладка всегда 10% |
| `WITHDRAW_MIN_DEPOSIT` | `0` | Порог пополнения для доступа к выводу |
| `FEED_BOTS` | `off` | Фейковые дропы в ленте; включайте только для демо |

Цены кейсов считаются из ожидаемой стоимости содержимого с маржой 10% (`src/shared/catalog.ts`), продажа
предмета — 90% цены рынка. Маржа кейса, маржа апгрейда и спред продажи — три источника дохода.

---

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

## Ограничения текущей сборки

- Хранилище — JSON-файл с атомарной записью. Для одного процесса это надёжно, для нескольких реплик — нет.
  Следующий шаг: Postgres + Redis (схема и план в `docs/ARCHITECTURE.md`).
- Реальных платежей нет: пополнение демо-эндпоинтом. Провайдер, вебхуки и леджер — этап 4 роадмапа.
- Трейд-бота нет: заявки на вывод обрабатываются вручную через админку, статусы уже размечены под бота.
- Steam-вход работает; проверка трейд-лока и публичности инвентаря появится вместе с ботом.
- Rate-limit в памяти процесса: при нескольких инстансах нужен Redis.

---

## Диагностика

| Симптом | Причина | Что делать |
| --- | --- | --- |
| Caddy отдаёт 502 | app не поднялся | `docker compose logs app`, проверить `.env` |
| `/auth/steam` → страница «не настроен» | пустой `STEAM_REALM` | задать домен и перезапустить |
| Steam возвращает `invalid_openid` | `STEAM_REALM` не совпадает с реальным доменом/схемой | привести к `https://<домен>` |
| 403 `blocked` у игрока | блокировка в админке | снять блокировку |
| Пустая лента | `FEED_BOTS=off` и ещё нет реальных дропов | это нормально |
| Сертификат не выдаётся | A-запись не на этот сервер / порт 80 закрыт | проверить DNS и `ufw` |

Логи: `docker compose logs -f app` или `journalctl -u bubs-drop -f`. Состояние — `var/state.json`
(в Docker — volume `bubs-drop_state`).
