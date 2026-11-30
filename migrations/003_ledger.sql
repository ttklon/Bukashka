-- Глобальный леджер: append-only события баланса.
-- Документ пользователя хранит последние 200 операций для профиля, а здесь — полная история
-- для сверки и выписок. Строки не обновляются и не удаляются.

create table if not exists ledger_entries (
  id            text primary key,
  user_id       text not null,
  kind          text not null,                  -- deposit | purchase | sale | battle | bonus | refund | withdraw | adjust ...
  amount        bigint not null,                -- со знаком: минус — списание, плюс — зачисление
  balance_after bigint not null,
  ref           text,
  note          text,
  created_at    timestamptz not null default now()
);

create index if not exists ledger_user_idx on ledger_entries (user_id, created_at desc);
create index if not exists ledger_created_idx on ledger_entries (created_at desc);
create index if not exists ledger_kind_idx on ledger_entries (kind, created_at desc);
