import { GAMBAR_ASET } from '../dataContoh';
import type {
  ItemKeranjang,
  Kategori,
  MetodePengiriman,
  PengaturanToko,
  Pesanan,
  Produk,
} from '../types';

const API_BASE = '/api';
const DEFAULT_TIMEOUT_MS = 4500;

/**
 * Fallback data contoh & pesanan lokal HANYA aktif di lingkungan development/preview
 * tanpa backend, atau jika secara eksplisit diaktifkan lewat VITE_ENABLE_LOCAL_FALLBACK=true.
 * Di produksi, seluruh kegagalan API ditampilkan sebagai error nyata.
 */
export const ALLOW_LOCAL_FALLBACK =
  import.meta.env.VITE_ENABLE_LOCAL_FALLBACK === 'true' ||
  (import.meta.env.DEV &&
    import.meta.env.MODE !== 'production' &&
    import.meta.env.MODE !== 'cloudflare');

export class ApiError extends Error {
  status: number;
  code: string;
  isUnavailable: boolean;
  isUnknownOutcome: boolean;

  constructor(
    message: string,
    options: {
      status?: number;
      code?: string;
      isUnavailable?: boolean;
      isUnknownOutcome?: boolean;
    } = {}
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = options.status ?? 0;
    this.code = options.code ?? 'API_ERROR';
    this.isUnavailable = options.isUnavailable ?? false;
    this.isUnknownOutcome = options.isUnknownOutcome ?? false;
  }
}

export function canUseLocalFallback(err: unknown): boolean {
  return (
    ALLOW_LOCAL_FALLBACK &&
    err instanceof ApiError &&
    err.code === 'API_UNAVAILABLE'
  );
}

const IMAGE_ASSET_MAP: Record<string, string> = {
  '/src/assets/images/beras.jpg': GAMBAR_ASET.beras,
  '/src/assets/images/minyak.jpg': GAMBAR_ASET.minyak,
  '/src/assets/images/gula.jpg': GAMBAR_ASET.gula,
  '/src/assets/images/telur.jpg': GAMBAR_ASET.telur,
  '/src/assets/images/tepung.jpg': GAMBAR_ASET.tepung,
  '/src/assets/images/mi-instan.jpg': GAMBAR_ASET.miInstan,
  '/src/assets/images/kopi.jpg': GAMBAR_ASET.kopi,
  '/src/assets/images/sabun.jpg': GAMBAR_ASET.sabun,
  '/src/assets/images/gudang.jpg': GAMBAR_ASET.gudang,
  '/src/assets/images/kardus-beras-cadangan.jpg': GAMBAR_ASET.cadangan3d,
};

/**
 * Memetakan path gambar dari database ke aset hasil bundle Vite bila tersedia.
 * URL gambar eksternal (https://) atau path aman lainnya diteruskan apa adanya.
 */
export function resolveAssetImage(gambarPath: string): string {
  if (!gambarPath) return '';
  if (IMAGE_ASSET_MAP[gambarPath]) {
    return IMAGE_ASSET_MAP[gambarPath];
  }
  const normalized = gambarPath.startsWith('./') ? gambarPath.slice(1) : gambarPath;
  if (IMAGE_ASSET_MAP[normalized]) {
    return IMAGE_ASSET_MAP[normalized];
  }
  // Cegah skema berbahaya seperti javascript: atau data:
  if (/^(https?:\/\/|\/)/i.test(gambarPath)) {
    return gambarPath;
  }
  return '';
}

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  duplicate?: boolean;
  accessToken?: string;
  error?: {
    code?: string;
    message?: string;
  };
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<ApiEnvelope<T>> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...init.headers,
      },
      signal: controller.signal,
    });
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    throw new ApiError(
      isAbort
        ? 'Koneksi ke server melebihi batas waktu.'
        : 'Tidak dapat terhubung ke server API.',
      {
        code: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
        isUnavailable: true,
        isUnknownOutcome: true,
      }
    );
  } finally {
    window.clearTimeout(timer);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    // Di preview AI Studio (Vite SPA tanpa Cloudflare Worker), rute /api/* mengembalikan HTML
    const isHtmlPreview =
      ALLOW_LOCAL_FALLBACK && contentType.toLowerCase().includes('text/html');
    const isUnknownNonJson =
      response.status >= 500 || (response.status >= 200 && response.status < 300);

    let message = 'Server mengembalikan respons yang tidak dapat dibaca.';
    let code = 'NON_JSON_RESPONSE';
    if (isHtmlPreview) {
      message = 'Endpoint API belum tersedia di lingkungan preview ini.';
      code = 'API_UNAVAILABLE';
    } else if (response.status === 403) {
      message = 'Permintaan ditolak oleh perlindungan keamanan server.';
    } else if (response.status === 429) {
      message = 'Terlalu banyak permintaan. Silakan tunggu sebentar lalu coba lagi.';
    }

    throw new ApiError(message, {
      status: response.status,
      code,
      isUnavailable: isHtmlPreview || response.status >= 500,
      isUnknownOutcome: !isHtmlPreview && isUnknownNonJson,
    });
  }

  let payload: ApiEnvelope<T>;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError('Respons server tidak valid.', {
      status: response.status,
      code: 'INVALID_JSON',
      isUnavailable: true,
      isUnknownOutcome: true,
    });
  }

  if (!response.ok || !payload.ok) {
    const code = payload.error?.code ?? 'REQUEST_FAILED';
    const message =
      payload.error?.message ?? 'Permintaan ke server gagal diproses.';
    const isGatewayOrServerError =
      response.status === 500 ||
      response.status === 502 ||
      response.status === 503 ||
      response.status === 504;
    const isUnavailable =
      response.status === 502 ||
      response.status === 503 ||
      response.status === 504;
    throw new ApiError(message, {
      status: response.status,
      code,
      isUnavailable,
      isUnknownOutcome: isGatewayOrServerError,
    });
  }

  return payload;
}

