-- ============================================================
-- 1/4: SKEMA TABEL & CONSTRAINT - CLOUDFLARE D1 (TAHAP 1.1)
-- ============================================================
-- File ini HANYA berisi pembuatan tabel (CREATE TABLE) dan constraint.
-- Index dipisahkan ke db/indexes.sql.
-- Trigger dipisahkan ke db/triggers.sql.
-- Data awal ada di db/seed.sql.
--
-- Catatan Cloudflare D1:
--   - D1 mengaktifkan foreign key enforcement secara otomatis, sehingga
--     perintah PRAGMA foreign_keys = ON tidak dijalankan di sini.
--   - Seluruh harga disimpan dalam tipe INTEGER (satuan Rupiah penuh).
--
-- Urutan eksekusi wajib pada database D1 kosong:
--   1. db/schema.sql
--   2. db/indexes.sql
--   3. db/triggers.sql
--   4. db/seed.sql
-- ============================================================

-- 1. Pengaturan utama toko (1 baris aktif dengan id = 'utama', tanpa FK)
CREATE TABLE IF NOT EXISTS pengaturan_toko (
  id TEXT PRIMARY KEY CHECK (id = 'utama'),
  nama_toko TEXT NOT NULL,
  slogan TEXT NOT NULL,
  nomor_whatsapp TEXT NOT NULL,
  telepon_tampil TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  alamat TEXT NOT NULL,
  area_antar TEXT NOT NULL,
  jam_buka TEXT NOT NULL,
  ongkir_standar INTEGER NOT NULL CHECK (ongkir_standar >= 0),
  minimal_gratis_ongkir INTEGER NOT NULL CHECK (minimal_gratis_ongkir >= 0),
  sapaan_whatsapp_cepat TEXT NOT NULL,
  catatan_contoh TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 2. Kategori produk sembako (tanpa FK)
CREATE TABLE IF NOT EXISTS kategori (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  ringkas TEXT NOT NULL,
  gambar TEXT NOT NULL,
  urutan INTEGER NOT NULL DEFAULT 0,
  aktif INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 3. Katalog produk (FK -> kategori)
CREATE TABLE IF NOT EXISTS produk (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  kategori_id TEXT NOT NULL,
  merek TEXT NOT NULL,
  satuan TEXT NOT NULL,
  isi_kemasan TEXT NOT NULL,
  minimal_order INTEGER NOT NULL DEFAULT 1 CHECK (minimal_order >= 1),
  status_stok TEXT NOT NULL CHECK (status_stok IN ('tersedia', 'menipis', 'habis')),
  sisa_stok INTEGER NOT NULL DEFAULT 0 CHECK (sisa_stok >= 0),
  batas_stok_menipis INTEGER NOT NULL DEFAULT 10 CHECK (batas_stok_menipis >= 0),
  harga_eceran INTEGER NOT NULL CHECK (harga_eceran >= 0),
  gambar TEXT NOT NULL,
  deskripsi TEXT NOT NULL,
  unggulan INTEGER NOT NULL DEFAULT 0 CHECK (unggulan IN (0, 1)),
  aktif INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  urutan INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (
    (status_stok = 'habis' AND sisa_stok = 0) OR
    (status_stok != 'habis' AND sisa_stok > 0)
  ),
  FOREIGN KEY (kategori_id) REFERENCES kategori(id) ON UPDATE CASCADE ON DELETE RESTRICT
);

-- 4. Skema harga grosir bertingkat per produk (FK -> produk)
CREATE TABLE IF NOT EXISTS harga_bertingkat (
  id TEXT PRIMARY KEY,
  produk_id TEXT NOT NULL,
  min_qty INTEGER NOT NULL CHECK (min_qty >= 1),
  harga INTEGER NOT NULL CHECK (harga >= 0),
  label TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (produk_id, min_qty),
  FOREIGN KEY (produk_id) REFERENCES produk(id) ON UPDATE CASCADE ON DELETE CASCADE
);

-- 5. Pesanan online & kasir (tanpa FK)
CREATE TABLE IF NOT EXISTS pesanan (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE,
  request_hash TEXT,
  access_token_hash TEXT,
  sumber TEXT NOT NULL DEFAULT 'online' CHECK (sumber IN ('online', 'kasir')),
  status TEXT NOT NULL CHECK (
    status IN (
      'Menunggu konfirmasi',
      'Sedang disiapkan',
      'Dalam pengiriman',
      'Siap diambil',
      'Selesai',
      'Dibatalkan'
    )
  ),
  metode TEXT NOT NULL CHECK (metode IN ('antar', 'ambil')),
  nama_pemesan TEXT NOT NULL,
  no_hp TEXT NOT NULL DEFAULT '',
  alamat TEXT NOT NULL DEFAULT '',
  catatan TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  hemat_grosir INTEGER NOT NULL DEFAULT 0 CHECK (hemat_grosir >= 0),
  ongkir INTEGER NOT NULL DEFAULT 0 CHECK (ongkir >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  tanggal_tampil TEXT NOT NULL,
  is_contoh INTEGER NOT NULL DEFAULT 0 CHECK (is_contoh IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (total = subtotal + ongkir)
);

-- 6. Detail item pesanan dengan snapshot nama & harga (FK -> pesanan, produk)
CREATE TABLE IF NOT EXISTS item_pesanan (
  id TEXT PRIMARY KEY,
  pesanan_id TEXT NOT NULL,
  produk_id TEXT,
  nama_produk TEXT NOT NULL,
  merek_snapshot TEXT NOT NULL DEFAULT '',
  satuan_snapshot TEXT NOT NULL,
  tier_label_snapshot TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL CHECK (qty >= 1),
  harga_eceran_snapshot INTEGER NOT NULL CHECK (harga_eceran_snapshot >= 0),
  harga_satuan INTEGER NOT NULL CHECK (harga_satuan >= 0),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  hemat_baris INTEGER NOT NULL DEFAULT 0 CHECK (hemat_baris >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (subtotal = harga_satuan * qty),
  FOREIGN KEY (pesanan_id) REFERENCES pesanan(id) ON UPDATE CASCADE ON DELETE CASCADE,
  FOREIGN KEY (produk_id) REFERENCES produk(id) ON UPDATE CASCADE ON DELETE SET NULL
);

-- 7. Riwayat perubahan stok / audit trail (FK -> produk, pesanan)
CREATE TABLE IF NOT EXISTS pergerakan_stok (
  id TEXT PRIMARY KEY,
  produk_id TEXT NOT NULL,
  pesanan_id TEXT,
  tipe TEXT NOT NULL CHECK (
    tipe IN (
      'stok_awal',
      'masuk',
      'keluar_pesanan',
      'keluar_kasir',
      'batal_pesanan',
      'penyesuaian'
    )
  ),
  jumlah_perubahan INTEGER NOT NULL,
  stok_sebelum INTEGER NOT NULL CHECK (stok_sebelum >= 0),
  stok_sesudah INTEGER NOT NULL CHECK (stok_sesudah >= 0),
  keterangan TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (stok_sesudah = stok_sebelum + jumlah_perubahan),
  FOREIGN KEY (produk_id) REFERENCES produk(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  FOREIGN KEY (pesanan_id) REFERENCES pesanan(id) ON UPDATE CASCADE ON DELETE SET NULL
);
