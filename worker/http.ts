const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

const TEXT_ENCODER = new TextEncoder();
const MAX_BODY_BYTES = 32 * 1024;

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  extraHeaders?: Record<string, string>
): Response {
  return jsonResponse(
    {
      ok: false,
      error: {
        code,
        message,
      },
    },
    status,
    extraHeaders
  );
}

export async function readJsonBody(request: Request): Promise<
  | { ok: true; data: unknown }
  | { ok: false; response: Response }
> {
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return {
      ok: false,
      response: errorResponse(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'Format permintaan harus application/json.'
      ),
    };
  }

  const contentLength = request.headers.get('content-length');
  if (contentLength) {
    const parsedLength = Number(contentLength);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_BODY_BYTES) {
      return {
        ok: false,
        response: errorResponse(
          413,
          'PAYLOAD_TOO_LARGE',
          'Ukuran data pesanan terlalu besar.'
        ),
      };
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return {
      ok: false,
      response: errorResponse(400, 'INVALID_BODY', 'Isi permintaan tidak dapat dibaca.'),
    };
  }

  // Hitung ukuran byte UTF-8 sebenarnya (bukan sekadar jumlah karakter JS UTF-16)
  if (TEXT_ENCODER.encode(rawText).byteLength > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: errorResponse(
        413,
        'PAYLOAD_TOO_LARGE',
        'Ukuran data pesanan terlalu besar.'
      ),
    };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return {
      ok: false,
      response: errorResponse(400, 'INVALID_JSON', 'Format JSON tidak valid.'),
    };
  }
}

export function validateTextField(
  value: unknown,
  options: {
    label: string;
    codePrefix: string;
    maxLength: number;
    required?: boolean;
  }
): { ok: true; value: string } | { ok: false; response: Response } {
  if (value === undefined || value === null) {
    if (options.required) {
      return {
        ok: false,
        response: errorResponse(
          400,
          `MISSING_${options.codePrefix}`,
          `Mohon isi ${options.label}.`
        ),
      };
    }
    return { ok: true, value: '' };
  }

  if (typeof value !== 'string') {
    return {
      ok: false,
      response: errorResponse(
        400,
        `INVALID_${options.codePrefix}`,
        `${options.label} harus berupa teks.`
      ),
    };
  }

  const trimmed = value.trim();
  if (options.required && !trimmed) {
    return {
      ok: false,
      response: errorResponse(
        400,
        `MISSING_${options.codePrefix}`,
        `Mohon isi ${options.label}.`
      ),
    };
  }

  if (trimmed.length > options.maxLength) {
    return {
      ok: false,
      response: errorResponse(
        400,
        `${options.codePrefix}_TOO_LONG`,
        `${options.label} maksimal ${options.maxLength} karakter.`
      ),
    };
  }

  return { ok: true, value: trimmed };
}

export function isValidPhone(value: string): boolean {
  if (!value) return true;
  if (value.length > 25 || !/^[0-9+\-\s()]+$/.test(value)) {
    return false;
  }
  const digits = value.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15;
}

export function isValidId(value: string, maxLength = 80): boolean {
  return value.length >= 1 && value.length <= maxLength && /^[a-zA-Z0-9_-]+$/.test(value);
}

export function isValidIdempotencyKey(value: string): boolean {
  return value.length >= 8 && value.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(value);
}

export function parseAllowedOrigins(rawOrigins: string | undefined, requestUrl: URL): Set<string> {
  const allowed = new Set<string>([requestUrl.origin]);
  if (!rawOrigins) return allowed;

  for (const entry of rawOrigins.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        allowed.add(parsed.origin);
      }
    } catch {
      // Abaikan entri origin yang tidak valid
    }
  }
  return allowed;
}

export interface OriginEvaluation {
  allowed: boolean;
  originHeader: string | null;
  corsOrigin: string | null;
}

/**
 * Evaluasi Origin berbasis ALLOWED_ORIGINS (plus origin deployment saat ini).
 * Catatan: Origin adalah lapisan perlindungan tambahan terhadap permintaan lintas-situs
 * dari browser, bukan autentikasi utama karena klien non-browser dapat memalsukannya.
 */
