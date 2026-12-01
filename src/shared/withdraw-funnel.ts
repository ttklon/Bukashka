/**
 * Воронка вывода: сколько предметов упирается в минимум, сколько денег там
 * «застряло» и сколько игроков вообще дошло до заявки. Это не слежка, а
 * агрегаты: владелец видит, где именно теряется вывод.
 */
export interface FunnelItem {
  price: number;
}

export interface FunnelWithdrawal {
  status: 'pending' | 'hold' | 'sent' | 'done' | 'cancelled' | 'failed';
  value: number;
  /** Сколько предметов в заявке; старые заявки без поля считаются одним. */
  items?: number;
  createdAt: string;
}

export interface FunnelSale {
  value: number;
  at: string;
}

export interface FunnelUserInput {
  inventory: FunnelItem[];
  withdrawals: FunnelWithdrawal[];
  sales: FunnelSale[];
}

export interface WithdrawFunnel {
  users: number;
  usersWithInventory: number;
  belowUsers: number;
  eligibleUsers: number;
  belowItems: number;
  eligibleItems: number;
  stuckGross: number;
  stuckSaleValue: number;
  buckets: { label: string; items: number; gross: number }[];
  withdrawUsers: number;
  requestTotal: number;
  requests: Record<string, number>;
  /** Заявки-наборы: сколько их, сколько предметов и какая стоимость выведена. */
  bundleRequests: number;
  bundleItems: number;
  bundleValue: number;
  conversion: number;
  last30: {
    requests: number;
    done: number;
    failed: number;
    saleCount: number;
    saleValue: number;
    bundleRequests: number;
  };
  minValue: number;
  sellbackRate: number;
}

const sum = (values: number[]) => values.reduce((total, value) => total + (Number(value) || 0), 0);

export function buildWithdrawFunnel(
  users: FunnelUserInput[],
  options: { minValue: number; sellbackRate: number; now?: number; days?: number },
): WithdrawFunnel {
  const minValue = Math.max(0, Number(options.minValue) || 0);
  const sellbackRate = Math.max(0, Math.min(1, Number(options.sellbackRate) || 0));
  const now = options.now ?? Date.now();
  const from = now - Math.max(1, options.days ?? 30) * 86_400_000;
  const buckets = [
    { label: 'до 25', min: 0, max: 25 },
    { label: '25–49', min: 25, max: 50 },
    { label: '50–74', min: 50, max: 75 },
    { label: '75–99', min: 75, max: 100 },
  ].filter((bucket) => bucket.min < minValue).map((bucket) => ({ label: bucket.label, min: bucket.min, max: bucket.max, items: 0, gross: 0 }));
  let usersWithInventory = 0;
  let belowUsers = 0;
  let eligibleUsers = 0;
  let belowItems = 0;
  let eligibleItems = 0;
  let stuckGross = 0;
  let withdrawUsers = 0;
  let requestTotal = 0;
  let bundleRequests = 0;
  let bundleItems = 0;
  let bundleValue = 0;
  const requests: Record<string, number> = { pending: 0, hold: 0, sent: 0, done: 0, cancelled: 0, failed: 0 };
  let last30Requests = 0;
  let last30Done = 0;
  let last30Failed = 0;
  let last30Bundles = 0;
  let saleCount = 0;
  let saleValue = 0;
  for (const user of users) {
    const inventory = user.inventory ?? [];
    if (inventory.length > 0) usersWithInventory += 1;
    let hasBelow = false;
    let hasEligible = false;
    for (const entry of inventory) {
      const price = Math.max(0, Number(entry.price) || 0);
      if (price < minValue) {
        hasBelow = true;
        belowItems += 1;
        stuckGross += price;
        const bucket = buckets.find((candidate) => price >= candidate.min && price < candidate.max);
        if (bucket) {
          bucket.items += 1;
          bucket.gross += price;
        }
      } else {
        hasEligible = true;
        eligibleItems += 1;
      }
    }
    if (hasBelow) belowUsers += 1;
    if (hasEligible) eligibleUsers += 1;
    const withdrawals = user.withdrawals ?? [];
    if (withdrawals.length) withdrawUsers += 1;
    for (const request of withdrawals) {
      requestTotal += 1;
      requests[request.status] = (requests[request.status] ?? 0) + 1;
      const items = Math.max(1, Math.round(Number(request.items) || 1));
      if (items > 1) {
        bundleRequests += 1;
        bundleItems += items;
        bundleValue += Math.max(0, Number(request.value) || 0);
      }
      const at = new Date(request.createdAt).getTime();
      if (Number.isFinite(at) && at >= from) {
        last30Requests += 1;
        if (items > 1) last30Bundles += 1;
        if (request.status === 'done') last30Done += 1;
        if (request.status === 'failed') last30Failed += 1;
      }
    }
    for (const sale of user.sales ?? []) {
      const at = new Date(sale.at).getTime();
      if (!Number.isFinite(at) || at < from) continue;
      saleCount += 1;
      saleValue += Math.max(0, Number(sale.value) || 0);
    }
  }
  return {
    users: users.length,
    usersWithInventory,
    belowUsers,
    eligibleUsers,
    belowItems,
    eligibleItems,
    stuckGross: Math.round(stuckGross),
    stuckSaleValue: Math.round(stuckGross * sellbackRate),
    buckets: buckets.map((bucket) => ({ label: bucket.label, items: bucket.items, gross: Math.round(bucket.gross) })),
    withdrawUsers,
    requestTotal,
    requests,
    bundleRequests,
    bundleItems,
    bundleValue: Math.round(bundleValue),
    conversion: usersWithInventory ? Math.round((withdrawUsers / usersWithInventory) * 1000) / 10 : 0,
    last30: {
      requests: last30Requests,
      done: last30Done,
      failed: last30Failed,
      saleCount,
      saleValue: Math.round(saleValue),
      bundleRequests: last30Bundles,
    },
    minValue,
    sellbackRate,
  };
}

