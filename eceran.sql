-- Rokok eceran: batang diambil dari stok bungkus secara otomatis.
alter table public.pos_products
  add column if not exists pack_id uuid references public.pos_products(id) on delete set null,
  add column if not exists pack_size integer check (pack_size between 2 and 100);

create or replace function public.pos_buka_bungkus(p_id uuid, p_need integer) returns integer
language plpgsql security definer set search_path = public as $f$
declare e public.pos_products; b public.pos_products; n integer;
begin
  select * into e from public.pos_products where id = p_id for update;
  if e.pack_id is null or coalesce(e.pack_size,0) < 2 or e.stock >= p_need then return e.stock; end if;
  select * into b from public.pos_products where id = e.pack_id and active for update;
  if not found then return e.stock; end if;
  n := ceil((p_need - e.stock)::numeric / e.pack_size);
  if b.stock < n then return e.stock; end if;
  update public.pos_products set stock = stock - n, updated_at = now() where id = b.id;
  update public.pos_products set stock = stock + n * e.pack_size, updated_at = now() where id = e.id;
  insert into public.pos_stock_movements(product_id,product_name,movement_type,quantity,stock_after,note,created_by)
  values (b.id, b.name, 'Penyesuaian', n, b.stock - n, 'Buka bungkus untuk eceran', auth.uid()),
         (e.id, e.name, 'Penyesuaian', n * e.pack_size, e.stock + n * e.pack_size, 'Dari bungkus ' || b.name, auth.uid());
  return e.stock + n * e.pack_size;
end $f$;
revoke all on function public.pos_buka_bungkus(uuid,integer) from public, anon, authenticated;

-- Sisipkan buka bungkus ke fungsi transaksi.
do $d$
declare f record; src text; mark text := 'if v_product.stock < v_line.qty then raise';
begin
  select p.oid into f from pg_proc p where p.proname = 'pos_checkout' and p.pronamespace = 'public'::regnamespace;
  src := pg_get_functiondef(f.oid);
  if position('pos_buka_bungkus' in src) > 0 then return; end if;
  if position(mark in src) = 0 then raise exception 'pos_checkout berbeda, jalankan nbs-kios-pos.sql dulu'; end if;
  execute replace(src, mark,
    'if v_product.pack_id is not null then v_product.stock := public.pos_buka_bungkus(v_product.id, v_line.qty); end if;' || chr(10) || '    ' || mark);
end $d$;

notify pgrst, 'reload schema';