export function evaluateOrigin(
  request: Request,
  requestUrl: URL,
  rawAllowedOrigins?: string
): OriginEvaluation {
  const allowedOrigins = parseAllowedOrigins(rawAllowedOrigins, requestUrl);
  const rawOrigin = request.headers.get('Origin');
  const originHeader = rawOrigin ? rawOrigin.trim() : null;

  if (!originHeader) {
    const fetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
    // Tolak permintaan lintas-situs dari browser tanpa header Origin
    if (fetchSite === 'cross-site') {
      return { allowed: false, originHeader: null, corsOrigin: null };
    }
    return { allowed: true, originHeader: null, corsOrigin: null };
  }

  let normalizedOrigin: string;
  try {
    normalizedOrigin = new URL(originHeader).origin;
  } catch {
    return { allowed: false, originHeader, corsOrigin: null };
  }

  if (!allowedOrigins.has(normalizedOrigin)) {
    return { allowed: false, originHeader, corsOrigin: null };
  }

  return {
    allowed: true,
    originHeader: normalizedOrigin,
    corsOrigin: normalizedOrigin !== requestUrl.origin ? normalizedOrigin : null,
  };
}

export function buildCorsHeaders(
  evaluation: OriginEvaluation,
  allowMethods?: string
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (evaluation.originHeader) {
    headers.Vary = 'Origin';
  }
  if (evaluation.corsOrigin) {
    headers['Access-Control-Allow-Origin'] = evaluation.corsOrigin;
    headers['Access-Control-Allow-Headers'] =
      'Content-Type, Idempotency-Key, X-Order-Token, Authorization';
    if (allowMethods) {
      headers['Access-Control-Allow-Methods'] = allowMethods;
    }
  }
  return headers;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', TEXT_ENCODER.encode(input));
  const bytes = new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hmacSha256Base64Url(
  secret: string,
  message: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    TEXT_ENCODER.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, TEXT_ENCODER.encode(message));
  return bytesToBase64Url(new Uint8Array(signature));
}

export async function deriveOrderAccessToken(
  secret: string,
  orderId: string,
  idempotencyKey: string,
  requestHash: string
): Promise<string> {
  const domainInput = `order-access-v1:${orderId}:${idempotencyKey}:${requestHash}`;
  return hmacSha256Base64Url(secret, domainInput);
}

export function generateAccessToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bytesA = TEXT_ENCODER.encode(a);
  const bytesB = TEXT_ENCODER.encode(b);
  if (bytesA.byteLength !== bytesB.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < bytesA.byteLength; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

export const DEFAULT_ORDER_TOKEN_TTL_DAYS = 30;
export const MAX_ORDER_TOKEN_TTL_DAYS = 365;
export const MIN_ORDER_TOKEN_SECRET_LENGTH = 32;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
const STRICT_POSITIVE_INT_REGEX = /^[1-9][0-9]*$/;
const ISO_WITH_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/;

/**
 * Perbandingan deterministik berbasis kode karakter (UTF-16), bebas pengaruh locale.
 * Identik dengan implementasi di frontend.
 */
export function compareCanonicalId(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Validasi ketat ORDER_TOKEN_TTL_DAYS sebagai bilangan bulat positif tanpa karakter tambahan.
 * Nilai tidak valid, nol, negatif, desimal, atau melebihi batas akan memakai default 30 hari.
 */
export function parseOrderTokenTtlDays(rawValue: string | undefined): number {
  const raw = rawValue?.trim();
  if (!raw || !STRICT_POSITIVE_INT_REGEX.test(raw)) {
    return DEFAULT_ORDER_TOKEN_TTL_DAYS;
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_ORDER_TOKEN_TTL_DAYS) {
    return DEFAULT_ORDER_TOKEN_TTL_DAYS;
  }
  return parsed;
}

export type OrderTokenSecretStatus = 'ok' | 'missing' | 'short';

/**
 * Memvalidasi ORDER_TOKEN_SECRET (minimal 32 karakter).
 * Tidak pernah mencetak nilai secret ke log atau pesan peringatan.
 */
export function resolveOrderTokenSecret(
  rawSecret: string | undefined,
  onWarn?: (status: Exclude<OrderTokenSecretStatus, 'ok'>, message: string) => void
): { secret: string | null; status: OrderTokenSecretStatus } {
  const secret = rawSecret?.trim() ?? '';
  if (!secret) {
    onWarn?.(
      'missing',
      'Konfigurasi ORDER_TOKEN_SECRET belum diisi. Token akses acak digunakan; pemulihan token saat retry idempoten dinonaktifkan.'
    );
    return { secret: null, status: 'missing' };
  }
  if (secret.length < MIN_ORDER_TOKEN_SECRET_LENGTH) {
    onWarn?.(
      'short',
      `Konfigurasi ORDER_TOKEN_SECRET kurang dari panjang minimal ${MIN_ORDER_TOKEN_SECRET_LENGTH} karakter. Token akses acak digunakan; pemulihan token saat retry idempoten dinonaktifkan.`
    );
    return { secret: null, status: 'short' };
  }
  return { secret, status: 'ok' };
}

/**
 * Mem-parse timestamp ISO-8601 yang wajib memiliki timezone eksplisit (Z atau ±HH:MM)
 * dan memastikan tanggal kalender valid (mis. menolak 2026-02-30).
 */
export function parseIsoTimestampWithTz(raw: string): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = ISO_WITH_TZ_REGEX.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const tz = match[8];
  const tzHour = match[10] ? Number(match[10]) : 0;
  const tzMinute = match[11] ? Number(match[11]) : 0;

  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  if (tz !== 'Z' && (tzHour > 23 || tzMinute > 59)) return null;

  const utcCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() !== month - 1 ||
    utcCheck.getUTCDate() !== day
  ) {
    return null;
  }

  const parsedMs = Date.parse(trimmed);
  return Number.isFinite(parsedMs) ? parsedMs : null;
}

