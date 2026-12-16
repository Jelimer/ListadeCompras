import { createHash } from 'crypto';

export interface CloudSyncRecord {
  version: 1;
  revision: number;
  updatedAt: number;
  items: unknown[];
  budget: number;
  receipts: unknown[];
  storeCoordinates: Record<string, unknown>;
  locationOrder: string[];
  tripsData?: unknown;
  origin?: unknown;
  tombstones: Record<string, number>;
}

export interface SyncStorageAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface UpstashCredentials {
  url: string;
  token: string;
}

const MAX_PAYLOAD_BYTES = 3 * 1024 * 1024; // 3 MB límite defensivo
const SOFT_THUMBNAIL_PRUNE_BYTES = 600 * 1024; // 600 KB umbral para compactar miniaturas
const MIN_SYNC_KEY_LEN = 4;
const MAX_SYNC_KEY_LEN = 128;

export function resolveUpstashCredentials(
  env: Record<string, string | undefined> = process.env
): UpstashCredentials | null {
  const url = (
    env.UPSTASH_REDIS_REST_URL ||
    env.KV_REST_API_URL ||
    env.REDIS_REST_URL ||
    ''
  ).trim();
  const token = (
    env.UPSTASH_REDIS_REST_TOKEN ||
    env.KV_REST_API_TOKEN ||
    env.REDIS_REST_TOKEN ||
    ''
  ).trim();

  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

export function isCloudSyncConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return resolveUpstashCredentials(env) !== null;
}

export function normalizeSyncPassphrase(rawKey: unknown): string | null {
  if (typeof rawKey !== 'string') return null;
  const normalized = rawKey.trim().toLowerCase();
  if (normalized.length < MIN_SYNC_KEY_LEN || normalized.length > MAX_SYNC_KEY_LEN) {
    return null;
  }
  return normalized;
}

export function hashSyncKeyToRedisKey(passphrase: string): string {
  const hash = createHash('sha256')
    .update(`lista-compras:sync:v1:${passphrase}`)
    .digest('hex');
  return `lista_compras_sync_v1:${hash}`;
}

export function createUpstashAdapter(
  creds: UpstashCredentials,
  fetchImpl: typeof fetch = fetch
): SyncStorageAdapter {
  return {
    async get(key: string): Promise<string | null> {
      const res = await fetchImpl(creds.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(['GET', key]),
      });

      if (!res.ok) {
        throw new Error(`UPSTASH_HTTP_${res.status}`);
      }

      const data = (await res.json()) as { result?: unknown; error?: string };
      if (data.error) {
        throw new Error(`UPSTASH_ERROR:${data.error}`);
      }
      if (data.result === null || data.result === undefined) return null;
      return typeof data.result === 'string' ? data.result : JSON.stringify(data.result);
    },

    async set(key: string, value: string): Promise<void> {
      const res = await fetchImpl(creds.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(['SET', key, value]),
      });

      if (!res.ok) {
        throw new Error(`UPSTASH_HTTP_${res.status}`);
      }

      const data = (await res.json()) as { result?: unknown; error?: string };
      if (data.error) {
        throw new Error(`UPSTASH_ERROR:${data.error}`);
      }
    },
  };
}

function sanitizeIncomingTombstones(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const now = Date.now();
  const maxAgeMs = 30 * 24 * 60 * 60 * 1000;
  const entries: Array<[string, number]> = [];
  for (const [id, ts] of Object.entries(raw as Record<string, unknown>)) {
    const cleanId = id.trim();
    const numTs = Number(ts);
    if (!cleanId || !Number.isFinite(numTs) || numTs <= 0) continue;
    if (now - numTs > maxAgeMs) continue;
    entries.push([cleanId, numTs]);
  }
  entries.sort((a, b) => b[1] - a[1]);
  const clean: Record<string, number> = {};
  for (const [id, ts] of entries.slice(0, 500)) {
    clean[id] = ts;
  }
  return clean;
}

function compactReceiptsForCloud(rawReceipts: unknown[], maxWithPreview: number): unknown[] {
  let kept = 0;
  return rawReceipts.map((r) => {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return r;
    const rec = r as Record<string, unknown>;
    if (!rec.imagePreview) return rec;
    if (kept < maxWithPreview) {
      kept++;
      return rec;
    }
    const { imagePreview: _omitted, ...rest } = rec;
    return rest;
  });
}

