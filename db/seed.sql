-- ============================================================
-- DATA AWAL (SEED) - DISALIN PERSIS DARI src/pengaturan.ts & src/dataContoh.ts
-- ============================================================
-- Jalankan dengan:
--   npx wrangler d1 execute toko-grosir-db --local --file=./db/seed.sql
--   npx wrangler d1 execute toko-grosir-db --remote --file=./db/seed.sql

PRAGMA foreign_keys = ON;

-- 1. Pengaturan Toko (dari src/pengaturan.ts)
INSERT OR IGNORE INTO pengaturan_toko (
  id,
  nama_toko,
  slogan,
  nomor_whatsapp,
  telepon_tampil,
  email,
  alamat,
  area_antar,
  jam_buka,
  ongkir_standar,
  minimal_gratis_ongkir,
  sapaan_whatsapp_cepat,
  catatan_contoh
) VALUES (
  'utama',
  'Toko Grosir Contoh',
  'Sembako lengkap harga grosir bertingkat untuk warung, rumah makan, dan kebutuhan rumah.',
  '6281234567890',
  '0812-3456-7890 (contoh)',
  'halo@tokogrosircontoh.id',
  'Jl. Pasar Baru Raya No. 18, Kecamatan Contoh, Kota Contoh 12345',
  'Area dalam kota (radius maksimal 10 km dari gudang contoh)',
  'Senin – Sabtu, 07.00 – 17.00 WIB (Minggu 08.00 – 13.00 WIB)',
  15000,
  500000,
  'Halo, saya ingin bertanya stok dan harga grosir terbaru di Toko Grosir Contoh.',
  'Semua harga, stok, alamat, merek, dan ulasan di website ini adalah data contoh untuk simulasi.'
);

-- 2. Kategori Produk (dari DAFTAR_KATEGORI di src/dataContoh.ts)
INSERT OR IGNORE INTO kategori (id, nama, ringkas, gambar, urutan, aktif) VALUES
  ('semua', 'Semua', 'Seluruh produk', '/src/assets/images/gudang.jpg', 0, 1),
  ('beras', 'Beras', 'Karung 5–25 kg', '/src/assets/images/beras.jpg', 1, 1),
  ('minyak', 'Minyak Goreng', 'Botol & pouch', '/src/assets/images/minyak.jpg', 2, 1),
  ('gula', 'Gula Pasir', 'Kilogram & zak', '/src/assets/images/gula.jpg', 3, 1),
  ('telur', 'Telur', 'Tray segar', '/src/assets/images/telur.jpg', 4, 1),
  ('tepung', 'Tepung', 'Terigu serbaguna', '/src/assets/images/tepung.jpg', 5, 1),
  ('mi', 'Mi Instan', 'Per dus grosir', '/src/assets/images/mi-instan.jpg', 6, 1),
  ('kopi', 'Kopi', 'Bubuk & sachet', '/src/assets/images/kopi.jpg', 7, 1),
  ('sabun', 'Sabun & Deterjen', 'Kebersihan rumah', '/src/assets/images/sabun.jpg', 8, 1);

