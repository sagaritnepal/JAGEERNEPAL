-- Inventory items carry the details a quotation needs: a model, a unit (pcs, kg, m ...) and, for an item that is not a catalog
-- product, a description. All optional; nothing existing changes.
alter table public.products add column if not exists model text;
alter table public.products add column if not exists unit text;
alter table public.finance_items add column if not exists model text;
alter table public.finance_items add column if not exists unit text;
alter table public.finance_items add column if not exists description text;
