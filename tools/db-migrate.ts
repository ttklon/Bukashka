/**
 * Миграции Postgres. Идемпотентно: применяет только новые файлы из migrations/ по алфавиту.
 *
 *   DATABASE_URL=postgres://user:pass@host:5432/bubs npm run db:migrate
 *   npm run db:migrate -- --dry          # показать, что будет применено
 *   npm run db:migrate -- --url ... --dir migrations
 *
 * Каждый файл идёт в своей транзакции вместе с записью в schema_migrations, поэтому упавшая
 * миграция не оставляет половину схемы. На время накатки берётся advisory lock — два деплоя
 * одновременно не подерутся.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';

export {};

const argv = process.argv.slice(2);
const args = new Map<string, string | true>();
for (let index = 0; index < argv.length; index += 1) {
  const raw = argv[index];
  if (!raw.startsWith('--')) continue;
  const [key, ...rest] = raw.slice(2).split('=');
  if (rest.length) {
    args.set(key, rest.join('='));
  } else if (argv[index + 1] && !argv[index + 1].startsWith('--')) {
    args.set(key, argv[index + 1]);
    index += 1;
  } else {
    args.set(key, true);
  }
}

const url = String(args.get('url') ?? process.env.DATABASE_URL ?? '');
const dir = String(args.get('dir') ?? 'migrations');
const dry = args.has('dry');

if (!url) {
  console.error('Нужен DATABASE_URL (или --url). Пример: postgres://bubs:pass@127.0.0.1:5432/bubs');
  process.exit(1);
}

const files = readdirSync(dir)
  .filter((name) => name.endsWith('.sql'))
  .sort();

if (files.length === 0) {
  console.error(`В ${dir} нет .sql-файлов`);
  process.exit(1);
}

const client = new Client({
  connectionString: url,
  ssl: process.env.DATABASE_SSL === 'require' ? { rejectUnauthorized: false } : undefined,
});

await client.connect();

try {
  await client.query(`
    create table if not exists schema_migrations (
      version text primary key,
      applied_at timestamptz not null default now()
    )
  `);

  const appliedResult = await client.query<{ version: string }>('select version from schema_migrations');
  const applied = new Set(appliedResult.rows.map((row) => row.version));
  const pending = files.filter((name) => !applied.has(name));

  console.log(`Миграции: ${files.length}, уже применено ${applied.size}, новых ${pending.length}`);
  if (pending.length === 0) {
    console.log('Схема актуальна.');
    process.exit(0);
  }
  for (const name of pending) console.log(`  + ${name}`);
  if (dry) {
    console.log('--dry: ничего не применяю.');
    process.exit(0);
  }

  await client.query('select pg_advisory_lock($1)', [727_272]);
  try {
    for (const name of pending) {
      const sql = readFileSync(join(dir, name), 'utf8');
      process.stdout.write(`Применяю ${name}… `);
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query('insert into schema_migrations (version) values ($1)', [name]);
        await client.query('commit');
        console.log('ок');
      } catch (error) {
        await client.query('rollback');
        throw error;
      }
    }
  } finally {
    await client.query('select pg_advisory_unlock($1)', [727_272]).catch(() => undefined);
  }
  console.log('Готово.');
} catch (error) {
  console.error('Миграция не удалась:', (error as Error).message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
