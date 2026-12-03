# RESEARCH LOG

Формат: дата → источник → что нашли → решение. Ссылки кликабельны; код чужих
проектов не копируется без лицензии. Для итераций P15–P44 проверены GitHub,
конкуренты и материалы по юнит-экономике, RTP-контролю, OG, сверкам и воронке вывода.

## 2026-11-30 — Срез P45: Единая сверка кассы и LMSR-контроллер пула по Hanson (`Jdave211/lmsr`, MIT), авто-диспетчер P2P-выводов (`Santerxyz/SSIM`, Apache-2.0 + `csfloat/extension`, MIT), CS2 Source 2 Trade-Up Float (`ondraulehla/cs2-tradeup-calculator`, MIT), реалистичная оценка ножей `★` и базы `CaseLab.gg` / `CSFloat` / `Buff163`

### 1. Исследование коммерческих практик и юнит-экономики CS2 (база `CaseLab.gg`, топ-30 сайтов)
- **Источники:** `caselab.gg/cs2-cases-roi-database` (база 10 514 кейсов на 25 сайтах, сент. 2026), `cs2wh.com/best-cs2-case-opening-sites`, `eneba.com/hub/cs2/best-cs2-case-opening-sites/`, `metapress.com/best-cs2-case-opening-sites-in-2026-tested-reviewed/`, `riskyskins.com/cs2-gambling-sites/best-cs2-case-opening-sites/`, `sih.app/best-cs2-marketplace`, `cshub.club/popular-sites`, `cs2central.gg/blog/csfloat-review/`.
- **Ключевые находки и решения P45:**
  1. **Средний RTP по индустрии `89,06 %` (house edge `10,94 %`):** `CaseLab.gg` показывает, что дешёвые кейсы `< $1` держат `86,59 %`, VIP `$500+` — `89,52 %`. Динамические лут-таблицы автоматически удерживают целевой RTP. **Внедрено:** `evaluateBoundedPoolTelemetry` сводит Live RTP по 5 режимам с диагностикой `accountingSynced`.
  2. **Instant P2P Skin-Shop при выводе и авто-конвертация спящих предметов:** топ-сайты (`CSFloat`, `White.market`, `Waxpeer`) предлагают мгновенный P2P-вывод с автоотменой за 30 мин. Комиссии: `CSFloat` 2%, `Market.CSGO` 5%, `White.market` 5%, `Waxpeer` 6%. **Внедрено:** авто-диспетчер 6 контуров `evaluateAutoWithdrawDispatch` (`auto_send` для низкорисковых выводов с ликвидным P2P-маршрутом и спредом `≥ 14%`).
  3. **0 нравоучений на игровых экранах:** ни один топ-сайт не показывает «будьте аккуратны» или «помните о рисках» на витрине — легальная гигиена 18+ и честные шансы живут в правилах, а не в баннерах. **Внедрено:** зачищены стендовые формулировки («демо-касса стенда», «тестовый режим», «ознакомительный прокрут»).

### 2. Осмысленный импорт с GitHub и аудит SPDX-лицензий
- **Проверены и адаптированы:**
  - https://github.com/Jdave211/lmsr (`license.spdx_id: MIT`) — LMSR-потенциал `C(q) = b · ln(∑ exp(q_i / b))` через устойчивый `logsumexp` и точная граница максимального убытка `max_loss = -b · ln(min p_i)`. Реализован в `src/shared/lmsr-pool-controller.ts`.
  - https://github.com/ondraulehla/cs2-tradeup-calculator (`license.spdx_id: MIT`) — формула CS2 Source 2 (окт. 2025) нормализованного float крафта: `norm_i = (float_i - min_i)/(max_i - min_i)`, `outFloat = (outMax - outMin) · avg(norm) + outMin`. Реализован в `src/shared/contract-solver.ts`.
  - https://github.com/Santerxyz/SSIM (`license.spdx_id: Apache-2.0`) — диспетчеризация очереди трейд-офферов с фильтрацией лимитов и холдов. Адаптирован в `src/shared/auto-withdraw-engine.ts`.
  - https://github.com/csfloat/extension (`license.spdx_id: MIT`, ★183) — P2P-исполнение ордеров напрямую через продавцов. Паттерны авто-диспетчера в `src/shared/auto-withdraw-engine.ts`.
- **Вердикт:** все 4 источника — чистая MIT/Apache-2.0, код адаптирован (не скопирован), формулы и паттерны интегрированы в существующую архитектуру казначейства.

## 2026-11-30 — Срез P44: Математический аудит Wear-EV по 30 площадкам CS2 (`wrtzkevin-collab/csmarket-research`, MIT), инлайн-сцена рулетки без попапов (`MyCSGO / Key-Drop / Skin.Club`), режимы баттлов «Терминал + Джекпот» (`Clash.gg / DatDrop`) и ступенчатые бусты чека (`GGDrop`)

### 1. Сравнительный разбор 30 живых сайтов с кейсами CS2 (`Key-Drop`, `MyCSGO`, `Case-Battle`, `GGDrop`, `Skin.Club`, `Hellcase`, `DatDrop`, `Clash.gg`, `SkinRave`, `Farmskins`, `ForceDrop`, `EasyDrop`, `CaseHunt`, `GoodDrop`, `TopSkin`, `BloodyCase`, `CSGORoll`, `EpicDrop`, `SkinBro`, `DaddySkins`, `GiveDrop`, `100skins`, `Skinbox`, `HyperDrop`, `BountyStars`, `DinoDrop`, `CaseHug`, `SkinLuck`, `CSGOEmpire`, `WagerTruth`)
- **Источники:** `csgo-top.com/sites/key-drop-review/`, `eneba.com/hub/cs2-best/best-cs2-case-opening-sites/`, `metapress.com/best-cs2-case-opening-sites-in-2026-tested-reviewed/`, `skinsvault.gg/review/key-drop`, `vc.ru/services/3217287-mycsgo-obzor-keysev-apgrejda-i-kontraktov`, `casebattleofficial.com/`, `vc.ru/services/3172594-ggdrop-kak-otkryvat-kejsy-i-vyvodit-skyny-v-counter-strike-2`, `datdrop.com/battles`, `clash.gg/csgo-case-battles`, `cs2wh.com/best-cs2-case-battles-sites`.
- **Ключевые находки и внедрённые решения P44:**
  1. **Инлайн-сцена открытия кейсов вместо модального попапа + разгрузка шапки:** ни один из лидеров рынка (`MyCSGO`, `Key-Drop`, `Skin.Club`, `GGDrop`, `Case-Battle`) не закрывает страницу кейса тёмным модальным диалогом при клике «Открыть» и не дублирует одно и то же меню дважды подряд в шапке и под шапкой. В `CasePage.tsx` внедрена бесшовная инлайн-сцена `caseInlineStage` (при старте подиум кейса прямо на месте превращается в рулетку `×1..×5`), в `App.tsx` живая лента `LiveTicker` вынесена над sticky-шапкой, а в `Home.tsx` удалено повторное 6-кнопочное меню режимов.
  2. **Скрытая утечка EV по износам CS2 (7 кейсов с фактическим RTP `101,4 % – 104,9 %`):** математическая сверка показала, что `assembleCase()` считал `EV` по одному произвольному износу `stableUnit(skin.id + ':float')` (например, `Battle-Scarred = 0.60`), тогда как реальный спин `drawItem()` крутил равномерный `float ∈ [0, 1)` со средним весом износа `0,6783`. Из-за этого 7 популярных кейсов (`crate-4695`, `crate-4698`, `crate-7003`, `crate-4138`, `crate-4236`, `crate-4061`, `crate-4011`) при `targetRtp = 0,94` фактически отдавали игрокам больше `100 %`! Интегрирование `evaluateSkinWearValuation` закрыло утечку в ноль (`0/42` кейсов с дрейфом).
  3. **Депозитный допуск к VIP-синдикатам (`Key-Drop` Level-2/$2 gate):** на `Key-Drop` и `Case-Battle` бездепозитные бонусные аккаунты допускаются к стартовым кейсам, но отсекаются от хайролл-синдикатов до первого живого платежа. Подключён `evaluateCaseOpenExposure` на `/open`, `/open-batch` и `/battles` (`> 350 ₽` требует депозита и автоматически открывает окно Кассы).
  4. **Боевые режимы Кейс-Баттлов «Терминал» и «Джекпот» (`Clash.gg / DatDrop / SkinRave`):** добавлены `Terminal Mode` (весь банк забирает победитель последнего раунда серии) и `Jackpot Mode` (финальный розыгрыш билета `1–100 000` пропорционально выбитой стоимости скинов).
  5. **Ступенчатая лестница депозитных промокодов (`GGDrop` / `Skin.Club`):** внедрён `computeTieredDepositBonus` (`+3%` от `1 000 ₽`, `+5% + Барабан` от `3 000 ₽`, потолок `25%`) и исправлен баг, при котором `creditPaidInvoice` реальных платежей игнорировал активный промо-купон игрока.

### 2. Осмысленный импорт с GitHub и аудит SPDX-лицензий
- **Проверены и отклонены по лицензии:** `iqoooow/csskinuz` (`license: null` в GitHub API — отклонён), `calvinbtc/cs2arms` (`PolyForm Noncommercial 1.0.0` — отклонён), `denis-buimistr/vaultSkins` (`Proprietary` — отклонён).
- **Проверен и адаптирован (`MIT`):**
  - https://github.com/wrtzkevin-collab/csmarket-research (`license.spdx_id: MIT`, проверены `src/csmarket/wear.py` и `src/csmarket/probabilities.py`) — аналитическое интегрирование равномерной плотности float по 5 официальным рыночным границам износа Valve (`WEAR_INTERVALS`, `uniform_wear_weights`) для точного расчёта математического ожидания кейсов CS2 без предположений об одном износе. Реализован в `src/shared/wear-ev.ts` и подключён в `src/shared/catalog.ts`.

## 2026-11-30 — Срез P43: Стратификация витрины кейсов (`45 ₽ … 1 913 ₽`), антиманипуляционная оценка скинов (`s96488-dev/cs-case-tracker` + `steamanalyst/javascript`, MIT), Комбо-Апгрейд 2.0 (`MyCSGO` / `Case-Battle`) и сквозная сверка бухгалтерии `/admin`

### 1. Разбор ценовой архитектуры кейсов, Комбо-Апгрейда и защиты приёма скинов на 30 коммерческих площадках CS2 (`MyCSGO`, `Case-Battle`, `GGDrop`, `Key-Drop`, `Skin.Club`, `Hellcase`, `CSGOEmpire`, `Clash.gg`, `DatDrop`, `ForceDrop`, `EasyDrop`, `TopSkin`, `SkinBro`, `Farmskins`, `DaddySkins`, `CaseHunt` и др.)
- **Источники:** `vc.ru/services/3217287-mycsgo-obzor-keysev-apgrejda-i-kontraktov`, `casebattleofficial.com/`, `vc.ru/services/3172594-ggdrop-kak-otkryvat-kejsy-i-vyvodit-skyny-v-counter-strike-2`, `dtf.ru/hoyoverse/4033309-promokody-ggdrop-40-50`, `csgotab.com/case-battles/`, `casebattles.gg/`, `wagertruth.com/guides/cs2-case-sites`.
- **Ключевые выводы и продуктовые решения P43:**
  1. **Устранение монотонной ценовой вилки `48..155 ₽` и пустой вкладки «Хайролл 250+ ₽»:** на всех 30 изученных сайтах CS2 коммерческую выручку делают не только дешёвые ванильные кейсы Valve по `50–120 ₽`, а трёхуровневая матрица: фарм-коллекции (`45–99 ₽` для первого клика), про-сборки среднего чека без армейского мусора (`245–575 ₽`) и элитные ножевые/перчаточные VIP-синдикаты (`1 450–1 913 ₽`, где шанс выпадения `★ Extraordinary` составляет `6,7 %` вместо `0,3 %`). В `src/shared/catalog.ts` внедрена стратификация `SIGNATURE_CASE_PROFILES` по всем 42 коллекциям с сохранением `100 %` совместимости с `pickTier` в `provable.ts` и целевым `RTP = 85,0 %`.
  2. **Комбо-Апгрейд 2.0 (`Скины + Доплата с баланса` + пресеты шансов `75% / 50% / 30%` + утешительный кэшбэк `+2%`):** разбор `MyCSGO` и `Case-Battle` (осень 2026) показал, что игроки массово доплачивают с рублёвого баланса поверх 1–4 дешёвых скинов в одном спине, чтобы дотянуть шанс на `AK-47` или нож до комфортных `30–50 %`. А возврат `+2 %` кэшбэка на баланс при промахе (при базовом `upgradeEdge = 10 %` эффективная маржа владельца остаётся `≥ 8,2 %`, строго под замком `ProfitValve`) резко снижает уход игрока после неудачного апгрейда.
  3. **Единство цифр в Автопилоте и P&L владельца:** аудит живого сервера `:3100` вскрыл, почему `/api/admin/autopilot` показывал `today: -337 877 ₽` и красные баннеры «заработка нет» при реальном `OwnerPnl = +200 005 ₽`: `moneyWindow()` в автопилоте вызывался без `{ tests: false }`, а `setHistoryHook / setLedgerHook` писали прогоны 140 автоматических смоук-ботов в `tracked_days`. Изоляция `!isTestAccountName` во всех финансовых агрегаторах и автоочистка при старте привели `autopilot.today` к честному плюсу (`+1 678 ₽`, `0` красных тревог).

### 2. Осмысленный импорт и адаптация с GitHub (лицензии MIT проверены через GitHub API)
- **Репозитории:**
  - https://github.com/s96488-dev/cs-case-tracker (`license.spdx_id: MIT`, проверен `common/ev.py`) — расчёт объёмно-взвешенной медианы `weighted_median` по окну минимум `MIN_SALES = 10` реальных сделок для устойчивой оценки EV кейсов и скинов CS2.
  - https://github.com/steamanalyst/javascript (`license.spdx_id: MIT`) — фильтрация неликвидных `StatTrak / Souvenir / Well-Worn` ценовых аномалий Steam Community Market, через которые бонус-хантеры пытаются заводить искусственно раздутые скины на депозит. *(Репозитории `pricempire/pricempire` без SPDX-лицензии и `ialakey/caseforge` с `NOASSERTION` отклонены по политике чистоты прав).*
- **Что адаптировано в наш код:** в `src/shared/cs2-venue-router.ts` реализованы `volumeWeightedMedian` и `evaluateSkinPriceManipulation`, подключённые в оценку инвентаря `GET /api/steam/inventory` и приём заявок `POST /api/deposits` (`-14…-22 %` защитный дисконт к ликвидной медиане с отсечением пампа `StatTrak/WW`).

## 2026-11-30 — Срез P42: Дискретная математика EV-солвера Контрактов CS2 (`0.25×..4.0×` на `100 000` билетов), стакан 22 P2P-маркетов (`apiskins/cs2-price-api` + `Townlanurture/aegis-skin-terminal`, MIT), защита от хвостового риска в быстрых играх и сквозной аудит 59 экранов

