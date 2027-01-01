-- ============================================================
-- 2/4: INDEX DATABASE - CLOUDFLARE D1 (TAHAP 1.1)
-- ============================================================
-- Jalankan SETELAH db/schema.sql berhasil dieksekusi.
-- Seluruh index menggunakan IF NOT EXISTS agar aman dijalankan ulang.
--
-- Jalankan dengan:
--   npx wrangler d1 execute toko-grosir-db --local --file=./db/indexes.sql
--   npx wrangler d1 execute toko-grosir-db --remote --file=./db/indexes.sql
-- ============================================================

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