-- 3. Produk (dari DAFTAR_PRODUK di src/dataContoh.ts)
INSERT OR IGNORE INTO produk (
  id, nama, kategori_id, merek, satuan, isi_kemasan,
  minimal_order, status_stok, sisa_stok, batas_stok_menipis,
  harga_eceran, gambar, deskripsi, unggulan, aktif, urutan
) VALUES
  (
    'beras-pulen-25kg',
    'Beras Pulen Medium',
    'beras',
    'Cap Padi Contoh',
    'karung',
    '1 karung (25 kg)',
    1,
    'tersedia',
    42,
    10,
    325000,
    '/src/assets/images/beras.jpg',
    'Beras pulen putih bersih dengan butiran utuh dan wangi alami. Cocok untuk warung makan, katering, dan stok sembako keluarga.',
    1,
    1,
    1
  ),
  (
    'minyak-goreng-dus',
    'Minyak Goreng Sawit Jernih',
    'minyak',
    'Surya Emas Contoh',
    'dus',
    '1 dus (12 liter · 6 pouch × 2 L)',
    1,
    'tersedia',
    36,
    10,
    216000,
    '/src/assets/images/minyak.jpg',
    'Minyak goreng kelapa sawit dua kali penyaringan, warna kuning jernih dan tidak mudah menghitam saat menggoreng berulang.',
    1,
    1,
    2
  ),
  (
    'gula-pasir-kg',
    'Gula Pasir Putih Kristal',
    'gula',
    'Tebu Manis Contoh',
    'kg',
    'Kemasan rapat 1 kg',
    2,
    'tersedia',
    120,
    10,
    17500,
    '/src/assets/images/gula.jpg',
    'Gula tebu kristal putih kering, mudah larut untuk minuman warung kopi, adonan kue, maupun kebutuhan dapur harian.',
    0,
    1,
    3
  ),
  (
    'telur-ayam-tray',
    'Telur Ayam Negeri Segar',
    'telur',
    'Farm Lokal Contoh',
    'tray',
    '1 tray (30 butir · ±1,9 kg)',
    1,
    'menipis',
    8,
    10,
    56000,
    '/src/assets/images/telur.jpg',
    'Telur ayam pilihan sortiran harian, cangkang bersih dan tebal. Dipacking rapi menggunakan tray karton agar aman diantar.',
    0,
    1,
    4
  ),
  (
    'tepung-terigu-kg',
    'Tepung Terigu Serbaguna',
    'tepung',
    'Gandum Harum Contoh',
    'kg',
    'Kemasan kertas 1 kg',
    2,
    'tersedia',
    95,
    10,
    12500,
    '/src/assets/images/tepung.jpg',
    'Tepung terigu protein sedang, halus dan tidak menggumpal. Cocok untuk gorengan, roti rumahan, dan adonan jajanan pasar.',
    0,
    1,
    5
  ),
  (
    'mi-instan-dus',
    'Mi Instan Goreng & Kuah Campur',
    'mi',
    'Rasa Nusantara Contoh',
    'dus',
    '1 dus (40 bungkus)',
    1,
    'tersedia',
    54,
    10,
    118000,
    '/src/assets/images/mi-instan.jpg',
    'Mi instan favorit warung kelontong dalam dus karton kokoh. Tersedia varian goreng original maupun kuah soto dan ayam bawang.',
    1,
    1,
    6
  ),
  (
    'kopi-bubuk-pack',
    'Kopi Bubuk Hitam Robusta',
    'kopi',
    'Sangrai Pagi Contoh',
    'pack',
    '1 pack (500 gram · 2 pouch)',
    1,
    'tersedia',
    30,
    10,
    48000,
    '/src/assets/images/kopi.jpg',
    'Kopi bubuk hitam sangrai sedang dengan aroma wangi dan rasa mantap. Disukai pemilik warung kopi dan angkringan.',
    1,
    1,
    7
  ),
  (
    'sabun-deterjen-dus',
    'Sabun Mandi & Deterjen Cair',
    'sabun',
    'Bersih Wangi Contoh',
    'dus',
    '1 dus (12 pouch deterjen + 24 batang sabun)',
    1,
    'menipis',
    6,
    10,
    145000,
    '/src/assets/images/sabun.jpg',
    'Paket hemat perlengkapan kebersihan untuk stok rumah tangga atau rak toko kelontong. Wangi lembut dan busa melimpah.',
    0,
    1,
    8
  ),
  (
    'beras-keluarga-5kg',
    'Beras Setra Ramos Kemasan Kecil',
    'beras',
    'Cap Padi Contoh',
    'kg',
    'Minimal beli 5 kg (zak kecil)',
    5,
    'habis',
    0,
    10,
    14500,
    '/src/assets/images/beras.jpg',
    'Stok contoh sedang habis sementara untuk menunjukkan tampilan status habis di katalog. Hubungi WhatsApp untuk info restock.',
    0,
    1,
    9
  ),
  (
    'minyak-botol-liter',
    'Minyak Goreng Botol 1 Liter',
    'minyak',
    'Surya Emas Contoh',
    'liter',
    'Botol tutup ulir 1 liter',
    2,
    'tersedia',
    75,
    10,
    18500,
    '/src/assets/images/minyak.jpg',
    'Kemasan botol praktis 1 liter, mudah dituang dan cocok untuk pembeli eceran di warung sembako maupun dapur rumah.',
    0,
    1,
    10
  );