export async function fetchSettings(): Promise<PengaturanToko> {
  const payload = await requestJson<PengaturanToko>('/settings');
  if (!payload.data) {
    throw new ApiError('Data pengaturan kosong.', { code: 'EMPTY_DATA' });
  }
  return payload.data;
}

export async function fetchCategories(): Promise<Kategori[]> {
  const payload = await requestJson<Kategori[]>('/categories');
  if (!Array.isArray(payload.data)) {
    throw new ApiError('Data kategori tidak valid.', { code: 'INVALID_DATA' });
  }
  return payload.data.map((kategori) => ({
    ...kategori,
    gambar: resolveAssetImage(kategori.gambar),
  }));
}

export interface ProductQueryParams {
  kategori?: string;
  q?: string;
  sort?: 'relevan' | 'termurah' | 'grosir';
  unggulan?: boolean;
}

export async function fetchProducts(params?: ProductQueryParams): Promise<Produk[]> {
  const search = new URLSearchParams();
  if (params?.kategori && params.kategori !== 'semua') {
    search.set('kategori', params.kategori);
  }
  if (params?.q?.trim()) {
    search.set('q', params.q.trim());
  }
  if (params?.sort && params.sort !== 'relevan') {
    search.set('sort', params.sort);
  }
  if (params?.unggulan) {
    search.set('unggulan', '1');
  }

  const queryString = search.toString();
  const payload = await requestJson<Produk[]>(
    `/products${queryString ? `?${queryString}` : ''}`
  );
  if (!Array.isArray(payload.data)) {
    throw new ApiError('Data produk tidak valid.', { code: 'INVALID_DATA' });
  }

  return payload.data.map((produk) => ({
    ...produk,
    gambar: resolveAssetImage(produk.gambar),
    tierHarga: [...produk.tierHarga].sort((a, b) => a.minQty - b.minQty),
  }));
}

export async function fetchProductById(id: string): Promise<Produk> {
  const payload = await requestJson<Produk>(`/products/${encodeURIComponent(id)}`);
  if (!payload.data) {
    throw new ApiError('Produk tidak ditemukan.', { status: 404, code: 'NOT_FOUND' });
  }
  return {
    ...payload.data,
    gambar: resolveAssetImage(payload.data.gambar),
    tierHarga: [...payload.data.tierHarga].sort((a, b) => a.minQty - b.minQty),
  };
}

export interface CreateOrderRequest {
  metode: MetodePengiriman;
  namaPemesan: string;
  noHp: string;
  alamat: string;
  catatan: string;
  items: ItemKeranjang[];
}

export async function createOrder(
  input: CreateOrderRequest,
  idempotencyKey: string
): Promise<{ pesanan: Pesanan; duplicate: boolean; accessToken?: string }> {
  const payload = await requestJson<Pesanan>(
    '/orders',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        metode: input.metode,
        namaPemesan: input.namaPemesan,
        noHp: input.noHp,
        alamat: input.alamat,
        catatan: input.catatan,
        items: input.items.map((item) => ({
          produkId: item.produkId,
          qty: item.qty,
        })),
      }),
    },
    8000
  );

  if (!payload.data) {
    throw new ApiError('Respons pesanan tidak lengkap.', {
      code: 'INVALID_DATA',
      isUnknownOutcome: true,
    });
  }

  return {
    pesanan: payload.data,
    duplicate: Boolean(payload.duplicate),
    accessToken: typeof payload.accessToken === 'string' ? payload.accessToken : undefined,
  };
}

export async function fetchOrderById(
  id: string,
  accessToken?: string
): Promise<Pesanan> {
  const headers: Record<string, string> = {};
  if (accessToken) {
    headers['X-Order-Token'] = accessToken;
  }
  const payload = await requestJson<Pesanan>(
    `/orders/${encodeURIComponent(id)}`,
    { headers }
  );
  if (!payload.data) {
    throw new ApiError('Pesanan tidak ditemukan.', { status: 404, code: 'NOT_FOUND' });
  }
  return payload.data;
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ord_${crypto.randomUUID()}`;
  }
  return `ord_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}
