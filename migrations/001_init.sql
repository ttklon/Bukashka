-- BUBS DROP: базовые таблицы.
-- Документы профилей и заявок лежат в jsonb: сервис читает их целиком, а SQL нужен для
-- долговечности, выборок, бэкапов и будущей нормализации. Каждый flush идёт одной транзакцией.

create table if not exists users (
  id text primary key,
  doc jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists sessions (
  token text primary key,
  user_id text not null references users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions (user_id);

create table if not exists server_seeds (
  user_id text primary key references users (id) on delete cascade,
  seed text not null,
  updated_at timestamptz not null default now()
);

create table if not exists invoices (
  id text primary key,
  user_id text not null,
  doc jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists invoices_user_idx on invoices (user_id);

create table if not exists skin_deposits (
  id text primary key,
  user_id text not null,
  doc jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists skin_deposits_user_idx on skin_deposits (user_id);
create index if not exists skin_deposits_status_idx on skin_deposits ((doc ->> 'status'));

create table if not exists tickets (
  id text primary key,
  user_id text not null,
  doc jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists tickets_user_idx on tickets (user_id);
create index if not exists tickets_status_idx on tickets ((doc ->> 'status'));

create table if not exists battles (
  id text primary key,
  doc jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists battles_status_idx on battles ((doc ->> 'status'));

create table if not exists feed_events (
  id text primary key,
  doc jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists feed_events_created_idx on feed_events (created_at desc);

create table if not exists audit_log (
  id text primary key,
  doc jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_created_idx on audit_log (created_at desc);
