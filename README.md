# NBS KIOS

Toko top-up (HTML/CSS/JS + Supabase, pembayaran QRIS manual). Pembeli bisa checkout **tanpa login**; login hanya opsional.

## Struktur
- Root: `index.html`, `login.html`, `admin.html`, `components.html`, `style.css`, `script.js`, `supabase-config.js`, `service-worker.js`, `manifest.json`, `assets/`
- `supabase/sql/` — migrasi database, jalankan berurutan (01 → 08). `09` hanya saat go-live.

> Bila hosting menyajikan seluruh repo dari root (mis. GitHub Pages), folder `supabase/` ikut bisa diunduh. Itu bukan rahasia (keamanan ada di RLS), tapi lebih rapi bila yang dideploy hanya file web di root.

## Pasang dari nol
1. Backup database. Cocokkan URL & publishable key di `supabase-config.js` (Settings > API).
2. SQL Editor: jalankan `supabase/sql/01` … `08` berurutan.
3. Buat akun admin di Authentication > Users, lalu `insert into public.user_roles (user_id, role) values ('<UUID>', 'admin');`
4. Buka `admin.html`, login, daftarkan TOTP (wajib; database juga mewajibkan MFA setelah `08`).

## Pengaturan di Dashboard Supabase (tidak bisa lewat kode)
- Authentication: aktifkan konfirmasi email, CAPTCHA (Turnstile/hCaptcha), minimum password ≥ 10.
- Auth > Multi-Factor: pastikan TOTP aktif.
- Database > Extensions: `pg_cron` (opsional) untuk menjadwalkan `expire_stale_orders()` (contoh ada di `08`).

## Keamanan — ringkas
- Harga/modal selalu dari database (`create_guest_order`); pesanan tamu dibuka dengan `id + token` rahasia; ada batas per WA dan per IP (hash).
- RLS aktif di orders, products, profiles, user_roles, chat_messages. Bucket foto tidak bisa di-list publik. Admin = role `admin` + MFA (aal2).
- CSP dipasang lewat `<meta>` di 3 halaman. `script-src` masih butuh `'unsafe-inline'` karena ada handler/skrip inline.

## Yang masih manual
- **SRI untuk supabase-js** (versi sudah dikunci 2.119.2). Hitung hash lalu tambahkan `integrity="sha384-..." crossorigin="anonymous"` pada tag `<script>` di `index.html`, `login.html`, `admin.html`:
  `curl -s https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2 | openssl dgst -sha384 -binary | openssl base64 -A`
- Halaman invoice tamu memakai token di tautan; jangan dibagikan ke orang lain.
- Pola ID tujuan saat ini hanya angka (cocok untuk game ID). Untuk Steam/Roblox/pulsa, ubah regex di `create_guest_order`.

## Aplikasi Android
- Repository ini sudah disiapkan untuk membangun APK melalui GitHub Actions: tab **Actions** → **Build NBS KIOS APK** → **Run workflow**.
- Setelah selesai, unduh artifact `NBS KIOS-STORE-APK` dari hasil workflow. APK debug dapat dipasang langsung di Android (aktifkan izin instalasi dari sumber ini).
- Aplikasi Android memakai situs NBS KIOS yang sudah di-host di GitHub Pages; koneksi internet diperlukan. Perubahan situs yang dipublikasikan akan tampil di aplikasi.

## Stok bersama (opsional, perlu aktivasi database)
- Jalankan `supabase-stock-sync.sql` di Supabase SQL Editor setelah backup.
- Saat mengedit item produk di Admin → Produk → Mode JSON, tambahkan `"stok": 25` pada setiap item.
- Contoh: `[{"nama":"86 Diamond","harga":20000,"stok":25}]`.
- Stok berkurang atomik saat pesanan dibuat, dan dikembalikan saat status pesanan diubah menjadi `Gagal`. Item lama tanpa properti `stok` tetap dianggap tidak dibatasi sampai admin menambahkan jumlah stok.
- Supabase Realtime harus diaktifkan untuk tabel `products` (Database → Publications → supabase_realtime). Perubahan katalog/stok lalu diperbarui pada semua aplikasi yang sedang online.
