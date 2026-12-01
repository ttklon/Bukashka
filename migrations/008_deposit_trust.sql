-- Уникальный «замок» на предмет Steam: один asset_id не может быть в двух
-- заявках одновременно. Раньше проверка жила только в памяти процесса, поэтому
-- две реплики могли принять один и тот же скин.
--
-- Заявка на скины создаётся одной транзакцией: документ + строки замка.
-- При отклонении строки удаляются, чтобы предмет можно было отправить снова.
-- Принятые заявки держат замок: этот скин уже принадлежит площадке.

create table if not exists deposit_claims (
  asset_id text primary key,
  deposit_id text not null,
  user_id text not null,
  created_at timestamptz not null default now()
);
create index if not exists deposit_claims_deposit_idx on deposit_claims (deposit_id);
create index if not exists deposit_claims_user_idx on deposit_claims (user_id);

-- Исторические заявки бэкфиллятся при старте из jsonb (backend.backfillDepositClaims):
-- так один и тот же код работает в Postgres и pg-mem, где lateral jsonb не поддержан.
-- Отклонённые заявки замок не получают — предмет можно отправить снова.

-- Воронка пополнения: только события, подтверждённые сервером или присланные
-- клиентом для верхних шагов. Храним документ, чтобы не плодить колонки под
-- каждый будущий шаг и не терять старые записи при выкатке.
create table if not exists deposit_intents (
  id text primary key,
  user_id text not null,
  doc jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists deposit_intents_created_idx on deposit_intents (created_at desc);
create index if not exists deposit_intents_user_idx on deposit_intents (user_id);
