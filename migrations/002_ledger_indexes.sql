-- Быстрые выборки по леджеру и истории без нормализации: индексы по jsonb-полям документов.
create index if not exists users_created_idx on users ((doc ->> 'createdAt'));
create index if not exists invoices_status_idx on invoices ((doc ->> 'status'));
create index if not exists invoices_created_idx on invoices ((doc ->> 'createdAt'));
