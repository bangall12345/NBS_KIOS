-- DIGIVEX: stok per item + sinkronisasi stok antar perangkat.
-- Jalankan di Supabase SQL Editor setelah backup. Isi properti "stok" pada JSON items
-- melalui Admin > Produk > Mode JSON, contoh: [{"nama":"86 Diamond","harga":20000,"stok":25}]

alter table public.products replica identity full;
alter table public.orders add column if not exists inventory_reserved boolean not null default false;

create or replace function public.digivex_reserve_item_stock()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_product public.products;
  v_item jsonb;
  v_new_items jsonb;
  v_stock integer;
  v_found boolean := false;
begin
  if new.product_name is null or new.item_name is null then return new; end if;
  select * into v_product from public.products
   where nama = new.product_name for update;
  if not found then return new; end if;

  for v_item in select value from jsonb_array_elements(coalesce(v_product.items, '[]'::jsonb)) loop
    if v_item->>'nama' = new.item_name then
      v_found := true;
      if v_item ? 'stok' then
        v_stock := greatest(0, coalesce((v_item->>'stok')::integer, 0));
        if v_stock < 1 then raise exception 'Stok % sedang habis', new.item_name; end if;
        v_item := jsonb_set(v_item, '{stok}', to_jsonb(v_stock - 1), true);
      end if;
    end if;
    if v_new_items is null then v_new_items := jsonb_build_array(v_item);
    else v_new_items := v_new_items || jsonb_build_array(v_item); end if;
  end loop;
  if not v_found then raise exception 'Item produk tidak ditemukan'; end if;
  if v_new_items is distinct from v_product.items then
    update public.products set items = v_new_items where id = v_product.id;
    new.inventory_reserved := true;
  end if;
  return new;
end $$;

drop trigger if exists digivex_reserve_stock_on_order on public.orders;
create trigger digivex_reserve_stock_on_order
before insert on public.orders
for each row execute function public.digivex_reserve_item_stock();

-- Jika pesanan ditandai Gagal, stok yang sempat dikurangi dikembalikan satu kali.
create or replace function public.digivex_restore_item_stock()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_product public.products;
  v_item jsonb;
  v_items jsonb := '[]'::jsonb;
begin
  if old.status is distinct from new.status and new.status = 'Gagal' and old.inventory_reserved then
    select * into v_product from public.products where nama = new.product_name for update;
    if found then
      for v_item in select value from jsonb_array_elements(coalesce(v_product.items, '[]'::jsonb)) loop
        if v_item->>'nama' = new.item_name and v_item ? 'stok' then
          v_item := jsonb_set(v_item, '{stok}', to_jsonb(greatest(0, coalesce((v_item->>'stok')::integer,0)) + 1), true);
        end if;
        v_items := v_items || jsonb_build_array(v_item);
      end loop;
      update public.products set items = v_items where id = v_product.id;
    end if;
    new.inventory_reserved := false;
  end if;
  return new;
end $$;

drop trigger if exists digivex_restore_stock_on_failed_order on public.orders;
create trigger digivex_restore_stock_on_failed_order
before update of status on public.orders
for each row execute function public.digivex_restore_item_stock();