/** Сколько не хватает конкретному предмету до минимума — для подсказки в UI. */
export function gapToMinimum(price: number, minValue: number): number {
  return Math.max(0, Math.round(Number(minValue) || 0) - Math.round(Number(price) || 0));
}

export interface FunnelAlert {
  level: 'amber' | 'red';
  title: string;
  detail: string;
  belowShare: number;
}

/**
 * Алерт по воронке: не «мало вывели», а «слишком много стоимости застряло
 * ниже минимума». Порог 1 000 капель отсекает шум на маленьком стенде; 90 %
 * ниже минимума при 3 000+ — уже красный, это очередь тикетов.
 */
export function withdrawFunnelAlert(funnel: WithdrawFunnel): FunnelAlert | null {
  if (!funnel.usersWithInventory || funnel.stuckSaleValue < 1000) return null;
  const belowShare = Math.round((funnel.belowUsers / funnel.usersWithInventory) * 100);
  const worst = [...funnel.buckets].sort((a, b) => b.gross - a.gross)[0];
  const detail = `${funnel.belowUsers} из ${funnel.usersWithInventory} игроков (${belowShare}%) не могут вывести предметы; застряло ${funnel.stuckSaleValue} по sellback${worst ? `, крупнее всего «${worst.label}» — ${worst.gross}` : ''}. Минимум ${funnel.minValue}.`;
  if (funnel.stuckSaleValue >= 10_000 || (belowShare >= 90 && funnel.stuckSaleValue >= 3000)) {
    return { level: 'red', title: 'Вывод: стоимость застряла ниже минимума', detail, belowShare };
  }
  if (belowShare >= 50) {
    return { level: 'amber', title: 'Вывод: много предметов ниже минимума', detail, belowShare };
  }
  return null;
}
