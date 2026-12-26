-- NBS KIOS multi-toko. Jalankan SEKALI di database yang sudah menjalankan
-- nbs-kios-pos.sql, eceran.sql, lalu keamanan.sql. Backup dulu.
begin;
create table if not exists public.pos_stores (
  id uuid primary key default gen_random_uuid(), name text not null,
  active_until timestamptz not null, created_at timestamptz not null default now());
create table if not exists public.pos_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  store_id uuid not null references public.pos_stores(id));
alter table public.pos_stores enable row level security;
alter table public.pos_members enable row level security;
revoke all on public.pos_stores, public.pos_members from anon, public, authenticated;

create or replace function public.pos_store() returns uuid
language sql stable security definer set search_path = public, pg_temp as
$$ select store_id from public.pos_members where user_id = auth.uid() $$;
create or replace function public.pos_aktif() returns boolean
language sql stable security definer set search_path = public, pg_temp as
$$ select exists(select 1 from public.pos_stores where id = public.pos_store() and active_until > now()) $$;
revoke all on function public.pos_store(), public.pos_aktif() from public, anon;
grant execute on function public.pos_store(), public.pos_aktif() to authenticated;

alter table public.pos_products add column if not exists store_id uuid references public.pos_stores(id);
alter table public.pos_sales add column if not exists store_id uuid references public.pos_stores(id);
alter table public.pos_sale_items add column if not exists store_id uuid references public.pos_stores(id);
alter table public.pos_expenses add column if not exists store_id uuid references public.pos_stores(id);
alter table public.pos_stock_movements add column if not exists store_id uuid references public.pos_stores(id);
alter table public.pos_settings add column if not exists store_id uuid references public.pos_stores(id);
alter table public.pos_audit add column if not exists store_id uuid references public.pos_stores(id);
alter table public.pos_settings drop constraint if exists pos_settings_pkey, drop constraint if exists pos_settings_id_check;
alter table public.pos_products drop constraint if exists pos_products_barcode_key;

-- Data lama menjadi milik toko pertama.
do $$ declare s uuid; begin
  if exists(select 1 from public.user_roles where role = 'admin') and not exists(select 1 from public.pos_stores) then
    insert into public.pos_stores(name, active_until) values ('NBS KIOS', now() + interval '10 years') returning id into s;
    insert into public.pos_members select user_id, s from public.user_roles where role = 'admin';
    update public.pos_products set store_id = s where store_id is null;
    update public.pos_sales set store_id = s where store_id is null;
    update public.pos_sale_items set store_id = s where store_id is null;
    update public.pos_expenses set store_id = s where store_id is null;
    update public.pos_stock_movements set store_id = s where store_id is null;
    update public.pos_settings set store_id = s where store_id is null;
    update public.pos_audit set store_id = s where store_id is null;
  end if;
end $$;
delete from public.pos_settings where store_id is null;
alter table public.pos_products alter column store_id set default public.pos_store(), alter column store_id set not null;
alter table public.pos_sales alter column store_id set default public.pos_store(), alter column store_id set not null;
alter table public.pos_sale_items alter column store_id set default public.pos_store(), alter column store_id set not null;
alter table public.pos_expenses alter column store_id set default public.pos_store(), alter column store_id set not null;
alter table public.pos_stock_movements alter column store_id set default public.pos_store(), alter column store_id set not null;
alter table public.pos_settings alter column store_id set default public.pos_store(), alter column store_id set not null;
alter table public.pos_audit alter column store_id set default public.pos_store(), alter column store_id set not null;
alter table public.pos_settings add primary key (store_id);
create unique index pos_products_store_barcode on public.pos_products(store_id, barcode);

-- Setiap toko hanya melihat datanya sendiri.
do $$ declare p record; begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public' and tablename in ('pos_products','pos_sales','pos_sale_items','pos_expenses','pos_stock_movements','pos_settings','pos_audit')
  loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
end $$;
create policy "nbs toko" on public.pos_products for all to authenticated using (public.pos_is_admin() and store_id = public.pos_store()) with check (public.pos_is_admin() and store_id = public.pos_store());
create policy "nbs toko" on public.pos_sales for select to authenticated using (public.pos_is_admin() and store_id = public.pos_store());
create policy "nbs toko" on public.pos_sale_items for select to authenticated using (public.pos_is_admin() and store_id = public.pos_store());
create policy "nbs toko" on public.pos_expenses for all to authenticated using (public.pos_is_admin() and store_id = public.pos_store()) with check (public.pos_is_admin() and store_id = public.pos_store());
create policy "nbs toko" on public.pos_stock_movements for select to authenticated using (public.pos_is_admin() and store_id = public.pos_store());
create policy "nbs toko" on public.pos_settings for all to authenticated using (public.pos_is_admin() and store_id = public.pos_store()) with check (public.pos_is_admin() and store_id = public.pos_store());
create policy "nbs toko" on public.pos_audit for select to authenticated using (public.pos_is_admin() and store_id = public.pos_store());

