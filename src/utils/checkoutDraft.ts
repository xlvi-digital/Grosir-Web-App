import type { ItemKeranjang, MetodePengiriman, Produk } from '../types';

export const STORAGE_PENDING_IDEMPOTENCY = 'toko_grosir_contoh_pending_checkout_v1';

export type PendingCheckoutStatus = 'in_flight' | 'unknown_outcome';

export interface PendingCheckoutDraft {
  metode: MetodePengiriman;
  namaPemesan: string;
  noHp: string;
  alamat: string;
  catatan: string;
  items: ItemKeranjang[];
}

export interface PendingCheckoutState {
  version: 2;
  key: string;
  fingerprint: string;
  status: PendingCheckoutStatus;
  savedAt: number;
  draft: PendingCheckoutDraft;
}

export type ParsedPendingCheckout =
  | { status: 'none' }
  | { status: 'valid'; state: PendingCheckoutState }
  | { status: 'incomplete'; key: string; fingerprint: string; reason: string };

export type PendingSubmitDecision =
  | { action: 'proceed_new' }
  | { action: 'reuse_key'; key: string }
  | { action: 'block_loading'; reason: string }
  | { action: 'block_mismatch'; reason: string }
  | { action: 'block_incomplete'; reason: string };

/**
 * Perbandingan deterministik berbasis kode karakter (UTF-16), bebas pengaruh locale OS/browser.
 * Identik dengan implementasi di Worker backend.
 */
export function compareCanonicalId(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function normalizeCanonicalItems(items: ItemKeranjang[]): ItemKeranjang[] {
  const qtyByProduct = new Map<string, number>();
  for (const item of items) {
    if (!item || typeof item.produkId !== 'string') continue;
    const produkId = item.produkId.trim();
    if (!produkId) continue;
    if (typeof item.qty !== 'number' || !Number.isFinite(item.qty) || item.qty <= 0) {
      continue;
    }
    qtyByProduct.set(produkId, (qtyByProduct.get(produkId) ?? 0) + item.qty);
  }
  return Array.from(qtyByProduct.entries())
    .sort(([a], [b]) => compareCanonicalId(a, b))
    .map(([produkId, qty]) => ({ produkId, qty }));
}

export function buildCheckoutDraft(input: {
  metode: MetodePengiriman;
  namaPemesan: string;
  noHp: string;
  alamat: string;
  catatan: string;
  items: ItemKeranjang[];
}): PendingCheckoutDraft {
  const metode: MetodePengiriman = input.metode === 'ambil' ? 'ambil' : 'antar';
  return {
    metode,
    namaPemesan: input.namaPemesan.trim(),
    noHp: input.noHp.trim(),
    alamat: metode === 'antar' ? input.alamat.trim() : 'Ambil di toko',
    catatan: input.catatan.trim(),
    items: normalizeCanonicalItems(input.items),
  };
}

export function buildCheckoutFingerprint(draft: PendingCheckoutDraft): string {
  return JSON.stringify({
    metode: draft.metode,
    namaPemesan: draft.namaPemesan.trim(),
    noHp: draft.noHp.trim(),
    alamat: draft.metode === 'antar' ? draft.alamat.trim() : 'Ambil di toko',
    catatan: draft.catatan.trim(),
    items: normalizeCanonicalItems(draft.items),
  });
}

function isValidKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 8 &&
    value.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(value)
  );
}

function parseDraftObject(raw: unknown): PendingCheckoutDraft | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.metode !== 'antar' && obj.metode !== 'ambil') return null;
  if (
    typeof obj.namaPemesan !== 'string' ||
    typeof obj.noHp !== 'string' ||
    typeof obj.alamat !== 'string' ||
    typeof obj.catatan !== 'string'
  ) {
    return null;
  }
  if (!Array.isArray(obj.items) || obj.items.length === 0) return null;

  const parsedItems: ItemKeranjang[] = [];
  for (const rawItem of obj.items) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) return null;
    const item = rawItem as Record<string, unknown>;
    if (typeof item.produkId !== 'string' || !item.produkId.trim()) return null;
    if (typeof item.qty !== 'number' || !Number.isSafeInteger(item.qty) || item.qty < 1) {
      return null;
    }
    parsedItems.push({ produkId: item.produkId.trim(), qty: item.qty });
  }

  return buildCheckoutDraft({
    metode: obj.metode,
    namaPemesan: obj.namaPemesan,
    noHp: obj.noHp,
    alamat: obj.alamat,
    catatan: obj.catatan,
    items: parsedItems,
  });
}

/**
 * Membaca dan memvalidasi state checkout tertunda dari sessionStorage.
 * Tidak menyimpan atau mengharapkan data pembayaran sensitif.
 */
