do $$ begin if to_regclass('public.pos_members') is not null then raise exception 'Database sudah multi-toko. Jangan jalankan file lama ini.'; end if; end $$;
-- NBS KIOS — skema database kasir (versi 2).
-- Jalankan SELURUH file di Supabase SQL Editor, setelah backup database.
-- Aman dijalankan ulang: tidak menghapus tabel atau data.

begin;

-- ---------- Akses admin ----------
create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null
);
alter table public.user_roles enable row level security;
drop policy if exists "nbs role read own" on public.user_roles;
create policy "nbs role read own" on public.user_roles
  for select to authenticated using (user_id = auth.uid());
grant select on public.user_roles to authenticated;

create or replace function public.pos_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.user_roles where user_id = auth.uid() and role = 'admin')
     and coalesce(auth.jwt()->>'aal','') = 'aal2';
$$;
revoke all on function public.pos_is_admin() from public;
grant execute on function public.pos_is_admin() to authenticated;

-- ---------- Tabel ----------
create table if not exists public.pos_products (
  id uuid primary key default gen_random_uuid(), name text not null, category text not null,
  barcode text unique, stock integer not null default 0 check (stock >= 0),
  cost_price numeric(14,2) not null default 0 check (cost_price >= 0),
  sell_price numeric(14,2) not null check (sell_price > 0), active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.pos_products add column if not exists min_stock integer not null default 5;

create table if not exists public.pos_sales (
  id uuid primary key default gen_random_uuid(), sale_number bigint generated always as identity unique,
  cashier_id uuid references auth.users(id) on delete set null, customer_name text,
  payment_method text not null check (payment_method in ('Tunai','QRIS','Transfer','Debit')),
  total numeric(14,2) not null default 0, cost_total numeric(14,2) not null default 0,
  profit numeric(14,2) not null default 0, created_at timestamptz not null default now()
);
alter table public.pos_sales
  add column if not exists discount numeric(14,2) not null default 0,
  add column if not exists paid numeric(14,2),
  add column if not exists change_due numeric(14,2) not null default 0,
  add column if not exists client_ref uuid,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id) on delete set null,
  add column if not exists void_reason text;
create unique index if not exists pos_sales_client_ref_idx on public.pos_sales(client_ref);
create index if not exists pos_sales_created_at_idx on public.pos_sales(created_at desc);

create table if not exists public.pos_sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.pos_sales(id) on delete restrict,
  product_id uuid references public.pos_products(id) on delete set null,
  product_name text not null, quantity integer not null check (quantity > 0),
  unit_cost numeric(14,2) not null, unit_price numeric(14,2) not null,
  line_total numeric(14,2) not null, line_profit numeric(14,2) not null
);
create index if not exists pos_sale_items_sale_idx on public.pos_sale_items(sale_id);

