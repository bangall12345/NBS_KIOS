do $$ begin if to_regclass('public.pos_members') is not null then raise exception 'Database sudah multi-toko. Jangan jalankan file lama ini.'; end if; end $$;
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

-- Fungsi transaksi lengkap, sudah termasuk eceran.
alter table public.pos_sales
  add column if not exists discount numeric(14,2) not null default 0,
  add column if not exists paid numeric(14,2),
  add column if not exists change_due numeric(14,2) not null default 0,
  add column if not exists client_ref uuid,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id) on delete set null,
  add column if not exists void_reason text;

create unique index if not exists pos_sales_client_ref_idx on public.pos_sales(client_ref);

drop function if exists public.pos_checkout(jsonb,text,uuid,text,numeric,numeric,numeric);

create or replace function public.pos_checkout(
  p_items jsonb, p_payment_method text, p_client_ref uuid,
  p_customer_name text default null, p_discount numeric default 0, p_paid numeric default null,
  p_expected_total numeric default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_sale public.pos_sales; v_line record; v_product public.pos_products;
  v_total numeric := 0; v_cost numeric := 0; v_discount numeric := coalesce(p_discount,0); v_paid numeric;
begin
  if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses kasir ditolak'; end if;
  if p_client_ref is null then raise exception 'Referensi transaksi kosong'; end if;
  select * into v_sale from public.pos_sales where client_ref = p_client_ref;
  if found then return to_jsonb(v_sale); end if;
  if p_payment_method not in ('Tunai','QRIS','Transfer','Debit') then raise exception 'Metode pembayaran tidak valid'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Keranjang kosong'; end if;

  insert into public.pos_sales(cashier_id,customer_name,payment_method,client_ref)
  values (auth.uid(), nullif(trim(p_customer_name),''), p_payment_method, p_client_ref) returning * into v_sale;

  -- Baris digabung per barang dan dikunci berurutan agar dua kasir tidak saling mengunci.
  for v_line in
    select (x->>'product_id')::uuid as product_id, sum((x->>'quantity')::integer)::integer as qty,
           bool_or(coalesce((x->>'quantity')::integer,0) < 1) as bad
      from jsonb_array_elements(p_items) x group by 1 order by 1
  loop
    if v_line.bad or v_line.qty is null or v_line.qty > 10000 then raise exception 'Jumlah barang tidak valid'; end if;
    select * into v_product from public.pos_products where id = v_line.product_id and active for update;
    if not found then raise exception 'Barang tidak ditemukan atau nonaktif'; end if;
    if v_product.pack_id is not null then v_product.stock := public.pos_buka_bungkus(v_product.id, v_line.qty); end if;
    if v_product.stock < v_line.qty then raise exception 'Stok % tidak mencukupi (tersisa %)', v_product.name, v_product.stock; end if;
    update public.pos_products set stock = stock - v_line.qty, updated_at = now() where id = v_product.id;
    insert into public.pos_sale_items(sale_id,product_id,product_name,quantity,unit_cost,unit_price,line_total,line_profit)
    values (v_sale.id, v_product.id, v_product.name, v_line.qty, v_product.cost_price, v_product.sell_price,
            v_product.sell_price * v_line.qty, (v_product.sell_price - v_product.cost_price) * v_line.qty);
    insert into public.pos_stock_movements(product_id,product_name,movement_type,quantity,stock_after,note,created_by)
    values (v_product.id, v_product.name, 'Penjualan', v_line.qty, v_product.stock - v_line.qty,
            'Penjualan #' || v_sale.sale_number, auth.uid());
    v_total := v_total + v_product.sell_price * v_line.qty;
    v_cost := v_cost + v_product.cost_price * v_line.qty;
  end loop;

  if v_discount < 0 or v_discount > v_total then raise exception 'Diskon tidak valid'; end if;
  v_total := v_total - v_discount;
  if p_expected_total is not null and p_expected_total <> v_total then
    raise exception 'Harga barang baru saja berubah. Periksa total lalu ulangi.';
  end if;
  v_paid := case when p_payment_method = 'Tunai' then p_paid else v_total end;
  if v_paid is null or v_paid < v_total then raise exception 'Uang yang diterima kurang'; end if;

  update public.pos_sales set total = v_total, cost_total = v_cost, profit = v_total - v_cost,
    discount = v_discount, paid = v_paid, change_due = v_paid - v_total
  where id = v_sale.id returning * into v_sale;
  return to_jsonb(v_sale);
end $$;

-- Batalkan transaksi: tidak dihapus, hanya ditandai; stok dikembalikan.

revoke all on function public.pos_checkout(jsonb,text,uuid,text,numeric,numeric,numeric) from public, anon;
grant execute on function public.pos_checkout(jsonb,text,uuid,text,numeric,numeric,numeric) to authenticated;

notify pgrst, 'reload schema';
