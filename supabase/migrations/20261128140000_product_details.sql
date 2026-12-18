-- Detailed products (Daraz-style editor): extra photos, specifications, highlights, special price,
-- variant option groups, shipping dimensions and warranty live in one JSON column. Price, stock,
-- variants and the main image keep their existing columns so orders and the AI keep working.
alter table public.products add column if not exists details jsonb not null default '{}'::jsonb;

-- Guard against oversized payloads from the browser (photos are URLs, never inline images).
alter table public.products drop constraint if exists products_details_size_check;
alter table public.products add constraint products_details_size_check check (pg_column_size(details) < 65536);

-- Fast catalog paging and filters.
create index if not exists products_merchant_created_idx on public.products(merchant_id, created_at desc);
create index if not exists products_merchant_category_idx on public.products(merchant_id, category);
create index if not exists contacts_merchant_seen_idx on public.contacts(merchant_id, last_seen_at desc nulls last);
create index if not exists orders_merchant_status_created_idx on public.orders(merchant_id, status, created_at desc);
create index if not exists tickets_merchant_status_created_idx on public.tickets(merchant_id, status, created_at desc);
create index if not exists invoices_merchant_created_idx on public.invoices(merchant_id, created_at desc);