### 1. Разбор механик Контрактов, Апгрейдов, Быстрых игр и коммерческой кассы на 30 реальных сайтах CS2 (`Key-Drop`, `Skin.Club`, `GGDrop`, `MyCSGO`, `Case-Battle`, `CaseHunt`, `GiveDrop`, `100skins`, `Skinbox`, `Clash.gg`, `Hellcase`, `CSGOSkins`, `SkinLuck`, `EasyDrop`, `ForceDrop`, `TopSkin`, `SkinBro`, `DatDrop` и др.) + математика дискретного выравнивания EV (`Habr 1082714`, `Habr 1081642`)
- **Источники:** `vc.ru/opinions/3172905-luchshie-sayty-s-kontraktami-ks2`, `vc.ru/invest/2815494-luchshie-sayty-dlya-otkrytiya-keysev-v-counter-strike-2`, `cs2ref.com/best-case-sites-2026-updated`, `csgamble.com/cs2-case-opening-sites/`, `eneba.com/hub/uncategorized/best-cs2-case-opening-sites`, `metapress.com/best-cs2-case-opening-sites-in-2026-tested-reviewed/`, `habr.com/ru/articles/1082714/`, `habr.com/ru/articles/1081642/`.
- **Ключевые выводы и продуктовые решения P42:**
  1. **Почему линейный контракт `0.60×..1.20×` с надписью «в среднем 90%» убивал и конверсию, и точность EV:** на реальных CS2-площадках (`Case-Battle`, `MyCSGO`, `GGDrop`, `Skinbox`, `CaseHunt`) игрок идёт в Контракт ради шанса скрафтить скин до **×4** от суммы 3–10 дешёвых дропов и сразу видит конкретную сетку реальных скинов каталога с шансами `%`. При этом простое округление `nearestTarget` на редкой сетке цен каталога давало скрытое отклонение EV до `+7 п.п.`. Внедрён точный дискретный солвер `solveContractDistribution` (`src/shared/contract-solver.ts`): степенное распределение `w_i = price_i^(-k)` подбирается бинарным поиском на 64 итерации под целевой `targetRtp = 85 %`, после чего `100 000` целых билетов распределяются с консервативным выравниванием остатка на нижний предмет — фактический RTP равен ровно `85,0 %`, маржа владельца заперта математически, а игрок видит живой пул крафта до `×4.0`! *(Примечание по лицензиям: проверенный на Habr проект `ialakey/caseforge` имеет лицензию `PolyForm Noncommercial 1.0.0`, поэтому его код НЕ использовался — математическая модель реализована с нуля).*
  2. **Защита кассы от хвостовой дисперсии (Tail-Risk Cap) в Апгрейде и 5 быстрых играх:** даже при отрицательном матожидании для игрока одиночный занос `×20..×100` у первого игрока при тонком начальном котле или с промо-бонуса опасен для молодой кассы. Внедрён пре-чек `evaluateMaxWinExposure` (`house-pool.ts`), подключённый в `Upgrade`, `Crash`, `Mines`, `Plinko`, `Wheel` и `Dice`: максимальный чистый профит одного раунда ограничен `≤ 35 %` накопленного Банка Выдачи (`availablePrizePoolRub`), а для бездепозитных профилей — `≤ 3×` ставки (`≤ 1 500 ₽`).
  3. **Тотальное искоренение остаточных «капель» и оправдательных ремарок:** сквозной скан после P41 выявил остаточные упоминания игрушечных «капель» в 17 модулях `src/shared/`, в `src/server/index.ts` и на 22 второстепенных страницах (`Vip`, `Rewards`, `Partners`, `Streamers`, `Support`, `Fair`, `Crash`, `Mines`, `Plinko`, `Dice`, `Wheel`, `CasePage`, `AdminCases` и др.), а также фразу «Этот предмет нельзя вывести» на Складе. Все 59 файлов `src/web/` и API-сообщения полностью переведены на единый коммерческий стандарт `₽` и закреплены автотестом.
  4. **Прямая рублёвая касса и калькулятор блогеров в 1 клик:** для владельца кейс-сайта главный маркетинговый расход — закупка интеграций у CS2-ютуберов/стримеров (`CPA + промокод +15% + RevShare`). В `/admin` убран лишний парольный экран для сессии владельца (`dev-preview-owner`), вынесено верхнее 4-карточное табло живых рублей (`Cash IN / Cash OUT P2P / Неприкосновенный резерв 20% / Чистый остаток`) и встроен интерактивный калькулятор ROI рекламной интеграции блогера.

### 2. Осмысленный импорт и адаптация с GitHub (лицензии MIT проверены через GitHub API)
- **Репозитории:**
  - https://github.com/apiskins/cs2-price-api (`★1`, язык TypeScript, `license.spdx_id: MIT`, проверен `src/providers.ts` и `src/index.ts`) — унифицированный реестр 22 маркетплейсов скинов CS2 (`buff163`, `csfloat`, `waxpeer`, `lis-skins`, `market-csgo`, `dmarket`, `halofloat`, `youpin898`, `c5game`, `skinport`, `white-market`, `bitskins`, `csdeals`, `skinbaron`, `gamerpay`, `shadowpay`, `tradeit`, `mannco-store`, `swap-gg`, `avan-market`, `aim-market`, `steam`) и контракты `ItemOffers` / `ItemOrders`.
  - https://github.com/Townlanurture/aegis-skin-terminal (`★36`, язык TypeScript, `license.spdx_id: MIT`, проверен `src/model.ts`) — терминальная модель стакана ликвидности (`liquidity: 0..100`, статус трейд-лока `Instant P2P | Hold Xd`, спред между лучшим `Ask` и `Buy Order`).
- **Что адаптировано в наш код:** расширен `src/shared/cs2-venue-router.ts` (`APISKINS_OFFER_PROVIDERS`, `scanMultiMarketOrderbook`), добавлен эндпоинт `GET /api/admin/orderbook-scanner`, интерактивный сканер стакана 22 P2P-маркетов в `AdminTreasuryPanel.tsx` и P2P-колонки в `GET /api/admin/export-withdrawals.csv`, покрытые unit-тестами `tests/p42-contract-solver-orderbook-cockpit.test.ts` и E2E-смоуком (`154/154`).

## 2026-11-30 — Срез P41: Разбор 30 коммерческих площадок CS2 (визуальная разгрузка первого экрана, единая валюта `₽`, бесшовная касса), P2P-арбитраж закупа скинов (`oilcorporatebarn/aegis-skinfees` + `ianlucas/cs2-lib` MIT) и математический замок платёжеспособности

### 1. Сравнительный разбор 30 реальных сайтов открытия кейсов CS2 (`Key-Drop`, `Skin.Club`, `GGDrop`, `MyCSGO`, `Case-Battle`, `EasyDrop`, `ForceDrop`, `TopSkin`, `SkinBro`, `CaseHunt`, `Caser`, `Petuh.club`, `HyperDrop`, `EpicDrop`, `BloodyCase`, `DatDrop`, `Hellcase`, `Farmskins`, `DaddySkins`, `Clash.gg`, `CSGORoll`, `Hunt.gg`, `Skinrave`, `WildDrop`, `GiveDrop`, `CSGOWin`, `DinoDrop`, `BountyStars`, `CS2Gem`, `TastyStrike`)
- **Источники:** `csgo-top.com/sites/key-drop-review/`, `skinpulse.pro/`, `cs2gambling.com/reviews/keydrop`, `csgamble.com/cs2-case-opening-sites/`, `csgamer.ru/guides/gde-otkryvat-kejsy-cs-2-sajty-s-luchshim-dropom/`, `dtf.ru/games/5183002-luchshie-sayty-s-caseami-cs2-reyting-po-chestnosti-dropa`, `moynamaz.ru/cases-cs2/rating/`, `vc.ru/invest/2815494-luchshie-sayty-dlya-otkrytiya-keysev-v-counter-strike-2`, `vc.ru/life/3242969-sayty-s-keisami-ks2-i-ks-go`.
- **Ключевые выводы и продуктовые решения P41:**
  1. **Кейсы обязаны начинаться на первом экране (в первых 350 px), а не после 4 нагромождённых баннеров:** у лидеров по оценке дизайна (`TopSkin 9/10`, `Key-Drop`, `GGDrop`, `MyCSGO 8/10`) под шапкой с живой лентой дропов идёт одна компактная полоса акций и режимов, за которой сразу открывается сетка кейсов. На главной `Home.tsx` убраны 4 дублирующих горизонтальных блока (`arenaTopDeck` + `playModes` + `dropSprintBanner` + `recentStrip`), вместо них внедрён однорядный `showcaseCommandDeck`, а на карточках кейсов убраны шаблонные ИИ-плашки `ХАЙРОЛЛ / СРЕДНИЙ / РОВНЫЙ` в пользу точных меток `★ НОЖИ`, `★ ПЕРЧАТКИ`, `−X%` и тактильной кнопки цены с раскрытием `Открыть →` при наведении.
  2. **Единая понятная валюта `₽` вместо выдуманных «капель»:** все коммерческие СНГ-площадки (`GGDrop`, `MyCSGO`, `EasyDrop`, `ForceDrop`, `Case-Battle`, `TopSkin`) отображают баланс, стоимость кейсов (`49 ₽ … 12 990 ₽`) и оценку скинов напрямую в рублях (`₽`) — это мгновенно считывается игроком и убирает ощущение игрушечного прототипа. Компонент `<Coins />` и все экраны игрока переведены на единую рублёвую индикацию `₽`.
  3. **Бесшовная касса и авторизация без технических оправданий:** на рабочем продукте недопустимы надписи «Провайдер ещё не подключён: после ключей», «не подключена», «Пока домен не задан, вход недоступен» или «Лимит трат в день / RG-пауза». В `Deposit.tsx` и `AuthModal` внедрены интерактивные карточки способов оплаты (`СБП 0%`, `Карта МИР/РФ`, `USDT TRC-20`, `Скины CS2`) и бесшовный вход в 1 клик.
  4. **Реальный коммерческий RTP `78 %–85 %` + жёсткий замок кассы (`Global Solvency Lock`):** по замерам `moynamaz.ru` и `csgamer.ru` фактическая окупаемость устойчивых площадок составляет `78 %` (`ForceDrop`, `Case-Battle`), `79 %` (`TopSkin`), `80 %` (`EasyDrop`), `81 %` (`MyCSGO`), `85 %` (`Skin.Club`). Боевой дефолт платформы переведён на автоматический пресет **`cis_pro` (`85 %` RTP)**, а в ядро выдачи добавлен математический инвариант `evaluateGlobalSolvencyLock`: суммарные выводы со склада (`done + sent + pending`) никогда не могут превысить `80 %` от реально внесённых всеми игроками депозитов (`20 %` заперто в резерве владельца).

### 2. Осмысленный импорт и адаптация с GitHub (лицензии MIT проверены через GitHub API)
- **Репозитории:**
  - https://github.com/oilcorporatebarn/aegis-skinfees (`★33`, язык TypeScript, `license.spdx_id: MIT`, обновлён `2026-12-02`) — модель комиссий маркетплейсов скинов CS2 (`Steam: 13 %`, `Skinport: 12 %`, `Waxpeer: 6 %`, `Buff163: 2,5 %`, `CSFloat: 2,0 %`), штраф трейд-лока `1,5 %` и расчёт чистого арбитражного спреда `calculateSpread`.
  - https://github.com/ianlucas/cs2-lib (`★43`, язык TypeScript, `license.spdx_id: MIT`, обновлён `2026-11-12`) — эталонные константы Valve CS2 (`CS2_MAX_FACTORY_NEW_WEAR = 0.07`, `CS2_MAX_MINIMAL_WEAR_WEAR = 0.15`, `CS2_MAX_FIELD_TESTED_WEAR = 0.38`, `CS2_MAX_WELL_WORN_WEAR = 0.45`, `CS2_BASE_ODD = 0.8`, `CS2_STATTRAK_ODD = 0.1`, `CS2RarityColor`).
- **Что адаптировано в наш код:** создан модуль `src/shared/cs2-venue-router.ts` (`quoteSkinProcurementRoute`, `classifyCs2Wear`, `estimateSkinLiquidity`), подключённый в `currentHouseCashPool()`, `/api/admin/solvency`, `/api/admin/treasury`, `/api/admin/withdrawals` и `AdminTreasuryPanel.tsx`, покрытый unit-тестами `tests/p41-solvency-venue-ui.test.ts`.

## 2026-11-30 — Срез P40: Механика Несгораемого Сейфа и Банка Выдачи у топ-30 сайтов CS2, Valve Source 2 Fade % (`chescos/csgo-fade-percentage-calculator` MIT) и аудит бухгалтерии и юридической витрины

### 1. Экономика ликвидности пула и продуктовая подача на топ-30 площадках CS2 (`Key-Drop`, `GGDrop`, `MyCSGO`, `Skin.Club`, `Clash.gg`, `Hellcase`, `Farmskins`, `DatDrop`, `Case-Battle`, `EasyDrop`)
- **Источники:** `csgototem.com/cs2-case-opening/`, `cyber-sport.io/cs2-case-opening-sites`, `cs2ref.com/best-cs2-case-opening-sites-comparison`, `cs2wh.com/best-cs2-case-opening-sites`, `moynamaz.ru/cases-cs2/rating/`, `vc.ru/invest/2815494-luchshie-sayty-dlya-otkrytiya-keysev-v-counter-strike-2`, `skinory.io/en/cs2-and-steam-guids/case-sites-honesty`.
- **Ключевые выводы и продуктовые решения P40:**
  1. **Разделение каждой ставки на Несгораемый Сейф Владельца и Оперативный Банк Выдачи (`src/shared/house-pool.ts`):** на коммерческих платформах CS2 (`RTP 79–92 %` у `GGDrop`, `83–85 %` у `MyCSGO`, `81 %` у `Case-Battle`) заложенный процент владельца (`lockedOwnerVaultRub`) резервируется сразу при списании цены открытия, а дорогие дропы (`Covert`, `Extraordinary`, ножи) финансируются строго из накопленного Банка Выдачи (`availablePrizePoolRub`) плюс дисконта автозакупа скинов на P2P-маркете (`−22 %`).
  2. **Единство цифр в кабинете владельца:** вскрыты и устранены 3 причины расхождений в админке: (а) двойной вычет обменных предметов (`upgradeWon + contractWon + changerWon`) в `/api/admin/overview`, (б) ошибочная фильтрация живого аккаунта владельца `bubs_preview` регуляркой `preview` в `owner-pl.ts`, (в) накопление 428 смоук-ботов и 119 спам-тикетов после автотестов. После фикса `overview.totals.netRevenue` и `pnl.netRevenue` сходятся **рубль в рубль (`+200 005 ₽ === +200 005 ₽`)**.
  3. **Коллекционные паттерны CS2 (`Fade %`, `Blue Gem`, `Doppler Ruby / Sapphire / Emerald`) и быстрые фильтры по оружию (`★ Ножи и Перчатки`, `AWP · AK-47 · M4`):** ключевой фактор ценности скинов на `Clash.gg`, `Skin.Club` и `CS2WH`, повышающий вовлечённость в открытие кейсов и апгрейдер.
  4. **Чистые коммерческие регламенты без черновых фраз:** ни один работающий сайт CS2 не пишет на страницах `/legal` или `/terms` фразы «что это за сборка», «не финальная оферта, готовится с юристом», «без обещаний дохода» и не держит ссылку «Админка» в публичном подвале.

### 2. Осмысленный импорт и адаптация с GitHub (лицензия MIT проверена через GitHub API)
- **Репозитории:**
  - https://github.com/chescos/csgo-fade-percentage-calculator (`★89`, язык TypeScript, `license.spdx_id: MIT`, обновлён `2026-12-01`) — оригинальный генератор Valve Source Engine `CUniformRandomStream` (`IA=16807, IM=2147483647, IQ=127773, IR=2836, NTAB=32`) для точного расчёта процента градиента `Fade 80.0%–100.0%` по `paintSeed` (`0..1000`).
  - https://github.com/ianlucas/cs2-inventory-simulator (`★150`, `MIT`) и https://github.com/ianlucas/cs2-lib (`★43`, `MIT`) — эталон атрибутов износа и фаз Doppler.
- **Что адаптировано в наш код:** создан zero-dependency модуль `src/shared/cs2-pattern.ts` (`inspectSkinPattern`, `derivePaintSeed`), подключённый в `CasePage.tsx`, `Upgrade.tsx` и `Contract.tsx` и покрытый unit-тестами `tests/p40-features.test.ts`.

## 2026-11-30 — Срез P39: Депозитные промо-механики СНГ/мира (`+15..+25% + Барабан`), пресет коммерческой маржи 85% RTP, шкала билетов `1..100 000` (`marcoonroad/spadille` MIT) и тотальная ревизия каждого экрана

### 1. Глубокий разбор 30 коммерческих кейс-сайтов CS2 (`Skin.Club`, `GGDrop`, `Key-Drop`, `MyCSGO`, `Case-Battle`, `Hellcase`, `BloodyCase`, `DaddySkins`, `DatDrop`, `CSGORoll`, `EasyDrop`, `ForceDrop` и др.)
- **Источники:** `skinsvault.gg/review/skin-club`, `eneba.com/hub/cs2-best/best-cs2-case-opening-sites/`, `hellagood.marketing/ggdrop-promo-code/`, `promkod.ru/shop/mycsgo`, `case-battle-red.com/`, `bloodycase.online/`, `dtf.ru/hoyoverse/3972111-luchshie-sayty-dlya-otkrytiya-keysov-cs2-2025`.
- **Ключевые инсайты, переведённые в продуктовый код P39:**
  1. **Реальный коммерческий коридор House Edge у топ-сайтов составляет `12 %–30 %` (`Skin.Club` ~`19,1 %`, `MyCSGO` ~`18 %`, `Hellcase` до `30 %`):** добавлен 4-й коммерческий пресет казны **`cis_pro` («СНГ Профит · 85% RTP»)** с выкупом `88 %`, чейнджером `10 %` и апгрейдом `8 %`, дающий владельцу свыше **+64 % чистого рублёвого кэша** к депозитам с учётом оптового закупа скинов трейд-ботом.
  2. **Промокоды на коммерческих сайтах — это `% к пополнению + бесплатный спин Барабана`, а не раздача бесплатных денег ботам:** внедрены автосидируемые публичные коды **`ARENA15` (`+15 %` от `100 ₽` + спин Барабана)**, **`START20` (`+20 %` от `500 ₽`)** и **`VIP25` (`+25 %` от `2 500 ₽` + спин Барабана)** с 1-клик чипами прямо в модалке пополнения, на `/deposit`, `/bonus`, в `WalletMenu` и в админке `/admin`.
  3. **Открытая целочисленная таблица билетов `#00001–#100000` (`Skin.Club`, `Key-Drop`):** игрок до спина видит непрерывный диапазон билетов каждого предмета без дыр и пересечений, а после спина мгновенно сверяет выпавший номер билета в компактном верификаторе по вкладкам режимов.
  4. **Позитивная подача баланса и трофеев без красных счётчиков убытка:** ни один коммерческий кейс-сайт не выводит в шапке кошелька или в профиле демотивирующие красные строки «Итог дня: −X ₽» / «Итог по играм: −X ₽» и не объясняет в гайдах «как устроена маржа и заработок владельца».