-- 4. Harga Bertingkat (dari tierHarga di DAFTAR_PRODUK)
INSERT OR IGNORE INTO harga_bertingkat (id, produk_id, min_qty, harga, label) VALUES
  ('beras-pulen-25kg-t1', 'beras-pulen-25kg', 1, 325000, 'Eceran'),
  ('beras-pulen-25kg-t2', 'beras-pulen-25kg', 5, 315000, 'Grosir'),
  ('beras-pulen-25kg-t3', 'beras-pulen-25kg', 10, 305000, 'Partai'),

  ('minyak-goreng-dus-t1', 'minyak-goreng-dus', 1, 216000, 'Eceran'),
  ('minyak-goreng-dus-t2', 'minyak-goreng-dus', 5, 208000, 'Grosir'),
  ('minyak-goreng-dus-t3', 'minyak-goreng-dus', 10, 201000, 'Partai'),

  ('gula-pasir-kg-t1', 'gula-pasir-kg', 2, 17500, 'Minimal'),
  ('gula-pasir-kg-t2', 'gula-pasir-kg', 10, 16800, 'Grosir'),
  ('gula-pasir-kg-t3', 'gula-pasir-kg', 25, 16200, 'Partai'),

  ('telur-ayam-tray-t1', 'telur-ayam-tray', 1, 56000, 'Eceran'),
  ('telur-ayam-tray-t2', 'telur-ayam-tray', 5, 53500, 'Grosir'),
  ('telur-ayam-tray-t3', 'telur-ayam-tray', 10, 51500, 'Partai'),

  ('tepung-terigu-kg-t1', 'tepung-terigu-kg', 2, 12500, 'Minimal'),
  ('tepung-terigu-kg-t2', 'tepung-terigu-kg', 10, 11800, 'Grosir'),
  ('tepung-terigu-kg-t3', 'tepung-terigu-kg', 25, 11200, 'Partai'),

  ('mi-instan-dus-t1', 'mi-instan-dus', 1, 118000, 'Eceran'),
  ('mi-instan-dus-t2', 'mi-instan-dus', 5, 113000, 'Grosir'),
  ('mi-instan-dus-t3', 'mi-instan-dus', 10, 108000, 'Partai'),

  ('kopi-bubuk-pack-t1', 'kopi-bubuk-pack', 1, 48000, 'Eceran'),
  ('kopi-bubuk-pack-t2', 'kopi-bubuk-pack', 5, 45000, 'Grosir'),
  ('kopi-bubuk-pack-t3', 'kopi-bubuk-pack', 10, 42500, 'Partai'),

  ('sabun-deterjen-dus-t1', 'sabun-deterjen-dus', 1, 145000, 'Eceran'),
  ('sabun-deterjen-dus-t2', 'sabun-deterjen-dus', 3, 138000, 'Grosir'),
  ('sabun-deterjen-dus-t3', 'sabun-deterjen-dus', 6, 132000, 'Partai'),

  ('beras-keluarga-5kg-t1', 'beras-keluarga-5kg', 5, 14500, 'Minimal'),
  ('beras-keluarga-5kg-t2', 'beras-keluarga-5kg', 20, 13800, 'Grosir'),
  ('beras-keluarga-5kg-t3', 'beras-keluarga-5kg', 50, 13200, 'Partai'),

  ('minyak-botol-liter-t1', 'minyak-botol-liter', 2, 18500, 'Minimal'),
  ('minyak-botol-liter-t2', 'minyak-botol-liter', 12, 17500, 'Grosir'),
  ('minyak-botol-liter-t3', 'minyak-botol-liter', 24, 16800, 'Partai');

-- 5. Pesanan Contoh (dari PESANAN_CONTOH di src/dataContoh.ts)
INSERT OR IGNORE INTO pesanan (
  id, idempotency_key, sumber, status, metode,
  nama_pemesan, no_hp, alamat, catatan,
  subtotal, hemat_grosir, ongkir, total,
  tanggal_tampil, is_contoh, created_at, updated_at
) VALUES
  (
    'GC-2026-0142',
    'seed-contoh-GC-2026-0142',
    'online',
    'Dalam pengiriman',
    'antar',
    'Warung Mawar (contoh)',
    '0812-0000-1111',
    'Jl. Melati No. 7 (contoh)',
    'Tolong turunkan di samping pintu pagar',
    1811000,
    50000,
    0,
    1811000,
    '30 Desember 2026, 09.15',
    1,
    '2026-12-30T02:15:00.000Z',
    '2026-12-30T02:15:00.000Z'
  ),
  (
    'GC-2026-0138',
    'seed-contoh-GC-2026-0138',
    'online',
    'Selesai',
    'ambil',
    'Bu Rina (contoh)',
    '0813-0000-2222',
    'Ambil di toko',
    'Ambil sore sekitar jam 16.00',
    384000,
    7000,
    0,
    384000,
    '28 Desember 2026, 14.40',
    1,
    '2026-12-28T07:40:00.000Z',
    '2026-12-28T07:40:00.000Z'
  );

