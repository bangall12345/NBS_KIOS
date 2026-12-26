-- NBS KIOS: data terpisah per toko. Backup dulu. Jalankan SEKALI di SQL Editor.
begin;
create table public.pos_stores(id uuid primary key default gen_random_uuid(), name text not null, owner_nickname text, created_at timestamptz not null default now());
create table public.pos_members(user_id uuid primary key references auth.users(id) on delete cascade, store_id uuid not null references public.pos_stores(id));
alter table public.pos_stores enable row level security;
alter table public.pos_members enable row level security;

create function public.pos_my_store() returns uuid language sql stable security definer set search_path=public
as $$ select store_id from public.pos_members where user_id=auth.uid() $$;

create policy store_read on public.pos_stores for select to authenticated using (id=public.pos_my_store());
create policy member_read on public.pos_members for select to authenticated using (user_id=auth.uid());
grant select on public.pos_stores, public.pos_members to authenticated;

-- Data lama masuk ke toko pertama, milik admin yang sudah ada
do $$
declare s uuid; t text; p record;
begin
  insert into public.pos_stores(name) values (coalesce((select store_name from public.pos_settings limit 1),'Toko Utama')) returning id into s;
  insert into public.pos_members(user_id,store_id) select distinct user_id,s from public.user_roles where role='admin';
  for p in select tablename,policyname from pg_policies where schemaname='public' and tablename like 'pos\_%' and tablename not in ('pos_stores','pos_members') loop
    execute format('drop policy %I on public.%I',p.policyname,p.tablename);
  end loop;
  foreach t in array array['pos_products','pos_sales','pos_sale_items','pos_expenses','pos_settings','pos_stock_movements'] loop
    execute format('alter table public.%I add column store_id uuid references public.pos_stores(id)',t);
    execute format('update public.%I set store_id=%L',t,s);
    execute format('alter table public.%I alter column store_id set default public.pos_my_store(), alter column store_id set not null',t);
    execute format('create policy toko_sendiri on public.%I for all to authenticated using (store_id=public.pos_my_store() and public.pos_is_admin()) with check (store_id=public.pos_my_store() and public.pos_is_admin())',t);
    execute format('grant select,insert,update,delete on public.%I to authenticated',t);
    execute format('revoke all on public.%I from anon',t);
  end loop;
  -- barcode unik per toko, bukan untuk semua toko
  for p in select i.indexrelid::regclass::text as idx, c.conname from pg_index i
    join pg_attribute a on a.attrelid=i.indrelid and a.attnum=any(i.indkey) and a.attname='barcode'
    left join pg_constraint c on c.conindid=i.indexrelid
    where i.indrelid='public.pos_products'::regclass and i.indisunique and not i.indisprimary loop
    if p.conname is null then execute 'drop index '||p.idx;
    else execute format('alter table public.pos_products drop constraint %I',p.conname); end if;
  end loop;
end $$;
create unique index pos_products_toko_barcode on public.pos_products(store_id,barcode) where barcode is not null and barcode<>'';
alter table public.pos_settings drop constraint pos_settings_pkey, add primary key (store_id);
grant usage on all sequences in schema public to authenticated;

-- Fungsi lama dibuang; sisanya tunduk pada RLS
drop function if exists public.pos_checkout(jsonb,numeric);
drop function if exists public.pos_buat_toko(text);
do $$ declare f record; begin
  for f in select oid::regprocedure as sig from pg_proc where pronamespace='public'::regnamespace
    and proname in ('pos_checkout','pos_void_sale','pos_record_stock_in','pos_adjust_stock','pos_report','pos_buka_bungkus','pos_log_initial_stock') loop
    execute format('alter function %s security invoker',f.sig);
  end loop;
end $$;

create or replace function public.pos_create_store_for_current_user(p_nickname text,p_store_name text)
returns uuid language plpgsql security definer set search_path=public
as $$
declare s uuid;
begin
  if not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null) then raise exception 'Email belum terverifikasi'; end if;
  if public.pos_my_store() is not null then raise exception 'Akun sudah punya toko'; end if;
  if coalesce(length(trim(p_store_name)),0) not between 2 and 60 then raise exception 'Nama toko 2-60 huruf'; end if;
  insert into public.pos_stores(name,owner_nickname) values(trim(p_store_name),left(trim(p_nickname),40)) returning id into s;
  insert into public.pos_members values(auth.uid(),s);
  update public.user_roles set role='admin' where user_id=auth.uid();
  if not found then insert into public.user_roles(user_id,role) values(auth.uid(),'admin'); end if;
  insert into public.pos_settings(id,store_id,store_name) values(1,s,trim(p_store_name));
  return s;
end $$;
revoke all on function public.pos_create_store_for_current_user(text,text) from public, anon;
grant execute on function public.pos_create_store_for_current_user(text,text) to authenticated;
commit;