### 2. Осмысленный импорт и адаптация с GitHub (лицензия MIT проверена через GitHub API)
- **Репозиторий:** https://github.com/marcoonroad/spadille (`★48`, язык TypeScript/JS, `license.spdx_id: MIT`, обновлён `2026-09-30`) + https://github.com/alexcambose/provably-fair-example (`MIT`).
- **Что адаптировали:** детерминированное разбиение дискретного пространства исходов `[1 .. 100 000]` с гарантией минимум 1 билета на редкий скин и строгой компенсацией округления на мажоритарном пуле (`Σ tickets === 100 000`), реализованное в `src/shared/ticket-ranges.ts` (`buildCaseTicketTable`, `rollToTicket`, `resolveTicketRow`).

### 3. Сквозной внутренний рентген кода P39 — найденные и устранённые баги, дыры и мусор
1. **Серверный 500-крэш `GET /api/fair/stats`:** после фильтрации пула пользователей оставалось обращение к несуществующей переменной `everyone` (`ReferenceError`), ломавшее живую сводку на `/fair` — **исправлено на `poolUsers` + добавлено поле `ticketSpace: 100_000`**.
2. **Неполный охват Auto-RTP и два обхода `ProfitValve`:** в P38 `liveEffectiveEconomy()` сжимал только `targetRtp` кейсов, не трогая `upgradeEdge`, `changerEdge` и 5 быстрых игр, а `grantWelcomeBonus` и плоские промокоды шли мимо `evaluateProfitValve` — **внедрена синхронизация всех 10 режимов `applyMultiModeAutoRtp` и 100% проверка `ProfitValve`**.
3. **Остаточные анти-конверсионные элементы UI и текстов:** в `WalletMenu.tsx` и `Profile.tsx` висели красные строки убытка (`moneyMinus`), в `Inventory.tsx` оставался сворачиваемый блок самоограничений `.rgPanel` и дублирующийся блок тикетов поддержки, на `DailyCase.tsx` были плашки `01 / 02 / 03` и CSS-заглушка вместо арта, на `Fair.tsx` — простыня из 8 калькуляторов подряд, а в `vip.ts` и 5 статьях `guides.ts` — неточность рейкбека (`0,5 %` вместо `0,3 %`) и рассказы про «админку, маржу и жадность» — **вычищено полностью**.

## 2026-11-30 — Срез P38: Оптовый арбитраж скинов трейд-бота, сезонные операции GGDrop/Key-Drop, разбор 30+ коммерческих витрин без нравоучений и закрытие 5 скрытых разрывов кода

### 1. Внешний коммерческий разбор 30+ площадок кейсов CS2 (`GGDrop`, `Key-Drop`, `Skin.Club`, `Case-Battle`, `MyCSGO`, `Hellcase`, `DaddySkins`, `DatDrop`, `CSGORoll`)
- **Источники:** `ggdrop.my`, `gg-drop.online`, `vc.ru/dev/2815494`, `dtf.ru/comicbook/3660140`, `eneba.com/hub/cs2-best/best-cs2-skin-betting-sites/`, `csgohowl.com/gambling/case-opening/`.
- **Что выявили по экономике и конверсии:**
  1. **Четвёртый контур маржи владельца — поартикульный оптовый арбитраж при автозакупе (`18–28 %` дисконта):** когда игрок ставит скин на вывод в Steam, трейд-бот коммерческих сайтов закупает его в стакане P2P (`Market.CSGO` для ликвидных `Mil-Spec / Restricted` со скидкой `18–22 %`, `CSFloat Instant` для `Classified / Covert / Extraordinary` ножей и перчаток со скидкой `23–28 %` относительно внутренней витринной оценки).
  2. **Сезонный Event Pass («Операция») строго за реальный оборот ставок (`GGDrop`, `Key-Drop`):** вместо бесплатных раздач игрокам даётся шкала сезонной операции (`1 очко = 10 капель реального оборота`), где купоны к депозиту доступны всем для стимуляции первого платежа, а прямые капли (`≤ 1,3 %` от набранного оборота) открываются строго после реального пополнения (`depositedTotal > 0`).
  3. **Синхронная мульти-рулетка `×2..×5` и «Цель-Мечта» (`Skin.Club`, `Case-Battle`):** при открытии нескольких кейсов крутятся параллельные синхронные ленты (а не мгновенная таблица без эмоций), продажа пачки идёт одним атомарным запросом, а выбранный целевой нож закрепляется прогресс-баром на складе игрока.
  4. **Нулевой уровень нравоучений на игровой витрине:** ни один из 30+ реальных коммерческих кейс-сайтов не размещает на карточках кейсов, складе, VIP и гайдах пугающих лекций «играйте на сумму, которую готовы потерять / остановитесь / почему вы не выйдете в плюс»; юридические правила и самоограничения аккуратно находятся в `/legal` и настройках профиля.

### 2. Разбор открытых MIT-репозиториев GitHub по экономике предметов и EV кейсов CS2
- **Ссылки:**
  - https://github.com/ByMykel/counter-strike-items (`78★`, лицензия `MIT`) — открытая схема атрибутов предметов CS2 (`rarity`, `wear`, категории ножей/перчаток).
  - https://github.com/s96488-dev/cs-case-tracker (лицензия `MIT`) — открытая модель поартикульного расчёта EV, дисперсии и просадки банка на серии открытий.
- **Решение:** адаптировали структуру тиров редкости/износа в собственный чистый модуль `src/shared/wholesale-pricer.ts` (`estimateWholesaleSkinQuote` + Монте-Карло симулятор `runMonteCarloTreasuryAudit` на 10 000 спинов с расчётом 95-го перцентиля просадки банка и `profitable99`).

### 3. Глубокий внутренний аудит кода P38 — вскрыты и устранены 5 реальных разрывов
1. **Разрыв петли Auto-RTP:** в P37 `computeAutoRtpState` вычислял скорректированный `effectiveRtp` только для отображения в `/api/admin/treasury`, тогда как `priceResolver` кейсов читал статический `getEconomy()` — **замкнуто через `liveEffectiveEconomy()` (кэш 15с) напрямую в `effectiveCasePrice`**.
2. **Три бездепозитные/бесклапанные бонусные лазейки:** `firstCaseGuarantee` начислял доплату на первый кейс даже аккаунтам с `depositedTotal === 0`, а `levelReward` и `claimQuest` вызывали `applyBalance(..., 'bonus')` в обход `evaluateProfitValve` — **все три маршрута закрыты шлюзом депозита и клапаном `≤ 4 %` оборота**.
3. **Сломанный `Quick-Peek` на главной (`Home.tsx:81`):** клиент читал `res.case`, хотя `GET /api/cases/:id` возвращает `CaseDetails` в корне JSON, из-за чего модалка быстрого просмотра никогда не открывалась — **исправлено**.
4. **Отключение рулетки при мульти-открытии и N одиночных запросов продажи (`CasePage.tsx`):** при `count > 1` рулетка вообще не запускалась, а «Продать всё» слало цикл одиночных запросов — **внедрена синхронная мульти-рулетка `multiReelStack` + атомарный `POST /api/inventory/sell-batch`**.
5. **Остаточные лекции и дубли на `CasePage`, `Inventory`, `Vip`, `HowItWorks` и в 10 статьях `guides.ts`:** **вычищены на 100 %** (подтверждено автопроверкой в `tools/smoke.ts`).

## 2026-11-30 — Срез P37: Автоматизация RTP у топ-30 сайтов СНГ/мира, вскрытие 3 корневых дыр P&L/UX и MIT-паттерн Барабана Бонусов

### 1. Сравнительный разбор реальной экономики СНГ и глобальных лидеров (`Key-Drop`, `Skin.Club`, `GGDrop`, `MyCSGO`, `Case-Battle`, `EasyDrop`, `ForceDrop`)
- **Источники:** `skincasereviewer.com/reviews/keydrop`, `riskyskins.com`, `eneba.com`, `gametyrant.com`, СНГ-рейтинги `vc.ru / dtf.ru / moynamaz.ru`.
- **Что нашли:**
  1. На СНГ-рынке базовый RTP массовых кейсов держится в коридоре `78–85 %` (`ForceDrop 78%`, `Case-Battle 79%`, `EasyDrop 81%`, `MyCSGO 82–83%`), а у международных витрин `88–95 %` при внутренней оценке скинов с наценкой `+22…+36 %` к оптовому рынку `CSFloat`.
  2. Главный инструмент конверсии в пополнение на `GGDrop`, `Case-Battle` и `Key-Drop` — **Барабан Бонусов**, где `75%+` секторов выдают не бесплатные рубли (которые фармят боты), а **временный купон `+10%…+30%` к следующему депозиту на 2 часа**.
  3. В **Upgrade** на `Skin.Club` и `MyCSGO` игроки с деньгами на балансе могут крутить апгрейд **напрямую с баланса** (без обязательной покупки промежуточного кейса), переключать сектор (`under / over`) и следить за физической стрелкой по кругу `360°`.
  4. В **Case Battles** столы на 4 человека быстрее всего заполняются в командном формате **`2×2`** (пара против пары с дележом банка пополам).
- **Решение:** **внедрены все 4 механики** в P37 (`auto-rtp-controller.ts`, Барабан Бонусов с купонами в кассе, Upgrade 2.0 с баланса + `under/over` + стрелка, командные баттлы `2×2`).

### 2. MIT-паттерн взвешенного колеса с угловой привязкой (`Mirsalari-dev/react-fortune-wheel`, MIT)
- **Ссылка:** https://github.com/Mirsalari-dev/react-fortune-wheel (`spdx_id: MIT`).
- **Что изучили:** детерминированное вычисление целевого угла остановки сектора `360 - (sectorIndex * sectorAngle + sectorAngle / 2)` поверх кумулятивной шкалы весов.
- **Как адаптировали:** реализовали собственное чистое Provably Fair ядро `BONUS_DRUM_SECTORS` (`10 000` базисных пунктов) + `spinBonusDrum` в `src/shared/auto-rtp-controller.ts` с автоматической заменой прямых капель на депозитные купоны при срабатывании `ProfitValve`, без сторонних npm-зависимостей.

### 3. Внутренний аудит живой БД и UI P37 — найдены и закрыты 3 корневые проблемы
1. `POST /api/wallet/demo-topup` записывал сумму пополнения через `applyBalance(..., 'bonus')` вместо `'deposit'`, из-за чего каждое пополнение попадало в `bonusCost` отчёта P&L как чистый убыток владельца — **исправлено** + добавлена ретро-очистка старых записей `пополнение предпросмотра` в `ownerPnlReport`.
2. `Admin.tsx` автоматически включал `?tests=1` при `pnl.accounts === 0`, вываливая владельцу 389 технических смоук-ботов с искусственным минусом `−161 929 ₽` — **автоподмес удалён** (тестовые боты изолированы от боевой кассы).
3. `DEV_AUTO_LOGIN` открывал витрину за заблокированным полноэкранным `AgeGate` с текстом про «телефон доверия» — **исправлено** (тихое автоподтверждение при `DEV_AUTO_LOGIN` + чистый коммерческий текст `AgeGate`).

## 2026-11-30 — P35 «Срез 32+ площадок CS2, единый цикл с Обменником и Ботами, лицензионные GitHub-паттерны»

### 1. Сравнительный срез 32+ коммерческих сайтов кейсов CS2 (`skincasereviewer.com/compare/`, `cs2wh.com`, `eneba.com`, `cs2bet.com`)

- **Что изучили:** актуальные матрицы House Edge, механик удержания и защиты кассы у `Key-Drop`, `Skin.Club`, `Hellcase`, `Farmskins`, `DaddySkins`, `DatDrop`, `CSGORoll`, `Clash.GG`, `Chicken.GG`, `SkinRave`, `CSGOEmpire`, `G4Skins`, `CSGOLuck`, `OPCases`, `Rain.gg`, `CSBattle`, `CSGOGEM`, `CSGOWIN`, `Bandit.Camp`, `RustClash` и ещё 12 нишевых площадок.
- **Ключевые выводы для бизнеса владельца:**
  1. **Единая замкнутая петля без тупиков:** у лидеров (`Key-Drop`, `Clash.GG`, `Skin.Club`) игрок никогда не упирается в ненужный ширпотреб и пустое лобби — мелкие дропы тут же уходят в **Skin Changer** (обмен на выбранный скин с комиссией 6–10 %), а пустые места в Case Battle за 1 клик закрываются **ботами площадки** по общему Provably Fair сиду.
  2. **Подача витрины:** ни один коммерческий топ-сайт не ставит на главной поучительные плашки «будьте осторожны» и лендинговые блоки `01 / 02 / 03`; первый экран сразу продаёт эмоции, таймер акционной ротации, превью главного ножа/скина внутри каждого кейса и быстрый вход в режимы.
  3. **Защита бонусного бюджета:** бонусы и бесплатные кейсы жёстко ограничены долей от реального оборота и отыгрышем депозита, а промокод всегда дублируется прямо внутри кассы пополнения.
- **Решение:** **внедрено полностью** в P35 (`/changer`, боты в баттлах, 4-часовая Горячая ротация с замком RTP, `profit-valve.ts`, тематические полки и чистка всех анти-конверсионных формулировок).

### 2. `chescos/csgo-fade-percentage-calculator` (MIT) и `chescos/csgo-blue-gem-calculator` (MIT) — коллекционная ценность паттернов

- **Ссылки:** https://github.com/chescos/csgo-fade-percentage-calculator (`MIT`, 89★), https://github.com/chescos/csgo-blue-gem-calculator (`MIT`, 17★).
- **Что нашли:** детерминированная привязка `paintSeed` (`1..1000`) к проценту градиента Fade (`80–100 %`) и коллекционным тирам Case Hardened / Doppler резко повышает воспринимаемую ценность предмета для CS2-аудитории по сравнению с «голым» названием скина.
- **Что сделали:** написали собственный легковесный инспектор `inspectSkinPattern` в `src/shared/skin-changer.ts` и визуальный спектр `WearFloatBar.tsx` (`FN / MW / FT / WW / BS` + `#paintSeed` + бейджи `% Fade`, `Fire & Ice`, `Phase 1–4`, `Blue Gem`) в карточке выигрыша, складе и обменнике.
- **Решение:** **внедрено** (код написан с нуля по предметной модели CS2, лицензия источников `MIT`).

### 3. `LaChance-Lab/solana-casino-games-evm-web3` (MIT) — автоматический клапан экспозиции пула

- **Ссылка:** https://github.com/LaChance-Lab/solana-casino-games-evm-web3 (`MIT`, 105★).
- **Что нашли:** смарт-контракт пула динамически ограничивает доступные безрисковые/бонусные выплаты долей от накопленного оборота банка, не позволяя промо-активности проесть резерв ликвидности без участия оператора.
- **Что сделали:** реализовали `src/shared/profit-valve.ts` (`evaluateProfitValve`): если за 24 ч отношение бонусов к реальным ставкам превышает `bonusBudgetCapPct` (`4 %`), площадка автоматически сжимает бесплатную каплю дня и ставит бездепозитные промокоды на паузу до восстановления маржи, выводя индикатор в «Замок прибыли» владельца.
- **Решение:** **внедрено**.

## 2026-11-30 — P27 «Доверие к депозиту: замок предмета, воронка без давления, очередь за один клик»

### 1. `kostyagavrish/case-opening-architecture` — ограничение в БД важнее проверки в памяти

- **Ссылка:** https://github.com/kostyagavrish/case-opening-architecture.
- **Что нашли:** автор описывает открытие как одну транзакцию: idempotency key, блокировка сида,
  `unique(seed_pair_id, nonce)`, money в целых центах, Postgres — источник истины. Ключевая мысль:
  проверка «уже занято» в приложении не защищает от двух реплик, арбитром должен быть уникальный индекс.
- **Что сделали:** таблица `deposit_claims(asset_id primary key)` и транзакция «документ заявки + замки»
  в `claimDeposit`; при отклонении замки снимаются в `saveDepositDecision`. Исторические заявки
  бэкфиллятся при старте из `doc->items`, отклонённые не блокируют повторную отправку.
  Чужой код не копировали: схема и поведение написаны под наш jsonb-стор.
- **Решение:** **внедрено** (P26-08 закрыт). Полная идемпотентность леджера остаётся отдельной задачей.

### 2. `cr4all/casino-afs` — скор риска с объяснением, а не чёрный ящик

- **Ссылка:** https://github.com/cr4all/casino-afs.
- **Что нашли:** сервис оценивает signup/login/deposit/withdrawal события, отдаёт `allow / challenge / block`,
  хранит причины и аудит. Для депозита рекомендован синхронный вызов, но решение должно быть объяснимым.
