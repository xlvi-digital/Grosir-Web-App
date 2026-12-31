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
  return value.length >= 6 && value.length <= 25 && /^[0-9+\-\s()]+$/.test(value);
}

export function isValidId(value: string, maxLength = 80): boolean {
  return value.length >= 1 && value.length <= maxLength && /^[a-zA-Z0-9_-]+$/.test(value);
}

export function isValidIdempotencyKey(value: string): boolean {
  return value.length >= 8 && value.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(value);
}

export function isSameOrigin(request: Request, url: URL): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  try {
    return new URL(origin).origin === url.origin;
  } catch {
    return false;
  }
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', TEXT_ENCODER.encode(input));
  const bytes = new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateAccessToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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
