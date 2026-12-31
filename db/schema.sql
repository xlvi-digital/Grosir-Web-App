-- ============================================================
-- SKEMA DATABASE CLOUDFLARE D1 (SQLite) - GROSIR WEBAPP (TAHAP 1.1)
-- ============================================================
-- Seluruh harga disimpan dalam tipe INTEGER (satuan Rupiah penuh).
-- Integritas stok & transaksi dijaga oleh CHECK constraint + TRIGGER atomik.
-- Jalankan dengan:
--   npx wrangler d1 execute toko-grosir-db --local --file=./db/schema.sql
--   npx wrangler d1 execute toko-grosir-db --remote --file=./db/schema.sql

PRAGMA foreign_keys = ON;

-- 1. Pengaturan utama toko (1 baris aktif dengan id = 'utama')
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

-- 2. Kategori produk sembako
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

-- 3. Katalog produk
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

-- 4. Skema harga grosir bertingkat per produk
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

-- 5. Pesanan (mendukung online & kasir di pengembangan berikutnya)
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

-- 6. Detail item pesanan (menyimpan snapshot nama & harga saat transaksi)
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

-- 7. Riwayat perubahan stok (audit trail keluar/masuk/penyesuaian)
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

-- TRIGGER ATOMIK: Validasi produk aktif, validasi stok >= qty, catat pergerakan_stok,
-- kurangi stok secara bersyarat, dan pastikan tepat 1 baris ter-update.
-- Jika salah satu langkah gagal, RAISE(ABORT, ...) membatalkan seluruh batch D1.
-- Pesanan contoh (is_contoh = 1) dari seed.sql dilewati.
CREATE TRIGGER IF NOT EXISTS trg_item_pesanan_kurangi_stok
BEFORE INSERT ON item_pesanan
FOR EACH ROW
WHEN (SELECT is_contoh FROM pesanan WHERE id = NEW.pesanan_id) = 0
BEGIN
  SELECT RAISE(ABORT, 'ERR_PRODUCT_INACTIVE')
  WHERE NEW.produk_id IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM produk WHERE id = NEW.produk_id AND aktif = 1
     );

  SELECT RAISE(ABORT, 'ERR_INSUFFICIENT_STOCK')
  WHERE NOT EXISTS (
    SELECT 1 FROM produk
    WHERE id = NEW.produk_id
      AND aktif = 1
      AND status_stok != 'habis'
      AND sisa_stok >= NEW.qty
  );

  INSERT INTO pergerakan_stok (
    id, produk_id, pesanan_id, tipe, jumlah_perubahan,
    stok_sebelum, stok_sesudah, keterangan, created_at
  )
  SELECT
    'stok-' || NEW.id,
    id,
    NEW.pesanan_id,
    CASE
      WHEN (SELECT sumber FROM pesanan WHERE id = NEW.pesanan_id) = 'kasir' THEN 'keluar_kasir'
      ELSE 'keluar_pesanan'
    END,
    -NEW.qty,
    sisa_stok,
    sisa_stok - NEW.qty,
    'Pesanan ' || NEW.pesanan_id,
    NEW.created_at
  FROM produk
  WHERE id = NEW.produk_id
    AND aktif = 1
    AND status_stok != 'habis'
    AND sisa_stok >= NEW.qty;

  SELECT RAISE(ABORT, 'ERR_STOCK_LOG_FAILED')
  WHERE changes() != 1;

  UPDATE produk
  SET sisa_stok = sisa_stok - NEW.qty,
      status_stok = CASE
        WHEN sisa_stok - NEW.qty = 0 THEN 'habis'
        WHEN sisa_stok - NEW.qty <= batas_stok_menipis THEN 'menipis'
        ELSE 'tersedia'
      END,
      updated_at = NEW.created_at
  WHERE id = NEW.produk_id
    AND aktif = 1
    AND status_stok != 'habis'
    AND sisa_stok >= NEW.qty;

  SELECT RAISE(ABORT, 'ERR_STOCK_UPDATE_FAILED')
  WHERE changes() != 1;
END;

-- Index untuk performa query katalog, harga grosir, riwayat pesanan, dan audit stok
CREATE INDEX IF NOT EXISTS idx_kategori_aktif_urutan
  ON kategori (aktif, urutan);

CREATE INDEX IF NOT EXISTS idx_produk_kategori_aktif
  ON produk (kategori_id, aktif, urutan);

CREATE INDEX IF NOT EXISTS idx_produk_aktif_urutan
  ON produk (aktif, urutan);

CREATE INDEX IF NOT EXISTS idx_produk_unggulan
  ON produk (unggulan, aktif);

CREATE INDEX IF NOT EXISTS idx_harga_bertingkat_produk_qty
  ON harga_bertingkat (produk_id, min_qty);

CREATE INDEX IF NOT EXISTS idx_pesanan_created_at
  ON pesanan (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pesanan_status
  ON pesanan (status);

CREATE INDEX IF NOT EXISTS idx_pesanan_sumber
  ON pesanan (sumber);

CREATE INDEX IF NOT EXISTS idx_item_pesanan_pesanan
  ON item_pesanan (pesanan_id);

CREATE INDEX IF NOT EXISTS idx_item_pesanan_produk
  ON item_pesanan (produk_id);

CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_produk_created
  ON pergerakan_stok (produk_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_pesanan
  ON pergerakan_stok (pesanan_id);
