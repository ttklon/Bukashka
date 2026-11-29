/**
 * Нагрузочный тест: публичные чтения или реальные открытия кейсов.
 *
 *   node --experimental-strip-types tools/load-test.ts --url http://127.0.0.1:3000 --seconds 10 --concurrency 20
 *   node --experimental-strip-types tools/load-test.ts --play --users 8 --seconds 10 --concurrency 8
 *
 * Режим `--play` работает только там, где включён dev-вход (`DEV_LOGIN=on`, не production):
 * скрипт создаёт N dev-профилей и открывает самый дешёвый кейс, проверяя путь записи:
 * баланс → леджер → хранилище. 402 «недостаточно средств» не ошибка — баланс профиля кончился.
 */

export {};

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const base = arg('url', 'http://127.0.0.1:3000').replace(/\/+$/, '');
const seconds = Math.max(1, Number(arg('seconds', '10')));
const concurrency = Math.max(1, Math.min(200, Number(arg('concurrency', '20'))));
const play = args.includes('--play');
const playerCount = Math.max(1, Math.min(120, Number(arg('users', '24'))));
const caseIdArg = arg('case', '');

interface Sample {
  ms: number;
  status: number;
  path: string;
}

const samples: Sample[] = [];
const deadline = Date.now() + seconds * 1000;

if (!play) {
  const cases = (await (await fetch(`${base}/api/cases`)).json()) as { cases: { id: string }[] };
  const ids = cases.cases.slice(0, 20).map((entry) => entry.id);
  if (ids.length === 0) {
    console.error('Каталог пуст');
    process.exit(1);
  }

  const paths = [
    () => '/api/cases',
    () => `/api/cases/${ids[Math.floor(Math.random() * ids.length)]}`,
    () => '/api/items?q=ak&limit=8',
    () => '/api/stats',
  ];

  async function worker() {
    while (Date.now() < deadline) {
      const path = paths[Math.floor(Math.random() * paths.length)]();
      const started = performance.now();
      try {
        const response = await fetch(`${base}${path}`);
        await response.arrayBuffer();
        samples.push({ ms: performance.now() - started, status: response.status, path });
      } catch {
        samples.push({ ms: performance.now() - started, status: 0, path });
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
} else {
  const listing = (await (await fetch(`${base}/api/cases`)).json()) as {
    cases: { id: string; name: string; price: number; available?: boolean }[];
  };
  const chosen =
    listing.cases.find((entry) => entry.id === caseIdArg) ??
    [...listing.cases].sort((a, b) => a.price - b.price)[0];
  if (!chosen) {
    console.error('Каталог пуст');
    process.exit(1);
  }

  const cookies: string[] = [];
  for (let index = 0; index < playerCount; index += 1) {
    const response = await fetch(`${base}/api/auth/dev`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: `load-${index}` }),
    });
    if (!response.ok) {
      console.error(
        `dev-вход недоступен (${response.status}). Запустите сервер с DEV_LOGIN=on и NODE_ENV!=production, ` +
          'либо уберите --play.',
      );
      process.exit(1);
    }
    const cookie = response.headers.getSetCookie?.()[0]?.split(';')[0] ?? '';
    if (!cookie) {
      console.error('Сервер не выдал cookie сессии — играть не сможем');
      process.exit(1);
    }
    cookies.push(cookie);
  }
  console.log(`профилей: ${cookies.length} · кейс: ${chosen.name} (${chosen.price} ₽) · POST /api/cases/:id/open`);

  async function player(slot: number) {
    const cookie = cookies[slot % cookies.length];
    while (Date.now() < deadline) {
      const started = performance.now();
      const path = `/api/cases/${chosen.id}/open`;
      try {
        const response = await fetch(`${base}${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: '{}',
        });
        await response.arrayBuffer();
        samples.push({ ms: performance.now() - started, status: response.status, path });
      } catch {
        samples.push({ ms: performance.now() - started, status: 0, path });
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, (_, index) => player(index)));
}

const total = samples.length;
const errors = samples.filter((sample) => sample.status === 0 || sample.status >= 500).length;
const sorted = samples.map((sample) => sample.ms).sort((a, b) => a - b);
const percentile = (value: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * value))] ?? 0;

const byStatus = new Map<number, number>();
for (const sample of samples) byStatus.set(sample.status, (byStatus.get(sample.status) ?? 0) + 1);
const statusLine = [...byStatus.entries()]
  .sort((a, b) => b[1] - a[1])
  .map(([status, count]) => `${status === 0 ? 'сеть' : status}: ${count}`)
  .join(' · ');

console.log(`запросов: ${total} за ${seconds} c · rps ${(total / seconds).toFixed(1)} · ошибок ${errors}`);
console.log(
  `латентность, мс: p50 ${percentile(0.5).toFixed(1)} · p95 ${percentile(0.95).toFixed(1)} · p99 ${percentile(0.99).toFixed(1)} · max ${(sorted.at(-1) ?? 0).toFixed(1)}`,
);
console.log(`статусы: ${statusLine}`);
if (play) {
  const accepted = samples.filter((sample) => sample.status === 200).length;
  console.log(`принятых открытий: ${accepted} · ${(accepted / seconds).toFixed(1)}/с`);
  const throttled = samples.filter((sample) => sample.status === 429).length;
  if (throttled > accepted) {
    console.log('большинство запросов упёрлось в rate-limit игрока (8 за 3 с) — добавьте --users');
  }
}

try {
  const health = (await (await fetch(`${base}/api/health`)).json()) as {
    store?: string;
    pendingWrites?: number;
    ledgerPending?: number;
  };
  console.log(
    `хранилище: ${health.store ?? '?'} · не записано ${health.pendingWrites ?? '?'} · леджер в очереди ${health.ledgerPending ?? '?'}`,
  );
} catch {
  console.log('health недоступен');
}

if (errors > 0) process.exitCode = 1;
