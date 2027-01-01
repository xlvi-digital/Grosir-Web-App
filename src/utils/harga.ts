import { PENGATURAN_TOKO } from '../pengaturan';
import { compareCanonicalId } from './checkoutDraft';
import type {
  HargaTier,
  ItemKeranjang,
  MetodePengiriman,
  PengaturanToko,
  Pesanan,
  Produk,
} from '../types';

export function formatRupiah(nilai: number): string {
  return 'Rp' + Math.round(nilai).toLocaleString('id-ID');
}

export function getTierAktif(produk: Produk, qty: number): HargaTier {
  const fallback: HargaTier = {
    minQty: 1,
    harga: produk.hargaEceran,
    label: 'Eceran',
  };
  if (!Array.isArray(produk.tierHarga) || produk.tierHarga.length === 0) {
    return fallback;
  }

  const sorted = [...produk.tierHarga].sort((a, b) => a.minQty - b.minQty);
  let aktif: HargaTier = fallback;
  for (const tier of sorted) {
    if (qty >= tier.minQty) {
      aktif = tier;
    }
  }
  return aktif;
}

export function getTierBerikutnya(
  produk: Produk,
  qty: number
): { tier: HargaTier; kurang: number } | null {
  if (!Array.isArray(produk.tierHarga) || produk.tierHarga.length === 0) {
    return null;
  }
  const sorted = [...produk.tierHarga].sort((a, b) => a.minQty - b.minQty);
  const next = sorted.find((t) => t.minQty > qty);
  if (!next) return null;
  return { tier: next, kurang: next.minQty - qty };
}

export function getHargaTermurah(produk: Produk): number {
  if (!Array.isArray(produk.tierHarga) || produk.tierHarga.length === 0) {
    return produk.hargaEceran;
  }
  return Math.min(...produk.tierHarga.map((t) => t.harga));
}

export function normalisasiItemPesanan(items: ItemKeranjang[]): ItemKeranjang[] {
  const qtyByProduct = new Map<string, number>();
  for (const item of items) {
    const produkId = item.produkId.trim();
    if (!produkId) continue;
    qtyByProduct.set(produkId, (qtyByProduct.get(produkId) ?? 0) + item.qty);
  }
  return Array.from(qtyByProduct.entries())
    .sort(([a], [b]) => compareCanonicalId(a, b))
    .map(([produkId, qty]) => ({ produkId, qty }));
}

export function hitungRingkasanKeranjang(
  keranjang: ItemKeranjang[],
  produkList: Produk[],
  metode: MetodePengiriman,
  pengaturan: PengaturanToko = PENGATURAN_TOKO
) {
  let subtotal = 0;
  let totalEceran = 0;

  const detail = keranjang
    .map((item) => {
      const produk = produkList.find((p) => p.id === item.produkId);
      if (!produk) return null;
      const tier = getTierAktif(produk, item.qty);
      const barisTotal = tier.harga * item.qty;
      const barisEceran = produk.hargaEceran * item.qty;
      subtotal += barisTotal;
      totalEceran += barisEceran;
      return {
        item,
        produk,
        tier,
        hargaSatuan: tier.harga,
        barisTotal,
        hematBaris: Math.max(0, barisEceran - barisTotal),
        nextTier: getTierBerikutnya(produk, item.qty),
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  const hematGrosir = Math.max(0, totalEceran - subtotal);
  const gratisOngkir = subtotal >= pengaturan.minimalGratisOngkir;
  const ongkir =
    subtotal === 0 || metode === 'ambil' || gratisOngkir
      ? 0
      : pengaturan.ongkirStandar;
  const kurangGratisOngkir = Math.max(0, pengaturan.minimalGratisOngkir - subtotal);
  const total = subtotal + ongkir;
  const jumlahUnit = detail.reduce((acc, d) => acc + d.item.qty, 0);

  return {
    detail,
    subtotal,
    hematGrosir,
    ongkir,
    gratisOngkir,
    kurangGratisOngkir,
    total,
    jumlahUnit,
  };
}

export function buatLinkWhatsApp(
  pesan: string,
  pengaturan: PengaturanToko = PENGATURAN_TOKO
): string {
  const nomor = pengaturan.nomorWhatsApp.replace(/[^\d]/g, '');
  return `https://wa.me/${nomor}?text=${encodeURIComponent(pesan)}`;
}

export function susunPesanPesananWA(
  pesanan: Pesanan,
  pengaturan: PengaturanToko = PENGATURAN_TOKO
): string {
  const barisBarang = pesanan.items
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.nama}\n   ${item.qty} ${item.satuan} × ${formatRupiah(item.hargaSatuan)} = ${formatRupiah(item.subtotal)}`
    )
    .join('\n');

  const lines = [
    `Halo *${pengaturan.namaToko}*, saya ingin memesan:`,
    pesanan.id ? `Kode: ${pesanan.id}` : 'Kode: (draft daftar belanja - belum dikonfirmasi)',
    '',
    '*Daftar Belanja:*',
    barisBarang,
    '',
    `Subtotal: ${formatRupiah(pesanan.subtotal)}`,
  ];

  if (pesanan.hematGrosir > 0) {
    lines.push(`Hemat grosir: -${formatRupiah(pesanan.hematGrosir)}`);
  }

  lines.push(
    `Pengiriman: ${pesanan.metode === 'antar' ? 'Diantar kurir toko' : 'Ambil di toko'}`,
    `Ongkir: ${pesanan.ongkir === 0 ? 'Gratis (Rp0)' : formatRupiah(pesanan.ongkir)}`,
    `*TOTAL: ${formatRupiah(pesanan.total)}*`,
    '',
    `Nama: ${pesanan.namaPemesan || '-'}`,
    pesanan.noHp ? `No. HP: ${pesanan.noHp}` : '',
    pesanan.metode === 'antar' ? `Alamat: ${pesanan.alamat || '-'}` : '',
    pesanan.catatan ? `Catatan: ${pesanan.catatan}` : '',
    '',
    'Mohon konfirmasi ketersediaan stok dan cara pembayaran. Terima kasih!'
  );

  return lines.filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n');
}

export function labelStok(stok: Produk['stok']): {
  teks: string;
  warnaTeks: string;
} {
  switch (stok) {
    case 'tersedia':
      return { teks: 'Stok tersedia', warnaTeks: 'text-hutan-700' };
    case 'menipis':
      return { teks: 'Stok menipis', warnaTeks: 'text-senja-700' };
    case 'habis':
      return { teks: 'Stok habis', warnaTeks: 'text-stone-500' };
  }
}