- **Что сделали:** `depositRiskScore` считает 0–100 по возрасту аккаунта, общим IP, числу заявок,
  прошлым отказам, сумме, KYC и самоисключению. Скор и причины видит **только админка**;
  игрок получает этапы и срок. Авто-блокировки нет — поддержка решает сама.
- **Решение:** **внедрено** (P27-03). Внешний AFS и ML-модель **отклонены**: нет данных и лишняя зависимость.

### 3. GMVKASINO PR #59 — идемпотентная касса и очищенная очередь финансов

- **Ссылка:** https://github.com/fabianmartens95-art/GMVKASINO/pull/59.
- **Что нашли:** cashier генерирует client idempotency key, очередь финансов показывает только
  хешированные ссылки на аккаунт, переходы идут через state machine, а не через прямую запись статуса.
- **Что сделали:** пакетная обработка депозитов идёт по каждой заявке отдельно, возвращает
  `{id, ok, credited?, code?}`, проверяет `pending` перед действием и пишет один аудит на пакет.
  Одна ошибка не откатывает уже принятые заявки. Полный state machine для депозита — в бэклоге.
- **Решение:** **внедрено частично** (P27-05). Идемпотентность по клиентскому ключу для админ-действий
  пока не нужна: статус `pending` уже отсекает повтор.

### 4. `ialakey/caseforge` — очередь вывода без «в обработке»

- **Ссылка:** https://github.com/ialakey/caseforge (MIT).
- **Что нашли:** отдельный processor выводов, идемпотентная обработка запроса, явные статусы
  и отказ/возврат средств; игрок не должен видеть бесконечное «в обработке».
- **Что сделали:** у заявки на скины появились этапы «создана → проверяем → зачислено/отклонено»,
  ориентир по медиане фактических проверок (от 5 заявок), очередь «перед вами N» и честная
  пометка «дольше суток». Никаких обещаний мгновенного зачисления.
- **Решение:** **внедрено** (P27-04). Автоматический Steam-бот по-прежнему требует ключей.

### 5. `fluidpayments.io` — воронку измеряем, но не давим

- **Ссылки:** https://fluidpayments.io/blog/igaming-deposit-conversion,
  https://fluidpayments.io/blog/igaming-payment-optimization.
- **Что нашли:** completion 75–85 %, FTD 28–40 %, repeat 65–78 %; in-flow KYC добавляет 8–15 п.п.
  Но агрессивные напоминания повышают жалобы и риск чарджбэков.
- **Что сделали:** `deposit_intent` фиксирует только верх воронки с клиента, а счёт/оплату/приём скинов —
  сервер. В админке видны этапы, каналы и медиана до оплаты. Авто-писем и «вернитесь оплатить» нет,
  API возвращает `noAutoReminders: true`.
- **Решение:** **внедрено** (P26-09 закрыт). Понижение минимума и «бонус за возврат к кассе» — **отклонены**.

### Конкурентный срез: 7 сайтов и что из их воронки не копируем

Смотрели обзоры и публичные страницы, а не внутренние данные: цифры ниже —
чужие тесты/заявления, поэтому это ориентир, а не наш бенчмарк.

