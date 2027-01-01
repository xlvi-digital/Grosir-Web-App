import type { HargaTierDTO, MetodePengiriman, PengaturanRow, ProdukRow } from './types';

export interface CalculatedLine {
  produk: ProdukRow;
  qty: number;
  tierAktif: HargaTierDTO;
  hargaSatuan: number;
  subtotal: number;
  hematBaris: number;
}

export interface CalculatedOrderTotals {
  lines: CalculatedLine[];
  subtotal: number;
  hematGrosir: number;
  ongkir: number;
  total: number;
}

function assertSafeNonNegativeInt(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`NUMERIC_OVERFLOW:${label}`);
  }
}

export function selectActiveTier(
  tiers: HargaTierDTO[],
  hargaEceranFallback: number,
  qty: number
): HargaTierDTO {
  const fallback: HargaTierDTO = {
    minQty: 1,
    harga: hargaEceranFallback,
    label: 'Eceran',
  };
  if (!Array.isArray(tiers) || tiers.length === 0) {
    return fallback;
  }

  const sorted = [...tiers].sort((a, b) => a.minQty - b.minQty);
  let aktif: HargaTierDTO = fallback;
  for (const tier of sorted) {
    if (qty >= tier.minQty) {
      aktif = tier;
    }
  }
  return aktif;
}

export function calculateOrderTotals(
  items: { produk: ProdukRow; tiers: HargaTierDTO[]; qty: number }[],
  pengaturan: Pick<PengaturanRow, 'ongkir_standar' | 'minimal_gratis_ongkir'>,
  metode: MetodePengiriman
): CalculatedOrderTotals {
  let subtotal = 0;
  let totalEceran = 0;

  const lines: CalculatedLine[] = items.map(({ produk, tiers, qty }) => {
    const tierAktif = selectActiveTier(tiers, produk.harga_eceran, qty);
    assertSafeNonNegativeInt(tierAktif.harga, 'harga_satuan');
    assertSafeNonNegativeInt(produk.harga_eceran, 'harga_eceran');

    const lineSubtotal = tierAktif.harga * qty;
    const lineEceran = produk.harga_eceran * qty;
    assertSafeNonNegativeInt(lineSubtotal, 'subtotal_baris');
    assertSafeNonNegativeInt(lineEceran, 'eceran_baris');

    const hematBaris = Math.max(0, lineEceran - lineSubtotal);
    assertSafeNonNegativeInt(hematBaris, 'hemat_baris');

    subtotal += lineSubtotal;
    totalEceran += lineEceran;
    assertSafeNonNegativeInt(subtotal, 'subtotal_pesanan');
    assertSafeNonNegativeInt(totalEceran, 'total_eceran');

    return {
      produk,
      qty,
      tierAktif,
      hargaSatuan: tierAktif.harga,
      subtotal: lineSubtotal,
      hematBaris,
    };
  });

  const hematGrosir = Math.max(0, totalEceran - subtotal);
  const gratisOngkir = subtotal >= pengaturan.minimal_gratis_ongkir;
  const ongkir =
    subtotal === 0 || metode === 'ambil' || gratisOngkir
      ? 0
      : pengaturan.ongkir_standar;
  assertSafeNonNegativeInt(ongkir, 'ongkir');

  const total = subtotal + ongkir;
  assertSafeNonNegativeInt(total, 'total_pesanan');

  return {
    lines,
    subtotal,
    hematGrosir,
    ongkir,
    total,
  };
}

export function generateOrderId(date: Date = new Date()): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `GC-${date.getUTCFullYear()}-${suffix}`;
}

export function formatTanggalIndonesia(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}
