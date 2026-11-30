-- Промокоды: создаются в админке, погашаются один раз на профиль.
-- Документ целиком в jsonb: формат и лимиты проверяет сервер, БД хранит правду.

create table if not exists promo_codes (
  id         text primary key,
  doc        jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists promo_codes_created_idx on promo_codes ((doc ->> 'createdAt'));