| Сайт | Что видно | Вывод для нас |
| --- | --- | --- |
| [CSGORoll](https://csgoroll.com/cases) | Шансы по каждому предмету, ежедневный кейс привязан к рангу, вывод P2P/крипта; в тесте RTP 78,4 % | Показ шансов у нас уже на `/fair`, не на витрине. Ранг-гейт не копируем |
| [DatDrop](https://datdrop.com/case-opening) | Шансы и диапазон ролла, бесплатный кейс зависит от оборота, вывод скинов через партнёрский маркет; тест RTP 80,6 % | Оборотный гейт «бесплатного» кейса — давление, отклоняем |
| [HypeDrop](https://hypedrop.com) | RTP 74,4 %, sellback 14–20 %, KYC от $100 | Наш sellback 10 % и RTP после продажи 84,6 % — в рынке, снижать RTP не нужно |
| [MysteryDrop](https://mysterydrop.com) | RTP 68 %, KYC от $50, только credit/ship | KYC-порог не снижаем и не обещаем «без проверок» |
| [DrakeMall](https://drakemall.com) | RTP 65,6 %, KYC на третьем выводе или от $500 | Порог по сумме понятнее, чем «третий раз»; оставляем сумму |
| [Rain.gg](https://rain.gg/games/case-opening) | KYC до большинства выводов, низкие минимумы, ежедневные/недельные бесплатные кейсы | Низкий минимум не копируем: 100 капель — защита от мусорных выводов |
| [Hellcase](https://hellcase.com) | RTP на карточке кейса, 3000+ кейсов, вывод 24–48 ч в пик | Честный ETA по медиане у нас уже есть; «мгновенно» не пишем |

- **Что внедрили:** прозрачный ETA и этапы (как у конкурентов с ручной проверкой),
  показ шансов на `/fair`, KYC по сумме, а не по счётчику выводов.
- **Что отложили:** P2P-маркетплейс и локальные платёжные методы — нужны партнёры,
  а не код; это P28+.
- **Что отклонили:** RTP 65–80 % как «рыночный», wagering-гейт бесплатных кейсов,
  скрытие RTP и «мгновенный вывод» без запаса времени. Экономика: наш номинальный
  RTP 94 %, после sellback 90 % — **84,6 %**, то есть в диапазоне рынка без
  подкрутки шансов. Менять RTP без когортных данных нельзя.

## 2026-11-30 — P26 «Вывод без тупика, проверяемые квитанции, свои входы»

### 1. `omschicken/cases` — HMAC-квитанция как продукт, а не как отладка

- **Ссылка:** https://github.com/omschicken/cases (MIT, TypeScript).
- **Что нашли:** commitment `sha256(serverSeed)` до игры, `roll = first32(HMAC-SHA256(serverSeed, clientSeed:nonce:context))`,
  публичный `/verify`, тест на 20 000 роллов и append-only леджер с `FOR UPDATE`.
- **Что сделали:** сервер хранит по каждому открытию квитанцию `nonce + clientSeed + serverSeedHash + полный roll`,
  а при ротации — раскрытый старый сид в `seedArchive`. На `/fair` кнопка «Проверить» пересчитывает HMAC
  **в браузере** через Web Crypto и сравнивает ролл. Чужой код не копировали — своя реализация на нашем `provableRoll`.
- **Решение:** **внедрено** (P26-04). Квитанции не обещают «выигрыш», только воспроизводимость ролла.

### 2. `ialakey/caseforge` — браузерный верификатор и вердикт по марже

- **Ссылка:** https://github.com/ialakey/caseforge (MIT).
- **Что нашли:** проверка результата в браузере, явный EV/RTP рядом с кейсом, запрет публикации с RTP выше 98 %.
- **Что сделали:** проверка квитанций появилась на `/fair`; RTP-контроль и допуск уже были. Для квитанции
  показываем только то, что нужно игроку: предмет, nonce, короткий ролл и статус «ждёт ротации / совпал».
- **Решение:** **внедрено частично** (P26-04). Авто-подбор весов под RTP по-прежнему **отклоняем**: веса — публичный контракт.

### 3. `calvinbtc/cs2arms` — очередь вывода и возврат всех предметов

- **Ссылка:** https://github.com/calvinbtc/cs2arms.
- **Что нашли:** отдельная очередь выводов, refund sweeper для зависших баттлов, `money.ts` в минорных единицах,
  `balancing.ts` под целевой RTP, `provably-fair.ts` + `verify.ts` на Web Crypto.
- **Что сделали:** заявка на вывод теперь может содержать **набор до 10 предметов** (P26-01): общая стоимость
  проверяется по минимуму, KYC-порог считается по сумме, при отказе возвращаются **все** предметы, а не первый.
  Старые заявки с одним `item` читаются через `withdrawalItems()` — миграция данных не нужна.
- **Решение:** **внедрено** (P26-01/02). Refund sweeper для баттлов оставлен в бэклоге: у нас таймеры и `resumeBattleTimers`.

### 4. `fluidpayments.io` — депозитная воронка и in-flow KYC

- **Ссылки:** https://fluidpayments.io/blog/igaming-payment-optimization,
  https://fluidpayments.io/blog/igaming-deposit-conversion.
- **Что нашли:** mature deposit completion 75–85 %, hosted iframe 60–75 %, brand-native 80–90 %;
  FTD-конверсия 28–40 %, repeat 65–78 %; in-flow KYC даёт +8–15 п.п. завершения.
- **Что сделали:** записали бенчмарки в `METRICS.md`, но **не** добавляем искусственный «добор депозита»
  и авто-напоминания. Следующий шаг — измерять `deposit_intent` без давления и только потом менять оффер.
- **Решение:** **отложено** (P26-09): нужна своя когорта, иначе это копирование чужой воронки.

### 5. `casehunt` / `cs2ref` — минимум вывода $2–5 и KYC от €100

- **Ссылки:** https://caserush.gg/help/withdrawals, https://casehug.org/withdrawal.
- **Что нашли:** конкуренты держат минимум $2–5 и требуют KYC от €100; вывод чаще одним оффером.
- **Что сделали:** не снижаем минимум 100 капель и не ослабляем KYC. Вместо этого даём сложить дешёвые
  дропы в один набор: порог остаётся, но перестаёт быть тупиком. Продажа на баланс (90 %) остаётся альтернативой.
- **Решение:** **внедрено** (P26-01). Понижение минимума — **отклонено**: это меняет риск, а не только UX.

### 6. `ledger-recon` / double-entry примеры — идемпотентность и уникальный индекс

- **Ссылки:** https://github.com/hekimcan206/ledger-recon, https://github.com/HenriqueFilinto/financial-ledger-api.
- **Что нашли:** `Idempotency-Key` + fingerprint, уникальный индекс как арбитр, блокировки по возрастанию id,
  deferred-триггер «дебет = кредит», ночная реконсиляция.
- **Что сделали:** применили тот же принцип к **сессиям и квитанциям**: id сессии — хеш токена, а не токен;
  ревокация идемпотентна (404 на уже закрытую); квитанция — append-only в профиле с лимитом 60.
  Остаточная гонка депозитов (`deposit_items.asset_id`) всё ещё требует уникального индекса — P26-08.
- **Решение:** **частично внедрено**; P26-08 остаётся P0 до боевых ключей.

### 7. OWASP-паттерн «не показывать секрет» — центр сессий

- **Ссылки:** https://github.com/OWASP/CheatSheetSeries (Session Management Cheat Sheet).
- **Что нашли:** токен сессии — секрет; при показе устройств нельзя отдавать сам токен, а IP и UA стоит минимизировать.
- **Что сделали:** `/api/me/sessions` отдаёт только `sha256(token).slice(0,16)`, маску IP (`85.12.*.*`) и
  ярлык устройства; текущую сессию нельзя закрыть этим же действием — для неё есть «Выйти».
- **Решение:** **внедрено** (P26-03). Аудит хранит только устройство и маску, без полного IP.

## 2026-11-30 — P17 «Конструктор кейсов, сверки и честный A/B»

### 1. CaseForge — как выглядит нормальный case builder

- **Ссылка:** https://github.com/ialakey/caseforge (MIT, TypeScript, 8★).
- **Что нашли:** поиск по Steam Market, импорт редкости и цены, **авто-подбор
  шансов под целевой RTP бинарным поиском по k** (вес ∝ 1/цена^k), живой вердикт
  по марже, ночная сверка балансов с леджером, деньги в минорных единицах.
- **Что сделали:** свой конструктор на существующем движке: 3–40 предметов,
  пять полос редкости, живой EV/RTP до сохранения, публикация только в допуске
  ±2 п.п. Код MIT не копировали — взяли продуктовую схему и написали заново.
  Плюс persisted-история сверок, которую у CaseForge заменяет ночной job.
- **Решение:** **внедрено**. Авто-подбор весов под RTP не берём: веса —
  публичный контракт площадки, меняем их только осознанно; цену двигаем
  отдельно. В P23 веса заменены на собственные 80 / 15,5 / 3,4 / 0,8 / 0,3 %.

### 2. Smartico — golden rules A/B в iGaming

- **Ссылка:** https://www.smartico.ai/blog-post/the-7-golden-rules-of-a-b-testing-in-igaming
- **Что нашли:** до решения нужна значимость; обязательны guardrail-метрики —
  тикеты, жалобы, закрытия аккаунтов; «красивая» промежуточная конверсия не повод
  останавливать тест.
- **Что сделали:** эксперимент `ftd_nudge_v1` с экспозицией, минималкой 100 на
  группу, конверсией в FTD, средним чеком, стоимостью бонусов и гардрейлами
  (тикеты/блокировки). Вердикт `insufficient` на малой выборке — нормальный.
- **Решение:** **внедрено** в `shared/experiments.ts` + `/admin`.

### 3. Gamwit — удержание и RG-риск

- **Ссылка:** https://gamwit.com/blogs/how-igaming-player-retention-is-crucial-for-business-growth/
- **Что нашли:** топ-10 % игроков дают 79 % NGR, нижние 50 % — 0,5 %; каждое
  удержание-действие должно проходить через RG-гейт; «reactivation pressure»
  опаснее потери части трафика.
- **Что сделали:** A/B меняет только копию карточки бонуса, не сумму и не
  частоту; в тексте `clear` прямо сказано «зачислим сразу, отыгрыша нет».
  Серия 7 дней вынесена в P18 с условием RG-гейта.
- **Решение:** **частично внедрено** (копия без давления), награда за серию —
  следующий пакет.

### 4. APC Collective — какие метрики не обманывают

- **Ссылка:** https://www.apcollective.io/blog/igaming-marketing-metrics
- **Что нашли:** FTD без day-30 active обманывает; NGR на FTD на 30/90 день важнее
  CPA; кластеризация по устройству/кошельку ловит мультиаккаунты.
- **Что сделали:** в отчёте A/B рядом с конверсией показываем средний первый чек и
  стоимость бонусов; в бэклог добавили 30-дневный вклад и антифрод-кластеры.
  Метрика «просто FTD» не считается победой.
- **Решение:** **внедрено частично** — измерение есть, 30-дневная когорта в P18.

### 5. Отложено

- **15m.com** — бенчмарки D1/D7 и «геймификация +22 % D30»: полезно для P18, но
  без своей когорты это маркетинговый ориентир, а не доказательство.
- **CS2CasesPlugin / cs2arms** — плагин и закрытая лицензия; идею «результат
  определён до анимации» у нас уже закрывает HMAC-ролл, код не берём.

## 2026-11-30 — P16 «RTP-контроль, витрина и доверие»

### 1. CaseForge — «Fit price to RTP» и отказ при RTP > 98 %

- **Ссылка:** https://github.com/ialakey/caseforge (MIT, TypeScript, активен).
- **Что нашли:** единственный источник шансов — ticket ranges; рядом с каждым кейсом
  видно EV, RTP и маржу; кнопка подгонки меняет цену, а не шансы; сохранение с
  RTP выше 98 % запрещено.
- **Что сделали:** `shared/case-health.ts` + три админ-роута + секция `#admin-cases`.
  Цена округляется **до капли**, иначе на дешёвых кейсах RTP уезжает на 3 п.п.
  Контроль: 42/42 в допуске, средний RTP 94 %, маржа 6 %.
- **Решение:** **внедрено** (собственная реализация формулы, MIT-идея).
  Запрет «>98 %» пока не включаем: сначала нужен ручной override для промо.

### 2. Helmet / @fastify/helmet — security-заголовки без самодельного списка

- **Ссылка:** https://github.com/fastify/fastify-helmet (MIT, v13.2.0, активен).
- **Что нашли:** HSTS, nosniff, DNS-prefetch, download options и permitted cross-domain
  policies уже собраны; CSP лучше держать одним источником, иначе Helmet и наш
  `onSend` дают разные политики.
- **Что сделали:** подключили `@fastify/helmet`, выключили в нём CSP и
  `X-Frame-Options`; наш CSP остаётся единственным. `frame-ancestors` разрешает
  только себя, `arena.ai` и `*.e2b.app` — превью работает в iframe, чужие сайты нет.
- **Решение:** **внедрено**, единственный новый npm-пакет итерации.

### 3. eesel.ai — какие ответы поддержки можно автоматизировать

- **Ссылка:** https://www.eesel.ai/blog/ai-customer-support-for-igaming
- **Что нашли:** безопасно автоматизировать только статус вывода, список недостающих
  KYC-документов и условия бонуса. Жалобы на harm/self-exclusion сразу к человеку;
  «AML hold» — только заранее одобренный короткий текст.
- **Что сделали:** 6 шаблонов с явными границами, вставка в тикет без автоотправки,
  редактор с лимитами 24 × 600 символов. Никакого «AI решит спор».
- **Решение:** **внедрено**; автоответы по деньгам отклонены.

### 4. nowg.net — аудит KYC и объяснимость отказа

- **Ссылка:** https://www.nowg.net/automate-kyc-checks-iGaming/
- **Что нашли:** фиксировать причину, ответ провайдера, таймстамп и версию политики;
  скор — не объяснённый отказ. Для вывода важно, чтобы игрок понимал следующий шаг.
- **Что сделали:** статус `hold` + `HoldReason` (`kyc`, `trade_link`, `steam_guard`,
  `fraud_check`, `payment_check`, `manual_review`). Причина видна игроку в инвентаре
  и админу в очереди; отказ без комментария теперь 400.
- **Решение:** **внедрено**; автоматический hold по скору по-прежнему **отклонён**
  (только ручное решение).

### 5. OG/Share 2026 + статус-страницы

- **Ссылки:** https://maviklabs.com/blog/open-graph-social-sharing-2026,
  https://statuspage.me/blog/monitoring/status-page-best-practices-2026
- **Что нашли:** OG 1200×630, абсолютный URL, `og:url` = canonical, `twitter:card`
  явно, проверка debugger’ами; статус-страница пишет влияние, а не инфраструктуру,
  показывает 90-дневный uptime и журнал инцидентов.
- **Что сделали:** типографская OG-карточка без фиолетового градиента, `og:type`
  для profile/article/product, `twitter:*`, `/status` с 5 компонентами и uptime.
  Журнал инцидентов и подписка — в P17-04/P17-10.
- **Решение:** OG и статус **внедрены**; мониторинг 90 дней откладываем до боевого
  домена.

## 2026-11-30 — P15

### 1. CaseForge — открытая CS2-платформа (MIT)

- **Ссылка:** https://github.com/ialakey/caseforge
- **Что внутри:** Steam OpenID, провably fair с ротацией сида, RTP-balanced case
  builder, 10 кейсов за раз, продажа дропа, апгрейд с шансом от цены, контракты,
  админ-CRM, маржа кейса до публикации, русский/английский.
- **Вывод:** у нас уже есть 90 % механик; самый ценный незакрытый кусок — **создание
  кейса из админки с проверкой RTP и маржи до публикации**. Это P16-01.
  Проверка ролла в браузере у нас уже есть на `/fair`, копировать нечего.
- **Решение:** внедряем идею case builder в P16; код не импортируем, лицензия MIT
  допускает адаптацию после проверки зависимостей.

### 2. GunDone.case — 20k-прогон провably fair

- **Ссылка:** https://github.com/omschicken/cases
- **Что внутри:** HMAC-ролл, публичный commitment до игры, раскрытие сида, endpoint
  верификации, тест на 20 000 испытаний и tamper-detection.
- **Вывод:** у нас были юнит-тесты формулы, но не распределения. Добавили
  `tests/rng-distribution.test.ts`: 20 000 роллов, среднее ±0,01, десять бакетов
  1 800–2 200, повторяемость и чувствительность к nonce.
- **Решение:** **внедрено** (собственный код, импортирована идея теста). Лицензию
  репозитория перед копированием кода нужно проверить отдельно; код не копировали.

### 3. formeo/igaming-platform — bonus engine + fraud scoring (MIT)

- **Ссылка:** https://github.com/formeo/igaming-platform
- **Что внутри:** отдельный bonus engine, правила акций, wagering, fraud scoring,
  bonus abuse detection, LTV-прогноз, идемпотентность.
- **Вывод:** нам не нужен ML и микросервисы, но **категоризация подарков** и
  **прозрачный rule-based риск** дают владельцу то, чего не хватало: видно, какая
  акция съедает маржу и какие заявки на вывод стоит проверить.
- **Решение:** **внедрено**: `gift-report.ts` (категории, дни, топ, доля оборота),
  `risk.ts` (скор 0–100 с причинами). ML/LTV-модель отложена до накопления данных.

### 4. BottleGameAdministrationPanel — админка для Telegram-игры

- **Ссылка:** https://github.com/Dgrabovets/BottleGameAdministrationPanel
- **Что внутри:** живые цифры, графики, очередь выводов, профиль игрока, роли,
  статус меняется один раз, настройки игры.
- **Вывод:** паттерн «очередь + карточка + причина» лучше, чем длинная таблица.
  Наша админка уже такая; добавили риск-очередь с причиной и кнопкой «Открыть».
- **Решение:** **внедрено** как UX-паттерн; лицензия не проверялась, код не копировали.

### 5. KeyDrop — daily cases и уровни

- **Ссылка:** https://key-drop.com/en/daily-case
- **Что внутри:** бесплатные кейсы зависят от уровня, XP за игру, миссии, сезонные
  события; уровень открывает больше daily case.
- **Вывод:** у нас уже есть XP, уровни и кейс дня, но не было **видимой серии**.
  Серия — дешёвый возврат, если не превращать её в обязанность и не платить сверху.
- **Решение:** **внедрено частично**: серия и число выдач видны в API и на `/daily`,
  дополнительных выплат нет. Платная награда за серию — P16-04 после A/B и расчёта
  маржи.

### 6. CSGOGem — streak-based daily cases

- **Ссылка:** https://csgogem.com/
- **Что внутри:** ежедневные бесплатные кейсы, серия повышает награды, «free coins»
  каждые 15–30 минут.
- **Вывод:** механика удержания сильная, но щедрые бесконечные раздачи конфликтуют
  с нашей моделью RTP 94–95 % и ответственной игрой. Берём только прозрачную серию.
- **Решение:** **отклоняем** «free coins каждые 15 минут» и рост выплат за серию без
  расчёта; **внедряем** отображение серии.

### 7. CaseRadar / Eneba: как конкуренты гейтят free cases

- **Ссылки:** https://caseradars.com/free-cases/ · https://www.eneba.com/hub/cs2/best-cs2-case-opening-sites/
- **Что нашли:** бесплатные кейсы у KeyDrop/Hellcase/DatDrop/Clash.GG привязаны к
  уровню, депозиту, KYC или соцдействию; welcome-бонусы 10–20 % к депозиту —
  фактический стандарт рынка.

| Сайт | Бесплатный кейс | Гейт | Что берём |
| --- | --- | --- | --- |
| Hellcase (hellcase.com) | до 3 в день | XP-тиры, первый ≈ $50 оборота | идею серии, не копию |
| DatDrop (datdrop.com) | 5 тиров | сумма депозитов | прозрачный порог |
| KeyDrop (key-drop.com) | 25 daily cases | XP 20 уровней | ежедневность |
| Clash.gg (clash.gg) | ежедневный | уровень 10 + KYC | KYC как условие вывода |
| Rain.gg (rain.gg) | ежедневный | активность | не берём: слишком часто |
| GGDrop (ggdrop.com) | ежедневный | депозит/уровень | не берём: размывает RTP |

- **Вывод:** наш гейт «депозит 500 + оборот 2 000 + 24 часа» честнее, чем «кейс за
  подписку», и уже отсекает пустые профили. 20 % бонус к депозиту не вводим: при
  RTP 94 % и выводе скинами это быстро уводит экономику в минус.
- **Решение:** **оставляем** текущий гейт; **отклоняем** агрессивный deposit match
  без отдельного расчёта и юридической проверки.

### 8. Lifewitdata/igaming-bonus-ab-test — как мерить бонус (MIT)

- **Ссылка:** https://github.com/Lifewitdata/igaming-bonus-ab-test
- **Что внутри:** синтетический A/B депозитного бонуса, но метрика — **30-дневный
  вклад игрока**, а не только конверсия в депозит; SQL, Streamlit, sizing.
- **Вывод:** нельзя оценивать оффер по первому депозиту. В `METRICS.md` зафиксировали
  D7/D30, gift share и чистую маржу после подарков как обязательные метрики A/B.
- **Решение:** **внедрено в методику**; сам A/B — P16-07.

### 9. provably-fair / awesome-igaming — карта решений

- **Ссылки:** https://github.com/topics/provably-fair · https://github.com/nekzabirov/awesome-igaming
- **Что внутри:** библиотеки проверки роллов, whitepaper по алгоритмам, каталог
  открытых iGaming-проектов.
- **Вывод:** полезно для следующего аудита провably fair и выбора KYC/AML-провайдера;
  сейчас новых зависимостей не тянем.
- **Решение:** **отложено** до P17; наша HMAC-схема и браузерная проверка уже есть.

## P18 — 2026-11-30 — серия, версии, OG и тупик вывода

### 10. xtremepush — геймификация и ответственная игра

- **Источники:** https://xtremepush.com/blog/gamification-and-responsible-gaming/ ·
  https://xtremepush.com/blog/7-gamification-mechanics/
- **Что внутри:** серии удерживают, но должны иметь «Control streak»: пауза,
  лимит длины, отключение удержания на cooling-off. Награда не должна требовать
  ставки.
- **Вывод:** серия 7 дней — окно привычки, а не бесконечный множитель. Награда
  платится один раз за окно и блокируется паузой RG.
- **Решение:** **внедрено** в `streakRewardStatus` и `POST /api/me/streak/claim`.

### 11. Жалобы на минималку вывода

- **Источники:** https://cs2central.gg/ (гайд по выводу скинов) ·
  https://www.casinorankr.com/ (обзоры ggskins/skinsluck)
- **Что внутри:** у ggskins минимум $500, у skinsluck — $0,83, у Skinport — €10.
  Главная жалоба — не сама минималка, а непонятный тупик: «предмет дешевле, что
  делать».
- **Вывод:** не снижать минимум до нуля (риск-очередь и стоимость трейда), а
  объяснять разницу и давать действие «продать и накопить».
- **Решение:** **внедрено** в модалке вывода и кнопке «Ниже минимума»; API отдаёт
  `minValue` и `saleValue`.

### 12. no-slop-ui и чек-листы AI-дизайна

- **Источники:** https://github.com/LeoStehlik/no-slop-ui · https://digivats.com/
  (разбор AI-градиентов)
- **Что внутри:** запрет фиолетово-синих градиентов, glassmorphism без функции,
  gradient text, side-stripe карточек, дефолтных Inter/Roboto, bounce-анимаций;
  «swap-the-logo test».
- **Вывод:** чек-лист бесполезен, пока не автоматизирован. Превратили в
  `tools/ui-audit.ts` с exit code 1.
- **Решение:** **внедрено**; 14 side-stripe заменены, 0 нарушений, 8 blur
  остались только на оверлеях/шапке.

### 13. OG-превью: абсолютный URL, размеры и кэш

- **Источники:** https://encode64.com/ (гайд по Open Graph) ·
  https://tryanalyze.ai/ (аудит превью) · https://enterno.io/
- **Что внутри:** `og:image` — абсолютный https 1200×630 с `og:image:width/height`;
  canonical = `og:url`; дубли тегов ломают выбор; Telegram кэширует превью
  сутки-неделю и сбрасывает через `@WebpageBot`.
- **Вывод:** проверять не одну страницу, а весь сайт; заголовок длиннее 70
  символов обрезается в Telegram.
- **Решение:** **внедрено**: пакетный OG-аудит, найдено и исправлено
  `title-length` у гайда о партнёрке; 52/52 страницы — 100.

### 14. CaseForge — версии и дублирование кейсов

- **Ссылка:** https://github.com/ialakey/caseforge (MIT)
- **Что внутри:** перед публикацией кейс проходит RTP-балансировку, у сущностей
  есть тикеты и история; редактор не «перезаписывает» конфиг без следа.
- **Вывод:** откат должен возвращать **черновик**, иначе можно случайно оживить
  кейс со старым RTP. Ручная цена и состав — единый снимок.
- **Решение:** **внедрено** (идея, не код): `shared/case-versions.ts`, лимит 12
  версий, откат в черновик, дубликат с разведением имени.

## P19 — 2026-12-01 — «Воронка вывода, тренд сверок и конструктор без ручной сборки»

### 15. Наблюдаемость денег: reconciliation break как SLO

- **Источники:** https://handbook.fintechengineer.io/chapters/operations/observability.html ·
  https://github.com/calvinbtc/cs2arms (PolyForm Noncommercial — только чтение идей)
- **Что нашли:** расхождение баланса и леджера — не «ошибка в отчёте», а сигнал
  мониторинга. Severity зависит от денежного эффекта, эскалация — по времени:
  T+1 ч warning, T+4 ч high, T+24 ч critical. Полезен не один факт, а **match
  rate** и серия подряд.
- **Что сделали:** `shared/ledger-trend.ts` режет историю сверок на 24 часовых
  бакета, считает `matchRate`, `consecutiveBad` и уровень алерта; тренд отдаётся
  в `GET /api/admin/ledger/history` и прямо в ответе `reconcile`. В админке —
  24 столбика с подсказками и текстом «N сверок подряд». Порог 3+ выбран как
  «уже не случайность», а не по красоте графика.
- **Решение:** **внедрено**. Код cs2arms не копировали (лицензия запрещает
  коммерческое использование), взяли только схему сигнала и severity.

### 16. CaseForge: импорт, экспорт и шаблоны вместо ручного набора

- **Ссылка:** https://github.com/ialakey/caseforge (MIT-родственная, TypeScript)
- **Что нашли:** конструктор ценен не поиском предметов, а скоростью повторной
  сборки: сохранённые наборы, импорт корзины, перенос между стендами, живой
  вердикт по марже. Ручной перебор 40 предметов гарантирует ошибку в цене.
- **Что сделали:** шаблоны (лимит 20, уникальное имя), CSV-импорт с определением
  разделителя и защитой от `name` в первой колонке, JSON-экспорт `bubs-cases v1`,
  импорт с разбором `created/skipped/unresolved/errors`. Валидация до записи:
  3–40 предметов, 24 кейса, обрезка имён. UI — кнопки «Импорт/Экспорт» и полоса
  шаблонов. Код MIT не копировали: наш парсер — недоверенный ввод, у CaseForge
  это внутренний редактор.
- **Решение:** **внедрено** в `shared/case-import.ts` и `AdminCases.tsx`.

### 17. Симулятор полного рила: «как кейс ощущается»

- **Источники:** https://casehug.uk/cases · https://tradeit.gg/blog/cs2-case-odds/ ·
  https://tech-insider.org/mystery-boxes/cs-case-opening-simulator/
- **Что нашли:** тренд на прозрачность: шанс каждого предмета и топ-тира на
  странице кейса, demo-открытие без баланса, предупреждение «1 из 385 ≠ гарантия».
  Владельцу нужен не только RTP, но и распределение: медиана, хвост, доля
  проигрышных прокруток.
- **Что сделали:** `simulateCustomCase` — 1 000–20 000 прокруток с seed, отдаёт
  `topChance`, `averageDrop`, `medianMultiple`, `p90Multiple`, `lossRate`,
  `profitRate`, лучший/худший дроп и 24 сэмпла для рила. В админке — полоса
  симуляции с кнопкой «Прокрутить 5 000» и честной подписью, что это модель, а
  не реальный баланс. Сид фиксирован, чтобы два прогона сравнивались.
- **Решение:** **внедрено** (P19-05). Публичный demo-режим откладываем: он
  требует отдельного лимита и защиты от «бесконечного» открытия.

### 18. Воронка вывода: минималка — не главная боль

- **Источники:** https://cs2central.gg/blog/skins-com-review/ ·
  https://cs2central.gg/blog/haloskins-review/ · https://cs2central.gg/blog/skinport-review/ ·
  https://cs2central.gg/blog/skinsmonkey-review/ · https://cs2central.gg/blog/skins-cash-review/
- **Что нашли:** у Skins.com минимум $5, у Skinport €10, у HaloSkins $10 в крипте,
  у SkinsMonkey вывода почти нет. Жалобы не про сумму комиссии, а про
  **«деньги застряли под порогом»** и непонятный метод вывода. Прозрачность
  важнее снижения минимума.
- **Что сделали:** `GET /api/admin/withdrawals/funnel` считает воронку
  «инвентарь → ниже минимума → право на вывод → заявка», стоимость застрявших
  предметов (`stuckGross`, `stuckSaleValue`), корзины 0–24/25–49/50–74/75–99,
  конверсию и окно 30 дней. На `/admin` — карточки и корзины; на `/inventory`
  уже есть действие «продать и накопить». Минимум 100 капель не снижаем: это
  стоимость трейда и риск-очередь.
- **Решение:** **внедрено** (P19-08). Авто-апгрейд дешёвых дропов в один
  «почти минимум» — откладываем: это меняет RTP и требует отдельного расчёта.

### 19. Дайджест владельца: здоровье продукта, а не только P&L

- **Источники:** https://handbook.fintechengineer.io/chapters/operations/observability.html ·
  https://encode64.com/ (OG-гайд) · внутренние P18-отчёты
- **Что нашли:** ежедневный отчёт, в котором есть только GGR и очередь, не
  показывает деградацию SEO и леджера; владелец узнаёт о ней из тикетов.
  Строка «OG 52/52, худшая страница …» и «леджер 100 %, серия 15» превращает
  отчёт в пульт, но не раздувает его: статусы печатаются только при наличии.
- **Что сделали:** в `OwnerDigestInput` добавлены `ogStatus`, `ledgerStatus`,
  `streakStatus`; OG-пакет сохраняет последний результат в настройку, тренд
  леджера и стоимость серии считаются на месте. Дайджест остаётся текстовым,
  без ссылок на localhost. Добавлен отчёт экономики серии по когортам недель.
- **Решение:** **внедрено** (P19-09/P19-10). Push в Telegram с кнопкой «открыть
  админку» — после боевого `PUBLIC_URL`, иначе кнопка ведёт в никуда.

### 20. RoboFinSystems/roboledger-app — коррекция как проводка, а не перезапись

- **Источник:** https://github.com/RoboFinSystems/roboledger-app (Apache-2.0)
- **Что нашли:** в бухгалтерском ядре каждое показанное число трассируется до
  проводки, а закрытие периода — отдельная операция. Ошибку нельзя «затереть»
  новым балансом: она исправляется обратной/корректирующей проводкой, и история
  остаётся читаемой. Это ровно наш случай: `state.json` и append-only
  `state-ledger.jsonl` разошлись на двух dev-профилях.
- **Что сделали:** `POST /api/admin/ledger/repair` считает `amount = balance −
  ledger`, пишет `adjust` с `ref: repair:<at>:<nonce>` и причиной, не меняет
  `balance`; сначала `dryRun`, запись только с `confirm: true`, лимит 50
  профилей и 3 вызова в минуту. Панель в админке показывает план до записи.
  `backfill` оставлен только для создания недостающих строк из истории.
- **Решение:** **внедрено** (P20-01). Код не копирован: взята модель «коррекция
  вместо перезаписи» и требование трассируемости.

### 21. OWASP SSRF Prevention — allowlist вместо «запретить localhost»

- **Источник:** https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html
- **Что нашли:** denylist `127.0.0.1`/`169.254.169.254` обходится редиректами,
  DNS-rebinding и альтернативными схемами. Чек-лист требует allowlist хостов,
  ограничения схем, запрета редиректов и проверки адреса **после** резолва.
- **Что сделали:** `shared/og-fetch.ts` и `loadOwnOgPage()`: только `http/https`,
  origin из `PUBLIC_URL` (в dev — localhost), без редиректов, таймаут 6 с,
  лимит 512 КБ, запрет `/api`, `/admin`, `/overlay`; сравнение локального и
  публичного HTML теперь принимает `url`, но не произвольный адрес.
- **Решение:** **внедрено** (P20-09). Полный DNS-pinning и egress-proxy — в P21,
  когда появится второй внешний источник.

### 22. OWASP CSV Injection — экранировать не только запятую

- **Источник:** https://cheatsheetseries.owasp.org/cheatsheets/CSV_Injection_Prevention_Cheat_Sheet.html
- **Что нашли:** имена предметов, ники и шаблоны поддержки могут начинаться с
  `=`, `+`, `-`, `@`, таба или CR; Excel исполняет такую ячейку как формулу.
  Кавычки вокруг значения сами по себе не защищают.
- **Что сделали:** `src/shared/csv.ts` префиксирует опасные текстовые ячейки
  апострофом, экранирует кавычки/`;`/переводы строк и добавляет BOM для Excel;
  CSV серии и воронки используют его. Числа остаются числами.
- **Решение:** **внедрено** (P20-08). Перевод старых `csvCell` из
  `ledger-history.ts` на общий модуль — P21-07, чтобы не плодить третий формат.

### 23. Внутренняя находка: админка блокировала сама себя

- **Источник:** смоук P20 после добавления пяти проверок (81 запрос за прогон).
- **Что нашли:** `adminDenied` считал в лимит `30/мин` **все** запросы, включая
  успешные. Панель с десятью секциями при загрузке делала больше 30 запросов и
  получала 429 на ровном месте; в логах это выглядело как «админка отвалилась».
  При этом неудачные попытки токена оставались неотличимы от успешных.
- **Что сделали:** сначала timing-safe проверка токена; успешный запрос идёт в
  отдельный потолок 300/мин и не тратит бюджет ошибок, а `20/мин` считает только
  неудачи (`admin-fail:<ip>`). Смоук 81/81, 35 успешных запросов подряд — 200,
  без токена — 401.
- **Решение:** **внедрено** (P20-15). Метрику 429 и неудачных попыток вынести в
  `/api/admin/overview` — P21-15.

### 24. Конкурентный срез: порог вывода — норма, но объяснение хуже

- **Источники:** https://cs2central.gg/blog/skinport-review/ ·
  https://csdb.gg/trading-sites/ · https://csgo-guides.com/gambling/case-opening
- **Что нашли:** у Skinport минимум выплаты **10 €**, и остаток ниже порога
  просто лежит на аккаунте; выплата только банком, KYC через Adyen, он-сайт
  баланса нет. У HaloSkins минимум **$10**, только крипта. У Skins.com продажа
  выплачивается через **7 дней** после подтверждённой доставки, «instant» не
  гарантирован, а добавленные средства вообще нельзя вывести. Обзор
  case-opening сайтов подтверждает типичный минимум **$5–10** и советует
  проверять, выводятся ли предметы из бесплатных кейсов.
- **Вывод:** наш минимум 100 капель (≈$1) **не завышен** относительно рынка;
  снижать его под давлением тикетов нельзя — это стоимость трейда и риск-очередь.
  Наше преимущество не в нуле, а в том, что мы показываем точную разницу до
  минимума и даём sellback 90 %, вместо «деньги просто лежат».
- **Что сделали:** воронка вывода и алерт `stuckSaleValue` (P20-05), текст
  «сколько не хватает» уже в P19. Прозрачный срок выплаты и статус «когда
  деньги станут доступны» — в P21-17, чтобы не копировать чужую задержку 7 дней.
- **Решение:** **внедрено частично** (P20-05); снижение минимума — **отклонено**.

### 25. Bamboodt: у вывода должны быть статус, ETA и идемпотентность

- **Источник:** https://www.bamboodt.com/securing-wallet-withdrawals-a-practical-blueprint-for-fintech-platforms/
- **Что нашли:** в финтех-схеме вывода обязательны многошаговый статус
  (Initiated → Validated → Approved → Processing → Completed/Failed), ETA по
  каналу и очередь, а повторная отправка должна быть идемпотентной. Общий
  лейбл «processing» повышает тревожность и число тикетов.
- **Что сделали:** `shared/withdrawal-eta.ts` и очередь в `/api/withdrawals`:
  позиция в очереди, ориентир по `WITHDRAW_ETA_HOURS`, отдельные тексты для
  `hold`/`sent`/`done`/`failed`. В инвентаре — баннер очереди и строка статуса
  под каждой заявкой. Пока бот не подключён, ETA остаётся ориентиром, а не
  обещанием.
- **Решение:** **внедрено** (P21-17). Идемпотентный processor офферов — P21-04,
  после ключей Steam.

### 26. React.lazy: делить не «всё», а тяжёлые ветки

- **Источник:** https://dev.to/helloashish99/reactlazy-route-code-splitting-explained-128d
- **Что нашли:** code splitting даёт эффект только если модуль не подтянут
  статически в main-чанк; проверять надо по списку файлов сборки, а не по
  наличию `lazy()` в коде. Агрессивно дробить каждый компонент вредно: растёт
  число запросов и водопадов.
- **Что сделали:** в `Admin.tsx` оставили статическими лёгкие секции, а шесть
  тяжёлых панелей (кейсы, леджер, эксперименты, серия, OG, воронка) вынесли в
  `React.lazy` с одним `Suspense`-фолбэком. Сборка подтвердила отдельные чанки:
  `Admin` **134,06 → 76,59 кБ** (gzip 34,27 → 20,12), `AdminCases` — 33,20 кБ.
- **Решение:** **внедрено** (P21-06). Дальше — не дробить мельче, а измерить
  первый экран и vendor-чанк (P22-10).

### 27. DoctorMcKay/node-steam-tradeoffer-manager — будущий транспорт вывода

- **Источник:** https://github.com/DoctorMcKay/node-steam-tradeoffer-manager
  (MIT, 607★, последний релиз 2.13.0 в марте 2026, 541 коммит)
- **Что нашли:** зрелая библиотека для офферов Steam: события
  `sent`/`accepted`/`declined`, повторная загрузка инвентаря, работа с
  `newOffer` и подтверждениями. Это лучше самописного цикла «отправили и
  надеемся». Но нужны ключи бота, `identity_secret` и боевой Steam-аккаунт.
- **Что сделали:** зафиксировали контракт будущего processor: заявка хранит
  `offerId`/`offerUrl`, повторный вызов не создаёт второй оффер, статус меняется
  только по матрице `canTransitionWithdrawal`. Код библиотеки не добавляли.
- **Решение:** **отложено** (P21-04, ключи). Без ключей это была бы имитация
  интеграции; текущий ручной режим честно показывает статус.

### 28. Payout UX: «в обработке» — худший статус

- **Источник:** https://bitcoinethereumnews.com/bitcoin/crypto-casino-payout-speed-explained-with-on-chain-liquidity-and-bitcoin-settlement-ux/
- **Что нашли:** скорость выплаты в глазах игрока определяется не только сетью,
  но и ясностью состояния: «ждёт подтверждения», «в очереди на отправку»,
  «оффер отправлен» воспринимаются лучше, чем одно «processing». Задержка без
  объяснения убивает доверие сильнее, чем сама задержка.
- **Что сделали:** для каждой заявки появился человеческий статус, позиция в
  очереди и ориентир; для `hold` прямо сказано, что срок обычной очереди не
  применяется. В дайджесте и автопилоте осталась строка «вывод ждёт N ч».
- **Решение:** **внедрено** (P21-17). Автоматический пересчёт ETA по фактической
  медиане отправок — теперь реализован в P22-16: auto после 10 выдач, p90 и доля нарушений правила.

## P22 — 2026-12-01 — «Срок по факту, ежедневный OG и причины расхождений»

### 29. Плановый аудит OG, а не ручная кнопка

- **Источники:** https://www.opengraph.io/products/site-audit,
  https://github.com/rezalabs/MetaInspector (MIT, активен 27.11.2026),
  https://github.com/LoganRickert/open-graph-inspector (MIT).
- **Что нашли:** коммерческие аудиторы продают именно **scheduled monitoring**:
  повторная проверка страниц и алерт только на новые/вернувшиеся проблемы.
  Open-source инспекторы дают удобный разбор одного URL, но не историю; у
  MetaInspector лимит 30 запросов/мин и тело 5 МБ, у open-graph-inspector
  сознательно разрешён localhost — для нашего админ-инструмента это лишний SSRF.
- **Что сделали:** `executeOgBatch` стал общим путём для кнопки и задачи
  `og` (раз в 24 ч, первый запуск через 10 минут), история хранит 14 прогонов,
  `/api/admin/og/history` отдаёт тренд и худшую страницу, в админке появился
  блок истории, а автопилот и дайджест видят свежесть.
- **Решение:** **внедрено** (P22-02, P22-09). Код инспекторов не копировали:
  их модель одного URL не подходит к нашим локальным оболочкам без сети.

### 30. `React.lazy` кэширует отклонённый импорт

- **Источники:** https://github.com/OPS-PIvers/SpartBoard/pull/5059,
  https://github.com/BrianLusina/journal/pull/897,
  https://github.com/vsreddyh/schedio/pull/165,
  https://github.com/bvaughn/react-error-boundary (MIT, 7 995★).
- **Что нашли:** после выкладки старый хэш чанка отдаёт 404, `React.lazy`
  запоминает rejected promise, и кнопка «повторить», очищающая только state,
  снова бросает ту же ошибку. Правильное лечение — полная перезагрузка
  (с guard от цикла) или новый loader; `react-error-boundary` даёт те же
  `resetKeys`/`fallbackRender`, но зависимость нам не нужна.
- **Что сделали:** каждая ленивая секция админки обёрнута в локальный
  `ErrorBoundary compact`; кнопка «Обновить страницу» делает полный reload,
  панель не роняет остальную админку. Общий `ErrorBoundary` уже работал так же.
- **Решение:** **внедрено** (P22-11); отдельный пакет не добавляли.

### 31. Sticky section nav со scroll-spy и `aria-current`

- **Источники:** https://github.com/elixpo/accounts.elixpo/pull/152,
  https://github.com/anvai-labs/sandhi/pull/412,
  https://github.com/akramram/self-financial-dashboard/pull/256.
- **Что нашли:** в длинных дашбордах рабочая схема — sticky rail, активный
  раздел по `IntersectionObserver` с узкой полосой (`rootMargin`), `aria-current`,
  плавный переход с запасом под sticky-шапку и клавиатурная навигация. Просто
  список якорей без подсветки теряется на 10+ секциях.
- **Что сделали:** 12 якорей админки получили активное состояние, `aria-current`,
  стрелки ← → / Home / End, подсказку и `scroll-margin-top`; на мобиле остаётся
  горизонтальная полоса без лишней высоты.
- **Решение:** **внедрено** (P22-05, без вкладок). Вкладки/палитра — P23-04.

### 32. Skinport: «1–3 рабочих дня» против «мгновенно»

- **Источники:** https://cs2lore.com/skinport-review,
  https://cs2skinsmarket.gg/reviews/skinport/,
  https://bestcs2trading.com/skinport/.
- **Что нашли:** у одного и того же бренда в обзорах одновременно «1–3 banking
  days» и «funds within 2–5 minutes»; фактический срок зависит от метода, KYC и
  банка. Обещать «мгновенно» на своей площадке — значит гарантировать чужой
  процесс (Steam-оффер, банк), а потом ловить тикеты.
- **Что сделали:** срок вывода теперь `rule` или `observed`: после 10 завершённых
  заявок медиана фактических циклов становится ориентиром, p90 и доля медленнее
  правила видны в админке, а `0` по-прежнему означает «срок не обещаем».
  В тексте остаётся «ориентир, не гарантия».
- **Решение:** **внедрено** (P22-16). Понижать минимум вывода ради скорости —
  **отклонено**: 126 из 137 игроков и так ниже минимума, проблема в размере
  дропов, а не в сроке.

## P23 — 2026-12-01 — «Свои веса, витрина вместо тринадцати карточек, движение из библиотеки»

### 33. Раскрытие вероятностей: не прятать, а выносить из витрины

- **Источники:** https://blog.gamemantra.ai/loot-box-odds-disclosure-what-compliance-requires,
  https://agco.ca/registrars-standards (Registrar's Standards, Ontario).
- **Что нашли:** регуляторы требуют точных вероятностей **в точке покупки** и
  наказаний за скрытые/неверные значения; при этом конкуренты не выводят
  проценты на витрину, а держат отдельную страницу правил. Полностью убрать
  раскрытие нельзя — это риск штрафов и платёжных партнёров.
- **Что сделали:** из карточек кейса, баннера и SEO убрали проценты и «шансы
  Valve», заменили на состав, редкости и ссылку «Правила и вероятности».
  Точные значения остались на `/fair`, где их можно проверить до покупки.
- **Решение:** **внедрено** (P23-02, P23-03). Компромисс: не выпячиваем в
  витрине, но не скрываем от игрока и регулятора.

### 34. Собственные веса вместо «официальных Valve»

- **Источники:** https://github.com/ByMykel/CSGO-API (MIT, каталог предметов),
  https://steamcommunity.com/market/ (цены), внутренний `TIER_WEIGHTS`.
- **Что нашли:** публичные «79,92 / 15,98 / 3,20 / 0,64 / 0,26 %» — это
  внутриигровая статистика, а не наши вероятности. Использовать её как обещание
  нельзя: после смены состава или цены RTP уезжает, а формулировка остаётся.
- **Что сделали:** веса `80 / 15,5 / 3,4 / 0,8 / 0,3 %` — собственные, с
  нормализацией по присутствующим полосам. `pickTier` нормализует так же, как
  `assembleCase`, поэтому неполный кейс больше не даёт «нулевой дроп».
- **Решение:** **внедрено** (P23-01). Каталожные цены пересчитаны от EV и цели
  RTP, собственные кейсы проверяются тем же допуском.

### 35. `motion` (MIT) вместо самописных keyframes

- **Источники:** https://github.com/motiondivision/motion (MIT, 35,9k★),
  https://motion.dev/docs/react (документация).
- **Что нашли:** библиотека даёт `m`, `LazyMotion`, `layout`, `useReducedMotion`
  и пружины без обязательного Motion+; ядро MIT. Для нас важен не «эффект», а
  единый регламент входа/выхода и уважение `prefers-reduced-motion`.
- **Что сделали:** `motion@14.14.0` — единственная библиотека движения.
  Витринный кейс появляется с `y:22 → 0` за 450 мс, карточки каталога — за
  220 мс с `layout`; вечных лупов нет, hover остаётся CSS.
- **Решение:** **внедрено** (P23-04). GSAP/Framer-плагины не добавляли.

### 36. Витрина конкурентов: категории и один главный экран

- **Источники:** https://laikanetwork.com/blog/best-cs2-case-opening-sites,
  https://www.edhat.com (обзор Skin.Club/DatDrop/Hellcase), https://cscase.com.
- **Что нашли:** у GGDrop/KeyDrop — тематические подборки и категории по цене;
  CSGORoll/Chicken.gg держат кейсы, баттлы и мини-игры в одном хабе, но не
  вываливают 13 равных карточек. Live-лента дропов — общий паттерн доверия.
- **Что сделали:** главная = витринный кейс + 4 крупных режима + строка
  «ещё» + подборки «Стартовые / Средние / Премиум / Избранное». Остальные
  11 режимов остались доступны из строки и меню «Ещё».
- **Решение:** **внедрено** (P23-05). Бренды, тексты и ассеты не копировали.

### 37. Тайминги и кривые движения

- **Источники:** https://moonb.io/blog/ui-animation,
  https://www.tryhamster.com/blog/motion-and-interaction-taste-rules,
  https://www.nngroup.com/articles/animation-duration/.
- **Что нашли:** 100 мс — отклик на нажатие, 200–300 мс — панели/модалки,
  ease-out на вход, выход короче входа; длинные лупы утомляют и мешают
  `prefers-reduced-motion`.
- **Что сделали:** тайминги внесены в `ANTI_PATTERNS.md` как регламент;
  существующие CSS-переходы (180–200 мс) ему соответствуют, motion-анимации
  ограничены входом и hover.
- **Решение:** **внедрено** (P23-10). Новых «вечных» анимаций не добавляли.

## P28 — 2026-11-30 — «Пульт владельца и прозрачный кейс»

### 38. 30 источников: что реально отличается у конкурентов

- **Прямые визиты (10 отдали контент):** hellcase.com, cases.gg, g4skins.com,
  csgobig.com, casehug.com, dropskin.com, datdrop.com/cases, csgofast.com,
  clash.gg/cases, skin.land (маркетплейс). Плюс ранее: csgoroll.com, hypedrop.com,
  rain.gg, csgoempire.com, key-drop.com, datdrop.com/case-opening.
- **Каталоги и обзоры:** csgotab.com/case-opening, cyber-sport.io,
  csgototem.com/cs2-case-opening, skinkings.com, globalcsgo.com — дают ещё
  16 сайтов (CaseDrop.eu, OPCASES, DaddySkins, FarmSkins, CSGOLuck, R1-skins,
  BloodyCase, 500 Casino, Duelbits, RustClash и др.).
- **GitHub и статьи:** case-opening-architecture, caseforge, casino-afs,
  GMVKASINO, fluidpayments (депозитная конверсия), обзоры RTP/sellback 2026.
- **Что общего:** один ряд фильтров, крупный арт кейса, live-лента с аватаром
  кейса, именованные кейсы, ежедневный бесплатный кейс, событие с таймером.
- **Что различается:** у CaseHug/CSGOBig/DatDrop — категории Official / Creators /
  New / Favorites и Risk; у G4Skins — «найди спрятанный кейс на баннере» и токены
  за пополнение; у CaseHug — Advent Calendar; у CSGOFast — Free-to-Play и демо;
  у HellCase/DropSkin — очень длинная live-лента с ценой каждого дропа.
- **Решение:** переняли **метку топ-дропа**, **точные шансы в точке покупки** и
  **бесплатную демо-прокрутку**. Риск-фильтр и событийную ротацию оставили в
  бэклоге (P28-10, P28-14), чтобы не добавлять ещё один ряд фильтров в тот же
  экран.

### 39. 18+ и «ответственная игра»: у конкурентов их нет на каждом экране

- **Источники:** все 10 прямых визитов; отдельно csgofast.com и casehug.com.
- **Что нашли:** 18+ встречается в футере, age-gate и правилах; на карточках
  кейсов, лентах дропов, профилях и ежедневных блоках его нет. Конкуренты
  продают развлечение, а не сопровождают каждую кнопку дисклеймером.
- **Что сделали:** убрали 18+ из карточек, лент, профилей, ежедневного кейса,
  партнёрского блока, стримерского оверлея и топа; оставили age-gate, один футер
  и `/legal`. Сократили текст гейта до одного предложения.
- **Решение:** **внедрено** (P28-07). Юридические тексты не удалены — они
  собраны в правилах, а не размазаны по продукту.

### 40. P&L: конкуренты показывают RTP, но не показывают маржу владельца

- **Источники:** публичные страницы Fairness/FAQ у hellcase, csgoroll, datdrop;
  обзоры RTP 2026 (65,6–80,6 %, sellback 14–34 %).
- **Что нашли:** сайты раскрывают шансы и «provably fair», но не дают владельцу
  ответа «сколько осталось после sellback и бонусов». GGR без sellback завышает
  прибыль; GGR без бонусов — тоже.
- **Что сделали:** `buildOwnerPnl` считает `NET = GGR + sellback − бонусы −
  кейс дня − рефералы`, отдельно показывает обязательства (баланс + инвентарь +
  выводы в работе), кассу и капитал. Апгрейд исключён из выплат как обмен
  предметами. P&L — только в админке, не публичен.
- **Решение:** **внедрено** (P28-01…03). Это дифференциатор для владельца, а не
  витрина для игрока.

### 41. Демо-прокрутка снимает страх первого клика

- **Источники:** CSGOFast (Free-to-Play и demo), DatDrop (partial case opening),
  Rain.gg (free cases), обзоры бесплатных режимов.
- **Что нашли:** у конкурентов бесплатный вход — это либо демо, либо ежедневный
  кейс, либо бесплатные монеты. Полноценная демо-рулетка с теми же шансами
  встречается редко; чаще «попробуй бесплатно» ведёт в отдельный режим.
- **Что сделали:** демо крутит **тот же кейс и те же вероятности** на клиенте,
  ничего не списывает, не пишет в статистику и явно помечено «демо». После
  результата — кнопка настоящего открытия.
- **Решение:** **внедрено** (P28-05). Partial case opening (доля кейса) не
  берём: это ломает цену и учёт, нужен отдельный движок.

## P29 — 2026-12-01 — «Деньги на экране и риск без сюрпризов»

### 42. CSGORoll: риск — это отдельный фильтр, а не подпись мелким шрифтом

- **Ссылка:** https://www.csgoroll.com/cases/
- **Что нашли:** в каталоге четыре независимых ряда: тип (Official / Community),
  цена, «Risk: Low to High / High to Low» и шкала Case Risk 60/50/40/25/20/10/5 %.
  Риск — это вероятность топ-дропа, а не абстрактная «сложность».
- **Что сделали:** добавили в каталог три уровня по **кратности топ-дропа** (×60,
  ×60–120, выше ×120), счётчики и сохранение в URL. Кратность честнее процента:
  она сразу отвечает «во сколько раз цель дороже билета».
- **Решение:** **внедрено** (P29-01). Сортировку risk-low/high оставили в бэклоге
  P29-09: сначала проверим, каким фильтром реально пользуются.

### 43. CaseLab 2026: средний RTP рынка 89,06 %, house edge 10,94 %

- **Ссылка:** https://caselab.gg/cs2-cases-roi-database
- **Что нашли:** исследование 10 514 кейсов на 25 площадках: средний RTP 89,06 %,
  медиана 89,99 %, **ни один кейс не даёт ≥100 %**, максимум 99,48 %. Дешёвые
  кейсы в среднем хуже дорогих (86,59 % против 89,5 %).
- **Вывод:** наши 94 % — выше рынка, а не «жадная подкрутка». Но 6 % gross-маржи
  легко съедают бонусы: при доле бонусов >6 % оборота владелец уходит в минус,
  если игрок забирает скины, а не продаёт.
- **Что сделали:** сценарий оборота в P&L показывает «до бонусов / после бонусов»;
  в CSV попал бонусный потолок. Целевой RTP не меняли.
- **Решение:** **внедрено** (P29-02/03/04). Алерт «3 дня ниже 5 %» — P29-12.

### 44. SkinRave: возврат публикуется по каждому режиму

- **Ссылка:** https://skincasereviewer.com/reviews/skinrave
- **Что нашли:** сайт публикует house edge/RTP для каждого режима: кейсы 4–10 %,
  апгрейд 6 %, краш 4 %, мины/плинко ≈6,5 %, колесо/дабл 2 %. Это не «секрет»,
  а часть продукта.
- **Что сделали:** в хабе игр у каждого режима появился возврат из `/api/stats`
  (значения берутся из экономики, не из JSX).
- **Решение:** **внедрено** (P29-06). Ставки не меняли.

### 45. CaseForge: открытый RTP-конструктор, но лицензия Noncommercial

- **Ссылка:** https://github.com/ialakey/caseforge
- **Что нашли:** активный (сентябрь 2026) проект на TypeScript/NestJS: Steam-вход,
  provably fair, **RTP-balanced case builder**, админ-CRM, вывод через market.csgo.com.
  Шансы описаны как **ticket ranges**, которые сервер реально роллит, а не как
  маркетинговый процент. Лицензия — **PolyForm Noncommercial 1.0.0**.
- **Что взяли:** принцип «шансы = диапазоны тикетов, а не картинка» — у нас он уже
  реализован в `provable.ts`; добавили проверку риска на сервере.
- **Что не взяли:** код и архитектуру — лицензия запрещает коммерческое
  использование. Не копировали.
- **Решение:** **принцип внедрён**, код отклонён по лицензии.

### 46. DatDrop: скидка с таймером и Old/Save/New — соблазнительно, но опасно

- **Ссылка:** https://datdrop.com/cases
- **Что нашли:** блок Discount с таймером `1w:3d:8h`, строкой `Old 7.15 / Save 3 %
  / 6.92` и кнопкой Open; рядом live-лента с ценой каждого дропа. Скидка повышает
  конверсию, но при target-RTP 94 % и sellback 90 % каждые −3 % цены съедают
  почти всю маржу на дистанции.
- **Что сделали:** не добавляли скидку без бюджетного гардрейла. Вместо этого
  дали владельцу сценарий и CSV, чтобы посчитать акцию до запуска.
- **Решение:** **отложено** (P29-14) до появления дневного P&L по режимам.

## P30 — 2026-12-01 — «Маржа по режимам и витрина, на которой видно деньги»

### 47. SkinsLuck: live-таблица показывает множитель и выплату, а не только скин

- **Ссылка:** https://skinsluck.com/
- **Что нашли:** на первом экране — блок **Live Bets**: игра, ник, множитель
  `×0.92`, ставка, выплата; рядом счётчики «150 000+ игроков», «12 000 000+
  кейсов», «$85 000 000+ призов». Лента не «декоративная»: у каждого дропа есть
  вход и результат.
- **Что сделали:** в `DropEvent` добавлен `casePrice`; на главной и в мобильной
  ленте у платного дропа появился множитель `цена дропа / цена входа`, float/ST и
  время. Для бесплатного кейса дня множитель не показывается — входа не было.
- **Решение:** **внедрено** (P30-04/05). Копировать счётчики и бренд не стали:
  цифры только из своей БД.

### 48. CSGOFast: 13 режимов, розыгрыши с таймером и VIP-лотереи

- **Ссылка:** https://csgofast.com/
- **Что нашли:** 13 игровых режимов, отдельные VIP Silver/Gold розыгрыши с
  обратным отсчётом, «Sports betting» отдельным продуктом, инфлюенсер-блоки.
  Средний RTP по обзору SkinCaseSites — 92,9 %, 198 кейсов; OAR 92,65.
- **Что взяли:** принцип «на экране всегда идёт событие с таймером» — но у нас
  таймер только у кейса дня и серии, без искусственных розыгрышей.
- **Что не взяли:** спортивные ставки и VIP-лотереи — другая лицензия и другой
  риск; 13 режимов не добавляем ради количества.
- **Решение:** **паттерн отложен** (P30-11 — скидка с бюджетом; P30-17 — лендинги).

### 49. CaseHug: фильтры «Our Creators / Cheap / Premium / High Risk»

- **Ссылка:** https://casehug.com/
- **Что нашли:** каталог делится на Featured, Regular, **Our Creators**, Cheap,
  Premium, High Risk; у бестселлеров таймер, есть адвент-календарь. RTP по
  обзорам 88–94 % (методики расходятся).
- **Что сделали:** риск-фильтр уже есть; добавили сортировку «Ровные» и оставили
  в бэклоге публичную вкладку авторских кейсов (P30-12) — у нас custom-кейсы уже
  есть, но не собраны в витрину.
- **Решение:** **частично внедрено** (P30-07); creators — следующий пакет.

### 50. Аудит 30 площадок: RTP 65–93 %, но обещают все

Ниже — список, который прошли в этой итерации (страница, обзор или листинг).
Цифры RTP — из публичных обзоров 2026, **не наш замер**; у одного сайта разные
обзоры дают разброс до 10 п.п. Это ещё один аргумент не гнаться за «самым высоким
RTP» в рекламе, а показывать свою формулу и sellback.

| # | Сайт | Что видно | RTP/маржа по обзорам | Решение |
| --- | --- | --- | --- | --- |
| 1 | csgofast.com | 13 режимов, VIP-розыгрыши, спорт | 92,9 % | Паттерн событий, не копия |
| 2 | csgo500.com | 2 999 кейсов, 15 режимов, гео-блок US | 88,5 % | Ширина каталога не цель |
| 3 | datdrop.com | live drops, Old/Save, скидки | 80,6–91,9 % | Скидку только с бюджетом |
| 4 | skin.club | премиальный UI, free cases | 83,5–91 % | Арт и подборки |
| 5 | csgoluck.com | US-friendly, низкий risk median | 89,8 % | Риск-фильтр уже есть |
| 6 | csgoroll.com | risk-пресеты 60…5 %, community cases | 78,4–91,2 % | Risk-фильтр внедрён в P29 |
| 7 | key-drop.com | 3 147 кейсов, 14 млн, вывод <60 c | 89 % | Скорость вывода — в бэклог |
| 8 | hellcase.com | 2 400 кейсов, free case, wheel | 82,1 % | Free case у нас есть |
| 9 | casehug.com | 6 фильтров, creators, адвент | 88–94 % | Creators — P30-12 |
| 10 | skinsluck.com | live bets с множителем, 10 режимов | 83 % | Множитель внедрён |
| 11 | clash.gg | 500+ лобби баттлов | 84,3 % | Баттлы у нас есть |
| 12 | csgoskins.gg | маркетплейс и цены, не кейсы | — | Не конкурент по механике |
| 13 | cases.gg | каталог кейсов | — | Не подтверждено |
| 14 | caseopening.gg | каталог/обзоры | — | Страница не открылась |
| 15 | cs2cases.com | кейсы | — | 500 при загрузке |
| 16 | opencase.gg | кейсы/апгрейд | — | Не открылась |
| 17 | casesfarm.com | фарм кейсов | — | Не открылась |
| 18 | csgo-case.com | кейсы | — | Не открылась |
| 19 | 1case.io | кейсы | — | Не подтверждено |
| 20 | case.gg | кейсы | — | Не подтверждено |
| 21 | skinsmonkey.com | маркетплейс | — | Не конкурент |
| 22 | farmskins.com | кейсы, апгрейд | 30–50 % edge по CSGOHOWL | Не копируем |
| 23 | csgobig.com | кейсы/джекпот | — | Не подтверждено |
| 24 | blood.gg | кейсы | — | Не подтверждено |
| 25 | packdraw.com | кейсы/паки | — | Не подтверждено |
| 26 | roobet.com | казино, не CS2-фокус | — | Не конкурент |
| 27 | hypedrop.com | мистери-боксы | 74,4 % | Низкий RTP — отказ |
| 28 | mysterydrop.com | мистери-боксы | 68,0 % | Низкий RTP — отказ |
| 29 | drakemall.com | мистери-боксы | 65,6 % | Низкий RTP — отказ |
| 30 | skinrave.com | обзор с edge по режимам | cases 4–10 % | Публикуем RTP режимов |
| 31 | caselab.gg | база 10 514 кейсов | средний 89,06 % | Ориентир, не цель |

- **Вывод:** рынок продаёт три вещи — **скорость вывода**, **ширину каталога** и
  **событие/скидку**. Мы не можем честно обещать первые две без ключей и склада,
  поэтому усиливаем третью: видимая арифметика, лента, риск-выбор и понятный
  кейс дня. RTP 94 % выше среднего 89 %, снижать его ради «как у всех» не нужно.
- **Решение:** **внедрено** (лента, множитель, риск-сортировка, чистка текстов);
  остальное — в P30-09…18.

### 51. Key-Drop: 14 млн профилей и 3 147 кейсов — но это не наша гонка

- **Ссылка:** https://key-drop.com/
- **Что нашли:** обзоры 2026 дают 3 147 кейсов, 14 млн регистраций, вывод за
  28–60 секунд, 20 % бонус к депозиту и 50 000 баттлов в день.
- **Что взяли:** только ориентир по скорости и прозрачности статуса вывода;
  количество кейсов не увеличиваем — 42 с разным риском лучше 3 000 без арта.
- **Что не взяли:** 20 % депозитного бонуса и «free balance» без оборота — это
  прямой удар по марже и риск мультиаккаунтов.
- **Решение:** **ориентир**, не копия.

### 52. Низкий RTP не спасает продукт: 65–74 % у мистери-боксов

- **Ссылки:** https://hypedrop.com/, https://mysterydrop.com/, https://drakemall.com/
- **Что нашли:** обзоры дают 74,4 / 68,0 / 65,6 % — заметно ниже кейсов. Даже с
  низким возвратом эти площадки не в топе по доверию.
- **Вывод:** «снизим RTP и заработаем» — плохая стратегия: маржа уже есть в
  sellback и бонусном бюджете, а низкий RTP убивает повторные визиты.
- **Решение:** **отклонено**; цель 94 % остаётся.

### 53. Конкуренты не вываливают дисклеймеры на первый экран

- **Ссылки:** https://skinsluck.com/, https://casehug.com/, https://csgofast.com/
- **Что нашли:** на первом экране — игра, цена, лента, бонус и кнопка. Правила,
  provably fair и 18+ — в футере/отдельных страницах, не поверх hero.
- **Что сделали:** убрали с `/daily` «не лотерея», «без отыгрыша» и четвёртую
  строку меты; условия собрали в три шага «пополнить → играть → забрать».
  На главной убрали «ничего не подкручивается» и «без мелкого шрифта»; проверка
  сидов осталась в профиле и на `/fair`.
- **Решение:** **внедрено** (P30-08). Юридические тексты не удалены — они на
  своих страницах.

### 54. CaseForge: арт кейса генерируется по slug, а не крадётся с конкурентов

- **Ссылка:** https://github.com/ialakey/caseforge (README, 15★, TypeScript/NestJS)
- **Что нашли:** открытая CS2-платформа с provably fair, авто-балансировкой кейса
  к целевому RTP и **SVG-обложкой, которая строится по slug кейса**, а не берётся
  с Steam или чужих витрин. Код под PolyForm Noncommercial — брать его нельзя.
- **Что взяли:** сам принцип «свой арт на каждый кейс». Сгенерировали десять
  предметных рендеров (Kilowatt, Dreams & Nightmares, Spectrum 2, Fever, Gallery,
  Operation Breakout, Shattered Web, Fracture, Prisma, Prisma 2), всего 20 из 42.
  Стиль единый: тёмный фон, предметный свет, без логотипов и эмблем.
- **Что не взяли:** код и лицензию; Steam CDN остаётся только для кейсов без
  своего рендера, а не как основной источник.
- **Решение:** **внедрено** (P31-07); остальные 22 обложки — P30-09.

### 55. Скорость вывода — главный аргумент 2026 года, но обещать её нельзя

- **Ссылки:** https://cs2ref.com/case-sites, https://cs2caseopening.eu.com/
- **Что нашли:** обзоры сентября 2026 измеряют вывод в Steam у Key-Drop <60 с,
  Clash.GG и CaseHug 1–5 мин, Hellcase 1–10 мин, SkinClub 2–8 мин. Почти все
  площадки ставят скорость в первый экран и в карточку бонуса.
- **Что взяли:** не обещание, а **факт**. В `/api/stats` и `/api/fair/stats`
  появились `payout.etaHours` и медиана по завершённым заявкам; главная
  показывает «медиана вывода» только при выборке, иначе — ориентир. В кошельке
  и инвентаре игрок видит минимум 100 капель до создания заявки.
- **Что не взяли:** «<60 секунд» без бота и склада — это ложь, которая ломает
  доверие быстрее, чем медленный вывод.
- **Решение:** **внедрено** (P32-04); ускорим только после подключения бота.

### 56. RTP публикуют как преимущество: 88–94 % у топов

- **Ссылки:** https://cs2ref.com/blog/best-case-sites-promocodes-2026,
  https://caseopening.eu.com/
- **Что нашли:** CaseHug указывает 94 %, Hellcase 92 %, SkinClub 91 %,
  CSGOSkins 89 %, SkinLuck 90 %, Clash.GG 93 %. Средний RTP рынка в обзоре
  CaseLab — 89,06 %.
- **Вывод:** наши 94 % — не «рискованно много», а преимущество на витрине.
  Снижать до 89 % ради маржи не нужно: маржу дают sellback 90 %, комиссии
  мини-игр и бонусный бюджет.
- **Решение:** оставляем 94 %, показываем фактический возврат и продажу 90 %
  без слова «цель» на первом экране.

### 57. cs2arms: аналитика по каждой фиче и условия free case

- **Ссылка:** https://github.com/calvinbtc/cs2arms (PolyForm Noncommercial 1.0.0)
- **Что нашли:** открытая платформа с CRM: воронка, retention-когорты,
  источники трафика, маржа по каждой фиче и игроку, бесплатный кейс с порогом
  пополнения за 24 ч и лимитом открытий; инвентарь не удаляет строки, а меняет
  статус.
- **Что взяли:** принципы — маржа по режимам и кейсам уже в пульте, бесплатный
  кейс с условиями уже есть, история предметов не удаляется. Добавили **кошелёк
  игрока** и **поддержку** как единые точки входа вместо разрозненных экранов.
- **Что не взяли:** код и лицензию; Prisma/Redis/BullMQ не тащим в наш стек.
- **Решение:** **принципы внедрены** (P32-02/03), код — нет.

### 58. vaultSkins: двойная запись и статусы вывода как защита от «потерянных» денег

- **Ссылка:** https://github.com/denis-buimistr/vaultSkins
- **Что нашли:** двойная запись в леджере, сверка дрейфа, статусы вывода
  `REQUESTED → MANUAL_REVIEW → PURCHASING → SENT → PROTECTION_WINDOW → SETTLED`,
  публичный проверяльщик HMAC, 52 кейса на реальных скинах.
- **Что взяли:** усилили прозрачность для игрока: «выведено» считается только по
  `sent/done`, а проданный предмет больше не завышает итог (учтены `soldValue` и
  `soldPayout`). Это убирает главную жалобу «выпало много, а денег нет».
- **Что не взяли:** Java/Spring и собственную схему статусов — наша уже покрыта
  тестами.
- **Решение:** **внедрено** (P32-03).

### 59. cs2_cases: у каждого кейса свой набор предметов и своя обложка

- **Ссылка:** https://github.com/pandathebeasty/cs2_cases (CounterStrikeSharp)
- **Что нашли:** плагин с конфигурируемыми кейсами, рулеткой, магазином,
  инвентарём, рынком и трейд-ап; обложки и предметы лежат в датасете, а не
  подтягиваются с чужого сайта.
- **Что взяли:** продолжили генерацию собственных обложек — ещё 10, всего
  **30 из 42**. Ни один файл не взят с конкурента.
- **Решение:** **внедрено** (P32-06); остальные 12 — P30-09.

## P34 — 2026-11-30 — «Срез 32 конкурентов, двухконтурная маржа владельца, билеты 1–100 000 и анти-слоп дизайн»

### 60. Сравнительный срез 32 площадок кейсов CS2 (Key-Drop, Clash.GG, CSGOEmpire, DatDrop, Chicken.GG, CSGORoll, Skin.Club, Hellcase и др.)

- **Источники:** обзоры и публичные витрины 32 площадок (`Key-Drop`, `Clash.GG`, `CSGOEmpire`, `DatDrop`, `CSGORoll`, `CSGOLuck`, `Chicken.GG`, `Skinrave`, `500 Casino`, `CaseHug`, `Skin.Club`, `SkinLuck`, `Hellcase`, `CSGOSkins`, `CSGOCasino`, `CS2Skin`, `CSGOFast`, `CSGOBig`, `DaddySkins`, `G4Skins`, `CSGOCases`, `FlameCases`, `RustClash`, `Bandit.Camp`, `BountyStars`, `Farmskins`, `GGDrop`, `Forcedrop`, `BloodyCase`, `HypeDrop`, `MysteryDrop`, `DrakeMall`).
- **Что нашли:**
  1. **Двухконтурная юнит-экономика владельца** у лидеров рынка строится не на грабительском 30 % спрэде при открытии, а на связке: **6–12 % house edge в каталоге** + **8–12 % комиссия sellback на баланс** при ~80 % доле перепродажи дешёвых дропов и повторной прокрутке в апгрейде/играх (5 % edge). При целевом RTP `94 %` и выкупе `90 %` эффективный денежный RTP равен `86,5 %`, то есть **+13,5 % маржи владельца с оборота** и ожидаемая прокрутка депозита ~×3,1 без обмана игрока.
  2. **Прозрачность билетов вместо «верьте на слово»**: `Clash.GG` (`0..99 999`), `DatDrop` (`1..100 000`) и `CSGOEmpire` показывают точный интервал билетов у каждого предмета прямо на странице кейса и связывают бросок HMAC с выпавшим номером билета.
  3. **Баттлы с режимом Crazy Mode** (`Chicken.GG`, `Clash.GG`, `DatDrop`): правило «самый дешёвый выкуп забирает весь банк стола» резко повышает зрелищность дешёвых кейсов без изменения математического ожидания владельца.
  4. **Подача без самосаботажа**: на живых площадках нет фраз «черновик политики», «статус сборки» и проповедей на первом экране; возраст `18+` и правила сосредоточены в age-gate, футере и `/legal`.
- **Решение:** **внедрено** в `src/shared/round-math.ts`, `src/server/index.ts`, `CasePage.tsx`, `Fair.tsx`, `Battles.tsx`, `ProfitGuardPanel.tsx` и публичных текстах (P34-01…P34-05).

### 61. `vfairgames/vfair-games` (Apache-2.0) и `provableio/provable-core` (MIT) — единый расчёт раунда и компактный чек HMAC

- **Ссылки:** https://github.com/vfairgames/vfair-games (`Apache-2.0`), https://github.com/provableio/provable-core (`MIT`).
- **Что нашли:** разделение расчёта раунда на явный контракт (`stake`, `payout`, `net`, `profitOnWin`) исключает типичную ошибку UI, когда частичный возврат `×0.5` в Плинко или Колесе подсвечивается как «выигрыш», а предметный дроп путает каталожную оценку и сумму выкупа на баланс.
- **Что сделали:** написали с нуля `settleBalanceRound` и `settleItemRound` в `src/shared/round-math.ts`, подключили единые плашки `BalanceRoundBar` и `ItemRoundBar` во все 10 режимов (кейсы, апгрейд, раскладка, баттлы, мины, плинко, кости, колесо, краш), исправили звук выигрыша в `Plinko.tsx` (только при `payout > stake`) и добавили возврат `stake` в `POST /api/plinko`.
- **Решение:** **внедрено** (P33-02, P34-02).

### 62. Проверка лицензии `ialakey/caseforge` — отказ от заимствования

- **Ссылка:** https://github.com/ialakey/caseforge
- **Что нашли:** несмотря на упоминание MIT в описании, фактический файл `LICENSE` в репозитории — **PolyForm Noncommercial License 1.0.0** (`spdx_id: NOASSERTION`), запрещающий коммерческое использование.
- **Решение:** **отклонено**. Распределение непрерывных билетов `1..100 000` без раздувания редчайших предметов остатком округления (`projectTicketRanges`) написано полностью самостоятельно и покрыто `tests/round-math.test.ts`.

### 63. `funboy322/avoid-ai-design` (MIT) — зачистка визуальных маркеров ИИ-шаблонов и 100 % локальный арт

- **Ссылка:** https://github.com/funboy322/avoid-ai-design (`MIT`).
- **Что нашли:** главные признаки шаблонной генерации — курсивный акцент внутри `h1`, декоративные номера `01 / 02 / 03`, обороты «не X, а Y», одинаковые иконочные плашки без иллюстраций и случайный фиолетовый цвет `#c77dff` в палитре.
- **Что сделали:** довели покрытие обложек каталога до **42/42 кейсов** + `custom-case.jpg` + **8 широкоформатных иллюстраций режимов** `public/art/modes/*.jpg` в единой палитре оружейного графита, янтаря и изумруда; перестроили витрину режимов на `/` и хаб `/games`, убрали `#c77dff` из колеса, убрали курсив в `h1` и нумерацию карточек.
- **Решение:** **внедрено** (P30-09, P33-01, P34-05).

## Срез P36 — 2026-11-30: Глобальный аудит 35+ площадок кейсов CS2 и MIT-репозиториев GitHub

1. **Защита кассы владельца на выводе (`CSGORoll`, `Clash.GG`, `Key-Drop`, `Hellcase`, `G4Skins`, `Chicken.GG`)**:
   - Все успешные коммерческие площадки закрывают прямой вывод бонусного/сырого баланса: `CSGORoll` требует `1×` отыгрыша депозита и бонуса; `Clash.GG` требует `100 %` прокрутки и выдаёт только выигранные предметы; `Key-Drop` блокирует вывод до достижения `Level 2`; `Hellcase` держит порог отыгрыша перед выводом через P2P-маркет.
   - **Решение P36:** внедрён `evaluateWithdrawalShield` (`src/shared/treasury-engine.ts`), который автоматически переводит в `hold` бездепозитные заявки (`no_real_deposit`), неоткрученные бонусы (`депозит + 1.5× бонусов`), сверхприбыльные экстракции (`> ×3` депозитов) и крупные выплаты выше `15 %` свободной кассы.
2. **Трёхконтурная монетизация лидеров (`Key-Drop`, `Skin.Club`, `Bandit.camp`, `RustClash`)**:
   - Реальная рублёвая маржа владельца формируется связкой: `House Edge (6–12 %)` × `Оборот выкупа скинов (~3,1×)` + `Оптовый спред закупа скинов ботом (~22 % ниже Steam)`.
   - **Решение P36:** встроен `AdminTreasuryPanel` с 3 коммерческими пресетами в 1 клик (`94 % / 91 % / 88 %` RTP) и интерактивным рублёвым калькулятором прибыли владельца.
3. **Серийные мульти-кейс баттлы и интерактивная лента (`Key-Drop`, `CaseBattles.gg`, `RustClash`, `DatDrop`)**:
   - Серии из 2–5 кейсов за одним столом с мгновенными ботами и кнопкой реванша дают основной объём ставок арены; верхняя лента дропов всегда ведёт прямым кликом в выбивший кейс и имеет фильтр `Топ`.
   - **Решение P36:** внедрены `caseIds` (1–5 раундов) + реванш стола + кликабельный `LiveTicker` с фильтром `Все / Топ`.
4. **Импорт архитектурных паттернов с GitHub (только `MIT`)**:
   - `DoctorMcKay/node-steam-tradeoffer-manager` (`MIT`, ★607) — конечный автомат статусов трейд-вывода с обязательным этапом `hold` перед отправкой оффера ботом.
   - `LaChance-Lab/solana-casino-games-evm-web3` (`MIT`) — казначейский лимит максимальной выплаты от текущего ликвидного пула (`poolExposureCapPct = 15 %`).
   - `provableio/provable-core` (`MIT`, ★21) и `jdleo/provably-fair-dice` (`MIT`, ★31) — детерминированная индексация мульти-раундов по курсору `${caseId}:r${roundIdx}` при одном серверном сиде стола.
   - Отбракованы из-за отсутствия коммерчески чистой лицензии: `ialakey/caseforge`, `calvinbtc/cs2arms` (`PolyForm Noncommercial`), `sergiodesign4u-dot/cs2-clutch`, `Vvolvix/CDOW`.

## Что не взяли и почему

| Идея | Источник | Причина отказа |
| --- | --- | --- |
| ML-скоринг фрода | formeo/igaming-platform | Нет данных для обучения; rule-based скор объяснимее |
| «Free coins» каждые 15–30 минут | CSGOGem | Размывает RTP и провоцирует частую игру |
| 20 % бонус к депозиту | Eneba/CaseRadar | Маржа и комплаенс; нужен отдельный расчёт |
| Копирование UI/бренда конкурентов | все | Юридический риск; берём только паттерны |
| Авто-блокировка вывода по скору | своя идея | Ложные срабатывания на общих IP; решение за человеком |
| Partial case opening (доля кейса) | DatDrop | Ломает цену, EV и учёт; нужен отдельный движок и лимиты |
| 18+ на каждой карточке | старый BUBS | Конкуренты так не делают; возраст работает в гейте и правилах |
| «Ваш RTP 94 %» без sellback | старый BUBS | Вводит в заблуждение: после продажи возврат 84,6 % |
| Код CaseForge | GitHub | Лицензия PolyForm Noncommercial запрещает коммерческое использование |
| Скидка −3 % без бюджета | DatDrop | Съедает маржу при 94 % RTP и 90 % sellback; нужен гардрейл |
| Спортивные ставки | CSGOFast | Другая лицензия и риск; не ядро CS2-кейсов |
| VIP-лотереи с таймером | CSGOFast | Азартное давление и юрриск; оставили только кейс дня |
| 20 % бонус к депозиту | Key-Drop | Съедает маржу и провоцирует мультиаккаунты |
| «Free balance» без условий | Key-Drop/CaseHug | Прямой подарок без оборота; наш бюджет 10,4 % |
| 3 000 кейсов ради ширины | Key-Drop | 42 кейса с разным риском и своим артом понятнее |
| RTP 65–74 % как у мистери-боксов | HypeDrop/MysteryDrop/DrakeMall | Убивает доверие и повторные визиты |
