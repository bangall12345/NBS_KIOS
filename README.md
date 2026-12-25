# NBS KIOS — Aplikasi Kasir & Stok Barang

Paket sederhana tanpa folder cadangan.

## Fitur
- Kasir, keranjang, metode pembayaran dan struk.
- Tambah/edit barang, kategori, barcode, harga modal dan harga jual.
- Stok masuk dengan jumlah, harga modal opsional, pemasok dan catatan.
- Stok berkurang otomatis setelah transaksi berhasil.
- Riwayat pergerakan stok, penjualan, pengeluaran dan laporan.
- Sinkronisasi produk/stok melalui Supabase Realtime.

## Update GitHub Pages
1. Backup file repository yang sedang aktif.
2. Upload dan timpa file dari paket ini ke root repository (jangan buat folder bertingkat).
3. Tunggu GitHub Pages selesai deploy.

## Update Supabase
Jalankan `nbs-kios-pos.sql` di SQL Editor. Skrip ini memakai `CREATE TABLE IF NOT EXISTS`, menambah tabel `pos_stock_movements` dan fungsi stok masuk, serta memperbarui fungsi transaksi agar penjualan tercatat di riwayat stok. Skrip tidak menghapus tabel atau data DIGIVEX lama. Jalankan setelah backup database.

## Catatan penting
- Login admin masih memerlukan akun admin dan MFA/Authenticator (AAL2), sesuai pengaturan keamanan saat ini.
- Barang baru bisa dibuat dari Admin → Barang → Tambah Barang.
- Barang datang lagi dicatat dari Admin → Stok Masuk. Jangan mengedit stok barang lama melalui form edit; perubahan stok lama dilakukan lewat Stok Masuk agar tercatat.
- Pastikan `supabase-config.js` berisi URL dan anon key proyek Supabase milik sendiri. Jangan pernah memasukkan service-role key ke browser.
- Tes transaksi dengan barang contoh sebelum dipakai untuk penjualan sungguhan.
