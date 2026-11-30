-- Настройки владельца: экономика (RTP, доля продажи, бонусы) и прочие флаги.
-- Один документ на ключ; правки видны в админке и применяются без рестарта.
create table if not exists app_settings (
  key        text primary key,
  doc        jsonb not null,
  updated_at timestamptz not null default now()
);
