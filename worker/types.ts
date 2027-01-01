export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  ORDER_TOKEN_SECRET?: string;
  ORDER_TOKEN_TTL_DAYS?: string;
  ALLOWED_ORIGINS?: string;
  ORDER_CREATE_LIMITER?: RateLimit;
  ORDER_READ_LIMITER?: RateLimit;
}

export type StatusStok = 'tersedia' | 'menipis' | 'habis';
export type MetodePengiriman = 'antar' | 'ambil';
export type StatusPesanan =
  | 'Menunggu konfirmasi'
  | 'Sedang disiapkan'
  | 'Dalam pengiriman'
  | 'Siap diambil'
  | 'Selesai'
  | 'Dibatalkan';

export interface HargaTierDTO {
  minQty: number;
  harga: number;
  label: string;
}

export interface KategoriDTO {
  id: string;
  nama: string;
  ringkas: string;
  gambar: string;
}

export interface ProdukDTO {
  id: string;
  nama: string;
  kategoriId: string;
  merek: string;
  satuan: string;
  isiKemasan: string;
  minimalOrder: number;
  stok: StatusStok;
  sisaStok: number;
  hargaEceran: number;
  tierHarga: HargaTierDTO[];
  gambar: string;
  deskripsi: string;
  unggulan: boolean;
}

export interface PengaturanTokoDTO {
  namaToko: string;
  slogan: string;
  nomorWhatsApp: string;
  teleponTampil: string;
  email: string;
  alamat: string;
  areaAntar: string;
  jamBuka: string;
  ongkirStandar: number;
  minimalGratisOngkir: number;
  sapaanWhatsAppCepat: string;
  catatanContoh: string;
}

export interface RiwayatItemDTO {
  produkId: string;
  nama: string;
  satuan: string;
  qty: number;
  hargaSatuan: number;
  subtotal: number;
}

export interface PesananDTO {
  id: string;
  tanggal: string;
  status: StatusPesanan;
  metode: MetodePengiriman;
  namaPemesan: string;
  noHp: string;
  alamat: string;
  catatan: string;
  items: RiwayatItemDTO[];
  subtotal: number;
  hematGrosir: number;
  ongkir: number;
  total: number;
  contoh?: boolean;
}

// Raw D1 row shapes
export interface PengaturanRow {
  id: string;
  nama_toko: string;
  slogan: string;
  nomor_whatsapp: string;
  telepon_tampil: string;
  email: string;
  alamat: string;
  area_antar: string;
  jam_buka: string;
  ongkir_standar: number;
  minimal_gratis_ongkir: number;
  sapaan_whatsapp_cepat: string;
  catatan_contoh: string;
}

export interface KategoriRow {
  id: string;
  nama: string;
  ringkas: string;
  gambar: string;
  urutan: number;
}

export interface ProdukRow {
  id: string;
  nama: string;
  kategori_id: string;
  merek: string;
  satuan: string;
  isi_kemasan: string;
  minimal_order: number;
  status_stok: StatusStok;
  sisa_stok: number;
  batas_stok_menipis: number;
  harga_eceran: number;
  gambar: string;
  deskripsi: string;
  unggulan: number;
}

export interface HargaTierRow {
  id: string;
  produk_id: string;
  min_qty: number;
  harga: number;
  label: string;
}

export interface PesananRow {
  id: string;
  status: StatusPesanan;
  metode: MetodePengiriman;
  nama_pemesan: string;
  no_hp: string;
  alamat: string;
  catatan: string;
  subtotal: number;
  hemat_grosir: number;
  ongkir: number;
  total: number;
  tanggal_tampil: string;
  is_contoh: number;
  created_at: string;
}

export interface PesananInternalRow extends PesananRow {
  request_hash: string | null;
  access_token_hash: string | null;
}

export interface ItemPesananRow {
  produk_id: string | null;
  nama_produk: string;
  satuan_snapshot: string;
  qty: number;
  harga_satuan: number;
  subtotal: number;
}