export function parsePendingCheckout(raw: string | null): ParsedPendingCheckout {
  if (!raw) return { status: 'none' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      status: 'incomplete',
      key: '',
      fingerprint: '',
      reason:
        'Catatan percobaan pesanan sebelumnya tidak dapat dibaca secara utuh. Sistem menahan pengiriman otomatis dengan kunci baru agar tidak terjadi pesanan ganda.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      status: 'incomplete',
      key: '',
      fingerprint: '',
      reason:
        'Catatan percobaan pesanan sebelumnya tidak valid. Sistem menahan pengiriman otomatis dengan kunci baru agar tidak terjadi pesanan ganda.',
    };
  }

  const obj = parsed as Record<string, unknown>;
  const key = isValidKey(obj.key) ? obj.key : '';
  const fingerprint = typeof obj.fingerprint === 'string' ? obj.fingerprint : '';

  if (!key || !fingerprint) {
    return {
      status: 'incomplete',
      key,
      fingerprint,
      reason:
        'Data pemulihan pesanan sebelumnya tidak lengkap (kunci atau sidik transaksi hilang). Sistem tidak mengirim ulang dengan kunci baru secara otomatis.',
    };
  }

  // Format v2 lengkap dengan draft minimum
  if (obj.version === 2) {
    const draft = parseDraftObject(obj.draft);
    if (!draft) {
      return {
        status: 'incomplete',
        key,
        fingerprint,
        reason:
          'Data draft pesanan sebelumnya tidak lengkap sehingga tidak dapat dipulihkan otomatis. Silakan pastikan isi keranjang dan data pemesan sama, atau batalkan percobaan lama.',
      };
    }

    const recomputedFingerprint = buildCheckoutFingerprint(draft);
    if (recomputedFingerprint !== fingerprint) {
      return {
        status: 'incomplete',
        key,
        fingerprint,
        reason:
          'Data draft pesanan sebelumnya tidak cocok dengan sidik transaksi yang tersimpan. Sistem menahan pengiriman ulang otomatis untuk mencegah pesanan ganda.',
      };
    }

    const status: PendingCheckoutStatus =
      obj.status === 'in_flight' ? 'in_flight' : 'unknown_outcome';
    const savedAt =
      typeof obj.savedAt === 'number' && Number.isFinite(obj.savedAt)
        ? obj.savedAt
        : Date.now();

    return {
      status: 'valid',
      state: {
        version: 2,
        key,
        fingerprint,
        status,
        savedAt,
        draft,
      },
    };
  }

  // Format lama v1 ({ key, fingerprint } tanpa draft): tetap pertahankan kunci & fingerprint
  // agar retry dengan isi yang persis sama tetap memakai key yang sama.
  return {
    status: 'incomplete',
    key,
    fingerprint,
    reason:
      'Ditemukan percobaan pesanan sebelumnya tanpa salinan draft form. Jika data yang Anda isi sama persis, sistem akan memakai kunci transaksi lama; jika berbeda, sistem menahan pengiriman baru.',
  };
}

export function evaluatePendingSubmit(
  pending: ParsedPendingCheckout,
  currentFingerprint: string,
  catalogLoading: boolean
): PendingSubmitDecision {
  if (pending.status === 'none') {
    return { action: 'proceed_new' };
  }

  if (catalogLoading) {
    return {
      action: 'block_loading',
      reason:
        'Katalog produk sedang dimuat untuk memverifikasi percobaan pesanan sebelumnya. Mohon tunggu sebentar sebelum mengirim ulang.',
    };
  }

  if (pending.status === 'valid') {
    if (pending.state.fingerprint === currentFingerprint) {
      return { action: 'reuse_key', key: pending.state.key };
    }
    return {
      action: 'block_mismatch',
      reason:
        'Ada percobaan pesanan sebelumnya yang belum pasti hasilnya. Data saat ini berbeda dari pesanan tersebut, sehingga sistem menahan pengiriman baru untuk mencegah pesanan ganda.',
    };
  }

  // Status incomplete: jika key & fingerprint ada dan payload sekarang persis cocok, boleh reuse key.
  if (pending.key && pending.fingerprint && pending.fingerprint === currentFingerprint) {
    return { action: 'reuse_key', key: pending.key };
  }

  return {
    action: 'block_incomplete',
    reason: pending.reason,
  };
}

/**
 * Fungsi murni untuk menghitung penyesuaian keranjang berdasarkan stok terbaru server.
 * Aman terhadap React StrictMode karena tidak menimbulkan efek samping di dalam updater state.
 */
export function hitungPenyesuaianKeranjang(
  prev: ItemKeranjang[],
  freshProducts: Produk[]
): { next: ItemKeranjang[]; catatan: string[] } {
  const productMap = new Map(freshProducts.map((p) => [p.id, p]));
  const catatan: string[] = [];

  // Gabungkan duplikat produkId terlebih dahulu agar sinkron dengan validasi server
  const merged = new Map<string, number>();
  for (const item of prev) {
    merged.set(item.produkId, (merged.get(item.produkId) ?? 0) + item.qty);
  }

  const next: ItemKeranjang[] = [];
  for (const [produkId, qty] of merged.entries()) {
    const produk = productMap.get(produkId);
    if (!produk || produk.stok === 'habis' || produk.sisaStok <= 0) {
      catatan.push(`${produk?.nama ?? produkId} dihapus karena stok habis/nonaktif`);
      continue;
    }
    if (produk.sisaStok < produk.minimalOrder) {
      catatan.push(
        `${produk.nama} dihapus karena sisa stok (${produk.sisaStok}) kurang dari minimal order (${produk.minimalOrder})`
      );
      continue;
    }
    if (qty > produk.sisaStok) {
      next.push({ produkId, qty: produk.sisaStok });
      catatan.push(
        `${produk.nama} disesuaikan menjadi ${produk.sisaStok} ${produk.satuan}`
      );
      continue;
    }
    if (qty < produk.minimalOrder) {
      next.push({ produkId, qty: produk.minimalOrder });
      catatan.push(
        `${produk.nama} disesuaikan ke minimal order ${produk.minimalOrder} ${produk.satuan}`
      );
      continue;
    }
    next.push({ produkId, qty });
  }

  return { next, catatan };
}
