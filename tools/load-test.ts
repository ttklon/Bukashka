/**
 * Простой нагрузочный тест публичных эндпоинтов.
 *
 *   node --experimental-strip-types tools/load-test.ts --url http://127.0.0.1:3000 --seconds 10 --concurrency 20
 *
 * Тест не трогает балансы и игры: только каталог, кейсы и витрина апгрейда.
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

interface Sample {
  ms: number;
  status: number;
  path: string;
}

const samples: Sample[] = [];
const deadline = Date.now() + seconds * 1000;
let running = 0;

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

void running;
await Promise.all(Array.from({ length: concurrency }, () => worker()));

const total = samples.length;
const errors = samples.filter((sample) => sample.status === 0 || sample.status >= 500).length;
const sorted = samples.map((sample) => sample.ms).sort((a, b) => a - b);
const percentile = (value: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * value))] ?? 0;
const duration = seconds;

console.log(`запросов: ${total} за ${duration} c · rps ${(total / duration).toFixed(1)} · ошибок ${errors}`);
console.log(
  `латентность, мс: p50 ${percentile(0.5).toFixed(1)} · p95 ${percentile(0.95).toFixed(1)} · p99 ${percentile(0.99).toFixed(1)} · max ${(sorted.at(-1) ?? 0).toFixed(1)}`,
);
if (errors > 0) process.exitCode = 1;
