import {
  constantTimeEqual,
  errorResponse,
  generateAccessToken,
  isSameOrigin,
  isValidId,
  isValidIdempotencyKey,
  isValidPhone,
  jsonResponse,
  readJsonBody,
  sha256Hex,
  validateTextField,
} from './http';
import {
  calculateOrderTotals,
  formatTanggalIndonesia,
  generateOrderId,
} from './pricing';
import type {
  Env,
  HargaTierDTO,
  HargaTierRow,
  ItemPesananRow,
  KategoriDTO,
  KategoriRow,
  MetodePengiriman,
  PengaturanRow,
  PengaturanTokoDTO,
  PesananDTO,
  PesananInternalRow,
  PesananRow,
  ProdukDTO,
  ProdukRow,
} from './types';

const ALLOWED_SORTS = new Set(['relevan', 'termurah', 'grosir']);
const MAX_ORDER_ITEMS = 50;
const MAX_ITEM_QTY = 100000;
const MAX_ORDER_ID_ATTEMPTS = 3;
const MAX_QUERY_PARAM_LENGTH = 100;
const MAX_TOKEN_LENGTH = 256;

function mapPengaturan(row: PengaturanRow): PengaturanTokoDTO {
  return {
    namaToko: row.nama_toko,
    slogan: row.slogan,
    nomorWhatsApp: row.nomor_whatsapp,
    teleponTampil: row.telepon_tampil,
    email: row.email,
    alamat: row.alamat,
    areaAntar: row.area_antar,
    jamBuka: row.jam_buka,
    ongkirStandar: row.ongkir_standar,
    minimalGratisOngkir: row.minimal_gratis_ongkir,
    sapaanWhatsAppCepat: row.sapaan_whatsapp_cepat,
    catatanContoh: row.catatan_contoh,
  };
}

function mapKategori(row: KategoriRow): KategoriDTO {
  return {
    id: row.id,
    nama: row.nama,
    ringkas: row.ringkas,
    gambar: row.gambar,
  };
}

function mapProduk(row: ProdukRow, tiers: HargaTierDTO[]): ProdukDTO {
  return {
    id: row.id,
    nama: row.nama,
    kategoriId: row.kategori_id,
    merek: row.merek,
    satuan: row.satuan,
    isiKemasan: row.isi_kemasan,
    minimalOrder: row.minimal_order,
    stok: row.status_stok,
    sisaStok: row.sisa_stok,
    hargaEceran: row.harga_eceran,
    tierHarga: [...tiers].sort((a, b) => a.minQty - b.minQty),
    gambar: row.gambar,
    deskripsi: row.deskripsi,
    unggulan: row.unggulan === 1,
  };
}

function mapPesanan(
  row: PesananRow,
  items: ItemPesananRow[],
  options: { includePhone?: boolean } = {}
): PesananDTO {
  return {
    id: row.id,
    tanggal: row.tanggal_tampil,
    status: row.status,
    metode: row.metode,
    namaPemesan: row.nama_pemesan,
    noHp: options.includePhone ? row.no_hp : '',
    alamat: row.alamat,
    catatan: row.catatan,
    items: items.map((item) => ({
      produkId: item.produk_id ?? '',
      nama: item.nama_produk,
      satuan: item.satuan_snapshot,
      qty: item.qty,
      hargaSatuan: item.harga_satuan,
      subtotal: item.subtotal,
    })),
    subtotal: row.subtotal,
    hematGrosir: row.hemat_grosir,
    ongkir: row.ongkir,
    total: row.total,
    ...(row.is_contoh === 1 ? { contoh: true } : {}),
  };
}

async function getTiersByProductIds(
  db: D1Database,
  productIds: string[]
): Promise<Map<string, HargaTierDTO[]>> {
  const tierMap = new Map<string, HargaTierDTO[]>();
  if (productIds.length === 0) return tierMap;

  const placeholders = productIds.map(() => '?').join(', ');
  const { results } = await db
    .prepare(
      `SELECT id, produk_id, min_qty, harga, label
       FROM harga_bertingkat
       WHERE produk_id IN (${placeholders})
       ORDER BY min_qty ASC`
    )
    .bind(...productIds)
    .all<HargaTierRow>();

  for (const row of results) {
    const existing = tierMap.get(row.produk_id) ?? [];
    existing.push({
      minQty: row.min_qty,
      harga: row.harga,
      label: row.label,
    });
    tierMap.set(row.produk_id, existing);
  }

  return tierMap;
}

