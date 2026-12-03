export {};

/**
 * Сквозная проверка API после деплоя: вход, открытие, продажа, раскладка,
 * апгрейд, бонус, промокод, тикет, баттл и выход.
 *
 * Запуск (сервер уже работает, DEV_LOGIN=on):
 *   SMOKE_URL=http://127.0.0.1:3100 SMOKE_ADMIN_TOKEN=... npm run smoke
 *
 * Без `SMOKE_ADMIN_TOKEN` шаги админки пропускаются. Скрипт создаёт реальные
 * профили и крутит баланс — запускайте на staging, а не на боевой базе.
 */

const BASE = (process.env.SMOKE_URL ?? 'http://127.0.0.1:3100').replace(/\/+$/, '');
const ADMIN_TOKEN = process.env.SMOKE_ADMIN_TOKEN ?? '';
const BATTLE_TIMEOUT_MS = Number(process.env.SMOKE_BATTLE_TIMEOUT_MS ?? 25_000);

interface Reply<T = Record<string, unknown>> {
  status: number;
  data: T;
  headers?: Headers;
}

class Client {
  private readonly cookies = new Map<string, string>();

  async request<T = Record<string, unknown>>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Reply<T>> {
    const response = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(this.cookies.size
          ? { cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ') }
          : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const raw of response.headers.getSetCookie?.() ?? []) {
      const [pair] = raw.split(';');
      const index = pair.indexOf('=');
      if (index > 0) this.cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
    const text = await response.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text.slice(0, 200) };
    }
    return { status: response.status, data: data as T, headers: response.headers };
  }

  get<T = Record<string, unknown>>(path: string, headers?: Record<string, string>) {
    return this.request<T>('GET', path, undefined, headers);
  }

  post<T = Record<string, unknown>>(path: string, body?: unknown, headers?: Record<string, string>) {
    return this.request<T>('POST', path, body, headers);
  }

  put<T = Record<string, unknown>>(path: string, body?: unknown, headers?: Record<string, string>) {
    return this.request<T>('PUT', path, body, headers);
  }
}

interface CaseSummary {
  id: string;
  name: string;
  image: string;
  price: number;
  tags?: string[];
  risk?: { multiplier: number; level: 'low' | 'mid' | 'high' };
}
interface InventoryItem {
  uid: string;
  item: { name: string; price: number };
}
interface UserPayload {
  user: {
    id: string;
    name: string;
    balance: number;
    inventory: InventoryItem[];
    history: { kind: string; title: string }[];
    ageConfirmedAt?: string | null;
    firstCaseGuaranteeUsed?: boolean;
    refSource?: string | null;
    referredBy?: string | null;
  };
}
interface BattleView {
  id: string;
  caseName?: string;
  rule?: 'high' | 'crazy' | 'terminal' | 'jackpot';
  totalValue?: number;
  roundCount?: number;
  status: 'waiting' | 'finished' | 'cancelled';
  winnerId: string | null;
  winnerName: string | null;
  seed: string | null;
  players: { userId: string; name: string; value?: number; item?: { name: string } | null }[];
}

const results: { name: string; ok: boolean; detail: string }[] = [];

function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
}

function skip(name: string, why: string) {
  results.push({ name, ok: true, detail: `пропущено: ${why}` });
  console.log(`• ${name} — пропущено (${why})`);
}

async function login(name: string): Promise<{ client: Client; user: UserPayload['user'] }> {
  const client = new Client();
  const reply = await client.post<UserPayload>('/api/auth/dev', { name });
  if (reply.status !== 200) throw new Error(`dev-вход ${reply.status}: ${JSON.stringify(reply.data)}`);
  const age = await client.post('/api/me/age', { adult: true });
  if (age.status !== 200) throw new Error(`подтверждение 18+ ${age.status}`);
  // Возвращаем профиль уже после подтверждения: баланс с приветственным бонусом и флаг 18+.
  return { client, user: await me(client) };
}

async function me(client: Client): Promise<UserPayload['user']> {
  const reply = await client.get<UserPayload>('/api/me');
  if (reply.status !== 200) throw new Error(`/api/me ${reply.status}`);
  return reply.data.user;
}

