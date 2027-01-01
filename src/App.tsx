import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardList,
  Home,
  MessageCircle,
  Phone,
  ShoppingCart,
  Store,
  Undo2,
} from 'lucide-react';
import { DAFTAR_KATEGORI, DAFTAR_PRODUK, PESANAN_CONTOH } from './dataContoh';
import { PENGATURAN_TOKO } from './pengaturan';
import type {
  HalamanId,
  ItemKeranjang,
  Kategori,
  PengaturanToko,
  Pesanan,
  Produk,
} from './types';
import {
  ALLOW_LOCAL_FALLBACK,
  ApiError,
  canUseLocalFallback,
  fetchCategories,
  fetchOrderById,
  fetchProducts,
  fetchSettings,
} from './services/api';
import { buatLinkWhatsApp } from './utils/harga';
import { hitungPenyesuaianKeranjang } from './utils/checkoutDraft';
import { ProductBottomSheet } from './components/ProductBottomSheet';
import { BerandaPage } from './pages/BerandaPage';
import { ProdukPage } from './pages/ProdukPage';
import { KeranjangPage } from './pages/KeranjangPage';
import { PesananPage, type RefreshOrdersResult } from './pages/PesananPage';
import { KontakPage } from './pages/KontakPage';

const STORAGE_KERANJANG = 'toko_grosir_contoh_keranjang_v1';
const STORAGE_PESANAN = 'toko_grosir_contoh_pesanan_v1';
const STORAGE_ORDER_TOKENS = 'toko_grosir_contoh_order_tokens_v1';

interface ToastState {
  pesan: string;
  undo?: () => void;
}