-- Langganan habis: data tetap bisa dilihat, tetapi tidak bisa diubah.
create or replace function public.pos_cek_langganan() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null and not public.pos_aktif() then
    raise exception 'Masa langganan berakhir. Hubungi penjual untuk memperpanjang.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger pos_langganan before insert or update or delete on public.pos_products for each row execute function public.pos_cek_langganan();
create trigger pos_langganan before insert or update or delete on public.pos_sales for each row execute function public.pos_cek_langganan();
create trigger pos_langganan before insert or update or delete on public.pos_sale_items for each row execute function public.pos_cek_langganan();
create trigger pos_langganan before insert or update or delete on public.pos_expenses for each row execute function public.pos_cek_langganan();
create trigger pos_langganan before insert or update or delete on public.pos_stock_movements for each row execute function public.pos_cek_langganan();
create trigger pos_langganan before insert or update or delete on public.pos_settings for each row execute function public.pos_cek_langganan();
drop policy if exists "nbs pos images upload" on storage.objects;
create policy "nbs pos images upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'pos-images' and public.pos_is_admin() and public.pos_aktif());

create or replace function public.pos_buka_bungkus(p_id uuid, p_need integer) returns integer
language plpgsql security definer set search_path = public, pg_temp as $f$
declare e public.pos_products; b public.pos_products; n integer;
begin
  select * into e from public.pos_products where id = p_id for update;
  if e.pack_id is null or coalesce(e.pack_size,0) < 2 or e.stock >= p_need then return e.stock; end if;
  select * into b from public.pos_products where id = e.pack_id and active and store_id = public.pos_store() for update;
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

