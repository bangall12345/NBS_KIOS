-- Pendaftaran mandiri. Jalankan SEKALI setelah multi-toko.sql.
create or replace function public.pos_buat_toko(p_nama text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare s uuid; begin
  if not exists(select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null) then
    raise exception 'Email belum terverifikasi'; end if;
  if exists(select 1 from public.pos_members where user_id = auth.uid()) then raise exception 'Akun sudah punya toko'; end if;
  if coalesce(length(trim(p_nama)),0) not between 2 and 60 then raise exception 'Nama toko 2-60 huruf'; end if;
  insert into public.pos_stores(name, active_until) values (trim(p_nama), now() + interval '7 days') returning id into s;
  insert into public.pos_members values (auth.uid(), s);
  insert into public.user_roles(user_id, role) values (auth.uid(), 'admin') on conflict (user_id) do update set role = 'admin';
  insert into public.pos_settings(store_id, store_name) values (s, trim(p_nama));
  return s;
end $$;
revoke all on function public.pos_buat_toko(text) from public, anon;
grant execute on function public.pos_buat_toko(text) to authenticated;
-- Authenticator opsional: wajib hanya bagi akun yang sudah memasangnya.
create or replace function public.pos_is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists(select 1 from public.user_roles where user_id = auth.uid() and role = 'admin')
     and (coalesce(auth.jwt()->>'aal','') = 'aal2'
       or not exists(select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified'));
$$;

notify pgrst, 'reload schema';
