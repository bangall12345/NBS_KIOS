-- NBS KIOS POS: migrasi tambahan yang TIDAK mengubah atau menghapus tabel DIGIVEX lama.
-- Backup database sebelum menjalankan. Jalankan file ini satu kali di Supabase SQL Editor.
create table if not exists public.pos_products (
 id uuid primary key default gen_random_uuid(), name text not null, category text not null,
 barcode text unique, stock integer not null default 0 check(stock>=0),
 cost_price numeric(14,2) not null default 0 check(cost_price>=0),
 sell_price numeric(14,2) not null check(sell_price>0), active boolean not null default true,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.pos_sales (
 id uuid primary key default gen_random_uuid(), sale_number bigint generated always as identity unique,
 cashier_id uuid references auth.users(id) on delete set null, customer_name text,
 payment_method text not null check(payment_method in ('Tunai','QRIS','Transfer','Debit')),
 total numeric(14,2) not null default 0, cost_total numeric(14,2) not null default 0,
 profit numeric(14,2) not null default 0, created_at timestamptz not null default now()
);
create table if not exists public.pos_sale_items (
 id uuid primary key default gen_random_uuid(), sale_id uuid not null references public.pos_sales(id) on delete restrict,
 product_id uuid references public.pos_products(id) on delete set null,
 product_name text not null, quantity integer not null check(quantity>0),
 unit_cost numeric(14,2) not null, unit_price numeric(14,2) not null,
 line_total numeric(14,2) not null, line_profit numeric(14,2) not null
);
create table if not exists public.pos_expenses (
 id uuid primary key default gen_random_uuid(), name text not null,
 amount numeric(14,2) not null check(amount>0), note text,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
create index if not exists pos_sales_created_at_idx on public.pos_sales(created_at desc);
create index if not exists pos_sale_items_sale_idx on public.pos_sale_items(sale_id);
create index if not exists pos_products_name_idx on public.pos_products(name);
create or replace function public.pos_is_admin() returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.user_roles where user_id=auth.uid() and role='admin')
 and coalesce(auth.jwt()->>'aal','')='aal2'; $$;
revoke all on function public.pos_is_admin() from public; grant execute on function public.pos_is_admin() to authenticated;
alter table public.pos_products enable row level security;
alter table public.pos_sales enable row level security;
alter table public.pos_sale_items enable row level security;
alter table public.pos_expenses enable row level security;
drop policy if exists "nbs pos products read" on public.pos_products;
create policy "nbs pos products read" on public.pos_products for select to authenticated using(public.pos_is_admin());
drop policy if exists "nbs pos products manage" on public.pos_products;
create policy "nbs pos products manage" on public.pos_products for all to authenticated using(public.pos_is_admin()) with check(public.pos_is_admin());
drop policy if exists "nbs pos sales read" on public.pos_sales;
create policy "nbs pos sales read" on public.pos_sales for select to authenticated using(public.pos_is_admin());
drop policy if exists "nbs pos items read" on public.pos_sale_items;
create policy "nbs pos items read" on public.pos_sale_items for select to authenticated using(public.pos_is_admin());
drop policy if exists "nbs pos expenses manage" on public.pos_expenses;
create policy "nbs pos expenses manage" on public.pos_expenses for all to authenticated using(public.pos_is_admin()) with check(public.pos_is_admin());
create or replace function public.pos_create_sale(p_items jsonb,p_payment_method text,p_customer_name text default null)
returns table(sale_id uuid,sale_number bigint,total numeric,cost_total numeric,profit numeric)
language plpgsql security definer set search_path=public as $$
declare v_sale public.pos_sales; v_line jsonb; v_product public.pos_products; v_qty integer; v_total numeric:=0; v_cost numeric:=0;
begin
 if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses kasir ditolak'; end if;
 if p_payment_method not in ('Tunai','QRIS','Transfer','Debit') then raise exception 'Metode pembayaran tidak valid'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Keranjang kosong'; end if;
 insert into public.pos_sales(cashier_id,customer_name,payment_method) values(auth.uid(),nullif(trim(p_customer_name),''),p_payment_method) returning * into v_sale;
 for v_line in select value from jsonb_array_elements(p_items) loop
   v_qty:=(v_line->>'quantity')::integer;
   if v_qty<1 or v_qty>10000 then raise exception 'Jumlah barang tidak valid'; end if;
   select * into v_product from public.pos_products where id=(v_line->>'product_id')::uuid and active=true for update;
   if not found then raise exception 'Barang tidak ditemukan atau nonaktif'; end if;
   if v_product.stock<v_qty then raise exception 'Stok % tidak mencukupi (tersisa %)',v_product.name,v_product.stock; end if;
   update public.pos_products set stock=stock-v_qty,updated_at=now() where id=v_product.id;
   insert into public.pos_sale_items(sale_id,product_id,product_name,quantity,unit_cost,unit_price,line_total,line_profit)
   values(v_sale.id,v_product.id,v_product.name,v_qty,v_product.cost_price,v_product.sell_price,v_product.sell_price*v_qty,(v_product.sell_price-v_product.cost_price)*v_qty);
   v_total:=v_total+v_product.sell_price*v_qty; v_cost:=v_cost+v_product.cost_price*v_qty;
 end loop;
 update public.pos_sales set total=v_total,cost_total=v_cost,profit=v_total-v_cost where id=v_sale.id;
 return query select v_sale.id,v_sale.sale_number,v_total,v_cost,v_total-v_cost;
end $$;
revoke all on function public.pos_create_sale(jsonb,text,text) from public,anon;
grant execute on function public.pos_create_sale(jsonb,text,text) to authenticated;
alter table public.pos_products replica identity full;
do $$ begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='pos_products') then
  alter publication supabase_realtime add table public.pos_products;
 end if;