-- 6. Snapshot Item Pesanan Contoh
INSERT OR IGNORE INTO item_pesanan (
  id, pesanan_id, produk_id, nama_produk, merek_snapshot, satuan_snapshot,
  tier_label_snapshot, qty, harga_eceran_snapshot, harga_satuan, subtotal, hemat_baris
) VALUES
  (
    'item-GC-2026-0142-1',
    'GC-2026-0142',
    'beras-pulen-25kg',
    'Beras Pulen Medium',
    'Cap Padi Contoh',
    'karung',
    'Grosir',
    5,
    325000,
    315000,
    1575000,
    50000
  ),
  (
    'item-GC-2026-0142-2',
    'GC-2026-0142',
    'mi-instan-dus',
    'Mi Instan Goreng & Kuah Campur',
    'Rasa Nusantara Contoh',
    'dus',
    'Eceran',
    2,
    118000,
    118000,
    236000,
    0
  ),
  (
    'item-GC-2026-0138-1',
    'GC-2026-0138',
    'minyak-goreng-dus',
    'Minyak Goreng Sawit Jernih',
    'Surya Emas Contoh',
    'dus',
    'Eceran',
    1,
    216000,
    216000,
    216000,
    0
  ),
  (
    'item-GC-2026-0138-2',
    'GC-2026-0138',
    'gula-pasir-kg',
    'Gula Pasir Putih Kristal',
    'Tebu Manis Contoh',
    'kg',
    'Grosir',
    10,
    17500,
    16800,
    168000,
    7000
  );

-- 7. Riwayat Stok Awal (sesuai sisa_stok awal masing-masing produk)
INSERT OR IGNORE INTO pergerakan_stok (
  id, produk_id, pesanan_id, tipe, jumlah_perubahan, stok_sebelum, stok_sesudah, keterangan
) VALUES
  ('stok-awal-beras-pulen-25kg', 'beras-pulen-25kg', NULL, 'stok_awal', 42, 0, 42, 'Stok awal dari data contoh'),
  ('stok-awal-minyak-goreng-dus', 'minyak-goreng-dus', NULL, 'stok_awal', 36, 0, 36, 'Stok awal dari data contoh'),
  ('stok-awal-gula-pasir-kg', 'gula-pasir-kg', NULL, 'stok_awal', 120, 0, 120, 'Stok awal dari data contoh'),
  ('stok-awal-telur-ayam-tray', 'telur-ayam-tray', NULL, 'stok_awal', 8, 0, 8, 'Stok awal dari data contoh'),
  ('stok-awal-tepung-terigu-kg', 'tepung-terigu-kg', NULL, 'stok_awal', 95, 0, 95, 'Stok awal dari data contoh'),
  ('stok-awal-mi-instan-dus', 'mi-instan-dus', NULL, 'stok_awal', 54, 0, 54, 'Stok awal dari data contoh'),
  ('stok-awal-kopi-bubuk-pack', 'kopi-bubuk-pack', NULL, 'stok_awal', 30, 0, 30, 'Stok awal dari data contoh'),
  ('stok-awal-sabun-deterjen-dus', 'sabun-deterjen-dus', NULL, 'stok_awal', 6, 0, 6, 'Stok awal dari data contoh'),
  ('stok-awal-beras-keluarga-5kg', 'beras-keluarga-5kg', NULL, 'stok_awal', 0, 0, 0, 'Stok awal dari data contoh'),
  ('stok-awal-minyak-botol-liter', 'minyak-botol-liter', NULL, 'stok_awal', 75, 0, 75, 'Stok awal dari data contoh');