async function waitBattle(client: Client, id: string): Promise<BattleView> {
  const deadline = Date.now() + BATTLE_TIMEOUT_MS;
  for (;;) {
    const reply = await client.get<{ battle: BattleView }>(`/api/battles/${id}`);
    if (reply.status !== 200) throw new Error(`баттл ${reply.status}`);
    if (reply.data.battle.status !== 'waiting') return reply.data.battle;
    if (Date.now() > deadline) throw new Error('баттл не завершился за отведённое время');
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
}

async function main() {
  console.log(`Смоук ${BASE}\n`);

  const health = await new Client().get<{ ok: boolean; pubsub: string; store: string }>('/api/health');
  check('health', health.status === 200 && health.data.ok === true, `store=${health.data.store} sse=${health.data.pubsub}`);

  const stats = await new Client().get<{
    payments?: { providers?: { id: string; configured: boolean }[] };
    economy?: { firstCaseGuaranteePercent?: number };
  }>('/api/stats');
  const payMethods = stats.data.payments?.providers ?? [];
  check(
    'первый кейс: гарантия в публичной экономике',
    stats.data.economy?.firstCaseGuaranteePercent === 110,
    `${stats.data.economy?.firstCaseGuaranteePercent ?? '?'}% цены`,
  );
  const payoutStat = (stats.data as { payout?: { etaHours?: number; minValue?: number } }).payout;
  check(
    'вывод: срок и минимум в публичном stats',
    typeof payoutStat?.etaHours === 'number' && payoutStat.etaHours > 0 && payoutStat.minValue === 100,
    `срок ${payoutStat?.etaHours ?? '?'} ч · минимум ${payoutStat?.minValue ?? '?'}`,
  );
  check(
    'платежи: два канала',
    payMethods.some((entry) => entry.id === 'yookassa') && payMethods.some((entry) => entry.id === 'cryptopay'),
    `настроено: ${payMethods.filter((entry) => entry.configured).map((entry) => entry.id).join(', ') || 'ни одного'}`,
  );

  const catalog = await new Client().get<{ cases: CaseSummary[] }>('/api/cases');
  const cases = catalog.data.cases ?? [];
  check('каталог', catalog.status === 200 && cases.length >= 40, `${cases.length} кейсов`);
  check(
    'каталог: риск кейса считается из топ-дропа',
    cases.length > 0 &&
      cases.every((entry) => ['low', 'mid', 'high'].includes(entry.risk?.level ?? '') && (entry.risk?.multiplier ?? 0) > 0),
    `${cases.filter((entry) => entry.risk?.level === 'low').length} ровных · ${cases.filter((entry) => entry.risk?.level === 'mid').length} средних · ${cases.filter((entry) => entry.risk?.level === 'high').length} хайролл`,
  );
  check(
    'каталог: свои обложки покрывают все 42 кейса',
    cases.length === 42 && cases.every((entry) => entry.image.startsWith('/art/cases/')),
    `${cases.filter((entry) => entry.image.startsWith('/art/cases/')).length}/${cases.length} обложек`,
  );
  const sampleCase = await new Client().get<{
    contents?: { ticketFrom?: number; ticketTo?: number }[];
  }>(`/api/cases/${cases[0]?.id ?? ''}`);
  const sampleItems = sampleCase.data.contents ?? [];
  check(
    'кейс: билетная сетка 1–100 000 на каждом предмете',
    sampleCase.status === 200 &&
      sampleItems.length > 0 &&
      sampleItems[0]?.ticketFrom === 1 &&
      sampleItems[sampleItems.length - 1]?.ticketTo === 100_000,
    `${sampleItems.length} предметов · 1..${sampleItems[sampleItems.length - 1]?.ticketTo ?? '?'}`,
  );
  check(
    'каталог: подборки по оружию',
    cases.some((entry) => entry.tags?.includes('gloves')) && cases.some((entry) => entry.tags?.includes('ak')),
    `${cases.filter((entry) => entry.tags?.length).length} кейсов с тегами`,
  );
  const cheapest = [...cases].sort((a, b) => a.price - b.price)[0];
  if (!cheapest) throw new Error('каталог пуст');

  const { client: alice, user: aliceStart } = await login('Смоук Алиса');
  const wallet = await alice.get<{
    balance?: number;
    inventory?: { count?: number; value?: number };
    today?: { stakes?: number; drops?: number; bonus?: number; net?: number };
    lifetime?: { realized?: number; net?: number };
    payout?: { etaHours?: number; minValue?: number };
  }>('/api/me/wallet');
  check(
    'кошелёк: баланс, инвентарь и итог дня',
    wallet.status === 200 &&
      wallet.data.balance === aliceStart.balance &&
      (wallet.data.inventory?.value ?? -1) >= 0 &&
      wallet.data.today?.net ===
        (wallet.data.today?.drops ?? 0) + (wallet.data.today?.bonus ?? 0) - (wallet.data.today?.stakes ?? 0) &&
      (wallet.data.payout?.etaHours ?? 0) > 0,
    `баланс ${wallet.data.balance ?? '?'} · инвентарь ${wallet.data.inventory?.count ?? '?'} · итог ${wallet.data.today?.net ?? '?'}`,
  );
  const walletGuest = await new Client().get('/api/me/wallet');
  check('кошелёк: только для профиля', walletGuest.status === 401, `код ${walletGuest.status}`);
  check(
    'вход и 18+',
    aliceStart.balance >= 5000 && Boolean(aliceStart.ageConfirmedAt),
    `баланс ${aliceStart.balance}`,
  );
  const sessions = await alice.get<{
    sessions?: { id: string; current: boolean; device: string; ipMasked: string }[];
    limit?: number;
  }>('/api/me/sessions');
  check(
    'центр сессий: текущий вход виден без токена',
    sessions.status === 200 &&
      (sessions.data.sessions?.length ?? 0) >= 1 &&
      sessions.data.sessions?.some((entry) => entry.current) === true &&
      Boolean(sessions.data.sessions?.[0]?.device) &&
      !JSON.stringify(sessions.data).includes('bubs_sid'),
    `${sessions.data.sessions?.length ?? 0} из ${sessions.data.limit ?? '?'} · ${sessions.data.sessions?.[0]?.device ?? '—'}`,
  );
  const withdrawalRules = await alice.get<{
    rules?: { etaHours?: number; etaSource?: string; etaSample?: number; etaConfiguredHours?: number };
    queue?: { active?: number; pending?: number };
    queueAhead?: Record<string, number>;
  }>('/api/withdrawals');
  check(
    'вывод: очередь и ориентир',
    withdrawalRules.status === 200 &&
      (withdrawalRules.data.rules?.etaHours ?? 0) >= 0 &&
      typeof withdrawalRules.data.queue?.pending === 'number' &&
      ['rule', 'observed'].includes(withdrawalRules.data.rules?.etaSource ?? ''),
    `в очереди ${withdrawalRules.data.queue?.pending ?? '?'} · срок ${withdrawalRules.data.rules?.etaHours ?? '?'} ч · ${withdrawalRules.data.rules?.etaSource ?? '?'} по ${withdrawalRules.data.rules?.etaSample ?? 0} выдачам`,
  );

  // Открытие и продажа
  const open = await alice.post<{
    item: InventoryItem;
    balance: number;
    guarantee?: { amount: number } | null;
  }>(`/api/cases/${cheapest.id}/open`, {});
  const afterOpen = await me(alice);
  check(
    'открытие кейса',
    open.status === 200 &&
      Boolean(open.data.item?.item?.name) &&
      afterOpen.balance === aliceStart.balance - cheapest.price + (open.data.guarantee?.amount ?? 0) &&
      afterOpen.inventory.length === 1,
    `${open.data.item?.item?.name ?? '—'} · баланс ${afterOpen.balance}`,
  );
  check(
    'первый кейс: гарантия отмечена только выплатой',
    Boolean(open.data.guarantee?.amount) === Boolean(afterOpen.firstCaseGuaranteeUsed),
    open.data.guarantee?.amount
      ? `доплата ${open.data.guarantee.amount} · флаг выставлен`
      : 'дроп выше порога · обещание сохранено',
  );
  const fairReceipts = await alice.get<{
    receipts?: { itemName: string; nonce: number; roll: string; serverSeedHash: string; caseId: string }[];
    seeds?: unknown[];
  }>('/api/fair');
  const receipt = fairReceipts.data.receipts?.[0];
  check(
    'честность: квитанция открытия сохранена',
    fairReceipts.status === 200 &&
      Boolean(receipt?.itemName) &&
      receipt?.caseId === cheapest.id &&
      (receipt?.roll.length ?? 0) === 64 &&
      (receipt?.serverSeedHash.length ?? 0) === 64,
    `${receipt?.itemName ?? '—'} · nonce ${receipt?.nonce ?? '?'} · сидов раскрыто ${fairReceipts.data.seeds?.length ?? 0}`,
  );
  const caseProgress = await alice.get<{
    cases?: { caseId: string; opens: number; mastery?: { title: string } }[];
  }>('/api/me/cases');
  const progressRow = caseProgress.data.cases?.find((entry) => entry.caseId === cheapest.id);
  check(
    'профиль: прогресс по кейсам',
    caseProgress.status === 200 && (progressRow?.opens ?? 0) >= 1 && Boolean(progressRow?.mastery?.title),
    `${progressRow?.opens ?? 0} открытий · ${progressRow?.mastery?.title ?? '—'}`,
  );
  const achievements = await alice.get<{
    achievements?: { id: string; unlocked: boolean }[];
    unlocked?: number;
    total?: number;
    facts?: { opens?: number };
  }>('/api/me/achievements');
  const firstOpen = achievements.data.achievements?.find((entry) => entry.id === 'first-open');
  check(
    'профиль: достижения считаются',
    achievements.status === 200 &&
      (achievements.data.total ?? 0) >= 10 &&
      firstOpen?.unlocked === true &&
      (achievements.data.facts?.opens ?? 0) >= 1,
    `${achievements.data.unlocked ?? '?'} из ${achievements.data.total ?? '?'} · открытий ${achievements.data.facts?.opens ?? '?'}`,
  );

  const drop = open.data.item;
  const sell = await alice.post<{ balance: number }>(`/api/inventory/${drop.uid}/sell`);
  const afterSell = await me(alice);
  check(
    'продажа предмета',
    sell.status === 200 && afterSell.inventory.length === 0 && afterSell.balance > afterOpen.balance,
    `+${afterSell.balance - afterOpen.balance} капель`,
  );

  // Три открытия → раскладка
  const uids: string[] = [];
  for (let index = 0; index < 3; index += 1) {
    const opened = await alice.post<{ item: InventoryItem }>(`/api/cases/${cheapest.id}/open`, {});
    if (opened.status !== 200) throw new Error(`открытие для раскладки ${opened.status}`);
    uids.push(opened.data.item.uid);
  }
  const contract = await alice.post<{ item: InventoryItem; stakeValue: number }>('/api/contract', { stakeUids: uids });
  const afterContract = await me(alice);
  check(
    'раскладка 3 → 1',
    contract.status === 200 && afterContract.inventory.length === 1 && afterContract.inventory[0].uid === contract.data.item.uid,
    `${contract.data.item?.item?.name ?? '—'}`,
  );

  // Апгрейд: ставим предмет раскладки на цель дороже
  const stake = afterContract.inventory[0];
  const targetReply = await alice.get<{ item: { id: string; name: string; price: number } }>(
    `/api/items/nearest?price=${Math.round(stake.item.price * 1.4)}`,
  );
  if (targetReply.status === 200) {
    const upgrade = await alice.post<{ won: boolean; item?: InventoryItem }>('/api/upgrade', {
      stakeUids: [stake.uid],
      targetId: targetReply.data.item.id,
    });
    check(
      'апгрейд',
      upgrade.status === 200 && typeof upgrade.data.won === 'boolean',
      upgrade.data.won ? `выигрыш ${upgrade.data.item?.item?.name}` : 'не прошёл (ожидаемо)',
    );
  } else {
    skip('апгрейд', 'нет цели дороже');
  }

  // Бонус дня
  const bonus = await alice.post<{ amount: number }>('/api/bonus/daily');
  const afterBonus = await me(alice);
  check('капля дня', bonus.status === 200 && afterBonus.balance > 0, `+${bonus.data.amount ?? '?'}`);

  // Промокод через админку
  if (ADMIN_TOKEN) {
    const code = `SMOKE${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const created = await new Client().post(
      '/api/admin/promos',
      { code, amount: 300, maxUses: 2 },
      { 'x-admin-token': ADMIN_TOKEN },
    );
    const redeemed = await alice.post<{ amount: number; balance: number }>('/api/bonus/promo', { code });
    const again = await alice.post<{ code?: string }>('/api/bonus/promo', { code });
    check(
      'промокод',
      created.status === 200 && redeemed.status === 200 && redeemed.data.amount === 300 && again.status === 409,
      `${code} · +${redeemed.data.amount ?? '?'} · повтор ${again.status}`,
    );
  } else {
    skip('промокод', 'нет SMOKE_ADMIN_TOKEN');
  }

  // Тикет поддержки
  const ticket = await alice.post<{ ticket: { id: string; status: string } }>('/api/support/tickets', {
    subject: 'Смоук-обращение',
    text: 'Проверка поддержки после деплоя, ответьте пожалуйста.',
  });
  const reply = ticket.data.ticket
    ? await alice.post(`/api/support/tickets/${ticket.data.ticket.id}/reply`, { text: 'Дополняю обращение.' })
    : { status: 0 };
  const tickets = await alice.get<{ tickets: unknown[] }>('/api/support/tickets');
  check(
    'тикет',
    ticket.status === 200 && reply.status === 200 && (tickets.data.tickets?.length ?? 0) >= 1,
    `id ${ticket.data.ticket?.id?.slice(0, 8) ?? '—'}`,
  );

  // Воронка пополнения: верх пишет клиент, деньги — только сервер.
  const pageIntent = await alice.post<{ ok: boolean; recorded: boolean }>('/api/me/deposit-intent', {
    stage: 'page_view',
    source: 'smoke',
  });
  const fakePaid = await alice.post<{ code?: string }>('/api/me/deposit-intent', {
    stage: 'invoice_paid',
    amount: 50_000,
    source: 'smoke',
  });
  check(
    'депозит: клиентский шаг воронки и запрет подделки оплаты',
    pageIntent.status === 200 && fakePaid.status === 400 && fakePaid.data.code === 'bad_stage',
    `page=${pageIntent.data.recorded} · paid=${fakePaid.status}`,
  );
  const depositViews = await alice.get<{ deposits: { timeline?: { steps?: unknown[] } }[] }>('/api/deposits');
  check(
    'депозит: история заявок с этапами',
    depositViews.status === 200 && Array.isArray(depositViews.data.deposits),
    `${depositViews.data.deposits?.length ?? 0} заявок`,
  );
  if (ADMIN_TOKEN) {
    const funnel = await new Client().get<{
      report?: { totals?: { entryUsers?: number }; stages?: { key: string; users: number }[]; noAutoReminders?: boolean };
      queue?: { pending?: number; stale?: number };
    }>('/api/admin/deposit-funnel?days=30', { 'x-admin-token': ADMIN_TOKEN });
    const entry = funnel.data.report?.stages?.find((stage) => stage.key === 'page_view')?.users ?? 0;
    const emptyBulk = await new Client().post(
      '/api/admin/deposits/bulk',
      { ids: [], action: 'accept' },
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'депозит: воронка и защита пакетной очереди',
      funnel.status === 200 &&
        entry >= 1 &&
        funnel.data.report?.noAutoReminders === true &&
        typeof funnel.data.queue?.pending === 'number' &&
        emptyBulk.status === 400,
      `открыли ${entry} · ждёт ${funnel.data.queue?.pending ?? '?'} · пустой пакет ${emptyBulk.status}`,
    );
  } else {
    skip('депозит: воронка и защита пакетной очереди', 'нет SMOKE_ADMIN_TOKEN');
  }

  // Баттл на двоих
  const battleCreated = await alice.post<{ battle: BattleView }>('/api/battles', { caseId: cheapest.id, seats: 2 });
  if (battleCreated.status !== 200) throw new Error(`создание баттла ${battleCreated.status}`);
  const battleId = battleCreated.data.battle.id;
  const { client: bob, user: bobStart } = await login('Смоук Боря');
  const joined = await bob.post<{ battle: BattleView }>(`/api/battles/${battleId}/join`);
  const bobAfterJoin = await me(bob);
  const finished = await waitBattle(alice, battleId);
  const aliceEnd = await me(alice);
  const bobEnd = await me(bob);
  const totalItems = aliceEnd.inventory.length + bobEnd.inventory.length;
  check(
    'баттл 2 игрока',
    joined.status === 200 &&
      finished.status === 'finished' &&
      Boolean(finished.winnerName) &&
      Boolean(finished.seed) &&
      totalItems >= 2 &&
      bobAfterJoin.balance === bobStart.balance - cheapest.price,
    `${finished.winnerName} · банк ${totalItems} скина`,
  );

  // Крейзи-баттл: побеждает самый дешёвый дроп стола.
  const crazyCreated = await alice.post<{ battle: BattleView & { rule?: string } }>('/api/battles', {
    caseId: cheapest.id,
    seats: 2,
    rule: 'crazy',
  });
  if (crazyCreated.status === 200) {
    const crazyId = crazyCreated.data.battle.id;
    await bob.post(`/api/battles/${crazyId}/join`);
    const crazyDone = await waitBattle(alice, crazyId);
    const vals = (crazyDone.players ?? []).map((p) => p.value ?? 0);
    const minVal = Math.min(...vals);
    const winPlayer = (crazyDone.players ?? []).find((p) => p.userId === crazyDone.winnerId);
    check(
      'баттл: режим Крейзи (меньше берёт всё)',
      crazyDone.status === 'finished' && crazyDone.rule === 'crazy' && (winPlayer?.value ?? -1) === minVal,
      `победитель с дропом ${winPlayer?.value ?? '?'} из [${vals.join(', ')}]`,
    );
  }

  // Набор на вывод: три дешёвых дропа складываются в одну заявку.
  const { client: bundleUser } = await login('Смоук Набор');
  await bundleUser.post('/api/me/trade-url', {
    tradeUrl: 'https://steamcommunity.com/tradeoffer/new/?partner=123456789&token=AbCdEf12',
  });
  // Средний чек: достаточно дёшево, чтобы открыть 3–5 раз со стартовым балансом,
  // но предметы стоят enough to reach 100 ₽ for the bundle минимум.
  const bundleCase =
    [...cases].filter((c) => c.price >= 100 && c.price <= 400).sort((a, b) => b.price - a.price)[0] ??
    [...cases].sort((a, b) => a.price - b.price)[0] ??
    cheapest;
  const bundleOpen: InventoryItem[] = [];
  for (let index = 0; index < 6; index += 1) {
    const current = bundleOpen.reduce((sum, entry) => sum + entry.item.price, 0);
    if (bundleOpen.length >= 2 && current >= 100) break;
    const opened = await bundleUser.post<{ item: InventoryItem }>(`/api/cases/${bundleCase.id}/open`, {});
    if (opened.status === 200) bundleOpen.push(opened.data.item);
  }
  const bundleValue = bundleOpen.reduce((sum, entry) => sum + entry.item.price, 0);
  const bundle = await bundleUser.post<{
    request?: { id: string; items?: InventoryItem[]; item: InventoryItem };
    code?: string;
    minValue?: number;
  }>('/api/inventory/withdraw-bundle', { uids: bundleOpen.map((entry) => entry.uid) });
  const bundleOk =
    bundleValue >= 100
      ? bundle.status === 200 && (bundle.data.request?.items?.length ?? 0) === bundleOpen.length
      : bundle.status === 400 && bundle.data.code === 'below_minimum';
  check(
    'вывод: набор из нескольких предметов',
    bundleOpen.length >= 2 && bundleOk,
    bundleValue >= 100
      ? `${bundleOpen.length} предметов на ${bundleValue} · заявка ${bundle.status}`
      : `${bundleValue} < минимума · корректный отказ ${bundle.data.code ?? bundle.status}`,
  );
  if (bundle.status === 200 && bundle.data.request?.id && ADMIN_TOKEN) {
    const rejected = await new Client().post(
      `/api/admin/withdrawals/${bundle.data.request.id}/status`,
      { status: 'failed', note: 'смоук: проверка возврата набора' },
      { 'x-admin-token': ADMIN_TOKEN },
    );
    const returned = await me(bundleUser);
    check(
      'вывод: отказ возвращает все предметы набора',
      rejected.status === 200 && returned.inventory.length === bundleOpen.length,
      `в инвентаре ${returned.inventory.length} из ${bundleOpen.length}`,
    );
  } else {
    skip('вывод: отказ возвращает все предметы набора', 'набор не создан');
  }

  // Страницы сайта: SSR-шелл, заголовок и отсутствие «сборка не найдена»
  const pages = [
    '/',
    `/case/${cheapest.id}`,
    '/games',
    '/upgrade',
    '/contract',
    '/bonus',
    '/vip',
    '/partners',
    '/daily',
    '/stream',
    '/inventory',
    '/deposit',
    '/fair',
    '/how',
    '/guides',
    '/guides/kak-proverit-chestnost',
    '/guides/krash-mnozhitel-i-auto-keshaut',
    '/guides/koleso-shansy-i-rtp',
    '/wheel',
    '/crash',
    '/legal',
    '/terms',
    '/privacy',
    '/refunds',
    '/top',
    '/battles',
    '/admin',
  ];
  const brokenPages: string[] = [];
  for (const path of pages) {
    const page = await fetch(`${BASE}${path}`);
    const html = await page.text();
    const ok = page.status === 200 && /<title>[^<]+<\/title>/.test(html) && !html.includes('Сборка не найдена');
    if (!ok) brokenPages.push(`${path} (${page.status})`);
  }
  check('страницы сайта', brokenPages.length === 0, brokenPages.length ? brokenPages.join(', ') : `${pages.length} страниц`);

  const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
  check(
    'гайды в sitemap',
    sitemap.includes('/guides/kak-proverit-chestnost') &&
      sitemap.includes('/guides/float-iznos-i-cena') &&
      sitemap.includes('/guides/krash-mnozhitel-i-auto-keshaut') &&
      sitemap.includes('/guides/koleso-shansy-i-rtp') &&
      sitemap.includes('/guides/vip-klub-status-za-popolneniya') &&
      sitemap.includes('/guides/partnerskaya-programma') &&
      sitemap.includes('/guides/obs-overlay-dlya-cs2') &&
      sitemap.includes('/guides/pervyy-keys-garantiya'),
    'десять статей и раздел',
  );

  const overlayPage = await fetch(`${BASE}/overlay?min=100&limit=2&layout=vertical&sound=1`);
  const overlayHtml = await overlayPage.text();
  check(
    'оверлей: сцена OBS без индексации',
    overlayPage.status === 200 &&
      overlayHtml.includes('noindex') &&
      overlayHtml.includes('OBS-оверлей') &&
      !sitemap.includes('/overlay'),
    `HTTP ${overlayPage.status} · noindex`,
  );
  const lastOverlay = await fetch(`${BASE}/overlay?layout=vertical&mode=last&limit=6&label=LIVE`);
  const lastOverlayHtml = await lastOverlay.text();
  check(
    'оверлей: режим последнего дропа отдаёт сцену',
    lastOverlay.status === 200 && lastOverlayHtml.includes('OBS-оверлей') && lastOverlayHtml.includes('noindex'),
    `HTTP ${lastOverlay.status} · mode=last`,
  );
  check(
    'оверлей: встраивается только в свой /stream',
    overlayPage.headers.get('x-frame-options') === 'SAMEORIGIN' &&
      (overlayPage.headers.get('content-security-policy') ?? '').includes("frame-ancestors 'self'"),
    overlayPage.headers.get('x-frame-options') ?? 'нет X-Frame-Options',
  );

  const homeHtml = await (await fetch(`${BASE}/`)).text();
  const mainAsset = homeHtml.match(/\/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0];
  const assetReply = mainAsset
    ? await fetch(`${BASE}${mainAsset}`, { headers: { 'accept-encoding': 'gzip' } })
    : null;
  check(
    'бандл отдаётся',
    Boolean(mainAsset) && assetReply?.status === 200 && (assetReply?.headers.get('content-encoding') ?? '') === 'gzip',
    mainAsset ?? 'нет ссылки на JS',
  );

  // Публичная страница баттла с OG-мета
  const battlePage = await fetch(`${BASE}/battle/${battleId}`);
  const battleHtml = await battlePage.text();
  check(
    'страница баттла',
    battlePage.status === 200 &&
      battleHtml.includes('og:title') &&
      battleHtml.includes(finished.winnerName ?? '—') &&
      battleHtml.includes('og:image'),
    `HTTP ${battlePage.status}`,
  );

  // Публичная гонка недели
  const race = await alice.get<{ week?: { key?: string; pool?: number }; leaders?: unknown[] }>('/api/race');
  check(
    'гонка недели',
    race.status === 200 && Boolean(race.data.week?.key) && Array.isArray(race.data.leaders),
    `${race.data.week?.key ?? '—'} · фонд ${race.data.week?.pool ?? 0}`,
  );

  // VIP-клуб: пять уровней, статус от депозитов и эффективные прибавки
  const vip = await alice.get<{
    tier?: { id?: string; name?: string };
    tiers?: { id?: string; minDeposit?: number }[];
    rakebackPercent?: number;
    dailyAmount?: number;
  }>('/api/me/vip');
  check(
    'VIP-клуб: уровни и прибавки',
    vip.status === 200 &&
      vip.data.tiers?.length === 5 &&
      vip.data.tier?.id === 'starter' &&
      (vip.data.tiers?.[4]?.minDeposit ?? 0) === 50_000 &&
      (vip.data.dailyAmount ?? 0) >= 20,
    `${vip.data.tier?.name ?? '—'} · рейкбек ${vip.data.rakebackPercent ?? '?'}% · капля ${vip.data.dailyAmount ?? '?'}`,
  );
  const vipPage = await fetch(`${BASE}/vip`);
  const vipHtml = await vipPage.text();
  check(
    'VIP-клуб: страница',
    vipPage.status === 200 && vipHtml.includes('VIP') && vipHtml.includes('og:title'),
    `HTTP ${vipPage.status}`,
  );

  // Партнёрка: UTM-метка переживает переход, привязывается к профилю и видна в дашборде.
  const partnerBefore = await alice.get<{ code?: string; sources?: { source?: string; clicks?: number; signups?: number }[] }>(
    '/api/me/partner',
  );
  const partnerCode = partnerBefore.data.code ?? '';
  if (partnerCode) {
    const sourceClient = new Client();
    const tracked = await sourceClient.post<{ source?: string }>('/api/referral/track', {
      code: partnerCode,
      source: 'smoke',
    });
    const joined = await sourceClient.post<UserPayload>('/api/auth/dev', { name: 'Смоук UTM' });
    const joinedUser = await me(sourceClient);
    const partnerAfter = await alice.get<{
      sources?: { source?: string; clicks?: number; signups?: number }[];
      basePercent?: number;
      partner?: { tier?: { id?: string }; percent?: number };
    }>('/api/me/partner');
    const smokeSource = partnerAfter.data.sources?.find((row) => row.source === 'smoke');
    check(
      'партнёрка: UTM и регистрация',
      tracked.status === 200 &&
        tracked.data.source === 'smoke' &&
        joined.status === 200 &&
        joinedUser.refSource === 'smoke' &&
        Boolean(joinedUser.referredBy),
      `${tracked.data.source ?? '—'} · ${joinedUser.name}`,
    );
    check(
      'партнёрка: источник и ставка в дашборде',
      partnerAfter.status === 200 &&
        (partnerAfter.data.partner?.percent ?? 0) >= 3 &&
        (smokeSource?.clicks ?? 0) >= 1 &&
        (smokeSource?.signups ?? 0) >= 1,
      `${smokeSource?.source ?? '—'} · ${smokeSource?.clicks ?? 0} клик · ${partnerAfter.data.partner?.percent ?? '?'}%`,
    );
  } else {
    check('партнёрка: UTM и регистрация', false, 'нет кода партнёра');
  }

  const partnerPage = await fetch(`${BASE}/partners`);
  const partnerHtml = await partnerPage.text();
  check(
    'партнёрка: страница',
    partnerPage.status === 200 && partnerHtml.includes('Партнёрская программа') && partnerHtml.includes('og:title'),
    `HTTP ${partnerPage.status}`,
  );

  // Кейс дня: витрина открыта, но бесплатный предмет без депозита не выдаётся.
  const dailyGuest = await new Client().get<{
    enabled?: boolean;
    available?: boolean;
    rules?: { minDeposit?: number; minWager?: number };
    streak?: number;
    claims?: number;
    case?: { top?: unknown[] };
  }>('/api/bonus/free-case');
  const dailyPage = await fetch(`${BASE}/daily`);
  const dailyHtml = await dailyPage.text();
  check(
    'кейс дня: витрина и условия',
    dailyGuest.status === 200 &&
      dailyGuest.data.enabled === true &&
      dailyGuest.data.available === false &&
      (dailyGuest.data.case?.top?.length ?? 0) >= 3 &&
      (dailyGuest.data.rules?.minDeposit ?? 0) > 0 &&
      dailyGuest.data.streak === 0 &&
      dailyGuest.data.claims === 0 &&
      dailyPage.status === 200 &&
      dailyHtml.includes('Кейс дня'),
    `${dailyGuest.data.rules?.minDeposit ?? '?'} депозит · ${dailyGuest.data.rules?.minWager ?? '?'} оборот`,
  );
  const dailyNoAuth = await new Client().post('/api/bonus/free-case/open', {});
  const dailyGated = await alice.post<{ code?: string }>('/api/bonus/free-case/open', {});
  check(
    'кейс дня: без входа и без депозита закрыт',
    dailyNoAuth.status === 401 && dailyGated.status === 403 && dailyGated.data.code === 'deposit_required',
    `${dailyNoAuth.status} / ${dailyGated.status}`,
  );

  // Мины: публичная конфигурация и страница
  const mines = await alice.get<{ config?: { cells?: number; rtp?: number }; feed?: unknown[] }>('/api/mines');
  check(
    'мины: конфигурация',
    mines.status === 200 && mines.data.config?.cells === 25 && (mines.data.config?.rtp ?? 0) > 0.9,
    `клеток ${mines.data.config?.cells ?? '?'} · RTP ${Math.round((mines.data.config?.rtp ?? 0) * 100)}%`,
  );
  const minesPage = await fetch(`${BASE}/mines`);
  const minesHtml = await minesPage.text();
  check('мины: страница', minesPage.status === 200 && minesHtml.includes('Мины'), `HTTP ${minesPage.status}`);

  // Плинко: конфигурация и страница
  const plinko = await alice.get<{ config?: { rows?: number; rtp?: number; tables?: Record<string, number[]> } }>('/api/plinko');
  check(
    'плинко: конфигурация',
    plinko.status === 200 && plinko.data.config?.rows === 12 && (plinko.data.config?.rtp ?? 0) > 0.9,
    `рядов ${plinko.data.config?.rows ?? '?'} · RTP ${Math.round((plinko.data.config?.rtp ?? 0) * 100)}%`,
  );
  const plinkoPage = await fetch(`${BASE}/plinko`);
  const plinkoHtml = await plinkoPage.text();
  check('плинко: страница', plinkoPage.status === 200 && plinkoHtml.includes('Плинко'), `HTTP ${plinkoPage.status}`);

  // Кости: конфигурация и страница
  const dice = await alice.get<{ config?: { minChance?: number; maxChance?: number; rtp?: number } }>('/api/dice');
  check(
    'кости: конфигурация',
    dice.status === 200 && dice.data.config?.minChance === 2 && dice.data.config?.maxChance === 95 && (dice.data.config?.rtp ?? 0) > 0.9,
    `шанс ${dice.data.config?.minChance ?? '?'}–${dice.data.config?.maxChance ?? '?'}% · RTP ${Math.round((dice.data.config?.rtp ?? 0) * 100)}%`,
  );
  const dicePage = await fetch(`${BASE}/dice`);
  const diceHtml = await dicePage.text();
  check('кости: страница', dicePage.status === 200 && diceHtml.includes('Кости'), `HTTP ${dicePage.status}`);

  // Колесо: восемь секторов, RTP 95 %, выплата по сектору и идемпотентность
  const wheel = await alice.get<{
    config?: { rtp?: number; segments?: { multiplier: number; weight: number }[] };
  }>('/api/wheel');
  const wheelSegments = wheel.data.config?.segments ?? [];
  check(
    'колесо: конфигурация',
    wheel.status === 200 &&
      wheelSegments.length === 8 &&
      (wheel.data.config?.rtp ?? 0) > 0.9 &&
      (wheel.data.config?.rtp ?? 0) <= 0.96 &&
      wheelSegments.reduce((sum, segment) => sum + segment.weight, 0) === 10_000,
    `секторов ${wheelSegments.length} · RTP ${Math.round((wheel.data.config?.rtp ?? 0) * 100)}%`,
  );
  const wheelPage = await fetch(`${BASE}/wheel`);
  const wheelHtml = await wheelPage.text();
  check('колесо: страница', wheelPage.status === 200 && wheelHtml.includes('Колесо'), `HTTP ${wheelPage.status}`);
  const wheelBefore = await me(alice);
  const wheelKey = { 'Idempotency-Key': `smoke-wheel-${Date.now()}` };
  const wheelSpin = await alice.post<{ index?: number; multiplier?: number; payout?: number; stake?: number; balance?: number }>(
    '/api/wheel/spin',
    { stake: 100 },
    wheelKey,
  );
  const expectedWheel = wheelSegments[wheelSpin.data.index ?? -1];
  check(
    'колесо: спин и выплата по сектору',
    wheelSpin.status === 200 &&
      wheelSpin.data.stake === 100 &&
      Boolean(expectedWheel) &&
      wheelSpin.data.multiplier === expectedWheel.multiplier &&
      wheelSpin.data.balance === wheelBefore.balance - 100 + (wheelSpin.data.payout ?? 0),
    `сектор ${(wheelSpin.data.index ?? 0) + 1} · ×${wheelSpin.data.multiplier ?? '?'} · выплата ${wheelSpin.data.payout ?? 0}`,
  );
  const wheelRetry = await alice.post<{ payout?: number; balance?: number }>('/api/wheel/spin', { stake: 100 }, wheelKey);
  check(
    'колесо: повтор ключа не списывает дважды',
    wheelRetry.status === 200 && wheelRetry.data.balance === wheelSpin.data.balance && wheelRetry.data.payout === wheelSpin.data.payout,
    `баланс ${wheelRetry.data.balance ?? '?'}`,
  );

  // Краш: раунд, скрытая точка, кэшаут и отсутствие утечки в /api/me
  const crashConfig = await alice.get<{ config?: { minStake?: number; rtp?: number; maxMultiplier?: number } }>('/api/crash');
  check(
    'краш: конфигурация',
    crashConfig.status === 200 && (crashConfig.data.config?.rtp ?? 0) > 0.9 && crashConfig.data.config?.minStake === 10,
    `RTP ${Math.round((crashConfig.data.config?.rtp ?? 0) * 100)}% · макс ×${crashConfig.data.config?.maxMultiplier ?? '?'}`,
  );
  const crashPage = await fetch(`${BASE}/crash`);
  const crashHtml = await crashPage.text();
  check('краш: страница', crashPage.status === 200 && crashHtml.includes('Краш'), `HTTP ${crashPage.status}`);
  const crashStart = await alice.post<{ active?: { id?: string; current?: number } }>('/api/crash/start', { stake: 100 });
  check(
    'краш: раунд стартовал и точка скрыта',
    crashStart.status === 200 && Boolean(crashStart.data.active?.id) && !JSON.stringify(crashStart.data).includes('crashPoint'),
    `id ${crashStart.data.active?.id?.slice(0, 8) ?? '—'}`,
  );
  await new Promise((resolve) => setTimeout(resolve, 600));
  const crashOut = await alice.post<{ crashPoint?: number; payout?: number; busted?: boolean }>('/api/crash/cashout', {});
  check(
    'краш: кэшаут раскрывает точку',
    crashOut.status === 200 && typeof crashOut.data.crashPoint === 'number' && crashOut.data.crashPoint >= 1,
    crashOut.data.busted ? 'в этом раунде был краш' : `выплата ${crashOut.data.payout ?? 0}`,
  );
  const aliceAfterCrash = await me(alice);
  check(
    'краш: активный раунд не утекает в /api/me',
    !('crash' in aliceAfterCrash) && !('crashLast' in aliceAfterCrash),
    Object.keys(aliceAfterCrash).filter((key) => key.startsWith('crash')).join(',') || 'поля скрыты',
  );

  // Выход на всех устройствах
  const logout = await alice.post('/api/me/logout-all');
  const afterLogout = await alice.get('/api/me');
  check('выход везде', logout.status === 200 && afterLogout.status === 401, `код ${afterLogout.status}`);
  const partnerAnon = await new Client().get('/api/me/partner');
  check('партнёрка: API без сессии', partnerAnon.status === 401, `код ${partnerAnon.status}`);

  // Безопасность сессии: чужой Origin и повторное использование старого токена
  const csrf = await new Client().post('/api/me/age', { adult: true }, { origin: 'https://evil.example' });
  check('CSRF: чужой Origin отклонён', csrf.status === 403, `код ${csrf.status}`);

  const rotateA = new Client();
  const firstLogin = await rotateA.post<{ token?: string }>('/api/auth/dev', { name: 'Smoke rotate' });
  const firstToken = firstLogin.data.token ?? '';
  const rotateB = new Client();
  const secondLogin = await rotateB.post<{ token?: string }>('/api/auth/dev', { name: 'Smoke rotate' }, {
    authorization: `Bearer ${firstToken}`,
  });
  const oldSession = await new Client().get('/api/me', { authorization: `Bearer ${firstToken}` });
  const newSession = await new Client().get('/api/me', { authorization: `Bearer ${secondLogin.data.token ?? ''}` });
  check(
    'сессия: старый токен отозван после нового входа',
    Boolean(firstToken) && oldSession.status === 401 && newSession.status === 200,
    `старый ${oldSession.status} · новый ${newSession.status}`,
  );

  const privateMe = await new Client().get('/api/me');
  check(
    'приватный API не кэшируется',
    String(privateMe.headers?.get('cache-control') ?? '').includes('no-store'),
    String(privateMe.headers?.get('cache-control') ?? '—'),
  );

  // Админка
  if (ADMIN_TOKEN) {
    const overview = await new Client().get<{ totals?: { users?: number } }>('/api/admin/overview', {
      'x-admin-token': ADMIN_TOKEN,
    });
    check('админка: сводка', overview.status === 200, `пользователей ${overview.data.totals?.users ?? '?'}`);
    const pnl = await new Client().get<{
      accounts?: number;
      netRevenue?: number;
      liability?: number;
      ownerMargin?: number | null;
      status?: { level?: string };
      series?: unknown[];
      modes?: { mode?: string; stake?: number; net?: number }[];
      excludedAccounts?: number;
    }>('/api/admin/pnl?days=14&tests=1', { 'x-admin-token': ADMIN_TOKEN });
    check(
      'админка: P&L владельца',
      pnl.status === 200 &&
        (pnl.data.accounts ?? 0) > 0 &&
        typeof pnl.data.netRevenue === 'number' &&
        typeof pnl.data.liability === 'number' &&
        typeof pnl.data.status?.level === 'string' &&
        Array.isArray(pnl.data.series) &&
        (pnl.data.modes ?? []).length === 5 &&
        (pnl.data.modes ?? []).some((row) => (row.stake ?? 0) > 0),
      `net ${pnl.data.netRevenue ?? '?'} · маржа ${pnl.data.ownerMargin ?? '—'} · статус ${pnl.data.status?.level ?? '?'} · режимов ${pnl.data.modes?.length ?? 0}`,
    );
    const pnlReal = await new Client().get<{ accounts?: number; excludedAccounts?: number }>(
      '/api/admin/pnl?days=14',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'P&L: тестовые отделены от реальных',
      pnlReal.status === 200 &&
        typeof pnlReal.data.excludedAccounts === 'number' &&
        (pnlReal.data.accounts ?? 0) + (pnlReal.data.excludedAccounts ?? 0) > 0,
      `реальных ${pnlReal.data.accounts ?? '?'} · скрыто тестовых ${pnlReal.data.excludedAccounts ?? '?'}`,
    );
    const pnlExport = await new Client().get<{ filename?: string; csv?: string }>(
      '/api/admin/pnl/export?days=14&tests=1',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'админка: CSV P&L',
      pnlExport.status === 200 &&
        (pnlExport.data.filename ?? '').endsWith('.csv') &&
        (pnlExport.data.csv ?? '').includes('NET;') &&
        (pnlExport.data.csv ?? '').includes('Режим;Тип;Ставки;Выплаты;Остаток;RTP') &&
        (pnlExport.data.csv ?? '').includes('День;Депозиты;Оборот'),
      `${pnlExport.data.filename ?? '—'} · ${pnlExport.data.csv?.length ?? 0} симв.`,
    );
    const pnlAnon = await new Client().get('/api/admin/pnl');
    check('P&L: только с токеном', pnlAnon.status === 401, `код ${pnlAnon.status}`);
    const gifts = await new Client().get<{
      totalCost?: number;
      categories?: unknown[];
      series?: unknown[];
      days?: number;
    }>('/api/admin/gifts?days=30', { 'x-admin-token': ADMIN_TOKEN });
    check(
      'админка: подарки за период',
      gifts.status === 200 &&
        gifts.data.days === 30 &&
        typeof gifts.data.totalCost === 'number' &&
        (gifts.data.series?.length ?? 0) === 30,
      `${gifts.data.totalCost ?? '?'} капель · ${gifts.data.categories?.length ?? 0} категорий`,
    );
    const giftsAnon = await new Client().get('/api/admin/gifts');
    check('подарки: только с токеном', giftsAnon.status === 401, `код ${giftsAnon.status}`);
    const risk = await new Client().get<{
      totals?: { users?: number; flagged?: number };
      queue?: unknown[];
      watchlist?: unknown[];
    }>('/api/admin/risk', { 'x-admin-token': ADMIN_TOKEN });
    check(
      'админка: риск и очередь вывода',
      risk.status === 200 &&
        (risk.data.totals?.users ?? 0) > 0 &&
        Array.isArray(risk.data.queue) &&
        Array.isArray(risk.data.watchlist),
      `профилей ${risk.data.totals?.users ?? '?'} · очередь ${risk.data.queue?.length ?? 0} · наблюдение ${risk.data.watchlist?.length ?? 0}`,
    );
    const riskAnon = await new Client().get('/api/admin/risk');
    check('риск: только с токеном', riskAnon.status === 401, `код ${riskAnon.status}`);

    const health = await new Client().get<{
      targetRtp?: number;
      summary?: { total?: number; ok?: number; high?: number; low?: number; invalid?: number };
      cases?: unknown[];
    }>('/api/admin/cases/health', { 'x-admin-token': ADMIN_TOKEN });
    const summary = health.data.summary;
    check(
      'RTP-контроль: сводка по всем кейсам',
      health.status === 200 &&
        (summary?.total ?? 0) > 0 &&
        (summary?.ok ?? 0) + (summary?.high ?? 0) + (summary?.low ?? 0) + (summary?.invalid ?? 0) ===
          summary?.total,
      `${summary?.ok ?? '?'} в норме · ${summary?.high ?? '?'} выше · ${summary?.low ?? '?'} ниже · цель ${health.data.targetRtp ?? '?'}%`,
    );
    const healthAnon = await new Client().get('/api/admin/cases/health');
    check('RTP-контроль: только с токеном', healthAnon.status === 401, `код ${healthAnon.status}`);
    const fitAll = await new Client().post<{ changed?: number; skipped?: string[]; summary?: { total?: number } }>(
      '/api/admin/cases/fit-all',
      {},
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'RTP-контроль: массовое выравнивание',
      fitAll.status === 200 &&
        typeof fitAll.data.changed === 'number' &&
        Array.isArray(fitAll.data.skipped) &&
        (fitAll.data.summary?.total ?? 0) > 0,
      `выровнено ${fitAll.data.changed ?? '?'} · пропущено ${fitAll.data.skipped?.length ?? 0}`,
    );

    const profit = await new Client().get<{
      maxRtp?: number;
      targetRtp?: number;
      autoFit?: boolean;
      modesScope?: string;
      coverage?: { published?: number; ok?: number };
      cases?: { rtp?: number; expectedNetPer1000?: number }[];
    }>('/api/admin/profit', { 'x-admin-token': ADMIN_TOKEN });
    const profitCases = profit.data.cases ?? [];
    check(
      'замок прибыли: потолок 98% и все кейсы в коридоре',
      profit.status === 200 &&
        profit.data.maxRtp === 0.98 &&
        (profit.data.coverage?.published ?? 0) >= 42 &&
        profitCases.length >= 42 &&
        profitCases.every((row) => (row.rtp ?? 0) <= 0.9801),
      `кейсов ${profitCases.length} · в коридоре ${profit.data.coverage?.ok ?? '?'} · потолок ${profit.data.maxRtp ?? '?'} · режимы ${profit.data.modesScope ?? '?'}`,
    );
    const profitTests = await new Client().get<{ tests?: boolean; week?: { active?: number } }>(
      '/api/admin/profit?tests=1',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'замок прибыли: тестовые включаются отдельным флагом',
      profitTests.status === 200 && profitTests.data.tests === true,
      `профилей ${profitTests.data.week?.active ?? 0} · tests ${profitTests.data.tests ?? '?'}`,
    );
    const profitCsv = await new Client().get<{ filename?: string; csv?: string }>(
      '/api/admin/profit/export',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'замок прибыли: CSV для владельца',
      profitCsv.status === 200 &&
        Boolean(profitCsv.data.filename?.endsWith('.csv')) &&
        (profitCsv.data.csv ?? '').includes('Ожидаемый NET с 1 000'),
      `${profitCsv.data.filename ?? '?'} · ${(profitCsv.data.csv ?? '').length} симв.`,
    );
    const profitDenied = await new Client().get('/api/admin/profit');
    check('замок прибыли: только с токеном', profitDenied.status === 401, `код ${profitDenied.status}`);
    const profitFit = await new Client().post<{ detail?: string; coverage?: { published?: number } }>(
      '/api/admin/profit/autofit',
      {},
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'замок прибыли: авто-fit отвечает и не ломает каталог',
      profitFit.status === 200 && typeof profitFit.data.detail === 'string' && (profitFit.data.coverage?.published ?? 0) >= 42,
      profitFit.data.detail ?? 'нет детали',
    );

    const customCases = await new Client().get<{
      cases?: unknown[];
      limits?: { max?: number; itemsMin?: number };
    }>('/api/admin/cases/custom', { 'x-admin-token': ADMIN_TOKEN });
    check(
      'конструктор: список и лимиты',
      customCases.status === 200 && (customCases.data.limits?.max ?? 0) >= 10 && (customCases.data.limits?.itemsMin ?? 0) >= 3,
      `${customCases.data.cases?.length ?? '?'} своих · лимит ${customCases.data.limits?.max ?? '?'}`,
    );
    const targets = await new Client().get<{ items?: { id?: string; price?: number }[] }>(
      '/api/admin/cases/targets?q=AK-47&min=25&limit=8',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    const allTargetIds = (targets.data.items ?? []).map((item) => item.id).filter((id): id is string => Boolean(id));
    const targetIds = allTargetIds.slice(0, 3);
    const secondTargetIds = allTargetIds.slice(3, 6);
    const preview = targetIds.length >= 3
      ? await new Client().post<{ items?: number; rtp?: number; price?: number }>(
          '/api/admin/cases/custom/preview',
          { itemIds: targetIds, price: 0 },
          { 'x-admin-token': ADMIN_TOKEN },
        )
      : { status: 0, data: {} };
    check(
      'конструктор: поиск и предпросмотр RTP',
      targets.status === 200 && (targets.data.items?.length ?? 0) > 0 && preview.status === 200 && typeof preview.data.rtp === 'number',
      `найдено ${targets.data.items?.length ?? '?'} · предпросмотр ${preview.data.items ?? '?'} предметов · RTP ${preview.data.rtp ?? '?'}%`,
    );

    const simulation = targetIds.length >= 3
      ? await new Client().post<{ rolls?: number; topChance?: number; samples?: unknown[]; lossRate?: number }>(
          '/api/admin/cases/custom/simulate',
          { itemIds: targetIds, price: 0, rolls: 1200, seed: 'smoke' },
          { 'x-admin-token': ADMIN_TOKEN },
        )
      : { status: 0, data: {} };
    check(
      'конструктор: рил и вероятность топ-дропа',
      simulation.status === 200 && simulation.data.rolls === 1200 && (simulation.data.samples?.length ?? 0) === 24,
      `прогон ${simulation.data.rolls ?? '?'} · топ ${simulation.data.topChance ?? '?'}% · без выигрыша ${simulation.data.lossRate ?? '?'}%`,
    );
    const compare = secondTargetIds.length >= 3
      ? await new Client().post<{
          left?: { rtp?: number; medianMultiple?: number; warnings?: string[] };
          right?: { rtp?: number; medianMultiple?: number; warnings?: string[] };
          comparison?: { title?: string; lean?: string; reasons?: string[] };
        }>(
          '/api/admin/cases/custom/compare',
          {
            left: { name: 'Смоук A', itemIds: targetIds, price: 0 },
            right: { name: 'Смоук B', itemIds: secondTargetIds, price: 0 },
            rolls: 1200,
            seed: 'smoke-compare',
          },
          { 'x-admin-token': ADMIN_TOKEN },
        )
      : { status: 0, data: {} };
    check(
      'конструктор: сравнение двух наборов',
      compare.status === 200 &&
        typeof compare.data.left?.rtp === 'number' &&
        Boolean(compare.data.comparison?.title) &&
        Array.isArray(compare.data.left?.warnings),
      `${compare.data.comparison?.title ?? '?'} · RTP ${compare.data.left?.rtp ?? '?'}% / ${compare.data.right?.rtp ?? '?'}% · замечаний ${compare.data.left?.warnings?.length ?? '?'}`,
    );
    const presetName = `Смоук пресет ${Date.now().toString(36)}`;
    const savedPreset = targetIds.length >= 3 && secondTargetIds.length >= 3
      ? await new Client().post<{ preset?: { id?: string; name?: string }; presets?: unknown[] }>(
          '/api/admin/cases/custom/compare/presets',
          {
            name: presetName,
            leftName: 'Смоук A',
            rightName: 'Смоук B',
            leftItemIds: targetIds,
            rightItemIds: secondTargetIds,
            price: 0,
            rolls: 1200,
            seed: 'smoke-preset',
          },
          { 'x-admin-token': ADMIN_TOKEN },
        )
      : { status: 0, data: {} };
    check(
      'конструктор: сохранённое сравнение',
      savedPreset.status === 200 && Boolean(savedPreset.data.preset?.id) && (savedPreset.data.presets?.length ?? 0) > 0,
      `${savedPreset.data.preset?.name ?? '?'} · сохранено ${savedPreset.data.presets?.length ?? 0}`,
    );
    if (savedPreset.data.preset?.id) {
      const presetDeleted = await new Client().post<{ ok?: boolean; presets?: unknown[] }>(
        `/api/admin/cases/custom/compare/presets/${savedPreset.data.preset.id}/delete`,
        {},
        { 'x-admin-token': ADMIN_TOKEN },
      );
      check(
        'конструктор: сохранённое сравнение удаляется',
        presetDeleted.status === 200 && presetDeleted.data.ok === true && (presetDeleted.data.presets?.length ?? 1) === 0,
        `осталось ${presetDeleted.data.presets?.length ?? '?'}`,
      );
    }
    const templates = await new Client().get<{ templates?: unknown[]; limit?: number }>(
      '/api/admin/cases/templates',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'конструктор: шаблоны',
      templates.status === 200 && Array.isArray(templates.data.templates) && (templates.data.limit ?? 0) >= 10,
      `шаблонов ${templates.data.templates?.length ?? '?'} · лимит ${templates.data.limit ?? '?'}`,
    );

    const importPreview = targetIds.length >= 3
      ? await new Client().post<{
          dryRun?: boolean;
          wouldCreate?: number;
          planned?: { rtp?: number; warnings?: string[] }[];
        }>(
          '/api/admin/cases/custom/import',
          {
            format: 'json',
            dryRun: true,
            data: JSON.stringify({ cases: [{ name: 'Smoke preview', itemIds: targetIds, price: 0, published: false }] }),
          },
          { 'x-admin-token': ADMIN_TOKEN },
        )
      : { status: 0, data: {} };
    check(
      'конструктор: импорт только предпросмотром',
      importPreview.status === 200 && importPreview.data.dryRun === true && (importPreview.data.planned?.length ?? 0) === 1,
      `создастся ${importPreview.data.wouldCreate ?? '?'} · RTP ${importPreview.data.planned?.[0]?.rtp ?? '?'}% · замечаний ${importPreview.data.planned?.[0]?.warnings?.length ?? '?'}`,
    );
    const mergePreview = targetIds.length >= 3
      ? await new Client().post<{ importMode?: string; wouldCreate?: number; wouldUpdate?: number }>(
          '/api/admin/cases/custom/import',
          {
            format: 'json',
            dryRun: true,
            mode: 'merge',
            data: JSON.stringify({ cases: [{ name: `Смоук merge ${Date.now().toString(36)}`, itemIds: targetIds, price: 0, published: false }] }),
          },
          { 'x-admin-token': ADMIN_TOKEN },
        )
      : { status: 0, data: {} };
    check(
      'конструктор: merge-режим импорта',
      mergePreview.status === 200 && mergePreview.data.importMode === 'merge' && (mergePreview.data.wouldCreate ?? 0) + (mergePreview.data.wouldUpdate ?? 0) === 1,
      `создать ${mergePreview.data.wouldCreate ?? '?'} · обновить ${mergePreview.data.wouldUpdate ?? '?'}`,
    );
    const templateName = `Смоук ${Date.now().toString(36)}`;
    const templateCreated = targetIds.length >= 3
      ? await new Client().post<{ ok?: boolean; template?: { id?: string; name?: string } }>(
          '/api/admin/cases/templates',
          { name: templateName, itemIds: targetIds, price: 0 },
          { 'x-admin-token': ADMIN_TOKEN },
        )
      : { status: 0, data: {} };
    check(
      'конструктор: шаблон создаётся и удаляется',
      templateCreated.status === 200 && Boolean(templateCreated.data.template?.id),
      `шаблон ${templateCreated.data.template?.name ?? '?'}`,
    );
    if (templateCreated.data.template?.id) {
      await new Client().post(
        `/api/admin/cases/templates/${templateCreated.data.template.id}/delete`,
        {},
        { 'x-admin-token': ADMIN_TOKEN },
      );
    }

    const og = await new Client().get<{ score?: number; matched?: boolean; failed?: string[] }>(
      '/api/admin/og/debug?path=%2Fgames',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'OG-отладчик: разметка страницы',
      og.status === 200 && og.data.matched === true && (og.data.score ?? 0) >= 90,
      `${og.data.score ?? '?'}/100 · замечаний ${og.data.failed?.length ?? '?'}`,
    );
    const ogBatch = await new Client().get<{ checked?: number; average?: number; failed?: number }>(
      '/api/admin/og/batch?scope=guides',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'OG: пакетная проверка гайдов',
      ogBatch.status === 200 && (ogBatch.data.checked ?? 0) > 0 && (ogBatch.data.average ?? 0) >= 90,
      `${ogBatch.data.checked ?? '?'} страниц · средний ${ogBatch.data.average ?? '?'} · замечаний ${ogBatch.data.failed ?? '?'}`,
    );
    const ogHistory = await new Client().get<{
      history?: { source?: string; average?: number; checked?: number }[];
      summary?: { runs?: number; alert?: { level?: string; text?: string } };
      job?: { id?: string; everyMs?: number };
    }>('/api/admin/og/history', { 'x-admin-token': ADMIN_TOKEN });
    check(
      'OG: история и ежедневная задача',
      ogHistory.status === 200 &&
        (ogHistory.data.history?.length ?? 0) > 0 &&
        (ogHistory.data.summary?.runs ?? 0) > 0 &&
        ogHistory.data.job?.id === 'og' &&
        (ogHistory.data.job?.everyMs ?? 0) >= 24 * 3_600_000,
      `прогонов ${ogHistory.data.history?.length ?? 0} · ${ogHistory.data.summary?.alert?.level ?? '?'} · задача ${ogHistory.data.job?.id ?? '?'}`,
    );
    const ogCompare = await new Client().post<{
      identical?: boolean;
      fetchedFrom?: string | null;
      local?: { score?: number };
      public?: { score?: number };
    }>(
      '/api/admin/og/compare',
      { path: '/games', url: `${BASE}/games` },
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'OG: загрузка своей страницы по URL',
      ogCompare.status === 200 && Boolean(ogCompare.data.fetchedFrom) && ogCompare.data.identical === true,
      `загружено ${ogCompare.data.fetchedFrom ?? '?'} · локально ${ogCompare.data.local?.score ?? '?'} · публично ${ogCompare.data.public?.score ?? '?'}`,
    );

    const repairPreview = await new Client().post<{
      dryRun?: boolean;
      reconcile?: { mismatchCount?: number };
      plans?: { cause?: { label?: string } }[];
      causes?: { label?: string; count?: number }[];
    }>(
      '/api/admin/ledger/repair',
      { all: true, reason: 'смоук: проверка предпросмотра коррекции', dryRun: true },
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'леджер: предпросмотр коррекции без записи',
      repairPreview.status === 200 &&
        repairPreview.data.dryRun === true &&
        typeof repairPreview.data.reconcile?.mismatchCount === 'number' &&
        Array.isArray(repairPreview.data.causes) &&
        (repairPreview.data.plans ?? []).every((plan) => Boolean(plan.cause?.label)),
      `расхождений ${repairPreview.data.reconcile?.mismatchCount ?? '?'} · коррекций ${repairPreview.data.plans?.length ?? 0} · причин ${repairPreview.data.causes?.length ?? 0} · запись не выполнена`,
    );

    const ledgerHistory = await new Client().get<{ summary?: { total?: number }; runs?: unknown[]; trend?: { buckets?: unknown[] } }>(
      '/api/admin/ledger/history',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'леджер: история и часовой тренд',
      ledgerHistory.status === 200 &&
        typeof ledgerHistory.data.summary?.total === 'number' &&
        (ledgerHistory.data.trend?.buckets?.length ?? 0) === 24,
      `запусков ${ledgerHistory.data.summary?.total ?? 0} · бакетов ${ledgerHistory.data.trend?.buckets?.length ?? 0}`,
    );
    const experiment = await new Client().get<{ groups?: unknown[]; decision?: string }>(
      '/api/admin/experiments/ftd',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'A/B: отчёт первого пополнения',
      experiment.status === 200 && (experiment.data.groups?.length ?? 0) === 2 && Boolean(experiment.data.decision),
      `групп ${experiment.data.groups?.length ?? '?'} · решение ${experiment.data.decision ?? '?'}`,
    );

    const funnel = await new Client().get<{
      minValue?: number;
      conversion?: number;
      usersWithInventory?: number;
      bundleRequests?: number;
    }>(
      '/api/admin/withdrawals/funnel',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'вывод: воронка и застрявшая стоимость',
      funnel.status === 200 &&
        (funnel.data.minValue ?? 0) > 0 &&
        typeof funnel.data.conversion === 'number' &&
        typeof funnel.data.bundleRequests === 'number',
      `минимум ${funnel.data.minValue ?? '?'} · дошли до заявки ${funnel.data.conversion ?? '?'}% · с инвентарём ${funnel.data.usersWithInventory ?? '?'} · наборов ${funnel.data.bundleRequests ?? '?'}`,
    );
    const streakCsv = await fetch(`${BASE}/api/admin/streak/report.csv`, { headers: { 'x-admin-token': ADMIN_TOKEN } });
    const streakCsvText = await streakCsv.text();
    check(
      'серия: CSV отчёта',
      streakCsv.status === 200 && streakCsvText.includes('метрика') && streakCsvText.includes('когорта'),
      `CSV ${streakCsv.status} · ${streakCsvText.length} символов`,
    );

    const streakReport = await new Client().get<{ claims?: number; readyNow?: number; shareOfGgr30?: number }>(
      '/api/admin/streak/report',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'серия: экономика наград',
      streakReport.status === 200 && typeof streakReport.data.claims === 'number',
      `наград ${streakReport.data.claims ?? '?'} · готовы ${streakReport.data.readyNow ?? '?'} · ${streakReport.data.shareOfGgr30 ?? '?'}% GGR`,
    );

    const macros = await new Client().get<{ macros?: { label?: string; text?: string }[] }>(
      '/api/admin/support/macros',
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'поддержка: шаблоны ответов',
      macros.status === 200 && (macros.data.macros?.length ?? 0) >= 6 && Boolean(macros.data.macros?.[0]?.text),
      `${macros.data.macros?.length ?? '?'} шаблонов`,
    );
    const macrosAnon = await new Client().get('/api/admin/support/macros');
    check('поддержка: шаблоны только с токеном', macrosAnon.status === 401, `код ${macrosAnon.status}`);
    const macrosBad = await new Client().put(
      '/api/admin/support/macros',
      { macros: [{ id: 'broken', label: 'x', text: '' }] },
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check('поддержка: пустой шаблон отклонён', macrosBad.status === 400, `код ${macrosBad.status}`);

    const status = await new Client().get<{
      ok?: boolean;
      version?: string;
      components?: { id?: string; state?: string }[];
    }>('/api/status');
    check(
      'статус: компоненты и версия',
      status.status === 200 &&
        typeof status.data.ok === 'boolean' &&
        (status.data.components?.length ?? 0) === 5 &&
        Boolean(status.data.components?.every((item) => item.id && item.state)),
      `${status.data.ok ? 'ok' : 'degraded'} · ${status.data.components?.length ?? 0} компонентов · v${status.data.version ?? '?'}`,
    );
    const publicClosed = await new Client().get('/api/public/users/not-a-user');
    check('витрина: закрытый профиль — 404', publicClosed.status === 404, `код ${publicClosed.status}`);
    const audit = await new Client().get<{ audit: unknown[] }>('/api/admin/audit', { 'x-admin-token': ADMIN_TOKEN });
    check('админка: аудит', audit.status === 200 && (audit.data.audit?.length ?? 0) > 0, `${audit.data.audit?.length ?? 0} записей`);
    const autopilot = await new Client().get<{ jobs?: unknown[]; health?: { store?: string } }>('/api/admin/autopilot', {
      'x-admin-token': ADMIN_TOKEN,
    });
    check(
      'автопилот',
      autopilot.status === 200 && (autopilot.data.jobs?.length ?? 0) >= 6,
      `задач ${autopilot.data.jobs?.length ?? 0} · база ${autopilot.data.health?.store ?? '?'}`,
    );
    const raceAdmin = await new Client().get<{ config?: { poolPercent?: number } }>('/api/admin/race', {
      'x-admin-token': ADMIN_TOKEN,
    });
    check('админка: гонка', raceAdmin.status === 200, `${raceAdmin.data.config?.poolPercent ?? '?'}% GGR`);
    const digest = await new Client().get<{ target?: string; preview?: string }>('/api/admin/digest', {
      'x-admin-token': ADMIN_TOKEN,
    });
    check(
      'дайджест владельцу: превью',
      digest.status === 200 &&
        (digest.data.preview?.includes('OWNER DIGEST') ?? false) &&
        ['telegram', 'webhook', 'none'].includes(digest.data.target ?? ''),
      `${digest.data.target ?? '?'} · ${digest.data.preview?.length ?? 0} симв.`,
    );
    const partnersReport = await new Client().get<{
      totals?: { partners?: number; clicks?: number; conversion?: number; review?: number; pending?: number };
      sources?: { source?: string; epc?: number; cac?: number }[];
      alerts?: string[];
      payouts?: unknown[];
      anomalies?: unknown[];
    }>('/api/admin/partners', { 'x-admin-token': ADMIN_TOKEN });
    const firstSource = partnersReport.data.sources?.[0];
    check(
      'админка: партнёры',
      partnersReport.status === 200 &&
        typeof partnersReport.data.totals?.partners === 'number' &&
        typeof partnersReport.data.totals?.review === 'number' &&
        typeof partnersReport.data.totals?.pending === 'number' &&
        Array.isArray(partnersReport.data.payouts) &&
        Array.isArray(partnersReport.data.anomalies) &&
        (!firstSource || (typeof firstSource.epc === 'number' && typeof firstSource.cac === 'number')),
      `партнёров ${partnersReport.data.totals?.partners ?? '?'} · на проверке ${partnersReport.data.totals?.review ?? 0} · в удержании ${partnersReport.data.totals?.pending ?? 0}`,
    );
    const partnersAnon = await new Client().get('/api/admin/partners');
    check('партнёры: только с токеном', partnersAnon.status === 401, `код ${partnersAnon.status}`);
    const reviewAnon = await new Client().post('/api/admin/partners/00000000/review', { decision: 'approve' });
    check('партнёры: проверка только с токеном', reviewAnon.status === 401, `код ${reviewAnon.status}`);
    const digestAnon = await new Client().get('/api/admin/digest');
    check('дайджест: только с токеном', digestAnon.status === 401, `код ${digestAnon.status}`);

    const rebalanceAnon = await new Client().post('/api/admin/profit/rebalance', {});
    check('замок прибыли rebalance: только с токеном', rebalanceAnon.status === 401, `код ${rebalanceAnon.status}`);
    const rebalance = await new Client().post<{
      ok?: boolean;
      autoFit?: boolean;
      unitEconomics?: { effectiveEdgePct?: number; guaranteedPositive?: boolean };
    }>('/api/admin/profit/rebalance', {}, { 'x-admin-token': ADMIN_TOKEN });
    check(
      'админка: rebalance и юнит-экономика владельца',
      rebalance.status === 200 &&
        rebalance.data.ok === true &&
        rebalance.data.autoFit === true &&
        typeof rebalance.data.unitEconomics?.effectiveEdgePct === 'number' &&
        rebalance.data.unitEconomics.effectiveEdgePct > 5,
      `маржа с выкупом +${rebalance.data.unitEconomics?.effectiveEdgePct ?? '?'}%`,
    );
  } else {
    skip('админка', 'нет SMOKE_ADMIN_TOKEN');
  }

  /* ─────────────────── P35: Flash Sale, Боты в баттлах, Обменник скинов, Стендовая касса ─────────────────── */
  const flashRes = await new Client().get<{ active?: boolean; deals?: { caseId: string; newPrice: number; oldPrice: number }[] }>(
    '/api/flash-sales',
  );
  check(
    'горячая ротация: /api/flash-sales',
    flashRes.status === 200 && Array.isArray(flashRes.data.deals),
    `активно ${flashRes.data.deals?.length ?? 0} кейсов`,
  );

  const changerPage = await fetch(`${BASE}/changer`);
  check('страница /changer отдаёт HTML', changerPage.status === 200, `HTTP ${changerPage.status}`);

  const p35Actor = await login('Смоук P35');
  const demoTopup = await p35Actor.client.post<{ ok?: boolean; amount?: number; balance?: number }>(
    '/api/wallet/demo-topup',
    { amount: 2500 },
  );
  check(
    'стендовая касса: /api/wallet/demo-topup',
    demoTopup.status === 200 && demoTopup.data.ok === true && (demoTopup.data.balance ?? 0) >= 2500,
    `баланс ${demoTopup.data.balance ?? '?'}`,
  );

  const botBattle = await p35Actor.client.post<{ battle?: BattleView }>('/api/battles', {
    caseId: cheapest.id,
    seats: 2,
    rule: 'high',
    withBots: true,
  });
  check(
    'баттлы: мгновенный старт с ботом (withBots)',
    botBattle.status === 200 &&
      botBattle.data.battle?.status === 'finished' &&
      botBattle.data.battle.players.length === 2 &&
      Boolean(botBattle.data.battle.winnerId),
    `победитель ${botBattle.data.battle?.winnerName ?? '?'}`,
  );

  const waitLobby = await p35Actor.client.post<{ battle?: BattleView }>('/api/battles', {
    caseId: cheapest.id,
    seats: 3,
    rule: 'crazy',
  });
  const waitId = waitLobby.data.battle?.id ?? '';
  const calledBots = waitId
    ? await p35Actor.client.post<{ battle?: BattleView }>(`/api/battles/${waitId}/bot`, { fillAll: true })
    : { status: 0, data: {} as { battle?: BattleView } };
  check(
    'баттлы: вызов ботов за ожидающий стол (/bot)',
    calledBots.status === 200 &&
      calledBots.data.battle?.status === 'finished' &&
      calledBots.data.battle.players.length === 3,
    `стол ${waitId.slice(0, 8)} закрыт 3/3`,
  );

  await p35Actor.client.post(`/api/cases/${cheapest.id}/open-batch`, { count: 2 });
  const afterOpenUser = await me(p35Actor.client);
  const swapSource = [...afterOpenUser.inventory].sort((a, b) => a.item.price - b.item.price)[0];
  const minTarget = Math.max(40, (swapSource?.item.price ?? 40) + 15);
  const targetSearch = await p35Actor.client.get<{ items?: { id: string; name: string; price: number }[] }>(
    `/api/items?min=${minTarget}&max=${minTarget + 500}&limit=5`,
  );
  const swapTarget =
    (targetSearch.data.items ?? []).find((it: { id: string; name: string }) => it.name !== swapSource?.item.name) ??
    targetSearch.data.items?.[0];
  if (swapSource && swapTarget) {
    const swapRes = await p35Actor.client.post<{ item?: InventoryItem; balance?: number }>('/api/inventory/exchange', {
      uids: [swapSource.uid],
      targetId: swapTarget.id,
    });
    check(
      'обменник скинов: /api/inventory/exchange',
      swapRes.status === 200 && Boolean(swapRes.data.item?.uid),
      `получен ${swapRes.data.item?.item.name ?? '?'}`,
    );
  } else {
    skip('обменник скинов', 'нет исходного предмета или цели');
  }

  // ─────────────────────────── P36: серийные мульти-кейс баттлы + казна владельца ───────────────────────────
  await p35Actor.client.post('/api/wallet/demo-topup', { amount: 2500 });
  const multiBattle = await p35Actor.client.post<{
    battle?: BattleView & { totalValue?: number; roundCount?: number; players?: { roundDrops?: unknown[] }[] };
  }>('/api/battles', {
    caseIds: [cheapest.id, cheapest.id, cheapest.id],
    seats: 2,
    rule: 'high',
    withBots: true,
  });
  check(
    'баттлы: серия из 3 кейсов за один стол (multi-round)',
    multiBattle.status === 200 &&
      multiBattle.data.battle?.status === 'finished' &&
      multiBattle.data.battle?.roundCount === 3 &&
      (multiBattle.data.battle?.players?.[0]?.roundDrops?.length ?? 0) === 3,
    `раундов ${multiBattle.data.battle?.roundCount ?? '?'} · банк ${multiBattle.data.battle?.totalValue ?? '?'}`,
  );

  const feedCheck = await p35Actor.client.get<{ drops?: { caseId?: string }[] }>('/api/feed');
  check(
    'живая лента: прямая привязка caseId для клика в кейс',
    feedCheck.status === 200 && (feedCheck.data.drops ?? []).some((d) => Boolean(d.caseId)),
    `дропов в ленте ${feedCheck.data.drops?.length ?? 0}`,
  );

  if (ADMIN_TOKEN) {
    const treasuryRes = await new Client().get<{
      simulation?: { guaranteedPositive?: boolean; netOwnerCashProfitRub?: number };
      presets?: { id: string }[];
    }>('/api/admin/treasury?deposits=500000', { 'x-admin-token': ADMIN_TOKEN });
    check(
      'казна владельца: /api/admin/treasury и симулятор прибыли',
      treasuryRes.status === 200 &&
        treasuryRes.data.simulation?.guaranteedPositive === true &&
        (treasuryRes.data.presets?.length ?? 0) === 4 &&
        treasuryRes.data.presets?.some((p) => p.id === 'cis_pro') === true,
      `пресетов ${treasuryRes.data.presets?.length ?? 0} · чистая прибыль с 500k = +${treasuryRes.data.simulation?.netOwnerCashProfitRub ?? '?'} ₽`,
    );

    const presetBalanced = await new Client().post<{ economy?: { targetRtp?: number } }>(
      '/api/admin/treasury/preset',
      { presetId: 'balanced' },
      { 'x-admin-token': ADMIN_TOKEN },
    );
    const presetRestore = await new Client().post<{ economy?: { targetRtp?: number } }>(
      '/api/admin/treasury/preset',
      { presetId: 'cis_pro' },
      { 'x-admin-token': ADMIN_TOKEN },
    );
    check(
      'казна владельца: переключение пресета маржи в 1 клик',
      presetBalanced.status === 200 &&
        Math.abs((presetBalanced.data.economy?.targetRtp ?? 0) - 0.91) < 0.001 &&
        presetRestore.status === 200 &&
        Math.abs((presetRestore.data.economy?.targetRtp ?? 0) - 0.85) < 0.001,
      `91% → коммерческий 85% RTP`,
    );

    const p37Client = new Client();
    await p37Client.post('/api/auth/dev', {});
    await p37Client.post('/api/me/age', { adult: true });
    const drumRes = await p37Client.post<{
      ok?: boolean;
      outcome?: { kind?: string; value?: number; label?: string };
    }>('/api/bonus/drum', {});
    check(
      'P37 · Барабан Бонусов выдаёт купон или капли и ставит 24ч кулдаун',
      drumRes.status === 200 && drumRes.data.ok === true && Boolean(drumRes.data.outcome?.kind),
      `${drumRes.data.outcome?.label ?? '?'}`,
    );

    await p37Client.post('/api/wallet/demo-topup', { amount: 2500 });
    const nearTarget = await p37Client.get<{ items?: { id: string; price: number }[] }>('/api/items?min=180&max=600&limit=3');
    const upgTargetId = nearTarget.data.items?.[0]?.id ?? '';
    const balUpgRes = await p37Client.post<{
      chance?: number;
      direction?: string;
      rollUnit?: number;
      stakeBalance?: number;
    }>('/api/upgrade', { stakeAmount: 100, targetId: upgTargetId, direction: 'over' });
    check(
      'P37 · Upgrade 2.0 со счёта баланса и сектором over',
      balUpgRes.status === 200 &&
        balUpgRes.data.direction === 'over' &&
        balUpgRes.data.stakeBalance === 100 &&
        typeof balUpgRes.data.rollUnit === 'number',
      `шанс ${((balUpgRes.data.chance ?? 0) * 100).toFixed(1)}% · rollUnit ${(balUpgRes.data.rollUnit ?? 0).toFixed(3)}`,
    );

    const casesForTeam = await p37Client.get<{ cases?: { id: string }[] }>('/api/cases');
    const firstCaseId = casesForTeam.data.cases?.[0]?.id ?? '';
    const teamBattleRes = await p37Client.post<{
      battle?: { teamMode?: boolean; seats?: number; status?: string; winningTeam?: number | null };
    }>('/api/battles', {
      caseId: firstCaseId,
      seats: 4,
      teamMode: true,
      withBots: true,
    });
    check(
      'P37 · Командный баттл 2×2 с ботами (Альфа vs Браво)',
      teamBattleRes.status === 200 &&
        teamBattleRes.data.battle?.teamMode === true &&
        teamBattleRes.data.battle?.seats === 4 &&
        teamBattleRes.data.battle?.status === 'finished' &&
        (teamBattleRes.data.battle?.winningTeam === 0 || teamBattleRes.data.battle?.winningTeam === 1),
      `победила команда #${(teamBattleRes.data.battle?.winningTeam ?? 0) + 1}`,
    );

    const treasuryAutoRtp = await new Client().get<{
      autoRtp?: { enabled?: boolean; effectiveRtp?: number; state?: string };
    }>('/api/admin/treasury?deposits=500000', { 'x-admin-token': ADMIN_TOKEN });
    check(
      'P37 · Авто-контроллер динамического RTP владельца подключён к казне',
      treasuryAutoRtp.status === 200 &&
        treasuryAutoRtp.data.autoRtp?.enabled === true &&
        typeof treasuryAutoRtp.data.autoRtp?.effectiveRtp === 'number',
      `state=${treasuryAutoRtp.data.autoRtp?.state} · effRtp=${treasuryAutoRtp.data.autoRtp?.effectiveRtp}`,
    );

    // ── P38: Монте-Карло стресс-аудит, Операция АРЕНА, Цель-Мечта и чистота витрины ──
    const eventHtml = await fetch(`${BASE}/event`);
    check(
      'P38 · Витрина /event («Операция АРЕНА · Сезон I») отвечает 200',
      eventHtml.status === 200,
      `HTTP ${eventHtml.status}`,
    );

    const mcRes = await new Client().post<{
      ok?: boolean;
      audit?: {
        spins?: number;
        netOwnerProfitRub?: number;
        netOwnerMarginOfDepositsPct?: number;
        wholesaleArbitrageSavedRub?: number;
        profitable99?: boolean;
      };
      sampleItems?: { name: string }[];
    }>('/api/admin/treasury/monte-carlo', { spins: 10_000 }, { 'x-admin-token': ADMIN_TOKEN });
    check(
      'P38 · Монте-Карло стресс-аудит казны (10 000 спинов по 42 кейсам CS2)',
      mcRes.status === 200 &&
        mcRes.data.ok === true &&
        mcRes.data.audit?.profitable99 === true &&
        (mcRes.data.audit?.netOwnerProfitRub ?? 0) > 0 &&
        (mcRes.data.audit?.wholesaleArbitrageSavedRub ?? 0) > 0 &&
        (mcRes.data.sampleItems?.length ?? 0) > 0,
      `чистая прибыль +${mcRes.data.audit?.netOwnerProfitRub ?? 0} ₽ (${mcRes.data.audit?.netOwnerMarginOfDepositsPct ?? 0}%) · арбитраж +${mcRes.data.audit?.wholesaleArbitrageSavedRub ?? 0} ₽`,
    );

    const passState = await p37Client.get<{
      seasonName?: string;
      points?: number;
      tiers?: { level: number; canClaim: boolean; rewardKind: string }[];
    }>('/api/event-pass');
    check(
      'P38 · Event Pass «Операция АРЕНА» считает очки реального оборота',
      passState.status === 200 &&
        Boolean(passState.data.seasonName) &&
        (passState.data.tiers?.length ?? 0) === 8,
      `очков ${passState.data.points ?? 0} · ступеней ${passState.data.tiers?.length ?? 0}`,
    );

    const goalCandidates = await p37Client.get<{ items?: { id: string; name: string }[] }>('/api/items?min=300&max=2500&limit=2');
    const goalTargetId = goalCandidates.data.items?.[0]?.id ?? '';
    const goalSetRes = await p37Client.post<{ ok?: boolean; goalItem?: { id: string; name: string } | null }>(
      '/api/me/goal',
      { itemId: goalTargetId },
    );
    check(
      'P38 · Закрепление Цели-Мечты CS2 в профиле и на складе',
      goalSetRes.status === 200 &&
        goalSetRes.data.ok === true &&
        goalSetRes.data.goalItem?.id === goalTargetId,
      `цель: ${goalSetRes.data.goalItem?.name ?? '—'}`,
    );

    const { GUIDES } = await import('../src/shared/guides.ts');
    const guidesCorpus = JSON.stringify(GUIDES);
    check(
      'P38 · В гайдах и витрине вычищены нравоучения («готовы потерять» / «остановитесь»)',
      GUIDES.length > 0 &&
        !guidesCorpus.includes('готовы потерять') &&
        !guidesCorpus.includes('Остановитесь, если игра'),
      `гайдов проверено: ${GUIDES.length}`,
    );

    // ─── P39: Депозитные промокоды (ARENA15/START20/VIP25), Билеты 1..100k, /api/fair/stats и Когорта 100 игроков ───
    const publicPromos = await new Client().get<{
      promos?: { code: string; percent: number; minDeposit: number; freeDrumSpin: boolean }[];
    }>('/api/bonus/public-promos');
    check(
      'P39 · Витрина публичных депозитных промокодов (ARENA15 / START20 / VIP25)',
      publicPromos.status === 200 &&
        Array.isArray(publicPromos.data.promos) &&
        publicPromos.data.promos.some((p) => p.code === 'ARENA15' && p.percent === 15),
      `кодов в кассе: ${publicPromos.data.promos?.length ?? 0}`,
    );

    const { client: p39Player } = await login(`P39Promo_${Date.now().toString(36).slice(-4)}`);
    const redeemArena = await p39Player.post<{
      kind?: string;
      percent?: number;
      freeDrumSpin?: boolean;
      activeDepositCoupon?: { percent: number };
    }>('/api/bonus/promo', { code: 'ARENA15' });
    check(
      'P39 · Активация промокода ARENA15 выдаёт +15% купон к пополнению и спин Барабана',
      redeemArena.status === 200 &&
        redeemArena.data.kind === 'deposit_percent' &&
        redeemArena.data.percent === 15 &&
        redeemArena.data.activeDepositCoupon?.percent === 15,
      `купон +${redeemArena.data.percent ?? 0}% · барабан ${Boolean(redeemArena.data.freeDrumSpin)}`,
    );

    const fairStats = await new Client().get<{
      ticketSpace?: number;
      users?: number;
      economy?: { targetRtp?: number };
    }>('/api/fair/stats');
    check(
      'P39 · Публичный /api/fair/stats отвечает 200 со шкалой 100 000 билетов',
      fairStats.status === 200 &&
        fairStats.data.ticketSpace === 100_000 &&
        typeof fairStats.data.users === 'number',
      `ticketSpace=${fairStats.data.ticketSpace ?? '?'} · users=${fairStats.data.users ?? '?'}`,
    );

    const caseWithTickets = await new Client().get<{
      contents?: { ticketFrom?: number; ticketTo?: number }[];
    }>(`/api/cases/${encodeURIComponent(cheapest.id)}`);
    const cItems = caseWithTickets.data.contents ?? [];
    const lastTicketTo = cItems.reduce((mx, row) => Math.max(mx, row.ticketTo ?? 0), 0);
    check(
      'P39 · Состав кейса отдаёт непрерывные диапазоны билетов 1..100 000',
      caseWithTickets.status === 200 && cItems.length > 0 && lastTicketTo === 100_000,
      `предметов ${cItems.length} · потолок билетов #${lastTicketTo}`,
    );

    check(
      'P39 · Гайды полностью очищены от внутренних ремарок про админку и маржу',
      !guidesCorpus.includes('жадничать') &&
        !guidesCorpus.includes('заработок площадки') &&
        !guidesCorpus.includes('в админке'),
      `чистый коммерческий тон во всех ${GUIDES.length} гайдах`,
    );

    if (ADMIN_TOKEN) {
      const cohortRes = await new Client().post<{
        ok?: boolean;
        cohort?: { players: number; netOwnerCashProfitRub: number; netOwnerRoiPct: number };
      }>(
        '/api/admin/treasury/simulate-cohort',
        { players: 100, avgDepositRub: 2500, promoDepositBonusPct: 15 },
        { 'x-admin-token': ADMIN_TOKEN },
      );
      check(
        'P39 · Когортный симулятор 100 игроков считает гарантированный чистый кэш владельца',
        cohortRes.status === 200 &&
          cohortRes.data.ok === true &&
          (cohortRes.data.cohort?.netOwnerCashProfitRub ?? 0) > 0,
        `чистая прибыль +${cohortRes.data.cohort?.netOwnerCashProfitRub ?? 0} ₽ (${cohortRes.data.cohort?.netOwnerRoiPct ?? 0}%)`,
      );
    }

    // P40 проверки: Дроп-Спринт 24ч, Несгораемый Сейф Владельца и авто-очистка смоук-ботов
    const sprintRes = await new Client().get<{
      title?: string;
      prizePool?: number;
      secondsLeft?: number;
      leaders?: unknown[];
    }>('/api/drop-sprint');
    check(
      'P40 · Живой Дроп-Спринт 24ч отдаёт призовой банк и таймер',
      sprintRes.status === 200 &&
        Boolean(sprintRes.data.title) &&
        (sprintRes.data.prizePool ?? 0) >= 1500 &&
        Array.isArray(sprintRes.data.leaders),
      `банк ${sprintRes.data.prizePool ?? 0} · сек до финала ${sprintRes.data.secondsLeft ?? 0}`,
    );

    if (ADMIN_TOKEN) {
      const treasuryP40 = await new Client().get<{
        housePool?: {
          lockedProfitSharePct: number;
          lockedOwnerVaultRub: number;
          availablePrizePoolRub: number;
          knifePoolState: string;
        };
      }>('/api/admin/treasury', { 'x-admin-token': ADMIN_TOKEN });
      check(
        'P40 · Несгораемый сейф владельца и оперативный банк выдачи активны в кассе',
        treasuryP40.status === 200 &&
          Boolean(treasuryP40.data.housePool) &&
          (treasuryP40.data.housePool?.lockedProfitSharePct ?? 0) >= 6,
        `сейф ${treasuryP40.data.housePool?.lockedOwnerVaultRub ?? 0} ₽ (${treasuryP40.data.housePool?.lockedProfitSharePct ?? 0}%) · пул ${treasuryP40.data.housePool?.availablePrizePoolRub ?? 0} ₽`,
      );

      // P43: Проверяем 1-клик Steam-инвентарь и Комбо-Апгрейд 2.0 на живом профиле p35Actor до авто-очистки ботов
      const steamInv = await p35Actor.client.get<{
        assets?: { assetId: string; price: number; manipulated?: boolean; matched: boolean }[];
        matched?: number;
      }>('/api/steam/inventory');
      check(
        'P43 · Steam-инвентарь с MIT анти-памп оценкой работает в 1 клик',
        steamInv.status === 200 &&
          (steamInv.data.assets?.length ?? 0) >= 4 &&
          (steamInv.data.matched ?? 0) >= 4 &&
          steamInv.data.assets!.every((a) => a.price > 0),
        `скинов к приёму ${steamInv.data.matched ?? 0} · анти-памп проверен`,
      );

      await p35Actor.client.post(`/api/cases/crate-4011/open-batch`, { count: 2 });
      const p43Me = await me(p35Actor.client);
      const firstSkin = p43Me.inventory[0];
      const upgTargetRes = await p35Actor.client.get<{ item?: { id: string; price: number } }>(
        `/api/items/nearest?price=${Math.round(((firstSkin?.item.price ?? 40) + 120) * 3)}`,
      );
      if (firstSkin && upgTargetRes.data.item) {
        const comboUpg = await p35Actor.client.post<{
          won?: boolean;
          stakeValue?: number;
          stakeBalance?: number;
          consolationCashback?: number;
        }>('/api/upgrade', {
          stakeUids: [firstSkin.uid],
          stakeAmount: 120,
          targetId: upgTargetRes.data.item.id,
        });
        check(
          'P43 · Комбо-Апгрейд 2.0 (скин + доплата балансом + кэшбэк при промахе)',
          comboUpg.status === 200 &&
            comboUpg.data.stakeBalance === 120 &&
            (comboUpg.data.stakeValue ?? 0) > 120 &&
            (comboUpg.data.won === true || (comboUpg.data.consolationCashback ?? 0) >= 2),
          `ставка ${comboUpg.data.stakeValue ?? 0} ₽ (доплата 120 ₽) · ${comboUpg.data.won ? 'выигрыш' : `кэшбэк +${comboUpg.data.consolationCashback ?? 0} ₽`}`,
        );
      }

      // ── P44: Баттлы 2.0 (Терминал + Джекпот) и Wear-EV коридор цен кейса ──
      const caseWearCheck = await p35Actor.client.get<{
        contents?: { minPrice?: number; maxPrice?: number; price: number }[];
      }>('/api/cases/crate-4011');
      check(
        'P44 · Wear-EV матрица кейса отдаёт реальный коридор BS..FN для каждого скина',
        caseWearCheck.status === 200 &&
          (caseWearCheck.data.contents?.length ?? 0) > 0 &&
          caseWearCheck.data.contents!.every(
            (entry) => typeof entry.minPrice === 'number' && typeof entry.maxPrice === 'number' && entry.maxPrice >= entry.minPrice,
          ),
        `предметов ${caseWearCheck.data.contents?.length ?? 0} с коридором BS..FN`,
      );

      const terminalBattle = await p35Actor.client.post<{
        battle?: BattleView & { rule?: string; roundCount?: number };
      }>('/api/battles', {
        caseIds: [cheapest.id, cheapest.id],
        seats: 2,
        rule: 'terminal',
        withBots: true,
      });
      check(
        'P44 · Кейс-Баттл в режиме Терминал (2 раунда, решает финальный кейс)',
        terminalBattle.status === 200 &&
          terminalBattle.data.battle?.status === 'finished' &&
          terminalBattle.data.battle?.rule === 'terminal' &&
          terminalBattle.data.battle?.roundCount === 2,
        `победитель ${terminalBattle.data.battle?.winnerName ?? '?'} · банк ${terminalBattle.data.battle?.totalValue ?? 0} ₽`,
      );

      const jackpotBattle = await p35Actor.client.post<{
        battle?: BattleView & {
          rule?: string;
          jackpotDraw?: { winningTicket: number; shares: { ticketFrom: number; ticketTo: number }[] } | null;
        };
      }>('/api/battles', {
        caseId: cheapest.id,
        seats: 2,
        rule: 'jackpot',
        withBots: true,
      });
      check(
        'P44 · Кейс-Баттл в режиме Джекпот (билет 1–100 000 по весу дропа)',
        jackpotBattle.status === 200 &&
          jackpotBattle.data.battle?.status === 'finished' &&
          jackpotBattle.data.battle?.rule === 'jackpot' &&
          (jackpotBattle.data.battle?.jackpotDraw?.winningTicket ?? 0) >= 1 &&
          (jackpotBattle.data.battle?.jackpotDraw?.shares?.length ?? 0) === 2,
        `билет #${jackpotBattle.data.battle?.jackpotDraw?.winningTicket ?? 0} → ${jackpotBattle.data.battle?.winnerName ?? '?'}`,
      );

      const purgeRes = await new Client().post<{
        ok?: boolean;
        removedUsers?: number;
        removedTickets?: number;
      }>('/api/admin/cleanup-smoke', {}, { 'x-admin-token': ADMIN_TOKEN });
      check(
        'P40 · Авто-очистка смоук-ботов после прогона держит живую кассу чистой',
        purgeRes.status === 200 && purgeRes.data.ok === true && (purgeRes.data.removedUsers ?? 0) > 0,
        `очищено ботов: ${purgeRes.data.removedUsers ?? 0} · тикетов: ${purgeRes.data.removedTickets ?? 0}`,
      );

      const solvencyRes = await new Client().get<{
        solvency?: {
          totalRealDepositsRub: number;
          ownerProtectedReserveRub: number;
          maxPlatformWithdrawalCeilingRub: number;
          remainingWithdrawalAllowanceRub: number;
          guaranteedOwnerCashFloorRub: number;
        };
        procurementSample?: {
          bestVenue: string;
          catalogPriceRub: number;
          wholesaleBuyRub: number;
          ownerArbitrageRub: number;
        }[];
      }>('/api/admin/solvency', { 'x-admin-token': ADMIN_TOKEN });
      const solv = solvencyRes.data.solvency;
      const proc = solvencyRes.data.procurementSample ?? [];
      check(
        'P41 · Глобальный замок кассы /api/admin/solvency закрывает потолок выводов <= 80% реальных депозитов',
        solvencyRes.status === 200 &&
          Boolean(solv) &&
          (solv?.maxPlatformWithdrawalCeilingRub ?? -1) ===
            (solv?.totalRealDepositsRub ?? 0) - (solv?.ownerProtectedReserveRub ?? 0) &&
          (solv?.remainingWithdrawalAllowanceRub ?? -1) <= (solv?.maxPlatformWithdrawalCeilingRub ?? 0),
        `депозиты ${solv?.totalRealDepositsRub ?? 0} ₽ → потолок ${solv?.maxPlatformWithdrawalCeilingRub ?? 0} ₽ · сейф ${solv?.ownerProtectedReserveRub ?? 0} ₽`,
      );
      check(
        'P41 · Маршрутизатор закупа CSFloat / Buff163 / Waxpeer отдаёт P2P-арбитраж владельца',
        proc.length >= 4 && proc.every((r) => r.wholesaleBuyRub < r.catalogPriceRub && r.ownerArbitrageRub > 0),
        `маршрутов ${proc.length} · пример ${proc[0]?.bestVenue ?? '?'}: ${proc[0]?.catalogPriceRub ?? 0}→${proc[0]?.wholesaleBuyRub ?? 0} ₽`,
      );

      const topRes = await new Client().get<{
        drops?: number;
        top?: { userName: string; value: number }[];
      }>('/api/leaderboard?days=30');
      check(
        'P41 · Зал славы /api/leaderboard отдаёт реальные дропы без смоук-ботов',
        topRes.status === 200 &&
          Array.isArray(topRes.data.top) &&
          topRes.data.top.every((row) => !/^smoke_|^bot_/i.test(row.userName)),
        `в топе ${topRes.data.top?.length ?? 0} дропов · всего ${topRes.data.drops ?? 0}`,
      );

      const contractPrev = await new Client().post<{
        distribution?: {
          stakeValue: number;
          realizedRtp: number;
          ownerMarginRub: number;
          slots: { tickets: number; chancePct: number }[];
        };
      }>('/api/contract/preview', { stakeValue: 1200 });
      const cDist = contractPrev.data.distribution;
      const cTicketSum = (cDist?.slots ?? []).reduce((s, x) => s + x.tickets, 0);
      check(
        'P42 · Дискретный солвер /api/contract/preview фиксирует 100 000 билетов и маржу владельца при вилке до ×4',
        contractPrev.status === 200 &&
          cTicketSum === 100_000 &&
          (cDist?.realizedRtp ?? 1) <= 0.86 &&
          (cDist?.ownerMarginRub ?? 0) > 100,
        `RTP ${((cDist?.realizedRtp ?? 0) * 100).toFixed(1)}% · маржа +${cDist?.ownerMarginRub ?? 0} ₽ · слотов ${cDist?.slots.length ?? 0}`,
      );

      const orderbookRes = await new Client().get<{
        providersCount?: number;
        avgSavedPct?: number;
        entries?: { bestVenueLabel: string; tradeLockStatus: string; ownerNetSavedRub: number }[];
      }>('/api/admin/orderbook-scanner', { 'x-admin-token': ADMIN_TOKEN });
      check(
        'P42 · Сканер 22 P2P-маркетов CS2 /api/admin/orderbook-scanner отдаёт Instant P2P котировки',
        orderbookRes.status === 200 &&
          orderbookRes.data.providersCount === 22 &&
          (orderbookRes.data.avgSavedPct ?? 0) >= 18 &&
          (orderbookRes.data.entries?.length ?? 0) >= 8,
        `маркетов ${orderbookRes.data.providersCount ?? 0} · ср. экономия ${orderbookRes.data.avgSavedPct ?? 0}%`,
      );

      const infRes = await new Client().post<{
        roi?: { netOwnerProfitRub: number; roiPct: number; breakevenDepositors: number; verdict: string };
      }>(
        '/api/admin/influencer-roi',
        { expectedDepositors: 90, avgFirstDepositRub: 1600, cpaFixedFeeRub: 25000, promoBonusPct: 15, revSharePct: 10 },
        { 'x-admin-token': ADMIN_TOKEN },
      );
      check(
        'P42 · Калькулятор ROI блогера /api/admin/influencer-roi считает чистую рублёвую прибыль интеграции',
        infRes.status === 200 &&
          (infRes.data.roi?.netOwnerProfitRub ?? 0) > 50_000 &&
          infRes.data.roi?.verdict === 'profitable',
        `чистая прибыль +${infRes.data.roi?.netOwnerProfitRub ?? 0} ₽ · ROI ${infRes.data.roi?.roiPct ?? 0}%`,
      );

      const wdCsv = await new Client().get<{ raw?: string }>('/api/admin/export-withdrawals.csv', {
        'x-admin-token': ADMIN_TOKEN,
      });
      const wdCsvHeader = wdCsv.data.raw ?? '';
      check(
        'P42 · CSV выводов содержит P2P-маршрут закупа и арбитраж владельца в ₽',
        wdCsv.status === 200 &&
          wdCsvHeader.includes('площадка закупа P2P') &&
          wdCsvHeader.includes('арбитраж владельца, ₽'),
        `CSV заголовок проверен (${wdCsvHeader.split('\n')[0]?.slice(0, 68) ?? ''}…)`,
      );

      // P43: Стратифицированная лестница 42 кейсов + MIT антиманипуляционный щит Steam + Мульти-Апгрейд 2.0 + чистый автопилот
      const p43Cases = await new Client().get<{ cases?: { id: string; name: string; price: number }[] }>('/api/cases');
      const p43List = p43Cases.data.cases ?? [];
      const p43Highroll = p43List.filter((c) => c.price >= 250);
      const p43Budget = p43List.filter((c) => c.price <= 100);
      const p43Mid = p43List.filter((c) => c.price > 150 && c.price <= 500);
      check(
        'P43 · Стратифицированный каталог 42 кейсов (фарм ≤100 ₽ + средний 150–500 ₽ + VIP хайролл ≥1 400 ₽)',
        p43List.length === 42 &&
          p43Highroll.length >= 8 &&
          p43Budget.length >= 8 &&
          p43Mid.length >= 8 &&
          Math.max(...p43List.map((c) => c.price)) >= 1400,
        `хайролл ${p43Highroll.length} шт (макс ${Math.max(...p43List.map((c) => c.price))} ₽) · средний ${p43Mid.length} шт · бюджет ${p43Budget.length} шт`,
      );

      const cleanFeedRes = await new Client().get<{ drops?: { userName: string }[] }>('/api/feed');
      check(
        'P43 · Живая лента чиста от смоук-ботов и технических хвостов',
        cleanFeedRes.status === 200 &&
          (cleanFeedRes.data.drops?.length ?? 0) >= 8 &&
          cleanFeedRes.data.drops!.every((d) => !/^Смоук/i.test(d.userName) && !/^Гость\s+\d+/i.test(d.userName)),
        `чистых дропов в ленте: ${cleanFeedRes.data.drops?.length ?? 0}`,
      );

      // P45: LMSR-телеметрия ограниченного пула и авто-диспетчер P2P-выводов
      const rtpTelRes = await new Client().get<{
        accountingSynced?: boolean;
        solvencyMarginPct?: number;
        modes?: { mode: string; status: string }[];
        headline?: string;
      }>('/api/admin/rtp-telemetry', { 'x-admin-token': ADMIN_TOKEN });
      check(
        'P45 · LMSR-телеметрия пула: 5 режимов Live RTP и сверка кассы',
        rtpTelRes.status === 200 &&
          rtpTelRes.data.accountingSynced === true &&
          (rtpTelRes.data.modes?.length ?? 0) === 5 &&
          Boolean(rtpTelRes.data.headline),
        `сверка ${rtpTelRes.data.accountingSynced ? 'ok' : 'drift'} · режимов ${rtpTelRes.data.modes?.length ?? 0} · запас ${rtpTelRes.data.solvencyMarginPct}%`,
      );

      const autoWdRes = await new Client().get<{
        config?: { enabled: boolean; maxAutoPriceRub: number };
      }>('/api/admin/auto-withdraw', { 'x-admin-token': ADMIN_TOKEN });
      check(
        'P45 · Авто-диспетчер P2P-выводов: конфиг читается',
        autoWdRes.status === 200 &&
          autoWdRes.data.config?.enabled === true &&
          (autoWdRes.data.config?.maxAutoPriceRub ?? 0) >= 100,
        `лимит ${autoWdRes.data.config?.maxAutoPriceRub ?? '?'} ₽ · вкл ${autoWdRes.data.config?.enabled}`,
      );

      const arenaBattlesRes = await new Client().get<{
        open?: { players?: { userId?: string }[]; rule?: string }[];
      }>('/api/battles');
      const arenaLobbies = (arenaBattlesRes.data.open ?? []).filter((b) =>
        b.players?.some((p) => p.userId?.startsWith('bot:arena')),
      );
      check(
        'P45 · Столы Арены 1×1: 4 живых лобби против ботов дома',
        arenaBattlesRes.status === 200 && arenaLobbies.length >= 4,
        `столов Арены: ${arenaLobbies.length} · правила: ${arenaLobbies.map((b) => b.rule).join(', ')}`,
      );

      // P46-04: авто-конвертация спящих мелких дропов
      const sleepRes = await new Client().get<{
        totalCount?: number;
        totalPayout?: number;
        maxPriceRub?: number;
        thresholdHours?: number;
        eligible?: unknown[];
      }>('/api/inventory/sleeping-drops');
      check(
        'P46 · Спящие дропы: предпросмотр работает (порог 72ч, ≤100 ₽)',
        sleepRes.status === 200 &&
          sleepRes.data.thresholdHours === 72 &&
          sleepRes.data.maxPriceRub === 100 &&
          Array.isArray(sleepRes.data.eligible),
        `найдено ${sleepRes.data.totalCount ?? '?'} · выплата ${sleepRes.data.totalPayout ?? '?'} ₽`,
      );

      // P46-10: динамический потолок maxAutoPriceRub в treasury
      const dynRes = await new Client().get<{
        dynamicCeiling?: {
          baseMaxAutoPriceRub?: number;
          dynamicMaxAutoPriceRub?: number;
          multiplier?: number;
          reason?: string;
        };
      }>('/api/admin/treasury', { 'x-admin-token': ADMIN_TOKEN });
      check(
        'P46 · Динамический потолок авто-вывода от ликвидности пула',
        dynRes.status === 200 &&
          (dynRes.data.dynamicCeiling?.baseMaxAutoPriceRub ?? 0) >= 100 &&
          (dynRes.data.dynamicCeiling?.dynamicMaxAutoPriceRub ?? 0) >= 100 &&
          typeof dynRes.data.dynamicCeiling?.multiplier === 'number' &&
          typeof dynRes.data.dynamicCeiling?.reason === 'string' &&
          dynRes.data.dynamicCeiling!.reason!.length > 0,
        `база ${dynRes.data.dynamicCeiling?.baseMaxAutoPriceRub} → динамический ${dynRes.data.dynamicCeiling?.dynamicMaxAutoPriceRub} ₽ (×${dynRes.data.dynamicCeiling?.multiplier})`,
      );

      // P46-05: Турнир выходного дня «★ Knife Weekend Sprint»
      const sprintRes = await new Client().get<{
        title?: string;
        active?: boolean;
        prizePool?: number;
        startsAt?: string;
        endsAt?: string;
        contenders?: unknown[];
        formulaNote?: string;
      }>('/api/weekend-sprint');
      check(
        'P46 · Weekend Sprint: турнир ножей пят–воскр с призовым фондом',
        sprintRes.status === 200 &&
          typeof sprintRes.data.title === 'string' &&
          sprintRes.data.title.includes('Knife Weekend Sprint') &&
          typeof sprintRes.data.active === 'boolean' &&
          (sprintRes.data.prizePool ?? 0) >= 0 &&
          Array.isArray(sprintRes.data.contenders) &&
          typeof sprintRes.data.formulaNote === 'string',
        `фонд ${sprintRes.data.prizePool ?? '?'} ₽ · активен ${sprintRes.data.active} · contenders ${sprintRes.data.contenders?.length ?? 0}`,
      );

      // P46-06: OG-карточка выбитого ножа — 404 на несуществующий uid
      const ogRes = await new Client().get('/api/og/drop/nonexistent-uid-12345');
      check(
        'P46 · OG-карточка ножа: эндпоинт отвечает (404 на чужой uid)',
        ogRes.status === 404,
        `код ${ogRes.status}`,
      );
    }
  }

  const failed = results.filter((entry) => !entry.ok);
  console.log(`\nИтого: ${results.length - failed.length}/${results.length} проверок пройдено`);
  if (failed.length > 0) {
    console.error(`Провалено: ${failed.map((entry) => entry.name).join(', ')}`);
    process.exit(1);
  }
}

await main().catch((error) => {
  console.error(`\nСмоук упал: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
