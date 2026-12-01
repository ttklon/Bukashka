-- Центр сессий: владелец видит устройства и может закрыть лишние входы.
-- IP хранится только в маскированном виде; полный адрес остаётся в антифрод-полях профиля.
alter table sessions add column if not exists ip text;
alter table sessions add column if not exists user_agent text;