export function sanitizeCloudSnapshotForStorage(
  rawSnapshot: unknown,
  nextRevision: number
): CloudSyncRecord | null {
  if (!rawSnapshot || typeof rawSnapshot !== 'object' || Array.isArray(rawSnapshot)) {
    return null;
  }
  const src = rawSnapshot as Record<string, unknown>;
  if (!Array.isArray(src.items)) {
    return null;
  }

  const rawBudget = Number(src.budget);
  const budget = Number.isFinite(rawBudget) && rawBudget >= 0 ? rawBudget : 0;

  const receipts = Array.isArray(src.receipts) ? src.receipts : [];
  const storeCoordinates =
    src.storeCoordinates &&
    typeof src.storeCoordinates === 'object' &&
    !Array.isArray(src.storeCoordinates)
      ? (src.storeCoordinates as Record<string, unknown>)
      : {};
  const locationOrder = Array.isArray(src.locationOrder)
    ? src.locationOrder.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];

  const record: CloudSyncRecord = {
    version: 1,
    revision: Math.max(1, Math.floor(nextRevision)),
    updatedAt: Date.now(),
    items: src.items,
    budget,
    receipts: compactReceiptsForCloud(receipts, 10),
    storeCoordinates,
    locationOrder,
    ...(src.tripsData && typeof src.tripsData === 'object' ? { tripsData: src.tripsData } : {}),
    ...(src.origin && typeof src.origin === 'object' ? { origin: src.origin } : {}),
    tombstones: sanitizeIncomingTombstones(src.tombstones),
  };

  let serialized = JSON.stringify(record);
  if (Buffer.byteLength(serialized, 'utf8') > SOFT_THUMBNAIL_PRUNE_BYTES) {
    record.receipts = compactReceiptsForCloud(receipts, 0);
    serialized = JSON.stringify(record);
  }
  if (Buffer.byteLength(serialized, 'utf8') > MAX_PAYLOAD_BYTES) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }

  return record;
}

export interface SyncRequestInput {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface SyncResponseOutput {
  status: number;
  body: Record<string, unknown>;
}

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers || {})) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

export async function handleSyncApiRequest(
  req: SyncRequestInput,
  options?: {
    adapter?: SyncStorageAdapter | null;
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
  }
): Promise<SyncResponseOutput> {
  const method = (req.method || 'GET').toUpperCase();

  if (method !== 'GET' && method !== 'PUT') {
    return {
      status: 405,
      body: { success: false, error: 'Método no permitido. Usa GET o PUT.' },
    };
  }

  const adapter =
    options?.adapter !== undefined
      ? options.adapter
      : (() => {
          const creds = resolveUpstashCredentials(options?.env);
          return creds ? createUpstashAdapter(creds, options?.fetchImpl) : null;
        })();

  const checkParam = req.query?.check;
  const isStatusCheck =
    method === 'GET' &&
    (checkParam === '1' ||
      checkParam === 'true' ||
      (Array.isArray(checkParam) && checkParam[0] === '1'));

  if (isStatusCheck) {
    return {
      status: 200,
      body: {
        success: true,
        configured: adapter !== null,
      },
    };
  }

  if (!adapter) {
    return {
      status: 503,
      body: {
        success: false,
        configured: false,
        error:
          'La base de datos en la nube aún no está conectada en Vercel (faltan UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN).',
      },
    };
  }

  const rawSyncKey = readHeader(req.headers, 'x-sync-key');
  const passphrase = normalizeSyncPassphrase(rawSyncKey);
  if (!passphrase) {
    return {
      status: 400,
      body: {
        success: false,
        configured: true,
        error: 'Ingresa una clave de sincronización válida (entre 4 y 128 caracteres).',
      },
    };
  }

  const redisKey = hashSyncKeyToRedisKey(passphrase);

  try {
    const rawExisting = await adapter.get(redisKey);
    let existing: CloudSyncRecord | null = null;
    if (rawExisting) {
      try {
        const parsed = JSON.parse(rawExisting) as CloudSyncRecord;
        if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) {
          existing = parsed;
        }
      } catch {
        existing = null;
      }
    }

    if (method === 'GET') {
      return {
        status: 200,
        body: {
          success: true,
          configured: true,
          exists: existing !== null,
          snapshot: existing,
        },
      };
    }

    // PUT: guardar snapshot con control de revisión optimista
    const payload =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : {};
    const force = Boolean(payload.force);
    const expectedRevisionRaw = payload.expectedRevision;
    const expectedRevision =
      typeof expectedRevisionRaw === 'number' && Number.isFinite(expectedRevisionRaw)
        ? Math.floor(expectedRevisionRaw)
        : undefined;

    const currentRevision = existing ? Number(existing.revision) || 0 : 0;

    if (!force && existing && expectedRevision !== undefined && currentRevision !== expectedRevision) {
      return {
        status: 409,
        body: {
          success: false,
          conflict: true,
          configured: true,
          snapshot: existing,
          error: 'Hay cambios más recientes en la nube. Combinando datos automáticamente...',
        },
      };
    }

    const nextRevision = currentRevision + 1;
    let record: CloudSyncRecord | null;
    try {
      record = sanitizeCloudSnapshotForStorage(payload.snapshot, nextRevision);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'PAYLOAD_TOO_LARGE') {
        return {
          status: 413,
          body: {
            success: false,
            configured: true,
            error: 'La lista supera el tamaño máximo permitido para sincronización (3 MB).',
          },
        };
      }
      throw err;
    }

    if (!record) {
      return {
        status: 400,
        body: {
          success: false,
          configured: true,
          error: 'El formato de datos enviado para sincronizar no es válido.',
        },
      };
    }

    await adapter.set(redisKey, JSON.stringify(record));

    return {
      status: 200,
      body: {
        success: true,
        configured: true,
        revision: record.revision,
        updatedAt: record.updatedAt,
      },
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 500,
      body: {
        success: false,
        configured: true,
        error: `Error al comunicar con la base de datos en la nube (${message}).`,
      },
    };
  }
}

// Vercel Serverless Function Default Handler
export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const result = await handleSyncApiRequest({
    method: req.method || 'GET',
    headers: req.headers || {},
    query: req.query || {},
    body: req.body,
  });
  res.status(result.status).json(result.body);
}
