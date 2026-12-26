do $$ begin if to_regclass('public.pos_members') is not null then raise exception 'Database sudah multi-toko. Jangan jalankan file lama ini.'; end if; end $$;
-- NBS KIOS — penguatan keamanan.
-- Jalankan SETELAH nbs-kios-pos.sql dan eceran.sql. Ulangi setiap kali kedua file itu dijalankan lagi.
-- Tidak menghapus data.
begin;

alter table public.pos_products
  add column if not exists image_url text,
  add column if not exists pack_id uuid references public.pos_products(id) on delete set null,
  add column if not exists pack_size integer check (pack_size between 2 and 100);

-- 1. Hak akses seminimal mungkin. Stok hanya bisa berubah lewat fungsi resmi.
revoke all on public.user_roles, public.pos_products, public.pos_sales, public.pos_sale_items,
  public.pos_expenses, public.pos_stock_movements, public.pos_settings from anon, public, authenticated;
grant select on public.user_roles, public.pos_sales, public.pos_sale_items, public.pos_stock_movements to authenticated;
grant select, insert on public.pos_products to authenticated;
grant update (name, category, barcode, min_stock, cost_price, sell_price, active, updated_at,
  image_url, pack_id, pack_size) on public.pos_products to authenticated;
grant select, insert, delete on public.pos_expenses to authenticated;
grant select, insert, update on public.pos_settings to authenticated;

-- 2. Catatan audit: perubahan harga/status barang dan pengeluaran yang dihapus.
create table if not exists public.pos_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid default auth.uid(),
  action text not null,
  old_data jsonb,
  new_data jsonb
);
alter table public.pos_audit enable row level security;
revoke all on public.pos_audit from anon, public, authenticated;
grant select on public.pos_audit to authenticated;
drop policy if exists "nbs audit read" on public.pos_audit;
create policy "nbs audit read" on public.pos_audit for select to authenticated using (public.pos_is_admin());

create or replace function public.pos_catat_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.pos_audit(action, old_data, new_data)
  values (tg_table_name || ' ' || tg_op, to_jsonb(old), case when tg_op = 'UPDATE' then to_jsonb(new) end);
  return null;
end $$;
revoke all on function public.pos_catat_audit() from public, anon, authenticated;

drop trigger if exists pos_products_audit on public.pos_products;
create trigger pos_products_audit after update on public.pos_products for each row
  when (old.sell_price is distinct from new.sell_price or old.cost_price is distinct from new.cost_price
     or old.active is distinct from new.active or old.name is distinct from new.name)
  execute function public.pos_catat_audit();
drop trigger if exists pos_expenses_audit on public.pos_expenses;
create trigger pos_expenses_audit after delete on public.pos_expenses for each row
  execute function public.pos_catat_audit();

-- 3. Fungsi berhak tinggi: cegah pembajakan lewat tabel sementara.
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'pos\_%' and p.prosecdef
  loop execute format('alter function %s set search_path = public, pg_temp', f); end loop;
end $$;

notify pgrst, 'reload schema';
commit;
