-- NBS KIOS: fondasi identitas multi-penjual dan Admin Utama.
-- Jalankan hanya setelah backup dan setelah memeriksa skema produksi.
-- PENTING: skrip ini TIDAK otomatis menambahkan store_id/RLS ke tabel POS lama.
-- Jangan membuka pendaftaran publik sebelum semua tabel POS, Storage, dan RPC
-- memakai store_id serta kebijakan RLS yang diuji.

create extension if not exists pgcrypto;

create table if not exists public.nbs_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 40),
  created_at timestamptz not null default now()
);
create table if not exists public.nbs_stores (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  slug text not null unique,
  status text not null default 'active' check (status in ('active','suspended')),
  created_at timestamptz not null default now()
);
create table if not exists public.nbs_store_members (
  store_id uuid not null references public.nbs_stores(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','staff')),
  created_at timestamptz not null default now(),
  primary key(store_id,user_id)
);
create table if not exists public.nbs_platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.nbs_profiles enable row level security;
alter table public.nbs_stores enable row level security;
alter table public.nbs_store_members enable row level security;
alter table public.nbs_platform_admins enable row level security;

drop policy if exists nbs_profile_read_self on public.nbs_profiles;
create policy nbs_profile_read_self on public.nbs_profiles for select to authenticated using (user_id=auth.uid());
drop policy if exists nbs_profile_insert_self on public.nbs_profiles;
create policy nbs_profile_insert_self on public.nbs_profiles for insert to authenticated with check (user_id=auth.uid());
drop policy if exists nbs_member_read_self on public.nbs_store_members;
create policy nbs_member_read_self on public.nbs_store_members for select to authenticated using (user_id=auth.uid());
drop policy if exists nbs_store_read_member on public.nbs_stores;
create policy nbs_store_read_member on public.nbs_stores for select to authenticated using (exists(select 1 from public.nbs_store_members m where m.store_id=id and m.user_id=auth.uid()));
-- Tabel Admin Utama tidak memiliki policy baca langsung; akses dilakukan via SECURITY DEFINER RPC.

create or replace function public.nbs_is_platform_admin()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.nbs_platform_admins where user_id=auth.uid()); $$;
revoke all on function public.nbs_is_platform_admin() from public;
grant execute on function public.nbs_is_platform_admin() to authenticated;

create or replace function public.pos_create_store_for_current_user(p_nickname text,p_store_name text)
returns uuid language plpgsql security definer set search_path=public,auth
as $$
declare v_uid uuid:=auth.uid(); v_slug text; v_store uuid;
begin
 if v_uid is null then raise exception 'Sesi login diperlukan'; end if;
 if length(trim(coalesce(p_nickname,''))) not between 1 and 40 then raise exception 'Nickname wajib 1-40 karakter'; end if;
 if length(trim(coalesce(p_store_name,''))) not between 1 and 80 then raise exception 'Nama toko wajib 1-80 karakter'; end if;
 if exists(select 1 from public.nbs_store_members where user_id=v_uid) then raise exception 'Akun ini sudah memiliki toko'; end if;
 insert into public.nbs_profiles(user_id,nickname) values(v_uid,trim(p_nickname)) on conflict(user_id) do update set nickname=excluded.nickname;
 v_slug:=trim(both '-' from regexp_replace(lower(trim(p_store_name)),'[^a-z0-9]+','-','g'));
 if v_slug='' then v_slug:='toko'; end if;
 v_slug:=left(v_slug,45)||'-'||substr(replace(gen_random_uuid()::text,'-',''),1,8);
 insert into public.nbs_stores(name,slug) values(trim(p_store_name),v_slug) returning id into v_store;
 insert into public.nbs_store_members(store_id,user_id,role) values(v_store,v_uid,'owner');
 return v_store;
end; $$;
revoke all on function public.pos_create_store_for_current_user(text,text) from public;
grant execute on function public.pos_create_store_for_current_user(text,text) to authenticated;

create or replace function public.nbs_platform_overview()
returns jsonb language plpgsql stable security definer set search_path=public,auth
as $$
declare v jsonb;
begin
 if not public.nbs_is_platform_admin() then raise exception 'Akses Admin Utama ditolak'; end if;
 select jsonb_build_object(
  'store_count',(select count(*) from public.nbs_stores),
  'active_count',(select count(*) from public.nbs_stores where status='active'),
  'suspended_count',(select count(*) from public.nbs_stores where status='suspended'),
  'seller_count',(select count(distinct user_id) from public.nbs_store_members),
  'stores',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'slug',s.slug,'status',s.status,'created_at',s.created_at,'owner_email',u.email) order by s.created_at desc) from public.nbs_stores s left join public.nbs_store_members m on m.store_id=s.id and m.role='owner' left join auth.users u on u.id=m.user_id),'[]'::jsonb)
 ) into v; return v;
end; $$;
revoke all on function public.nbs_platform_overview() from public;
grant execute on function public.nbs_platform_overview() to authenticated;

create or replace function public.nbs_set_store_status(p_store_id uuid,p_status text)
returns void language plpgsql security definer set search_path=public
as $$
begin
 if not public.nbs_is_platform_admin() then raise exception 'Akses Admin Utama ditolak'; end if;
 if p_status not in ('active','suspended') then raise exception 'Status tidak valid'; end if;
 update public.nbs_stores set status=p_status where id=p_store_id;
 if not found then raise exception 'Toko tidak ditemukan'; end if;
end; $$;
revoke all on function public.nbs_set_store_status(uuid,text) from public;
grant execute on function public.nbs_set_store_status(uuid,text) to authenticated;

-- Setelah akun pemilik dibuat melalui Supabase Auth, daftarkan sebagai satu-satunya
-- Admin Utama dengan mengganti alamat email di bawah. Jalankan manual sekali.
-- insert into public.nbs_platform_admins(user_id)
-- select id from auth.users where lower(email)=lower('EMAIL-PEMILIK-ANDA@CONTOH.COM')
-- on conflict do nothing;
