-- AIBiztech Inventory -> Jageer stock count (27 December 2026).
-- The business's stock is kept in the AIBiztech portal's Inventory (Items). When an Item's quantity changes there,
-- the portal calls this function to set the same number on the seller's Jageer product of the same name
-- (lowercased and trimmed), so the marketplace shows what is really on the shelf.
--   - Only a caller that knows the shared secret (Vault name: portal_stock_secret) can use it.
--   - It only changes products of the one seller named; it never creates a product.
--   - purchased_stock is raised to the count when the count is higher, so the "cannot list more than was purchased
--     from wholesale" guard does not block stock that came in through the portal. It is never lowered.
--   - A count is a whole number, never below 0.
-- Setup (run once, as postgres; the value is never kept in this file):
--   select vault.create_secret('<secret>', 'portal_stock_secret');
-- Additive only. Safe to run again.

create or replace function public.apply_portal_stock(p_secret text, p_seller uuid, p_name text, p_qty numeric)
returns integer
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  v_secret text;
  v_qty    integer := greatest(0, floor(coalesce(p_qty, 0)))::integer;
  v_rows   integer;
begin
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'portal_stock_secret' limit 1;
  if v_secret is null or p_secret is distinct from v_secret then
    raise exception 'not allowed';
  end if;

  update products
     set stock_level = v_qty,
         purchased_stock = greatest(coalesce(purchased_stock, 0), v_qty)
   where seller_id = p_seller
     and lower(btrim(name)) = lower(btrim(p_name))
     and stock_level is distinct from v_qty;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

revoke all on function public.apply_portal_stock(text, uuid, text, numeric) from public;
grant execute on function public.apply_portal_stock(text, uuid, text, numeric) to anon, authenticated;
notify pgrst, 'reload schema';