async function loadOrderItems(db: D1Database, orderId: string): Promise<ItemPesananRow[]> {
  const { results } = await db
    .prepare(
      `SELECT produk_id, nama_produk, satuan_snapshot, qty, harga_satuan, subtotal
       FROM item_pesanan
       WHERE pesanan_id = ?
       ORDER BY rowid ASC`
    )
    .bind(orderId)
    .all<ItemPesananRow>();
  return results;
}

async function findInternalOrderById(
  db: D1Database,
  orderId: string
): Promise<{ row: PesananInternalRow; dto: PesananDTO } | null> {
  const orderRow = await db
    .prepare(
      `SELECT id, status, metode, nama_pemesan, no_hp, alamat, catatan,
              subtotal, hemat_grosir, ongkir, total, tanggal_tampil, is_contoh,
              request_hash, access_token_hash
       FROM pesanan
       WHERE id = ?
       LIMIT 1`
    )
    .bind(orderId)
    .first<PesananInternalRow>();

  if (!orderRow) return null;
  const itemRows = await loadOrderItems(db, orderRow.id);
  return {
    row: orderRow,
    dto: mapPesanan(orderRow, itemRows, { includePhone: false }),
  };
}

async function findInternalOrderByIdempotencyKey(
  db: D1Database,
  idempotencyKey: string
): Promise<{ row: PesananInternalRow; dto: PesananDTO } | null> {
  const orderRow = await db
    .prepare(
      `SELECT id, status, metode, nama_pemesan, no_hp, alamat, catatan,
              subtotal, hemat_grosir, ongkir, total, tanggal_tampil, is_contoh,
              request_hash, access_token_hash
       FROM pesanan
       WHERE idempotency_key = ?
       LIMIT 1`
    )
    .bind(idempotencyKey)
    .first<PesananInternalRow>();

  if (!orderRow) return null;
  const itemRows = await loadOrderItems(db, orderRow.id);
  return {
    row: orderRow,
    dto: mapPesanan(orderRow, itemRows, { includePhone: false }),
  };
}