create table if not exists public.pos_expenses (
  id uuid primary key default gen_random_uuid(), name text not null,
  amount numeric(14,2) not null check (amount > 0), note text,
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
alter table public.pos_expenses alter column created_by set default auth.uid();

create table if not exists public.pos_stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.pos_products(id) on delete set null,
  product_name text not null,
  movement_type text not null,
  quantity integer not null check (quantity > 0),
  supplier text, note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.pos_stock_movements drop constraint if exists pos_stock_movements_movement_type_check;
alter table public.pos_stock_movements add constraint pos_stock_movements_movement_type_check
  check (movement_type in ('Masuk','Penjualan','Penyesuaian','Batal'));
alter table public.pos_stock_movements add column if not exists stock_after integer;
create index if not exists pos_stock_movements_created_idx on public.pos_stock_movements(created_at desc);

-- Nama/alamat toko untuk struk (hanya satu baris).
create table if not exists public.pos_settings (
  id integer primary key default 1 check (id = 1),
  store_name text not null default 'NBS KIOS',
  address text, phone text,
  footer text default 'Terima kasih telah berbelanja.'
);
insert into public.pos_settings(id) values (1) on conflict (id) do nothing;

-- ---------- Keamanan (RLS) ----------
alter table public.pos_products enable row level security;
alter table public.pos_sales enable row level security;
alter table public.pos_sale_items enable row level security;
alter table public.pos_expenses enable row level security;
alter table public.pos_stock_movements enable row level security;
alter table public.pos_settings enable row level security;

drop policy if exists "nbs pos products read" on public.pos_products;
drop policy if exists "nbs pos products manage" on public.pos_products;
create policy "nbs pos products manage" on public.pos_products for all to authenticated
  using (public.pos_is_admin()) with check (public.pos_is_admin());
drop policy if exists "nbs pos sales read" on public.pos_sales;
create policy "nbs pos sales read" on public.pos_sales for select to authenticated using (public.pos_is_admin());
drop policy if exists "nbs pos items read" on public.pos_sale_items;
create policy "nbs pos items read" on public.pos_sale_items for select to authenticated using (public.pos_is_admin());
drop policy if exists "nbs pos expenses manage" on public.pos_expenses;
create policy "nbs pos expenses manage" on public.pos_expenses for all to authenticated
  using (public.pos_is_admin()) with check (public.pos_is_admin());
drop policy if exists "nbs pos stock movements read" on public.pos_stock_movements;
create policy "nbs pos stock movements read" on public.pos_stock_movements
  for select to authenticated using (public.pos_is_admin());
drop policy if exists "nbs pos settings manage" on public.pos_settings;
create policy "nbs pos settings manage" on public.pos_settings for all to authenticated
  using (public.pos_is_admin()) with check (public.pos_is_admin());

revoke all on public.pos_products, public.pos_sales, public.pos_sale_items, public.pos_expenses,
  public.pos_stock_movements, public.pos_settings from anon, public;
grant select, insert, update on public.pos_products to authenticated;
grant select on public.pos_sales, public.pos_sale_items, public.pos_stock_movements to authenticated;
grant select, insert, delete on public.pos_expenses to authenticated;
grant select, insert, update on public.pos_settings to authenticated;

-- ---------- Stok awal barang baru ikut tercatat ----------
create or replace function public.pos_log_initial_stock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stock > 0 then
    insert into public.pos_stock_movements(product_id,product_name,movement_type,quantity,stock_after,note,created_by)
    values (new.id,new.name,'Masuk',new.stock,new.stock,'Stok awal barang baru',auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists pos_products_initial_stock on public.pos_products;
create trigger pos_products_initial_stock after insert on public.pos_products
  for each row execute function public.pos_log_initial_stock();

-- ---------- Transaksi ----------
drop function if exists public.pos_create_sale(jsonb,text,text);

-- Harga selalu diambil server. p_client_ref mencegah transaksi ganda saat koneksi putus lalu dicoba lagi.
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
create or replace function public.pos_void_sale(p_sale_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_sale public.pos_sales; v_line record; v_stock integer;
begin
  if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses admin diperlukan'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'Alasan pembatalan wajib diisi'; end if;
  select * into v_sale from public.pos_sales where id = p_sale_id for update;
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

-- ---------- Stok ----------
create or replace function public.pos_record_stock_in(
  p_product_id uuid, p_quantity integer, p_cost_price numeric default null,
  p_supplier text default null, p_note text default null
) returns table(product_name text, new_stock integer)
language plpgsql security definer set search_path = public as $$
declare v_product public.pos_products;
begin
  if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses admin diperlukan'; end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then raise exception 'Jumlah stok tidak valid'; end if;
  if p_cost_price is not null and p_cost_price < 0 then raise exception 'Harga modal tidak valid'; end if;
  update public.pos_products set stock = stock + p_quantity, cost_price = coalesce(p_cost_price, cost_price), updated_at = now()
    where id = p_product_id and active returning * into v_product;
  if not found then raise exception 'Barang tidak ditemukan atau nonaktif'; end if;
  insert into public.pos_stock_movements(product_id,product_name,movement_type,quantity,stock_after,supplier,note,created_by)
  values (v_product.id, v_product.name, 'Masuk', p_quantity, v_product.stock, nullif(trim(p_supplier),''), nullif(trim(p_note),''), auth.uid());
  return query select v_product.name, v_product.stock;
end $$;

-- Koreksi stok (stok opname, barang rusak/kedaluwarsa/hilang).
create or replace function public.pos_adjust_stock(p_product_id uuid, p_new_stock integer, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_product public.pos_products;
begin
  if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses admin diperlukan'; end if;
  if p_new_stock is null or p_new_stock < 0 or p_new_stock > 1000000 then raise exception 'Jumlah stok tidak valid'; end if;
  if nullif(trim(p_reason),'') is null then raise exception 'Alasan koreksi wajib diisi'; end if;
  select * into v_product from public.pos_products where id = p_product_id for update;
  if not found then raise exception 'Barang tidak ditemukan'; end if;
  if v_product.stock = p_new_stock then raise exception 'Stok sudah sama, tidak ada yang diubah'; end if;
  update public.pos_products set stock = p_new_stock, updated_at = now() where id = p_product_id;
  insert into public.pos_stock_movements(product_id,product_name,movement_type,quantity,stock_after,note,created_by)
  values (v_product.id, v_product.name, 'Penyesuaian', abs(p_new_stock - v_product.stock), p_new_stock,
          trim(p_reason) || ' (' || v_product.stock || ' → ' || p_new_stock || ')', auth.uid());
end $$;

-- ---------- Laporan (dihitung di server, jadi tidak terpotong batas 1000 baris) ----------
create or replace function public.pos_report(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses admin diperlukan'; end if;
  with s as (
    select * from public.pos_sales where voided_at is null
      and (p_from is null or created_at >= p_from) and (p_to is null or created_at < p_to)
  ), e as (
    select coalesce(sum(amount),0) as expense from public.pos_expenses
     where (p_from is null or created_at >= p_from) and (p_to is null or created_at < p_to)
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

revoke all on function public.pos_checkout(jsonb,text,uuid,text,numeric,numeric,numeric),
  public.pos_void_sale(uuid,text), public.pos_record_stock_in(uuid,integer,numeric,text,text),
  public.pos_adjust_stock(uuid,integer,text), public.pos_report(timestamptz,timestamptz),
  public.pos_log_initial_stock() from public, anon;
grant execute on function public.pos_checkout(jsonb,text,uuid,text,numeric,numeric,numeric),
  public.pos_void_sale(uuid,text), public.pos_record_stock_in(uuid,integer,numeric,text,text),
  public.pos_adjust_stock(uuid,integer,text), public.pos_report(timestamptz,timestamptz) to authenticated;

-- ---------- Foto barang ----------
alter table public.pos_products add column if not exists image_url text;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pos-images', 'pos-images', true, 1048576, array['image/jpeg'])
on conflict (id) do nothing;
drop policy if exists "nbs pos images upload" on storage.objects;
create policy "nbs pos images upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'pos-images' and public.pos_is_admin());

-- ---------- Realtime ----------
alter table public.pos_products replica identity full;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='pos_products') then
    alter publication supabase_realtime add table public.pos_products;
  end if;
end $$;

commit;

-- Admin pertama (sekali saja): buat user di Authentication > Users, lalu jalankan dengan UUID-nya:
-- insert into public.user_roles (user_id, role) values ('UUID_USER', 'admin');