function muatKeranjangAwal(): ItemKeranjang[] {
  try {
    const raw = localStorage.getItem(STORAGE_KERANJANG);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function muatPesananAwal(): Pesanan[] {
  const defaultList = ALLOW_LOCAL_FALLBACK ? PESANAN_CONTOH : [];
  try {
    const raw = localStorage.getItem(STORAGE_PESANAN);
    if (!raw) return defaultList;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    return defaultList;
  } catch {
    return defaultList;
  }
}

function muatOrderTokensAwal(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_ORDER_TOKENS);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, string> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'string' && val.length > 0) {
        clean[key] = val;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

const MENU_NAV: { id: HalamanId; label: string; icon: typeof Home }[] = [
  { id: 'beranda', label: 'Beranda', icon: Home },
  { id: 'produk', label: 'Produk', icon: Store },
  { id: 'keranjang', label: 'Keranjang', icon: ShoppingCart },
  { id: 'pesanan', label: 'Pesanan', icon: ClipboardList },
  { id: 'kontak', label: 'Kontak', icon: Phone },
];

export default function App() {
  const [halaman, setHalaman] = useState<HalamanId>('beranda');
  const [kategoriFilter, setKategoriFilter] = useState<string>('semua');
  const [produkDetail, setProdukDetail] = useState<Produk | null>(null);
  const [keranjang, setKeranjang] = useState<ItemKeranjang[]>(muatKeranjangAwal);
  const keranjangRef = useRef<ItemKeranjang[]>(keranjang);
  keranjangRef.current = keranjang;
  const [pesananList, setPesananList] = useState<Pesanan[]>(muatPesananAwal);
  const [orderTokens, setOrderTokens] = useState<Record<string, string>>(muatOrderTokensAwal);
  const [produkList, setProdukList] = useState<Produk[]>(
    ALLOW_LOCAL_FALLBACK ? DAFTAR_PRODUK : []
  );
  const [kategoriList, setKategoriList] = useState<Kategori[]>(
    ALLOW_LOCAL_FALLBACK ? DAFTAR_KATEGORI : []
  );
  const [pengaturan, setPengaturan] = useState<PengaturanToko>(PENGATURAN_TOKO);
  const [memuatKatalog, setMemuatKatalog] = useState<boolean>(!ALLOW_LOCAL_FALLBACK);
  const [errorKatalog, setErrorKatalog] = useState<string | null>(null);
  const [apiTersedia, setApiTersedia] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const muatDataKatalog = useCallback(async () => {
    setMemuatKatalog(true);
    try {
      const [settingsRes, categoriesRes, productsRes] = await Promise.allSettled([
        fetchSettings(),
        fetchCategories(),
        fetchProducts(),
      ]);

      let adaYangBerhasil = false;
      const errorMessages: string[] = [];

      if (settingsRes.status === 'fulfilled') {
        setPengaturan(settingsRes.value);
        adaYangBerhasil = true;
      } else if (!canUseLocalFallback(settingsRes.reason)) {
        const msg =
          settingsRes.reason instanceof ApiError
            ? settingsRes.reason.message
            : 'Gagal memuat pengaturan toko.';
        errorMessages.push(msg);
      }

      if (categoriesRes.status === 'fulfilled') {
        setKategoriList(categoriesRes.value);
        adaYangBerhasil = true;
      } else if (!canUseLocalFallback(categoriesRes.reason)) {
        const msg =
          categoriesRes.reason instanceof ApiError
            ? categoriesRes.reason.message
            : 'Gagal memuat kategori produk.';
        errorMessages.push(msg);
      }

      if (productsRes.status === 'fulfilled') {
        setProdukList(productsRes.value);
        adaYangBerhasil = true;
      } else if (!canUseLocalFallback(productsRes.reason)) {
        const msg =
          productsRes.reason instanceof ApiError
            ? productsRes.reason.message
            : 'Gagal memuat katalog produk dari server.';
        errorMessages.push(msg);
        if (!ALLOW_LOCAL_FALLBACK) {
          setProdukList([]);
        }
      }

      setApiTersedia(adaYangBerhasil);
      // Jangan sembunyikan kegagalan salah satu endpoint meskipun endpoint lain berhasil
      setErrorKatalog(errorMessages.length > 0 ? errorMessages[0] : null);
    } finally {
      setMemuatKatalog(false);
    }
  }, []);

  useEffect(() => {
    void muatDataKatalog();
  }, [muatDataKatalog]);

  const muatUlangProduk = useCallback(async (): Promise<Produk[] | null> => {
    try {
      const freshProducts = await fetchProducts();
      setProdukList(freshProducts);
      setApiTersedia(true);
      setErrorKatalog(null);
      return freshProducts;
    } catch (err) {
      if (!canUseLocalFallback(err)) {
        setErrorKatalog(
          err instanceof ApiError
            ? err.message
            : 'Gagal memperbarui daftar produk dari server.'
        );
      }
      return null;
    }
  }, []);

  const sesuaikanKeranjangDenganStok = useCallback(
    (freshProducts: Produk[]): string => {
      const { next, catatan } = hitungPenyesuaianKeranjang(
        keranjangRef.current,
        freshProducts
      );
      keranjangRef.current = next;
      setKeranjang(next);
      return catatan.join('; ');
    },
    []
  );

  const segarkanPesananDariApi = useCallback(async (): Promise<RefreshOrdersResult> => {
    if (!apiTersedia) {
      return {
        updated: 0,
        failed: 0,
        skipped: true,
        reason: ALLOW_LOCAL_FALLBACK
          ? 'Mode preview lokal aktif (API server belum terhubung).'
          : 'Tidak dapat terhubung ke server untuk memuat status pesanan.',
      };
    }

    const targets = pesananList
      .filter((p) => !p.contoh && Boolean(orderTokens[p.id]))
      .slice(0, 10)
      .map((p) => ({ id: p.id, token: orderTokens[p.id] }));

    if (targets.length === 0) {
      return {
        updated: 0,
        failed: 0,
        skipped: true,
        reason: 'Belum ada pesanan server dengan token akses di perangkat ini.',
      };
    }

    const results = await Promise.allSettled(
      targets.map(({ id, token }) => fetchOrderById(id, token))
    );
    const updatedMap = new Map<string, Pesanan>();
    let failed = 0;

    for (const res of results) {
      if (res.status === 'fulfilled') {
        updatedMap.set(res.value.id, res.value);
      } else {
        failed += 1;
      }
    }

    if (updatedMap.size > 0) {
      setPesananList((prev) =>
        prev.map((p) => {
          const fresh = updatedMap.get(p.id);
          if (!fresh) return p;
          // Pertahankan field lokal saat server mengembalikan versi minimal/masking PII
          return {
            ...fresh,
            noHp: fresh.noHp || p.noHp,
            alamat:
              fresh.metode === 'antar' && fresh.alamat.includes('•••') && p.alamat
                ? p.alamat
                : fresh.alamat,
            catatan: fresh.catatan || p.catatan,
          };
        })
      );
    }

    return {
      updated: updatedMap.size,
      failed,
      skipped: false,
    };
  }, [apiTersedia, orderTokens, pesananList]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KERANJANG, JSON.stringify(keranjang));
    } catch {
      // Abaikan jika penyimpanan browser dibatasi
    }
  }, [keranjang]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PESANAN, JSON.stringify(pesananList));
    } catch {
      // Abaikan jika penyimpanan browser dibatasi
    }
  }, [pesananList]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ORDER_TOKENS, JSON.stringify(orderTokens));
    } catch {
      // Abaikan jika penyimpanan browser dibatasi
    }
  }, [orderTokens]);

  const tampilkanToast = useCallback((pesan: string, undo?: () => void) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ pesan, undo });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, undo ? 4600 : 2400);
  }, []);

  const jumlahItemKeranjang = useMemo(
    () => keranjang.reduce((acc, item) => acc + item.qty, 0),
    [keranjang]
  );

  const pindahHalaman = useCallback((tujuan: HalamanId, kategoriId?: string) => {
    if (kategoriId) setKategoriFilter(kategoriId);
    setHalaman(tujuan);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const tambahKeKeranjang = useCallback(
    (produk: Produk, qtyTambahan: number) => {
      if (produk.stok === 'habis' || produk.sisaStok <= 0) {
        tampilkanToast(`${produk.nama} sedang habis`);
        return;
      }
      if (produk.sisaStok < produk.minimalOrder) {
        tampilkanToast(
          `Stok ${produk.nama} (${produk.sisaStok}) kurang dari minimal order (${produk.minimalOrder})`
        );
        return;
      }
      setKeranjang((prev) => {
        const ada = prev.find((i) => i.produkId === produk.id);
        if (ada) {
          const nextQty = Math.min(produk.sisaStok, ada.qty + qtyTambahan);
          return prev.map((i) =>
            i.produkId === produk.id ? { ...i, qty: nextQty } : i
          );
        }
        return [
          ...prev,
          {
            produkId: produk.id,
            qty: Math.min(produk.sisaStok, Math.max(produk.minimalOrder, qtyTambahan)),
          },
        ];
      });
      tampilkanToast(`${produk.nama} masuk keranjang`);
    },
    [tampilkanToast]
  );

  const tambahCepat = useCallback(
    (produk: Produk) => {
      tambahKeKeranjang(produk, produk.minimalOrder);
    },
    [tambahKeKeranjang]
  );

  const ubahQtyKeranjang = useCallback(
    (produkId: string, qtyBaru: number) => {
      const produk = produkList.find((p) => p.id === produkId);
      if (!produk) return;
      setKeranjang((prev) =>
        prev.map((i) =>
          i.produkId === produkId
            ? { ...i, qty: Math.max(produk.minimalOrder, Math.min(produk.sisaStok, qtyBaru)) }
            : i
        )
      );
    },
    [produkList]
  );

  const hapusItemKeranjang = useCallback(
    (produkId: string) => {
      const sebelum = keranjang;
      const target = produkList.find((p) => p.id === produkId);
      setKeranjang((prev) => prev.filter((i) => i.produkId !== produkId));
      tampilkanToast(`${target?.nama || 'Item'} dihapus dari keranjang`, () => {
        setKeranjang(sebelum);
      });
    },
    [keranjang, produkList, tampilkanToast]
  );

  const simpanPesananBaru = useCallback(
    (pesanan: Pesanan, accessToken?: string) => {
      if (accessToken) {
        setOrderTokens((prev) => ({
          ...prev,
          [pesanan.id]: accessToken,
        }));
      }
      setPesananList((prev) => {
        if (prev.some((p) => p.id === pesanan.id)) return prev;
        return [pesanan, ...prev];
      });
      setKeranjang([]);
      pindahHalaman('pesanan');
      tampilkanToast(`Pesanan ${pesanan.id} disiapkan untuk WhatsApp`);
    },
    [pindahHalaman, tampilkanToast]
  );

  const pesanLagi = useCallback(
    (pesanan: Pesanan) => {
      let skipped = 0;
      setKeranjang((prev) => {
        const next = [...prev];
        pesanan.items.forEach((ri) => {
          const produk = produkList.find((p) => p.id === ri.produkId);
          if (
            !produk ||
            produk.stok === 'habis' ||
            produk.sisaStok <= 0 ||
            produk.sisaStok < produk.minimalOrder
          ) {
            skipped += 1;
            return;
          }
          const idx = next.findIndex((x) => x.produkId === produk.id);
          if (idx >= 0) {
            next[idx] = {
              ...next[idx],
              qty: Math.min(produk.sisaStok, next[idx].qty + ri.qty),
            };
          } else {
            next.push({
              produkId: produk.id,
              qty: Math.min(produk.sisaStok, Math.max(produk.minimalOrder, ri.qty)),
            });
          }
        });
        return next;
      });
      pindahHalaman('keranjang');
      tampilkanToast(
        skipped > 0
          ? `Barang tersedia dimasukkan kembali (${skipped} item dilewati karena stok tidak cukup)`
          : 'Barang dimasukkan kembali ke keranjang'
      );
    },
    [pindahHalaman, produkList, tampilkanToast]
  );

  const waCepatUrl = buatLinkWhatsApp(pengaturan.sapaanWhatsAppCepat, pengaturan);

  return (
    <div className="flex min-h-screen flex-col bg-white text-stone-900">
      {/* STICKY HEADER (khusus tablet & laptop; di HP diganti bottom navigation) */}
      <header className="sticky top-0 z-30 hidden border-b border-stone-200/80 bg-white/95 backdrop-blur-md md:block">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 lg:gap-8 lg:px-8">
          {/* Zona 1: Nama toko satu baris */}
          <button
            type="button"
            onClick={() => pindahHalaman('beranda')}
            className="min-h-[44px] shrink-0 whitespace-nowrap font-display text-lg font-bold tracking-tight text-hutan-800 focus-visible:outline-none focus-visible:underline lg:text-xl"
          >
            {pengaturan.namaToko}
          </button>

          {/* Zona 2: Navigasi tablet & laptop */}
          <nav
            className="flex items-center gap-3 lg:gap-6"
            aria-label="Navigasi utama"
          >
            {MENU_NAV.map((item) => {
              const aktif = halaman === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => pindahHalaman(item.id)}
                  className={`min-h-[44px] shrink-0 whitespace-nowrap border-b-2 px-1 text-sm font-medium transition-colors ${
                    aktif
                      ? 'border-hutan-800 text-hutan-900'
                      : 'border-transparent text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zona 3: 1 tombol aksi utama */}
          <button
            type="button"
            onClick={() => pindahHalaman('keranjang')}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-hutan-800 px-3.5 text-sm font-semibold text-white transition-colors hover:bg-hutan-700 lg:px-4"
          >
            <ShoppingCart className="h-4 w-4" aria-hidden="true" />
            <span>Keranjang</span>
            {jumlahItemKeranjang > 0 && (
              <span className="tabular-nums rounded-md bg-senja-500 px-1.5 py-0.5 text-xs font-bold leading-none text-white">
                {jumlahItemKeranjang}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* KONTEN UTAMA (ruang bawah cukup agar tidak tertutup bottom nav & tombol WA di HP) */}
      <main className="flex-1 pb-40 md:pb-12">
        {halaman === 'beranda' && (
          <BerandaPage
            daftarProduk={produkList}
            daftarKategori={kategoriList}
            pengaturan={pengaturan}
            onPindahHalaman={pindahHalaman}
            onPilihProduk={setProdukDetail}
            onTambahCepat={tambahCepat}
          />
        )}
        {halaman === 'produk' && (
          <ProdukPage
            daftarProduk={produkList}
            daftarKategori={kategoriList}
            memuatData={memuatKatalog}
            errorData={errorKatalog}
            onMuatUlang={muatDataKatalog}
            kategoriAwal={kategoriFilter}
            onGantiKategori={setKategoriFilter}
            onPilihProduk={setProdukDetail}
            onTambahCepat={tambahCepat}
          />
        )}
        {halaman === 'keranjang' && (
          <KeranjangPage
            keranjang={keranjang}
            daftarProduk={produkList}
            pengaturan={pengaturan}
            onUbahQty={ubahQtyKeranjang}
            onHapusItem={hapusItemKeranjang}
            onBuatPesanan={simpanPesananBaru}
            onMuatUlangProduk={muatUlangProduk}
            onSesuaikanStokKeranjang={sesuaikanKeranjangDenganStok}
            onPindahHalaman={pindahHalaman}
            onToast={(pesan) => tampilkanToast(pesan)}
          />
        )}
        {halaman === 'pesanan' && (
          <PesananPage
            daftarPesanan={pesananList}
            pengaturan={pengaturan}
            onMuatUlangApi={segarkanPesananDariApi}
            onPesanLagi={pesanLagi}
            onToast={(pesan) => tampilkanToast(pesan)}
          />
        )}
        {halaman === 'kontak' && <KontakPage pengaturan={pengaturan} />}
      </main>

      {/* FOOTER BERSIH */}
      <footer className="hidden border-t border-stone-200 bg-stone-50/70 py-10 md:block">
        <div className="mx-auto flex max-w-6xl flex-wrap items-start justify-between gap-6 px-5 lg:px-8">
          <div className="max-w-md">
            <p className="font-display text-lg font-bold text-hutan-800">
              {pengaturan.namaToko}
            </p>
            <p className="mt-1 text-sm text-stone-600">{pengaturan.alamat}</p>
            <p className="mt-1 text-sm text-stone-500">{pengaturan.jamBuka}</p>
          </div>
          <div className="text-right text-sm leading-relaxed text-stone-500">
            <p>{pengaturan.catatanContoh}</p>
            <p className="mt-1">© {new Date().getFullYear()} {pengaturan.namaToko}</p>
          </div>
        </div>
      </footer>

      {/* BOTTOM NAVIGATION (pengganti menu atas di HP) */}
      <nav
        aria-label="Navigasi bawah"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-stone-200/90 bg-white/95 backdrop-blur-md md:hidden"
      >
        <div className="grid h-16 grid-cols-5">
          {MENU_NAV.map((item) => {
            const Icon = item.icon;
            const aktif = halaman === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => pindahHalaman(item.id)}
                className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-1 transition-colors ${
                  aktif ? 'text-hutan-800' : 'text-stone-500'
                }`}
              >
                <span className="relative">
                  <Icon
                    className="h-5 w-5"
                    strokeWidth={aktif ? 2.4 : 1.9}
                    aria-hidden="true"
                  />
                  {item.id === 'keranjang' && jumlahItemKeranjang > 0 && (
                    <span className="tabular-nums absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-senja-600 px-1 text-[10px] font-bold text-white">
                      {jumlahItemKeranjang > 99 ? '99' : jumlahItemKeranjang}
                    </span>
                  )}
                </span>
                <span className={`truncate text-[11px] leading-tight tracking-tight ${aktif ? 'font-bold' : 'font-medium'}`}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* FLOATING ACTION BUTTON WHATSAPP (selalu di atas bottom navigation) */}
      <a
        href={waCepatUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Chat WhatsApp ${pengaturan.namaToko}`}
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-hutan-800 text-white shadow-lg shadow-hutan-950/25 transition-transform hover:scale-105 hover:bg-hutan-700 active:scale-95 md:bottom-6 md:right-6"
      >
        <MessageCircle className="h-6 w-6" aria-hidden="true" />
      </a>

      {/* TOAST NOTIFIKASI + TOMBOL BATAL (UNDO) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="animate-fade-in fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] left-4 right-20 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-stone-900 px-4 py-2.5 text-sm text-white shadow-xl md:bottom-6 md:left-1/2 md:right-auto md:w-[calc(100%-2rem)] md:-translate-x-1/2"
        >
          <span className="min-w-0 truncate">{toast.pesan}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={() => {
                toast.undo?.();
                setToast(null);
                if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
              }}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-senja-500 px-3.5 text-sm font-bold text-white hover:bg-senja-600"
            >
              <Undo2 className="h-4 w-4" aria-hidden="true" />
              Batal
            </button>
          )}
        </div>
      )}

      {/* BOTTOM SHEET DETAIL PRODUK */}
      <ProductBottomSheet
        produk={produkDetail}
        onTutup={() => setProdukDetail(null)}
        onTambahKeranjang={tambahKeKeranjang}
      />
    </div>
  );
}
