import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Copy,
  MessageCircle,
  ShoppingBag,
  Store,
  Truck,
} from 'lucide-react';
import { DAFTAR_PRODUK } from '../dataContoh';
import { PENGATURAN_TOKO } from '../pengaturan';
import type {
  HalamanId,
  ItemKeranjang,
  MetodePengiriman,
  PengaturanToko,
  Pesanan,
  Produk,
} from '../types';
import {
  ALLOW_LOCAL_FALLBACK,
  ApiError,
  canUseLocalFallback,
  createOrder,
  generateIdempotencyKey,
} from '../services/api';
import {
  buatLinkWhatsApp,
  formatRupiah,
  hitungRingkasanKeranjang,
  normalisasiItemPesanan,
  susunPesanPesananWA,
} from '../utils/harga';
import {
  STORAGE_PENDING_IDEMPOTENCY,
  buildCheckoutDraft,
  buildCheckoutFingerprint,
  evaluatePendingSubmit,
  parsePendingCheckout,
  type ParsedPendingCheckout,
  type PendingCheckoutState,
} from '../utils/checkoutDraft';
import { SwipeCartItem } from '../components/SwipeCartItem';

function bacaPendingCheckout(): ParsedPendingCheckout {
  try {
    return parsePendingCheckout(sessionStorage.getItem(STORAGE_PENDING_IDEMPOTENCY));
  } catch {
    return { status: 'none' };
  }
}

function tulisPendingCheckout(value: PendingCheckoutState | null): void {
  try {
    if (!value) {
      sessionStorage.removeItem(STORAGE_PENDING_IDEMPOTENCY);
    } else {
      sessionStorage.setItem(STORAGE_PENDING_IDEMPOTENCY, JSON.stringify(value));
    }
  } catch {
    // Abaikan jika sessionStorage dibatasi
  }
}

const PESAN_PEMULIHAN_VALID =
  'Percobaan pesanan sebelumnya belum mendapat kepastian dari server. Data pesanan telah dipulihkan—silakan tekan ulang tombol pesan untuk mengecek atau mengulang tanpa membuat pesanan ganda.';

interface KeranjangPageProps {
  keranjang: ItemKeranjang[];
  daftarProduk?: Produk[];
  pengaturan?: PengaturanToko;
  onUbahQty: (produkId: string, qtyBaru: number) => void;
  onHapusItem: (produkId: string) => void;
  onBuatPesanan: (pesanan: Pesanan, accessToken?: string) => void;
  onMuatUlangProduk?: () => Promise<Produk[] | null> | void;
  onSesuaikanStokKeranjang?: (freshProducts: Produk[]) => string;
  onPindahHalaman: (halaman: HalamanId) => void;
  onToast: (pesan: string) => void;
}

