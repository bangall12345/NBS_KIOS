# NBS KIOS — Aplikasi Kasir

Paket sederhana NBS KIOS. Tidak ada folder cadangan atau file SQL DIGIVEX lama.

## Isi
- `index.html`: halaman kasir
- `admin.html`: panel admin
- `pos.js` dan `admin-pos.js`: fungsi kasir dan admin
- `nbs-pos.css`: tampilan aplikasi
- `supabase-config.js`: konfigurasi Supabase
- `nbs-kios-pos.sql`: satu-satunya SQL untuk menambahkan tabel POS

## Sebelum dipakai
1. Periksa URL dan publishable key di `supabase-config.js`.
2. Di Supabase SQL Editor, jalankan `nbs-kios-pos.sql` satu kali saja.
3. Upload semua isi folder ini langsung ke root repository GitHub Pages.

SQL POS menambahkan tabel dengan awalan `pos_`; tidak dimaksudkan untuk menghapus tabel DIGIVEX lama. Tetap lakukan backup database sebelum perubahan database.
