# NBS KIOS — Aplikasi Kasir & Stok Barang

## Fitur
- **Kasir:** cari / scan barcode (kamera atau scanner USB/Bluetooth), diskon, uang diterima & kembalian, struk (58/80 mm).
- **Barang:** tambah, edit, nonaktifkan/aktifkan, batas stok menipis.
- **Foto Stok:** foto barang, isi jumlah, langsung masuk stok (barang baru atau lama); foto tampil di kasir.
- **Stok:** stok masuk, koreksi stok (opname/rusak/hilang), riwayat lengkap.
- **Penjualan:** cetak ulang struk, batalkan transaksi (stok kembali, data tidak dihapus).
- **Laporan:** hari ini / 7 hari / bulan ini / pilih tanggal, barang terlaris, per metode bayar, unduh CSV.

## Cara memperbarui (urutannya penting)
1. Backup database Supabase dan repository GitHub.
2. Jalankan seluruh isi `nbs-kios-pos.sql` di Supabase SQL Editor. Data lama tidak dihapus.
   Lalu jalankan `eceran.sql`, kemudian `keamanan.sql` (urutan ini wajib).
3. Upload semua file paket ini (termasuk `icon-192.png` dan `icon-512.png`) ke root repository.
4. **Hapus** dari repository: `script.js`, `style.css`, `components.html`, `login.html`,
   `supabase-migration.sql`, `supabase-stock-sync.sql`.
5. Setelah GitHub Pages selesai deploy, tutup lalu buka lagi aplikasinya di semua perangkat.
6. Lakukan satu transaksi percobaan, lalu batalkan dari Admin → Penjualan.

## Catatan
- Login memerlukan akun admin + Authenticator (MFA).
- Transaksi membutuhkan internet; belum ada mode offline.
- `supabase-config.js` hanya boleh berisi anon/publishable key, jangan pernah service-role key.
- Barang dagangan yang dibeli dicatat di **Stok Masuk**, bukan di Pengeluaran.

## Versi langganan (multi-toko)
Urutan: nbs-kios-pos.sql → eceran.sql → keamanan.sql → multi-toko.sql.
Pelanggan baru: buat user di Authentication > Users, lalu
`select public.pos_daftar_toko('email@contoh.com', 'Nama Toko', 30);`
Perpanjang: `select public.pos_perpanjang('email@contoh.com', 30);`


## Pendaftaran penjual (fitur baru — perlu backend Supabase)
- Halaman pendaftaran: `daftar.html`. Pendaftaran memakai email OTP Supabase Auth; Google OAuth tidak dipakai.
- Setelah OTP valid, penjual mengisi nickname dan nama toko. Frontend memanggil RPC `pos_create_store_for_current_user(p_nickname, p_store_name)` dan memeriksa keanggotaan pada `store_members`.
- **PENTING:** ZIP sumber yang diterima tidak menyertakan `nbs-kios-pos.sql`, `eceran.sql`, `keamanan.sql`, maupun `multi-toko.sql`. Karena itu RPC, tabel keanggotaan, isolasi data/RLS, dan tenant scope belum dapat diverifikasi atau disiapkan dengan aman dari paket ini saja. Jangan publikasikan pendaftaran untuk pengguna umum sebelum migrasi multi-tenant yang sesuai skema database aktif dan diuji.
- Atur Supabase Auth → Email OTP agar template email mengirim kode OTP (bukan hanya magic link), dan tambahkan URL aplikasi ke Redirect URLs.
- Migrasi backend harus memastikan setiap toko memiliki owner, semua tabel POS dan seluruh RPC dibatasi ke `store_id` milik sesi aktif, serta tidak ada hak akses admin platform yang diberikan ke penjual.

## Admin Utama platform (baru)
- Halaman kontrol pusat: `admin-utama.html` (login email/password; akses diverifikasi server melalui `nbs_is_platform_admin()`).
- Mengelola daftar toko dan status aktif/nonaktif; tidak memberikan role Admin Utama kepada pendaftar.
- Fondasi tabel dan RPC: `sql/multi-penjual-admin-utama.sql`.
- Buat akun pemilik di Supabase Auth, lalu jalankan perintah INSERT pada bagian akhir SQL dengan email pemilik Anda. Jangan bagikan akses SQL Editor/service role.
- Admin Utama adalah akun terpisah dari akun penjual. Penjual hanya menjadi owner toko miliknya.

### Peringatan sebelum dipakai publik
Paket ini menambahkan fondasi identitas toko dan panel Admin Utama, tetapi belum mengubah seluruh tabel POS lama (`pos_products`, `pos_sales`, `pos_sale_items`, `pos_stock_movements`, `pos_expenses`, `pos_settings`), RPC POS, serta bucket Storage agar tenant-aware. Karena file migrasi database POS asli tidak disertakan pada ZIP sumber, skema aktualnya belum bisa dipastikan. **Jangan aktifkan pendaftaran publik / mengimpor data penjual sungguhan dulu.** Implementasi produksi wajib menambahkan `store_id` ke semua data POS, menulis ulang seluruh RPC untuk memvalidasi keanggotaan toko, menerapkan RLS pada setiap tabel dan Storage, lalu menguji dua akun toko berbeda untuk memastikan tidak ada kebocoran lintas toko.
