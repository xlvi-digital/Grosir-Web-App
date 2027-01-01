-- ============================================================
-- 3/4: TRIGGER ATOMIK - CLOUDFLARE D1 (TAHAP 1.1)
-- ============================================================
-- Jalankan SETELAH db/schema.sql dan db/indexes.sql berhasil dieksekusi.
-- File ini berisi tepat SATU perintah CREATE TRIGGER agar tidak pecah
-- saat dieksekusi terpisah dari tabel/index.
--
-- Fungsi:
--   1. Memastikan produk masih ada dan aktif (aktif = 1).
--   2. Memastikan stok cukup dan status_stok != 'habis'.
--   3. Mencatat pergerakan_stok ('keluar_pesanan' / 'keluar_kasir') dan memverifikasi changes() = 1.
--   4. Mengurangi produk.sisa_stok secara bersyarat, memperbarui status_stok, dan memverifikasi changes() = 1.
--   5. Kegagalan salah satu langkah memicu RAISE(ABORT, ...) yang membatalkan seluruh transaksi/batch D1.
--   6. Pesanan contoh (is_contoh = 1) dari db/seed.sql dilewati.
--
-- Jalankan dengan:
--   npx wrangler d1 execute toko-grosir-db --local --file=./db/triggers.sql
--   npx wrangler d1 execute toko-grosir-db --remote --file=./db/triggers.sql
--
-- Catatan: Jika D1 web console menolak trigger multi-baris karena pemisah titik koma,
-- jalankan file ini melalui Wrangler CLI atau sebagai perintah 1 baris (--command).
-- ============================================================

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