export function KeranjangPage({
  keranjang,
  daftarProduk = ALLOW_LOCAL_FALLBACK ? DAFTAR_PRODUK : [],
  pengaturan = PENGATURAN_TOKO,
  onUbahQty,
  onHapusItem,
  onBuatPesanan,
  onMuatUlangProduk,
  onSesuaikanStokKeranjang,
  onPindahHalaman,
  onToast,
}: KeranjangPageProps) {
  const [initialPending] = useState<ParsedPendingCheckout>(bacaPendingCheckout);
  const initialDraft = initialPending.status === 'valid' ? initialPending.state.draft : null;

  const [metode, setMetode] = useState<MetodePengiriman>(initialDraft?.metode ?? 'antar');
  const [namaPemesan, setNamaPemesan] = useState(initialDraft?.namaPemesan ?? '');
  const [noHp, setNoHp] = useState(initialDraft?.noHp ?? '');
  const [alamat, setAlamat] = useState(
    initialDraft && initialDraft.metode === 'antar' ? initialDraft.alamat : ''
  );
  const [catatan, setCatatan] = useState(initialDraft?.catatan ?? '');
  const [errorForm, setErrorForm] = useState(() => {
    if (initialPending.status === 'valid') return PESAN_PEMULIHAN_VALID;
    if (initialPending.status === 'incomplete') return initialPending.reason;
    return '';
  });
  const [sedangMengirim, setSedangMengirim] = useState(false);
  const [pendingCheckout, setPendingCheckout] =
    useState<ParsedPendingCheckout>(initialPending);
  const pendingRef = useRef<ParsedPendingCheckout>(initialPending);
  const isSubmittingRef = useRef<boolean>(false);

  const ringkasan = hitungRingkasanKeranjang(keranjang, daftarProduk, metode, pengaturan);
  const itemValidTernormalisasi = normalisasiItemPesanan(
    ringkasan.detail.map((d) => d.item)
  );
  const itemTidakDitemukan =
    daftarProduk.length > 0
      ? keranjang.filter((item) => !daftarProduk.some((p) => p.id === item.produkId))
      : [];
  const katalogSedangMemuat = keranjang.length > 0 && daftarProduk.length === 0;
  const progressGratisOngkir = Math.min(
    100,
    pengaturan.minimalGratisOngkir > 0
      ? Math.round((ringkasan.subtotal / pengaturan.minimalGratisOngkir) * 100)
      : 100
  );

  const currentDraft = buildCheckoutDraft({
    metode,
    namaPemesan,
    noHp,
    alamat,
    catatan,
    items: itemValidTernormalisasi,
  });
  const checkoutFingerprint = buildCheckoutFingerprint(currentDraft);

  // Sinkronkan ref pending agar handler async selalu membaca status terbaru.
  // Sengaja TIDAK menghapus pendingCheckout saat fingerprint berubah sementara
  // (mis. ketika browser baru reload atau katalog masih dimuat).
  useEffect(() => {
    pendingRef.current = pendingCheckout;
  }, [pendingCheckout]);

  const simpanPendingState = (value: PendingCheckoutState | null) => {
    tulisPendingCheckout(value);
    const parsed: ParsedPendingCheckout = value
      ? { status: 'valid', state: value }
      : { status: 'none' };
    pendingRef.current = parsed;
    setPendingCheckout(parsed);
  };

  const bersihkanPendingKey = () => {
    simpanPendingState(null);
  };

  const handlePulihkanDraft = () => {
    if (pendingCheckout.status !== 'valid') return;
    const { draft } = pendingCheckout.state;
    setMetode(draft.metode);
    setNamaPemesan(draft.namaPemesan);
    setNoHp(draft.noHp);
    setAlamat(draft.metode === 'antar' ? draft.alamat : '');
    setCatatan(draft.catatan);
    setErrorForm(PESAN_PEMULIHAN_VALID);
  };

  const handleBatalkanPending = () => {
    if (sedangMengirim) return;
    bersihkanPendingKey();
    setErrorForm('');
    onToast('Percobaan pesanan sebelumnya dibatalkan. Anda dapat mengirim pesanan baru.');
  };

  const susunObjekPesanDasar = (id: string): Pesanan => {
    const tanggal = new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date());

    return {
      id,
      tanggal,
      status: 'Menunggu konfirmasi',
      metode,
      namaPemesan: namaPemesan.trim(),
      noHp: noHp.trim(),
      alamat: metode === 'antar' ? alamat.trim() : 'Ambil di toko',
      catatan: catatan.trim(),
      items: ringkasan.detail.map((d) => ({
        produkId: d.produk.id,
        nama: d.produk.nama,
        satuan: d.produk.satuan,
        qty: d.item.qty,
        hargaSatuan: d.hargaSatuan,
        subtotal: d.barisTotal,
      })),
      subtotal: ringkasan.subtotal,
      hematGrosir: ringkasan.hematGrosir,
      ongkir: ringkasan.ongkir,
      total: ringkasan.total,
    };
  };

  const susunObjekPesananLokal = (): Pesanan => {
    const nomorAcak = String(Math.floor(1000 + Math.random() * 9000));
    return susunObjekPesanDasar(`GC-${new Date().getFullYear()}-${nomorAcak}`);
  };

  const validasiForm = (): boolean => {
    if (!namaPemesan.trim()) {
      setErrorForm('Mohon isi nama pemesan atau nama warung.');
      return false;
    }
    if (metode === 'antar' && !alamat.trim()) {
      setErrorForm('Mohon isi alamat lengkap pengantaran.');
      return false;
    }
    setErrorForm('');
    return true;
  };

  const bukaTautanWhatsApp = (url: string) => {
    // Gunakan anchor link klik langsung (menghindari window.open popup blocker)
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handlePesanWA = async () => {
    if (sedangMengirim || isSubmittingRef.current) return;
    if (!validasiForm()) return;

    // Blokir submit setiap kali ada item yang tidak ditemukan, terlepas dari callback sinkronisasi (M-5)
    if (itemTidakDitemukan.length > 0) {
      if (onSesuaikanStokKeranjang) {
        const ringkasPenyesuaian = onSesuaikanStokKeranjang(daftarProduk);
        setErrorForm(
          `Beberapa produk lama di keranjang sudah tidak tersedia dan telah disinkronkan${
            ringkasPenyesuaian ? `: ${ringkasPenyesuaian}` : ''
          }. Silakan periksa kembali keranjang Anda sebelum memesan.`
        );
      } else {
        setErrorForm(
          'Beberapa produk di keranjang sudah tidak tersedia. Hapus produk tersebut atau muat ulang halaman sebelum mengirim pesanan.'
        );
      }
      return;
    }

    // Evaluasi lifecycle Idempotency-Key sebelum mengirim (H-3)
    const pendingDecision = evaluatePendingSubmit(
      pendingRef.current,
      checkoutFingerprint,
      katalogSedangMemuat
    );
    if (
      pendingDecision.action === 'block_loading' ||
      pendingDecision.action === 'block_mismatch' ||
      pendingDecision.action === 'block_incomplete'
    ) {
      setErrorForm(pendingDecision.reason);
      return;
    }

    const activeIdempotencyKey =
      pendingDecision.action === 'reuse_key'
        ? pendingDecision.key
        : generateIdempotencyKey();

    isSubmittingRef.current = true;
    setSedangMengirim(true);
    setErrorForm('');

    const inFlightState: PendingCheckoutState = {
      version: 2,
      key: activeIdempotencyKey,
      fingerprint: checkoutFingerprint,
      status: 'in_flight',
      savedAt: Date.now(),
      draft: currentDraft,
    };
    simpanPendingState(inFlightState);

    try {
      let pesananFinal: Pesanan;
      let accessToken: string | undefined;
      let replayWithoutToken = false;

      try {
        const result = await createOrder(
          {
            metode: currentDraft.metode,
            namaPemesan: currentDraft.namaPemesan,
            noHp: currentDraft.noHp,
            alamat: currentDraft.alamat,
            catatan: currentDraft.catatan,
            items: currentDraft.items,
          },
          activeIdempotencyKey
        );
        // Pada respons replay duplikat, server meminimalkan data pribadi (noHp, alamat, catatan).
        // Gunakan input form saat ini hanya di perangkat pelanggan untuk menyusun teks WhatsApp.
        pesananFinal = {
          ...result.pesanan,
          noHp: result.pesanan.noHp || currentDraft.noHp,
          alamat:
            result.pesanan.metode === 'antar' &&
            (!result.pesanan.alamat || result.pesanan.alamat.includes('•••'))
              ? currentDraft.alamat
              : result.pesanan.alamat,
          catatan: result.pesanan.catatan || currentDraft.catatan,
        };
        accessToken = result.accessToken;
        replayWithoutToken = result.duplicate && !result.accessToken;
        bersihkanPendingKey();
        await onMuatUlangProduk?.();
      } catch (err) {
        if (canUseLocalFallback(err)) {
          // Fallback lokal HANYA aktif di dev/preview tanpa Worker/D1 (bukan di produksi)
          pesananFinal = susunObjekPesananLokal();
          bersihkanPendingKey();
        } else if (err instanceof ApiError && err.isUnknownOutcome) {
          // Hasil request tidak pasti (timeout, jaringan putus, 500/502/503/504).
          // Pertahankan Idempotency-Key, draft minimum, & keranjang; jangan buat pesanan palsu.
          simpanPendingState({ ...inFlightState, status: 'unknown_outcome' });
          setErrorForm(
            `${err.message} Status pesanan belum dapat dipastikan. Keranjang Anda tetap aman—silakan tekan ulang tombol pesan untuk mencoba kembali tanpa membuat pesanan ganda.`
          );
          return;
        } else if (err instanceof ApiError) {
          // Jangan hapus key pada error sementara/gateway (401/403/429).
          const shouldClearKey =
            err.status === 400 ||
            err.status === 404 ||
            err.status === 409 ||
            err.status === 413 ||
            err.status === 415;
          if (shouldClearKey) {
            bersihkanPendingKey();
          } else {
            simpanPendingState({ ...inFlightState, status: 'unknown_outcome' });
          }

          let pesanError = err.message;
          const needsCatalogSync =
            (err.status === 409 &&
              (err.code === 'INSUFFICIENT_STOCK' ||
                err.code === 'OUT_OF_STOCK' ||
                err.code === 'PRODUCT_INACTIVE')) ||
            (err.status === 404 && err.code === 'PRODUCT_NOT_FOUND') ||
            (err.status === 400 && err.code === 'BELOW_MIN_ORDER');

          if (needsCatalogSync) {
            const freshProducts = await onMuatUlangProduk?.();
            if (Array.isArray(freshProducts) && onSesuaikanStokKeranjang) {
              const ringkasPenyesuaian = onSesuaikanStokKeranjang(freshProducts);
              if (ringkasPenyesuaian) {
                pesanError = `${pesanError} Keranjang diperbarui: ${ringkasPenyesuaian}.`;
              }
            }
          }

          setErrorForm(pesanError);
          return;
        } else {
          // Error tak terduga di klien: pertahankan key & draft demi keamanan
          simpanPendingState({ ...inFlightState, status: 'unknown_outcome' });
          setErrorForm('Terjadi kendala saat memproses pesanan. Silakan coba lagi.');
          return;
        }
      }

      const pesanWA = susunPesanPesananWA(pesananFinal, pengaturan);
      const url = buatLinkWhatsApp(pesanWA, pengaturan);
      onBuatPesanan(pesananFinal, accessToken);
      if (replayWithoutToken) {
        onToast(
          `Pesanan ${pesananFinal.id} sudah tercatat sebelumnya (pemantauan otomatis tidak tersedia untuk hasil retry ini)`
        );
      }
      bukaTautanWhatsApp(url);
    } finally {
      isSubmittingRef.current = false;
      setSedangMengirim(false);
    }
  };

  const handleSalinPesan = async () => {
    if (sedangMengirim) return;
    // Draft pesan tidak membuat kode pesanan acak lokal agar tidak dianggap kode resmi server
    const draft = susunObjekPesanDasar('');
    const pesanWA = susunPesanPesananWA(draft, pengaturan);
    try {
      await navigator.clipboard.writeText(pesanWA);
      onToast('Daftar belanja disalin ke clipboard');
    } catch {
      onToast('Gagal menyalin otomatis, coba gunakan tombol WhatsApp');
    }
  };

  if (ringkasan.detail.length === 0) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 text-center sm:px-6">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-hutan-50 text-hutan-800">
          <ShoppingBag className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-stone-900">
          Keranjang masih kosong
        </h1>
        <p className="mt-2 text-sm text-stone-600">
          Pilih beras, minyak goreng, gula, atau mi instan dulu untuk melihat hitungan harga grosir
          otomatis.
        </p>
        <button
          type="button"
          onClick={() => onPindahHalaman('produk')}
          className="mt-6 inline-flex h-12 items-center gap-2 rounded-xl bg-hutan-800 px-6 text-sm font-semibold text-white hover:bg-hutan-700"
        >
          Mulai Belanja Sembako
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
        {pendingCheckout.status !== 'none' && (
          <div
            role="alert"
            className="mt-6 rounded-2xl border border-senja-200 bg-senja-50/70 p-4 text-left text-sm text-stone-700"
          >
            <p className="font-semibold text-senja-700">
              {pendingCheckout.status === 'valid'
                ? 'Ada percobaan pesanan sebelumnya yang hasilnya belum pasti.'
                : pendingCheckout.reason}
            </p>
            <p className="mt-1 text-stone-600">
              Kunci transaksi sebelumnya tetap disimpan sementara di tab ini agar tidak terjadi
              pesanan ganda.
            </p>
            <button
              type="button"
              onClick={handleBatalkanPending}
              className="mt-2.5 text-sm font-semibold text-hutan-800 underline underline-offset-2 hover:text-hutan-700"
            >
              Mulai pesanan baru
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
            Keranjang Belanja
          </h1>
          <p className="mt-0.5 text-sm text-stone-600">
            Geser item ke kiri di HP untuk menghapus, atau tekan tombol tempat sampah.
          </p>
        </div>
        <span className="tabular-nums text-sm font-semibold text-hutan-800">
          {ringkasan.jumlahUnit} satuan
        </span>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Daftar item keranjang */}
        <div className="space-y-3 lg:col-span-7">
          {/* Bar info gratis ongkir */}
          <div className="rounded-2xl border border-hutan-100 bg-hutan-50/70 p-4">
            <div className="flex items-center justify-between gap-3 text-sm font-medium">
              <span className="text-hutan-900">
                {ringkasan.gratisOngkir
                  ? 'Selamat! Belanja Anda memenuhi syarat gratis ongkir dalam kota.'
                  : `Tambah ${formatRupiah(ringkasan.kurangGratisOngkir)} lagi untuk gratis ongkir`}
              </span>
              <span className="tabular-nums shrink-0 font-bold text-hutan-800">
                {progressGratisOngkir}%
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-hutan-100">
              <div
                style={{ width: `${progressGratisOngkir}%` }}
                className="h-full rounded-full bg-hutan-700 transition-all duration-300"
              />
            </div>
          </div>

          {ringkasan.detail.map((baris) => (
            <SwipeCartItem
              key={baris.produk.id}
              produk={baris.produk}
              qty={baris.item.qty}
              tier={baris.tier}
              barisTotal={baris.barisTotal}
              hematBaris={baris.hematBaris}
              nextTier={baris.nextTier}
              disabled={sedangMengirim}
              onUbahQty={onUbahQty}
              onHapus={onHapusItem}
            />
          ))}
        </div>

        {/* Form pengiriman & ringkasan total */}
        <div className="space-y-4 lg:sticky lg:top-24 lg:col-span-5">
          {/* Pilihan diantar / diambil */}
          <div className="rounded-3xl border border-stone-200 bg-white p-5">
            <h2 className="font-display text-lg font-bold text-stone-900">
              Pilih cara terima barang
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-2.5 min-[380px]:grid-cols-2">
              <button
                type="button"
                disabled={sedangMengirim}
                onClick={() => setMetode('antar')}
                className={`flex min-h-[76px] flex-col items-start rounded-2xl border p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  metode === 'antar'
                    ? 'border-hutan-800 bg-hutan-800 text-white'
                    : 'border-stone-200 bg-white text-stone-700 hover:border-hutan-600'
                }`}
              >
                <Truck className="h-5 w-5" aria-hidden="true" />
                <span className="mt-2 text-sm font-semibold">Diantar kurir</span>
                <span
                  className={`text-sm ${metode === 'antar' ? 'text-hutan-100' : 'text-stone-500'}`}
                >
                  {ringkasan.gratisOngkir
                    ? 'Gratis ongkir'
                    : formatRupiah(pengaturan.ongkirStandar)}
                </span>
              </button>

              <button
                type="button"
                disabled={sedangMengirim}
                onClick={() => setMetode('ambil')}
                className={`flex min-h-[76px] flex-col items-start rounded-2xl border p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  metode === 'ambil'
                    ? 'border-hutan-800 bg-hutan-800 text-white'
                    : 'border-stone-200 bg-white text-stone-700 hover:border-hutan-600'
                }`}
              >
                <Store className="h-5 w-5" aria-hidden="true" />
                <span className="mt-2 text-sm font-semibold">Ambil di toko</span>
                <span
                  className={`text-sm ${metode === 'ambil' ? 'text-hutan-100' : 'text-stone-500'}`}
                >
                  Rp0 · Tanpa antre
                </span>
              </button>
            </div>

            {metode === 'ambil' && (
              <p className="mt-3 rounded-xl bg-stone-50 p-3 text-sm leading-relaxed text-stone-600">
                Alamat gudang: {pengaturan.alamat}. Jam buka: {pengaturan.jamBuka}.
              </p>
            )}

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="input-nama"
                  className="block text-sm font-semibold text-stone-700"
                >
                  Nama pemesan / warung *
                </label>
                <input
                  id="input-nama"
                  type="text"
                  disabled={sedangMengirim}
                  value={namaPemesan}
                  onChange={(e) => setNamaPemesan(e.target.value)}
                  placeholder="Contoh: Ibu Siti - Warung Mawar"
                  className="mt-1 h-11 w-full rounded-xl border border-stone-200 px-3.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-hutan-700 focus:outline-none focus:ring-2 focus:ring-hutan-100 disabled:bg-stone-50 disabled:opacity-70"
                />
              </div>

              <div>
                <label
                  htmlFor="input-hp"
                  className="block text-sm font-semibold text-stone-700"
                >
                  Nomor HP / WhatsApp (opsional)
                </label>
                <input
                  id="input-hp"
                  type="tel"
                  disabled={sedangMengirim}
                  value={noHp}
                  onChange={(e) => setNoHp(e.target.value)}
                  placeholder="08xx-xxxx-xxxx"
                  className="mt-1 h-11 w-full rounded-xl border border-stone-200 px-3.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-hutan-700 focus:outline-none focus:ring-2 focus:ring-hutan-100 disabled:bg-stone-50 disabled:opacity-70"
                />
              </div>

              {metode === 'antar' && (
                <div>
                  <label
                    htmlFor="input-alamat"
                    className="block text-sm font-semibold text-stone-700"
                  >
                    Alamat pengantaran lengkap *
                  </label>
                  <textarea
                    id="input-alamat"
                    rows={2}
                    disabled={sedangMengirim}
                    value={alamat}
                    onChange={(e) => setAlamat(e.target.value)}
                    placeholder="Jalan, nomor rumah/warung, patokan dekat..."
                    className="mt-1 w-full rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-hutan-700 focus:outline-none focus:ring-2 focus:ring-hutan-100 disabled:bg-stone-50 disabled:opacity-70"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="input-catatan"
                  className="block text-sm font-semibold text-stone-700"
                >
                  Catatan tambahan (opsional)
                </label>
                <input
                  id="input-catatan"
                  type="text"
                  disabled={sedangMengirim}
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  placeholder="Contoh: minta rasa goreng semua, kirim pagi"
                  className="mt-1 h-11 w-full rounded-xl border border-stone-200 px-3.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-hutan-700 focus:outline-none focus:ring-2 focus:ring-hutan-100 disabled:bg-stone-50 disabled:opacity-70"
                />
              </div>
            </div>

            {errorForm && (
              <div className="mt-3 space-y-2" role="alert">
                <p className="text-sm font-semibold text-senja-700">{errorForm}</p>
                {pendingCheckout.status !== 'none' && !sedangMengirim && (
                  <div className="flex flex-wrap gap-3 text-sm">
                    {pendingCheckout.status === 'valid' &&
                      pendingCheckout.state.fingerprint !== checkoutFingerprint && (
                        <button
                          type="button"
                          onClick={handlePulihkanDraft}
                          className="font-semibold text-hutan-800 underline underline-offset-2 hover:text-hutan-700"
                        >
                          Pulihkan data sebelumnya
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={handleBatalkanPending}
                      className="font-semibold text-stone-600 underline underline-offset-2 hover:text-stone-900"
                    >
                      Mulai pesanan baru
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Ringkasan harga & tombol WA */}
          <div className="rounded-3xl border border-stone-200 bg-white p-5">
            <h2 className="font-display text-lg font-bold text-stone-900">Ringkasan total</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-2 text-stone-600">
                <dt>Subtotal barang</dt>
                <dd className="tabular-nums font-medium text-stone-900">
                  {formatRupiah(ringkasan.subtotal)}
                </dd>
              </div>
              {ringkasan.hematGrosir > 0 && (
                <div className="flex justify-between gap-2 text-senja-700">
                  <dt>Hemat harga grosir</dt>
                  <dd className="tabular-nums font-semibold">
                    -{formatRupiah(ringkasan.hematGrosir)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-2 text-stone-600">
                <dt>
                  Ongkos kirim ({metode === 'antar' ? 'Diantar' : 'Ambil di toko'})
                </dt>
                <dd className="tabular-nums shrink-0 font-medium text-stone-900">
                  {ringkasan.ongkir === 0 ? 'Gratis (Rp0)' : formatRupiah(ringkasan.ongkir)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-t border-stone-200 pt-3 text-base font-bold text-stone-900">
                <dt>Total belanja</dt>
                <dd className="tabular-nums text-hutan-900">{formatRupiah(ringkasan.total)}</dd>
              </div>
            </dl>

            <button
              type="button"
              disabled={sedangMengirim}
              onClick={() => {
                void handlePesanWA();
              }}
              className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-hutan-800 px-5 text-sm font-semibold text-white transition-colors hover:bg-hutan-700 active:scale-[0.99] disabled:opacity-60"
            >
              <MessageCircle className="h-4.5 w-4.5" aria-hidden="true" />
              {sedangMengirim ? 'Memproses pesanan...' : 'Pesan via WhatsApp'}
            </button>

            <button
              type="button"
              disabled={sedangMengirim}
              onClick={handleSalinPesan}
              className="mt-2.5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              Salin format pesan
            </button>

            <p className="mt-3 text-center text-sm leading-relaxed text-stone-500">
              Pemesanan masih simulasi tanpa potong saldo otomatis. Konfirmasi pembayaran
              dilakukan langsung di WhatsApp toko.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