create or replace function public.pos_checkout(
  p_items jsonb, p_payment_method text, p_client_ref uuid,
  p_customer_name text default null, p_discount numeric default 0, p_paid numeric default null,
  p_expected_total numeric default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sale public.pos_sales; v_line record; v_product public.pos_products;
  v_total numeric := 0; v_cost numeric := 0; v_discount numeric := coalesce(p_discount,0); v_paid numeric;
begin
  if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses kasir ditolak'; end if;
  if p_client_ref is null then raise exception 'Referensi transaksi kosong'; end if;
  select * into v_sale from public.pos_sales where client_ref = p_client_ref and store_id = public.pos_store();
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
    select * into v_product from public.pos_products where id = v_line.product_id and active and store_id = public.pos_store() for update;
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

create or replace function public.pos_void_sale(p_sale_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sale public.pos_sales; v_line record; v_stock integer;
begin
  if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses admin diperlukan'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'Alasan pembatalan wajib diisi'; end if;
  select * into v_sale from public.pos_sales where id = p_sale_id and store_id = public.pos_store() for update;
  if not found then raise exception 'Transaksi tidak ditemukan'; end if;
  if v_sale.voided_at is not null then raise exception 'Transaksi sudah dibatalkan'; end if;
  for v_line in select * from public.pos_sale_items where sale_id = p_sale_id order by product_id loop
    update public.pos_products set stock = stock + v_line.quantity, updated_at = now()
      where id = v_line.product_id returning stock into v_stock;
    if found then
      insert into public.pos_stock_movements(product_id,product_name,movement_type,quantity,stock_after,note,created_by)
      values (v_line.product_id, v_line.product_name, 'Batal', v_line.quantity, v_stock,
              'Batal #' || v_sale.sale_number || ': ' || trim(p_reason), auth.uid());
    end if;
  end loop;
  update public.pos_sales set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason) where id = p_sale_id;
end $$;

create or replace function public.pos_record_stock_in(
  p_product_id uuid, p_quantity integer, p_cost_price numeric default null,
  p_supplier text default null, p_note text default null
) returns table(product_name text, new_stock integer)
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_product public.pos_products;
begin
  if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses admin diperlukan'; end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then raise exception 'Jumlah stok tidak valid'; end if;
  if p_cost_price is not null and p_cost_price < 0 then raise exception 'Harga modal tidak valid'; end if;
  update public.pos_products set stock = stock + p_quantity, cost_price = coalesce(p_cost_price, cost_price), updated_at = now()
    where id = p_product_id and active and store_id = public.pos_store() returning * into v_product;
  if not found then raise exception 'Barang tidak ditemukan atau nonaktif'; end if;
  insert into public.pos_stock_movements(product_id,product_name,movement_type,quantity,stock_after,supplier,note,created_by)
  values (v_product.id, v_product.name, 'Masuk', p_quantity, v_product.stock, nullif(trim(p_supplier),''), nullif(trim(p_note),''), auth.uid());
  return query select v_product.name, v_product.stock;
end $$;

create or replace function public.pos_adjust_stock(p_product_id uuid, p_new_stock integer, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_product public.pos_products;
begin
  if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses admin diperlukan'; end if;
  if p_new_stock is null or p_new_stock < 0 or p_new_stock > 1000000 then raise exception 'Jumlah stok tidak valid'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'Alasan koreksi wajib diisi'; end if;
  select * into v_product from public.pos_products where id = p_product_id and store_id = public.pos_store() for update;
  if not found then raise exception 'Barang tidak ditemukan'; end if;
  if v_product.stock = p_new_stock then raise exception 'Stok sudah sama, tidak ada yang diubah'; end if;
  update public.pos_products set stock = p_new_stock, updated_at = now() where id = p_product_id;
  insert into public.pos_stock_movements(product_id,product_name,movement_type,quantity,stock_after,note,created_by)
  values (v_product.id, v_product.name, 'Penyesuaian', abs(p_new_stock - v_product.stock), p_new_stock,
          trim(p_reason) || ' (' || v_product.stock || ' → ' || p_new_stock || ')', auth.uid());
end $$;

create or replace function public.pos_report(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses admin diperlukan'; end if;
  with s as (
    select * from public.pos_sales where voided_at is null and store_id = public.pos_store()
      and (p_from is null or created_at >= p_from) and (p_to is null or created_at < p_to)
  ), e as (
    select coalesce(sum(amount),0) as expense from public.pos_expenses
     where store_id = public.pos_store() and (p_from is null or created_at >= p_from) and (p_to is null or created_at < p_to)
  ), m as (
    select payment_method as method, count(*) as count, sum(total) as total from s group by 1 order by 3 desc
  ), t as (
    select i.product_name as name, sum(i.quantity) as qty, sum(i.line_total) as total
      from public.pos_sale_items i join s on s.id = i.sale_id group by 1 order by 2 desc, 3 desc limit 10
  )
  select jsonb_build_object(
    'revenue', coalesce((select sum(total) from s),0),
    'count', (select count(*) from s),
    'profit', coalesce((select sum(profit) from s),0),
    'discount', coalesce((select sum(discount) from s),0),
    'expense', (select expense from e),
    'methods', coalesce((select jsonb_agg(to_jsonb(m)) from m),'[]'::jsonb),
    'top', coalesce((select jsonb_agg(to_jsonb(t)) from t),'[]'::jsonb)
  ) into v;
  return v;
end $$;

-- Khusus penjual (jalankan dari SQL Editor).
create or replace function public.pos_daftar_toko(p_email text, p_nama text, p_hari integer default 30)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid; s uuid; begin
  select id into u from auth.users where lower(email) = lower(p_email);
  if u is null then raise exception 'Buat dulu user % di Authentication > Users', p_email; end if;
  insert into public.pos_stores(name, active_until) values (p_nama, now() + make_interval(days => p_hari)) returning id into s;
  insert into public.pos_members values (u, s);
  insert into public.user_roles(user_id, role) values (u, 'admin') on conflict (user_id) do update set role = 'admin';
  insert into public.pos_settings(store_id, store_name) values (s, p_nama);
  return s;
end $$;
create or replace function public.pos_perpanjang(p_email text, p_hari integer default 30)
returns timestamptz language sql security definer set search_path = public, pg_temp as $$
  update public.pos_stores set active_until = greatest(active_until, now()) + make_interval(days => p_hari)
  where id = (select m.store_id from public.pos_members m join auth.users u on u.id = m.user_id where lower(u.email) = lower(p_email))
  returning active_until $$;
revoke all on function public.pos_daftar_toko(text,text,integer), public.pos_perpanjang(text,integer),
  public.pos_cek_langganan() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
