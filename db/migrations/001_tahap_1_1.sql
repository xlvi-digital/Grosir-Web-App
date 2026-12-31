-- ============================================================
-- MIGRASI TAHAP 1.1 (NON-DESTRUKTIF)
-- Untuk database D1 yang sudah terlanjur menjalankan db/schema.sql versi Tahap 1.
-- JANGAN jalankan jika Anda baru saja membuat DB baru dan sudah memakai db/schema.sql Tahap 1.1.
-- ============================================================

ALTER TABLE pesanan ADD COLUMN request_hash TEXT;
ALTER TABLE pesanan ADD COLUMN access_token_hash TEXT;

DROP TRIGGER IF EXISTS trg_item_pesanan_kurangi_stok;

CREATE TRIGGER trg_item_pesanan_kurangi_stok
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
