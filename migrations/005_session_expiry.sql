-- Серверный срок жизни сессии. До этой миграции сессии жили в таблице бессрочно,
-- а ограничение было только в cookie (его легко продлить на клиенте).
-- created_at появился ещё в 001 — здесь только срок годности и индекс для уборки.
alter table sessions add column expires_at timestamptz;

create index if not exists sessions_expires_idx on sessions (expires_at);