end $$;

-- FITUR TAMBAHAN: pencatatan stok masuk dan riwayat stok.
-- Aman dijalankan ulang; tidak menghapus tabel atau data DIGIVEX lama.
create table if not exists public.pos_stock_movements (
 id uuid primary key default gen_random_uuid(),
 product_id uuid references public.pos_products(id) on delete set null,
 product_name text not null,
 movement_type text not null check (movement_type in ('Masuk','Penjualan','Penyesuaian')),
 quantity integer not null check (quantity > 0),
 supplier text,
 note text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
create index if not exists pos_stock_movements_created_idx on public.pos_stock_movements(created_at desc);
create index if not exists pos_stock_movements_product_idx on public.pos_stock_movements(product_id);
alter table public.pos_stock_movements enable row level security;
drop policy if exists "nbs pos stock movements read" on public.pos_stock_movements;
create policy "nbs pos stock movements read" on public.pos_stock_movements
 for select to authenticated using (public.pos_is_admin());
revoke all on public.pos_stock_movements from anon, public;
grant select on public.pos_stock_movements to authenticated;

create or replace function public.pos_record_stock_in(
 p_product_id uuid, p_quantity integer, p_cost_price numeric default null,
 p_supplier text default null, p_note text default null
) returns table(product_name text, new_stock integer)
language plpgsql security definer set search_path=public as $$
declare v_product public.pos_products;
begin
 if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses admin diperlukan'; end if;
 if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then raise exception 'Jumlah stok tidak valid'; end if;
 select * into v_product from public.pos_products where id=p_product_id and active=true for update;
 if not found then raise exception 'Barang tidak ditemukan atau nonaktif'; end if;
 if p_cost_price is not null and p_cost_price < 0 then raise exception 'Harga modal tidak valid'; end if;
 update public.pos_products
 set stock=stock+p_quantity,
     cost_price=coalesce(p_cost_price,cost_price),
     updated_at=now()
 where id=p_product_id returning * into v_product;
 insert into public.pos_stock_movements(product_id,product_name,movement_type,quantity,supplier,note,created_by)
 values(v_product.id,v_product.name,'Masuk',p_quantity,nullif(trim(p_supplier),''),nullif(trim(p_note),''),auth.uid());
 return query select v_product.name,v_product.stock;
end $$;
revoke all on function public.pos_record_stock_in(uuid,integer,numeric,text,text) from public, anon;
grant execute on function public.pos_record_stock_in(uuid,integer,numeric,text,text) to authenticated;

-- Catat pengurangan stok otomatis sebagai pergerakan jenis Penjualan.
create or replace function public.pos_create_sale(p_items jsonb,p_payment_method text,p_customer_name text default null)
returns table(sale_id uuid,sale_number bigint,total numeric,cost_total numeric,profit numeric)
language plpgsql security definer set search_path=public as $$
declare v_sale public.pos_sales; v_line jsonb; v_product public.pos_products; v_qty integer; v_total numeric:=0; v_cost numeric:=0;
begin
 if auth.uid() is null or not public.pos_is_admin() then raise exception 'Akses kasir ditolak'; end if;
 if p_payment_method not in ('Tunai','QRIS','Transfer','Debit') then raise exception 'Metode pembayaran tidak valid'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Keranjang kosong'; end if;
 insert into public.pos_sales(cashier_id,customer_name,payment_method) values(auth.uid(),nullif(trim(p_customer_name),''),p_payment_method) returning * into v_sale;
 for v_line in select value from jsonb_array_elements(p_items) loop
   v_qty:=(v_line->>'quantity')::integer;
   if v_qty<1 or v_qty>10000 then raise exception 'Jumlah barang tidak valid'; end if;
   select * into v_product from public.pos_products where id=(v_line->>'product_id')::uuid and active=true for update;
   if not found then raise exception 'Barang tidak ditemukan atau nonaktif'; end if;
   if v_product.stock<v_qty then raise exception 'Stok % tidak mencukupi (tersisa %)',v_product.name,v_product.stock; end if;
   update public.pos_products set stock=stock-v_qty,updated_at=now() where id=v_product.id;
   insert into public.pos_sale_items(sale_id,product_id,product_name,quantity,unit_cost,unit_price,line_total,line_profit)
   values(v_sale.id,v_product.id,v_product.name,v_qty,v_product.cost_price,v_product.sell_price,v_product.sell_price*v_qty,(v_product.sell_price-v_product.cost_price)*v_qty);
   insert into public.pos_stock_movements(product_id,product_name,movement_type,quantity,note,created_by)
   values(v_product.id,v_product.name,'Penjualan',v_qty,'Penjualan kasir #'||v_sale.sale_number,auth.uid());
   v_total:=v_total+v_product.sell_price*v_qty; v_cost:=v_cost+v_product.cost_price*v_qty;
 end loop;
 update public.pos_sales set total=v_total,cost_total=v_cost,profit=v_total-v_cost where id=v_sale.id;
 return query select v_sale.id,v_sale.sale_number,v_total,v_cost,v_total-v_cost;
end $$;
revoke all on function public.pos_create_sale(jsonb,text,text) from public,anon;
grant execute on function public.pos_create_sale(jsonb,text,text) to authenticated;

do $$ begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='pos_stock_movements') then
  alter publication supabase_realtime add table public.pos_stock_movements;
 end if;
end $$;