/**
 * Memeriksa apakah token pesanan sudah kedaluwarsa berdasarkan created_at dari database.
 * Timestamp tanpa timezone, tidak valid, atau terlalu jauh di masa depan diperlakukan kedaluwarsa.
 */
export function isOrderTokenExpired(
  createdAtIso: string,
  ttlDays: number,
  nowMs = Date.now()
): boolean {
  const createdMs = parseIsoTimestampWithTz(createdAtIso);
  if (createdMs === null) return true;
  if (createdMs > nowMs + MAX_FUTURE_SKEW_MS) return true;
  if (!Number.isFinite(ttlDays) || ttlDays < 1) return true;
  return nowMs - createdMs > ttlDays * MS_PER_DAY;
}

export const RATE_LIMIT_PERIOD_SECONDS = 60;
const MAX_CLIENT_IP_LENGTH = 64;

/**
 * Mengambil IP klien dari header CF-Connecting-IP yang disuntikkan oleh Cloudflare edge.
 * Jika tidak tersedia (mis. pengujian lokal), gunakan fallback "unknown".
 */
export function getClientIp(request: Request): string {
  const raw = request.headers.get('CF-Connecting-IP');
  const trimmed = raw ? raw.trim() : '';
  if (!trimmed) return 'unknown';
  return trimmed.slice(0, MAX_CLIENT_IP_LENGTH);
}

/**
 * Memeriksa Cloudflare Workers Rate Limiting binding.
 * - Jika binding tidak tersedia (lokal/test), lanjutkan tanpa memblokir.
 * - Jika limit tercapai, kembalikan HTTP 429 JSON konsisten + Retry-After + CORS headers.
 * - Jika limiter gagal internal, catat warning tanpa data sensitif dan fail-open.
 */
export async function checkRateLimit(
  limiter: RateLimit | undefined,
  key: string,
  corsHeaders: Record<string, string>,
  options: {
    retryAfterSeconds?: number;
    scope?: string;
    onError?: (message: string) => void;
  } = {}
): Promise<Response | null> {
  if (!limiter) return null;

  const retryAfterSeconds = options.retryAfterSeconds ?? RATE_LIMIT_PERIOD_SECONDS;
  const scope = options.scope ?? 'api';
  const onError = options.onError ?? console.warn;

  try {
    const outcome = await limiter.limit({ key });
    if (!outcome.success) {
      return errorResponse(
        429,
        'RATE_LIMITED',
        'Terlalu banyak permintaan. Silakan tunggu sebentar lalu coba lagi.',
        {
          ...corsHeaders,
          'Retry-After': String(retryAfterSeconds),
        }
      );
    }
    return null;
  } catch {
    onError(
      `[rate-limit] Pemeriksaan rate limit untuk ${scope} mengalami gangguan internal; melanjutkan ke validasi dan proteksi D1.`
    );
    return null;
  }
}
