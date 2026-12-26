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