function extractOrderAccessToken(request: Request): string {
  const headerToken = request.headers.get('X-Order-Token');
  if (headerToken !== null && headerToken.trim()) {
    return headerToken.trim();
  }
  const authHeader = request.headers.get('Authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

function isSameRequestHash(storedHash: string | null, requestHash: string): boolean {
  if (!storedHash) return false;
  return constantTimeEqual(storedHash, requestHash);
}

async function handleGetSettings(env: Env): Promise<Response> {
  const row = await env.DB.prepare(
    `SELECT id, nama_toko, slogan, nomor_whatsapp, telepon_tampil, email,
            alamat, area_antar, jam_buka, ongkir_standar, minimal_gratis_ongkir,
            sapaan_whatsapp_cepat, catatan_contoh
     FROM pengaturan_toko
     WHERE id = 'utama'
     LIMIT 1`
  ).first<PengaturanRow>();

  if (!row) {
    return errorResponse(404, 'SETTINGS_NOT_FOUND', 'Pengaturan toko belum tersedia.');
  }

  return jsonResponse({ ok: true, data: mapPengaturan(row) });
}

async function handleGetCategories(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT id, nama, ringkas, gambar, urutan
     FROM kategori
     WHERE aktif = 1
     ORDER BY urutan ASC, nama ASC`
  ).all<KategoriRow>();

  return jsonResponse({
    ok: true,
    data: results.map(mapKategori),
  });
}

async function handleGetProducts(env: Env, url: URL): Promise<Response> {
  const kategoriCheck = validateTextField(url.searchParams.get('kategori'), {
    label: 'Parameter kategori',
    codePrefix: 'CATEGORY',
    maxLength: 64,
  });
  if (!kategoriCheck.ok) return kategoriCheck.response;
  const kategori = kategoriCheck.value;

  const queryCheck = validateTextField(url.searchParams.get('q'), {
    label: 'Kata kunci pencarian',
    codePrefix: 'SEARCH_QUERY',
    maxLength: MAX_QUERY_PARAM_LENGTH,
  });
  if (!queryCheck.ok) return queryCheck.response;
  const query = queryCheck.value.toLowerCase();

  const sortCheck = validateTextField(url.searchParams.get('sort'), {
    label: 'Parameter urutan',
    codePrefix: 'SORT',
    maxLength: 20,
  });
  if (!sortCheck.ok) return sortCheck.response;
  const sortParam = sortCheck.value || 'relevan';
  const sort = ALLOWED_SORTS.has(sortParam) ? sortParam : 'relevan';
  const unggulanParam = url.searchParams.get('unggulan');

  const conditions: string[] = ['p.aktif = 1', 'k.aktif = 1'];
  const bindings: (string | number)[] = [];

  if (kategori && kategori !== 'semua') {
    if (!isValidId(kategori, 64)) {
      return errorResponse(400, 'INVALID_CATEGORY', 'ID kategori tidak valid.');
    }
    conditions.push('p.kategori_id = ?');
    bindings.push(kategori);
  }

  if (unggulanParam === '1' || unggulanParam === 'true') {
    conditions.push('p.unggulan = 1');
  }

  if (query) {
    const likePattern = `%${query}%`;
    conditions.push(
      '(LOWER(p.nama) LIKE ? OR LOWER(p.merek) LIKE ? OR LOWER(p.satuan) LIKE ? OR LOWER(p.deskripsi) LIKE ?)'
    );
    bindings.push(likePattern, likePattern, likePattern, likePattern);
  }

  const orderBy =
    sort === 'termurah' ? 'p.harga_eceran ASC, p.urutan ASC' : 'p.urutan ASC, p.nama ASC';

  const { results: productRows } = await env.DB.prepare(
    `SELECT p.id, p.nama, p.kategori_id, p.merek, p.satuan, p.isi_kemasan, p.minimal_order,
            p.status_stok, p.sisa_stok, p.batas_stok_menipis, p.harga_eceran,
            p.gambar, p.deskripsi, p.unggulan
     FROM produk p
     INNER JOIN kategori k ON k.id = p.kategori_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY ${orderBy}`
  )
    .bind(...bindings)
    .all<ProdukRow>();

  const tierMap = await getTiersByProductIds(
    env.DB,
    productRows.map((p) => p.id)
  );

  let products = productRows.map((row) => mapProduk(row, tierMap.get(row.id) ?? []));

  if (sort === 'grosir') {
    products = [...products].sort((a, b) => {
      const minA =
        a.tierHarga.length > 0 ? Math.min(...a.tierHarga.map((t) => t.harga)) : a.hargaEceran;
      const minB =
        b.tierHarga.length > 0 ? Math.min(...b.tierHarga.map((t) => t.harga)) : b.hargaEceran;
      const discA = a.hargaEceran > 0 ? (a.hargaEceran - minA) / a.hargaEceran : 0;
      const discB = b.hargaEceran > 0 ? (b.hargaEceran - minB) / b.hargaEceran : 0;
      return discB - discA;
    });
  }

  return jsonResponse({ ok: true, data: products });
}

async function handleGetProductById(env: Env, id: string): Promise<Response> {
  if (!isValidId(id, 80)) {
    return errorResponse(400, 'INVALID_PRODUCT_ID', 'ID produk tidak valid.');
  }

  const row = await env.DB.prepare(
    `SELECT p.id, p.nama, p.kategori_id, p.merek, p.satuan, p.isi_kemasan, p.minimal_order,
            p.status_stok, p.sisa_stok, p.batas_stok_menipis, p.harga_eceran,
            p.gambar, p.deskripsi, p.unggulan
     FROM produk p
     INNER JOIN kategori k ON k.id = p.kategori_id
     WHERE p.id = ? AND p.aktif = 1 AND k.aktif = 1
     LIMIT 1`
  )
    .bind(id)
    .first<ProdukRow>();

  if (!row) {
    return errorResponse(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');
  }

  const tierMap = await getTiersByProductIds(env.DB, [row.id]);
  return jsonResponse({ ok: true, data: mapProduk(row, tierMap.get(row.id) ?? []) });
}

async function handleGetOrderById(
  env: Env,
  id: string,
  request: Request
): Promise<Response> {
  if (!isValidId(id, 64)) {
    return errorResponse(400, 'INVALID_ORDER_ID', 'Kode pesanan tidak valid.');
  }

  const rawToken = extractOrderAccessToken(request);
  if (!rawToken) {
    return errorResponse(
      401,
      'ORDER_TOKEN_REQUIRED',
      'Token akses pesanan diperlukan untuk melihat status pesanan.'
    );
  }

  if (rawToken.length > MAX_TOKEN_LENGTH) {
    return errorResponse(403, 'INVALID_ORDER_TOKEN', 'Token akses pesanan tidak valid.');
  }

  const order = await findInternalOrderById(env.DB, id);
  if (!order) {
    return errorResponse(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.');
  }

  const tokenHash = await sha256Hex(rawToken);
  if (
    !order.row.access_token_hash ||
    !constantTimeEqual(order.row.access_token_hash, tokenHash)
  ) {
    return errorResponse(403, 'INVALID_ORDER_TOKEN', 'Token akses pesanan tidak valid.');
  }

  return jsonResponse({ ok: true, data: order.dto });
}

async function handleCreateOrder(
  env: Env,
  request: Request,
  url: URL
): Promise<Response> {
  if (!isSameOrigin(request, url)) {
    return errorResponse(
      403,
      'FORBIDDEN_ORIGIN',
      'Asal permintaan tidak diizinkan.'
    );
  }

  const rawIdempotencyHeader = request.headers.get('Idempotency-Key');
  const idempotencyKey = (rawIdempotencyHeader ?? '').trim();
  if (!idempotencyKey) {
    return errorResponse(
      400,
      'MISSING_IDEMPOTENCY_KEY',
      'Header Idempotency-Key wajib disertakan untuk membuat pesanan.'
    );
  }
  if (!isValidIdempotencyKey(idempotencyKey)) {
    return errorResponse(
      400,
      'INVALID_IDEMPOTENCY_KEY',
      'Kunci idempotensi pesanan tidak valid.'
    );
  }

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;

  if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
    return errorResponse(400, 'INVALID_BODY', 'Data pesanan harus berupa objek JSON.');
  }

  const body = parsed.data as Record<string, unknown>;

  const metodeRaw = body.metode;
  if (metodeRaw !== 'antar' && metodeRaw !== 'ambil') {
    return errorResponse(
      400,
      'INVALID_METHOD',
      'Metode penerimaan barang harus "antar" atau "ambil".'
    );
  }
  const metode: MetodePengiriman = metodeRaw;

  const namaCheck = validateTextField(body.namaPemesan, {
    label: 'Nama pemesan atau nama warung',
    codePrefix: 'NAME',
    maxLength: 120,
    required: true,
  });
  if (!namaCheck.ok) return namaCheck.response;
  const namaPemesan = namaCheck.value;

  const noHpCheck = validateTextField(body.noHp, {
    label: 'Nomor WhatsApp / HP',
    codePrefix: 'PHONE',
    maxLength: 25,
  });
  if (!noHpCheck.ok) return noHpCheck.response;
  const noHp = noHpCheck.value;
  if (!isValidPhone(noHp)) {
    return errorResponse(
      400,
      'INVALID_PHONE',
      'Format nomor WhatsApp atau HP tidak valid.'
    );
  }

  const catatanCheck = validateTextField(body.catatan, {
    label: 'Catatan pesanan',
    codePrefix: 'NOTES',
    maxLength: 300,
  });
  if (!catatanCheck.ok) return catatanCheck.response;
  const catatan = catatanCheck.value;

  const alamatCheck = validateTextField(body.alamat, {
    label: 'Alamat lengkap pengantaran',
    codePrefix: 'ADDRESS',
    maxLength: 300,
    required: metode === 'antar',
  });
  if (!alamatCheck.ok) return alamatCheck.response;
  const alamat = metode === 'antar' ? alamatCheck.value : 'Ambil di toko';

  if (!Array.isArray(body.items) || body.items.length === 0) {
    return errorResponse(
      400,
      'EMPTY_ITEMS',
      'Daftar barang pesanan tidak boleh kosong.'
    );
  }

  if (body.items.length > MAX_ORDER_ITEMS) {
    return errorResponse(
      400,
      'TOO_MANY_ITEMS',
      `Maksimal ${MAX_ORDER_ITEMS} jenis produk dalam satu pesanan.`
    );
  }

  // Normalisasi dan gabungkan item dengan produkId sama (cegah bypass cek stok)
  const qtyByProduct = new Map<string, number>();
  for (const rawItem of body.items) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      return errorResponse(400, 'INVALID_ITEM', 'Format item pesanan tidak valid.');
    }
    const itemObj = rawItem as Record<string, unknown>;
    const produkId = typeof itemObj.produkId === 'string' ? itemObj.produkId.trim() : '';
    const qty = itemObj.qty;

    if (!isValidId(produkId, 80)) {
      return errorResponse(400, 'INVALID_PRODUCT_ID', 'ID produk pesanan tidak valid.');
    }

    if (
      typeof qty !== 'number' ||
      !Number.isSafeInteger(qty) ||
      qty < 1 ||
      qty > MAX_ITEM_QTY
    ) {
      return errorResponse(
        400,
        'INVALID_QUANTITY',
        `Jumlah untuk produk "${produkId}" harus bilangan bulat positif.`
      );
    }

    const totalQty = (qtyByProduct.get(produkId) ?? 0) + qty;
    if (totalQty > MAX_ITEM_QTY) {
      return errorResponse(
        400,
        'INVALID_QUANTITY',
        `Jumlah untuk produk "${produkId}" melebihi batas maksimal.`
      );
    }
    qtyByProduct.set(produkId, totalQty);
  }

  // Hash kanonik payload agar idempotency key yang sama dengan isi berbeda ditolak (409)
  const canonicalItems = Array.from(qtyByProduct.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([produkId, qty]) => ({ produkId, qty }));
  const requestHash = await sha256Hex(
    JSON.stringify({
      metode,
      namaPemesan,
      noHp,
      alamat,
      catatan,
      items: canonicalItems,
    })
  );

  // Cek idempotensi sebelum menyentuh stok
  const existingOrder = await findInternalOrderByIdempotencyKey(env.DB, idempotencyKey);
  if (existingOrder) {
    if (isSameRequestHash(existingOrder.row.request_hash, requestHash)) {
      return jsonResponse({ ok: true, data: existingOrder.dto, duplicate: true }, 200);
    }
    return errorResponse(
      409,
      'IDEMPOTENCY_KEY_CONFLICT',
      'Kunci idempotensi sudah digunakan untuk permintaan pesanan yang berbeda.'
    );
  }

  // Ambil pengaturan toko aktif dari database
  const pengaturan = await env.DB.prepare(
    `SELECT id, ongkir_standar, minimal_gratis_ongkir
     FROM pengaturan_toko
     WHERE id = 'utama'
     LIMIT 1`
  ).first<Pick<PengaturanRow, 'id' | 'ongkir_standar' | 'minimal_gratis_ongkir'>>();

  if (!pengaturan) {
    return errorResponse(
      500,
      'SETTINGS_MISSING',
      'Pengaturan toko di database belum dikonfigurasi.'
    );
  }

  // Ambil seluruh produk aktif (di kategori aktif) & skema harga bertingkat dari database
  const productIds = Array.from(qtyByProduct.keys());
  const placeholders = productIds.map(() => '?').join(', ');
  const { results: productRows } = await env.DB.prepare(
    `SELECT p.id, p.nama, p.kategori_id, p.merek, p.satuan, p.isi_kemasan, p.minimal_order,
            p.status_stok, p.sisa_stok, p.batas_stok_menipis, p.harga_eceran,
            p.gambar, p.deskripsi, p.unggulan
     FROM produk p
     INNER JOIN kategori k ON k.id = p.kategori_id
     WHERE p.id IN (${placeholders}) AND p.aktif = 1 AND k.aktif = 1`
  )
    .bind(...productIds)
    .all<ProdukRow>();

  const productMap = new Map<string, ProdukRow>(productRows.map((p) => [p.id, p]));
  const tierMap = await getTiersByProductIds(env.DB, productIds);

  const itemsForPricing: { produk: ProdukRow; tiers: HargaTierDTO[]; qty: number }[] = [];
  for (const [produkId, qty] of qtyByProduct.entries()) {
    const produk = productMap.get(produkId);
    if (!produk) {
      return errorResponse(
        404,
        'PRODUCT_NOT_FOUND',
        `Produk "${produkId}" tidak ditemukan atau sedang nonaktif.`
      );
    }
    if (produk.status_stok === 'habis' || produk.sisa_stok <= 0) {
      return errorResponse(
        409,
        'OUT_OF_STOCK',
        `Stok ${produk.nama} sedang habis.`
      );
    }
    if (qty < produk.minimal_order) {
      return errorResponse(
        400,
        'BELOW_MIN_ORDER',
        `Minimal order ${produk.nama} adalah ${produk.minimal_order} ${produk.satuan}.`
      );
    }
    if (qty > produk.sisa_stok) {
      return errorResponse(
        409,
        'INSUFFICIENT_STOCK',
        `Stok ${produk.nama} tersisa ${produk.sisa_stok} ${produk.satuan}.`
      );
    }

    itemsForPricing.push({
      produk,
      tiers: tierMap.get(produk.id) ?? [],
      qty,
    });
  }

  // Hitung ulang harga bertingkat, hemat grosir, ongkir, dan total di server
  let totals;
  try {
    totals = calculateOrderTotals(itemsForPricing, pengaturan, metode);
  } catch (err) {
    if (err instanceof RangeError) {
      return errorResponse(
        400,
        'INVALID_TOTAL',
        'Nominal pesanan melebihi batas perhitungan aman.'
      );
    }
    throw err;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const tanggalTampil = formatTanggalIndonesia(now);

  // Generate token akses acak untuk GET /api/orders/:id (hanya hash yang disimpan di DB)
  const rawAccessToken = generateAccessToken();
  const accessTokenHash = await sha256Hex(rawAccessToken);

  for (let attempt = 1; attempt <= MAX_ORDER_ID_ATTEMPTS; attempt += 1) {
    const orderId = generateOrderId(now);

    // Pengurangan stok, cek aktif = 1, cek sisa_stok >= qty, pencatatan pergerakan_stok,
    // dan verifikasi changes() = 1 dijalankan secara atomik oleh trigger SQLite
    // trg_item_pesanan_kurangi_stok saat setiap baris item_pesanan disisipkan.
    const statements: D1PreparedStatement[] = [
      env.DB.prepare(
        `INSERT INTO pesanan (
           id, idempotency_key, request_hash, access_token_hash,
           sumber, status, metode,
           nama_pemesan, no_hp, alamat, catatan,
           subtotal, hemat_grosir, ongkir, total,
           tanggal_tampil, is_contoh, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'online', 'Menunggu konfirmasi', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      ).bind(
        orderId,
        idempotencyKey,
        requestHash,
        accessTokenHash,
        metode,
        namaPemesan,
        noHp,
        alamat,
        catatan,
        totals.subtotal,
        totals.hematGrosir,
        totals.ongkir,
        totals.total,
        tanggalTampil,
        nowIso,
        nowIso
      ),
    ];

    for (const line of totals.lines) {
      const itemId = `item-${orderId}-${crypto.randomUUID().slice(0, 8)}`;
      statements.push(
        env.DB.prepare(
          `INSERT INTO item_pesanan (
             id, pesanan_id, produk_id, nama_produk, merek_snapshot,
             satuan_snapshot, tier_label_snapshot, qty,
             harga_eceran_snapshot, harga_satuan, subtotal, hemat_baris, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          itemId,
          orderId,
          line.produk.id,
          line.produk.nama,
          line.produk.merek,
          line.produk.satuan,
          line.tierAktif.label,
          line.qty,
          line.produk.harga_eceran,
          line.hargaSatuan,
          line.subtotal,
          line.hematBaris,
          nowIso
        )
      );
    }

    try {
      await env.DB.batch(statements);

      const createdOrder: PesananDTO = {
        id: orderId,
        tanggal: tanggalTampil,
        status: 'Menunggu konfirmasi',
        metode,
        namaPemesan,
        noHp,
        alamat,
        catatan,
        items: totals.lines.map((line) => ({
          produkId: line.produk.id,
          nama: line.produk.nama,
          satuan: line.produk.satuan,
          qty: line.qty,
          hargaSatuan: line.hargaSatuan,
          subtotal: line.subtotal,
        })),
        subtotal: totals.subtotal,
        hematGrosir: totals.hematGrosir,
        ongkir: totals.ongkir,
        total: totals.total,
      };

      return jsonResponse({ ok: true, data: createdOrder, accessToken: rawAccessToken }, 201);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';

      // Error eksplisit dari trigger atomik SQLite
      if (message.includes('ERR_PRODUCT_INACTIVE')) {
        return errorResponse(
          409,
          'PRODUCT_INACTIVE',
          'Salah satu produk baru saja dinonaktifkan. Silakan perbarui keranjang.'
        );
      }
      if (
        message.includes('ERR_INSUFFICIENT_STOCK') ||
        message.includes('ERR_STOCK_UPDATE_FAILED') ||
        message.includes('ERR_STOCK_LOG_FAILED')
      ) {
        return errorResponse(
          409,
          'INSUFFICIENT_STOCK',
          'Stok salah satu produk baru saja berubah dan tidak mencukupi. Silakan perbarui keranjang.'
        );
      }

      // Cek race condition idempotency_key secara langsung di DB (tidak bergantung pada teks error)
      const raceExisting = await findInternalOrderByIdempotencyKey(env.DB, idempotencyKey);
      if (raceExisting) {
        if (isSameRequestHash(raceExisting.row.request_hash, requestHash)) {
          return jsonResponse({ ok: true, data: raceExisting.dto, duplicate: true }, 200);
        }
        return errorResponse(
          409,
          'IDEMPOTENCY_KEY_CONFLICT',
          'Kunci idempotensi sudah digunakan untuk permintaan pesanan yang berbeda.'
        );
      }

      // Cek bentrok ID pesanan (PRIMARY KEY collision yang sangat jarang)
      const existingById = await env.DB.prepare(
        `SELECT id FROM pesanan WHERE id = ? LIMIT 1`
      )
        .bind(orderId)
        .first<{ id: string }>();
      if (existingById && attempt < MAX_ORDER_ID_ATTEMPTS) {
        continue;
      }

      if (message.includes('CHECK constraint failed')) {
        return errorResponse(
          409,
          'ORDER_CONSTRAINT_VIOLATION',
          'Data atau stok pesanan berubah saat diproses. Silakan perbarui keranjang dan coba lagi.'
        );
      }

      console.error('Failed to create order batch:', err);
      return errorResponse(
        500,
        'ORDER_CREATION_FAILED',
        'Pesanan gagal disimpan. Silakan coba lagi.'
      );
    }
  }

  return errorResponse(
    500,
    'ORDER_ID_GENERATION_FAILED',
    'Gagal membuat kode pesanan unik. Silakan coba lagi.'
  );
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();

  try {
    if (path === '/api/settings') {
      if (method !== 'GET') {
        return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Metode HTTP tidak diizinkan.', {
          Allow: 'GET',
        });
      }
      return await handleGetSettings(env);
    }

    if (path === '/api/categories') {
      if (method !== 'GET') {
        return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Metode HTTP tidak diizinkan.', {
          Allow: 'GET',
        });
      }
      return await handleGetCategories(env);
    }

    if (path === '/api/products') {
      if (method !== 'GET') {
        return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Metode HTTP tidak diizinkan.', {
          Allow: 'GET',
        });
      }
      return await handleGetProducts(env, url);
    }

    const productMatch = path.match(/^\/api\/products\/([^/]+)$/);
    if (productMatch) {
      if (method !== 'GET') {
        return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Metode HTTP tidak diizinkan.', {
          Allow: 'GET',
        });
      }
      let productId: string;
      try {
        productId = decodeURIComponent(productMatch[1]);
      } catch {
        return errorResponse(400, 'INVALID_PRODUCT_ID', 'ID produk tidak valid.');
      }
      return await handleGetProductById(env, productId);
    }

    if (path === '/api/orders') {
      if (method !== 'POST') {
        return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Metode HTTP tidak diizinkan.', {
          Allow: 'POST',
        });
      }
      return await handleCreateOrder(env, request, url);
    }

    const orderMatch = path.match(/^\/api\/orders\/([^/]+)$/);
    if (orderMatch) {
      if (method !== 'GET') {
        return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Metode HTTP tidak diizinkan.', {
          Allow: 'GET',
        });
      }
      let orderId: string;
      try {
        orderId = decodeURIComponent(orderMatch[1]);
      } catch {
        return errorResponse(400, 'INVALID_ORDER_ID', 'Kode pesanan tidak valid.');
      }
      return await handleGetOrderById(env, orderId, request);
    }

    return errorResponse(404, 'NOT_FOUND', 'Endpoint API tidak ditemukan.');
  } catch (err) {
    console.error('Unhandled API error:', err);
    return errorResponse(500, 'INTERNAL_ERROR', 'Terjadi kesalahan pada server.');
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleApi(request, env, url);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
