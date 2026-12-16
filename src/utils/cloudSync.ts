import {
  CloudSyncConfig,
  CloudSyncSnapshot,
  PurchaseReceipt,
  RouteOrigin,
  ShoppingItem,
  StoredStoreCoordinate,
  TripsData,
} from '../types';
import {
  ensureSequentialSkus,
  pruneReceiptThumbnails,
  sanitizeShoppingItem,
  sanitizeStoreCoordinates,
} from './storage';

const CLOUD_SYNC_CONFIG_KEY = 'shopping_cloud_sync_config';
const DELETED_TOMBSTONES_KEY = 'shopping_deleted_tombstones';

export const DEFAULT_CLOUD_SYNC_CONFIG: CloudSyncConfig = {
  enabled: false,
  syncKey: '',
  lastSyncedRevision: 0,
  lastSyncedAt: null,
  pendingPush: false,
};

export function loadStoredCloudSyncConfig(): CloudSyncConfig {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(CLOUD_SYNC_CONFIG_KEY) : null;
    if (!raw) return { ...DEFAULT_CLOUD_SYNC_CONFIG };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_CLOUD_SYNC_CONFIG };
    const syncKey = typeof parsed.syncKey === 'string' ? parsed.syncKey.trim() : '';
    const rev = Number(parsed.lastSyncedRevision);
    const lastAt = Number(parsed.lastSyncedAt);
    return {
      enabled: Boolean(parsed.enabled) && syncKey.length >= 4,
      syncKey,
      lastSyncedRevision: Number.isFinite(rev) && rev >= 0 ? Math.floor(rev) : 0,
      lastSyncedAt: Number.isFinite(lastAt) && lastAt > 0 ? lastAt : null,
      pendingPush: Boolean(parsed.pendingPush),
    };
  } catch {
    return { ...DEFAULT_CLOUD_SYNC_CONFIG };
  }
}

export function saveStoredCloudSyncConfig(config: CloudSyncConfig): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(CLOUD_SYNC_CONFIG_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignorar error de cuota o modo privado
  }
}

export function pruneDeletedTombstones(
  tombstones: Record<string, number>,
  now = Date.now()
): Record<string, number> {
  const maxAgeMs = 30 * 24 * 60 * 60 * 1000;
  const entries: Array<[string, number]> = [];
  for (const [id, ts] of Object.entries(tombstones || {})) {
    const cleanId = id.trim();
    const numTs = Number(ts);
    if (!cleanId || !Number.isFinite(numTs) || numTs <= 0) continue;
    if (now - numTs > maxAgeMs) continue;
    entries.push([cleanId, numTs]);
  }
  entries.sort((a, b) => b[1] - a[1]);
  const result: Record<string, number> = {};
  for (const [id, ts] of entries.slice(0, 500)) {
    result[id] = ts;
  }
  return result;
}

export function loadDeletedTombstones(): Record<string, number> {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(DELETED_TOMBSTONES_KEY) : null;
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return pruneDeletedTombstones(parsed as Record<string, number>);
  } catch {
    return {};
  }
}

export function saveDeletedTombstones(tombstones: Record<string, number>): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        DELETED_TOMBSTONES_KEY,
        JSON.stringify(pruneDeletedTombstones(tombstones))
      );
    }
  } catch {
    // Ignorar error de cuota o modo privado
  }
}

const FRIENDLY_WORDS = [
  'casa',
  'lista',
  'super',
  'compra',
  'chango',
  'canasta',
  'hogar',
  'ruta',
  'sol',
  'nube',
  'verde',
  'norte',
];

export function generateFriendlySyncKey(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const w1 = FRIENDLY_WORDS[bytes[0] % FRIENDLY_WORDS.length];
  let w2 = FRIENDLY_WORDS[bytes[1] % FRIENDLY_WORDS.length];
  if (w2 === w1) {
    w2 = FRIENDLY_WORDS[(bytes[1] + 1) % FRIENDLY_WORDS.length];
  }
  const num = 1000 + (((bytes[2] << 8) | bytes[3]) % 9000);
  return `${w1}-${w2}-${num}`;
}

function sanitizeReceipts(rawReceipts: unknown): PurchaseReceipt[] {
  if (!Array.isArray(rawReceipts)) return [];
  const clean: PurchaseReceipt[] = [];
  for (const raw of rawReceipts) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const r = raw as Record<string, unknown>;
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : '';
    if (!id || !Array.isArray(r.items)) continue;
    const cleanItems: PurchaseReceipt['items'] = [];
    for (const rawIt of r.items) {
      if (!rawIt || typeof rawIt !== 'object' || Array.isArray(rawIt)) continue;
      const it = rawIt as Record<string, unknown>;
      const name = typeof it.name === 'string' ? it.name.trim() : '';
      if (!name) continue;
      const qty = Number(it.quantity);
      const price = Number(it.unitPrice);
      const lineTotal = Number(it.lineTotal);
      cleanItems.push({
        name,
        ...(typeof it.rawTicketName === 'string' && it.rawTicketName.trim()
          ? { rawTicketName: it.rawTicketName.trim() }
          : {}),
        quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
        unitPrice: Number.isFinite(price) && price >= 0 ? price : 0,
        lineTotal:
          Number.isFinite(lineTotal) && lineTotal >= 0
            ? lineTotal
            : Math.round((Number.isFinite(qty) && qty > 0 ? qty : 1) * (Number.isFinite(price) && price >= 0 ? price : 0) * 100) / 100,
        category: typeof it.category === 'string' && it.category.trim() ? it.category.trim() : 'General',
        ...(typeof it.skuCode === 'string' && it.skuCode.trim() ? { skuCode: it.skuCode.trim() } : {}),
        ...(typeof it.matchedItemId === 'string' && it.matchedItemId.trim()
          ? { matchedItemId: it.matchedItemId.trim() }
          : {}),
      });
    }
    const total = Number(r.total);
    const createdAt = Number(r.createdAt);
    clean.push({
      id,
      storeName: typeof r.storeName === 'string' && r.storeName.trim() ? r.storeName.trim() : 'Comercio',
      ...(typeof r.storeAddress === 'string' && r.storeAddress.trim()
        ? { storeAddress: r.storeAddress.trim() }
        : {}),
      date: typeof r.date === 'string' && r.date.trim() ? r.date.trim() : '',
      ...(typeof r.receiptNumber === 'string' && r.receiptNumber.trim()
        ? { receiptNumber: r.receiptNumber.trim() }
        : {}),
      items: cleanItems,
      total: Number.isFinite(total) && total >= 0 ? total : 0,
      ...(typeof r.imagePreview === 'string' && r.imagePreview.startsWith('data:image/')
        ? { imagePreview: r.imagePreview }
        : {}),
      createdAt: Number.isFinite(createdAt) && createdAt > 0 ? createdAt : Date.now(),
    });
  }
  return pruneReceiptThumbnails(clean, 20);
}

function sanitizeTripsData(raw: unknown): TripsData | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.trips) || obj.trips.length === 0) return undefined;
  const cleanTrips = obj.trips
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object' && !Array.isArray(t)))
    .map((t, idx) => ({
      id: String(t.id || `trip_${idx + 1}`),
      name: String(t.name || `Viaje ${idx + 1}`),
      includedStores: Array.isArray(t.includedStores)
        ? t.includedStores.map((s) => String(s))
        : null,
      customOrder: Array.isArray(t.customOrder) ? t.customOrder.map((s) => String(s)) : null,
    }));
  if (cleanTrips.length === 0) return undefined;
  const activeTripId =
    typeof obj.activeTripId === 'string' && cleanTrips.some((t) => t.id === obj.activeTripId)
      ? obj.activeTripId
      : cleanTrips[0].id;
  return { activeTripId, trips: cleanTrips };
}

function sanitizeOrigin(raw: unknown): RouteOrigin | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const lat = Number(obj.lat);
  const lng = Number(obj.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return undefined;
  }
  return {
    lat,
    lng,
    address: typeof obj.address === 'string' && obj.address.trim() ? obj.address.trim() : 'Punto de partida',
    type: obj.type === 'gps' || obj.type === 'manual' || obj.type === 'default' ? obj.type : 'manual',
    accuracy: typeof obj.accuracy === 'number' && Number.isFinite(obj.accuracy) ? obj.accuracy : null,
    updatedAt: Number(obj.updatedAt) || Date.now(),
  };
}

export function sanitizeCloudSnapshot(raw: unknown): CloudSyncSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  if (!Array.isArray(src.items)) return null;

  const validItems: ShoppingItem[] = [];
  src.items.forEach((rawItem, idx) => {
    const clean = sanitizeShoppingItem(rawItem, idx);
    if (clean) validItems.push(clean);
  });

  const rev = Number(src.revision);
  const updatedAt = Number(src.updatedAt);
  const budget = Number(src.budget);

  const locationOrder = Array.isArray(src.locationOrder)
    ? Array.from(
        new Set(
          src.locationOrder
            .filter((s): s is string => typeof s === 'string')
            .map((s) => s.trim())
            .filter(Boolean)
        )
      )
    : [];

  const rawTombstones =
    src.tombstones && typeof src.tombstones === 'object' && !Array.isArray(src.tombstones)
      ? (src.tombstones as Record<string, number>)
      : {};

  const tripsData = sanitizeTripsData(src.tripsData);
  const origin = sanitizeOrigin(src.origin);

  return {
    version: 1,
    revision: Number.isFinite(rev) && rev >= 0 ? Math.floor(rev) : 0,
    updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now(),
    items: ensureSequentialSkus(validItems),
    budget: Number.isFinite(budget) && budget >= 0 ? budget : 0,
    receipts: sanitizeReceipts(src.receipts),
    storeCoordinates: sanitizeStoreCoordinates(src.storeCoordinates),
    locationOrder,
    ...(tripsData ? { tripsData } : {}),
    ...(origin ? { origin } : {}),
    tombstones: pruneDeletedTombstones(rawTombstones),
  };
}

function getItemFreshness(item: ShoppingItem): number {
  return Math.max(Number(item.updatedAt) || 0, Number(item.timestamp) || 0);
}

/**
 * Combina dos snapshots (local y nube) usando Last-Write-Wins por producto,
 * respetando tombstones de borrados, uniendo tickets y conservando coordenadas más recientes.
 */
export function mergeSyncSnapshots(
  local: CloudSyncSnapshot,
  remote: CloudSyncSnapshot
): CloudSyncSnapshot {
  // 1. Combinar tombstones (conservar la marca temporal más reciente por id)
  const mergedTombstonesRaw: Record<string, number> = { ...(remote.tombstones || {}) };
  for (const [id, ts] of Object.entries(local.tombstones || {})) {
    const prev = mergedTombstonesRaw[id] || 0;
    if (ts > prev) mergedTombstonesRaw[id] = ts;
  }
  const tombstones = pruneDeletedTombstones(mergedTombstonesRaw);

  // 2. Combinar productos por id (LWW por updatedAt/timestamp)
  const itemMap = new Map<string, ShoppingItem>();
  for (const rItem of remote.items || []) {
    itemMap.set(rItem.id, rItem);
  }
  for (const lItem of local.items || []) {
    const existing = itemMap.get(lItem.id);
    if (!existing) {
      itemMap.set(lItem.id, lItem);
    } else {
      const lFresh = getItemFreshness(lItem);
      const rFresh = getItemFreshness(existing);
      if (lFresh > rFresh) {
        itemMap.set(lItem.id, lItem);
      } else if (lFresh === rFresh) {
        // Desempate: preferir el que tenga más historial de compras o esté más completo
        const lHist = lItem.purchaseHistory?.length || 0;
        const rHist = existing.purchaseHistory?.length || 0;
        if (lHist > rHist) {
          itemMap.set(lItem.id, lItem);
        }
      }
    }
  }

  // Filtrar ítems eliminados más recientemente que su última edición
  const survivingItems: ShoppingItem[] = [];
  for (const item of itemMap.values()) {
    const deletedAt = tombstones[item.id];
    if (deletedAt && deletedAt >= getItemFreshness(item)) {
      continue;
    }
    survivingItems.push(item);
  }

  // Ordenar por timestamp descendente para mantener consistencia visual
  survivingItems.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));

  // 3. Unir tickets por id
  const receiptMap = new Map<string, PurchaseReceipt>();
  for (const r of remote.receipts || []) {
    receiptMap.set(r.id, r);
  }
  for (const l of local.receipts || []) {
    const existing = receiptMap.get(l.id);
    if (!existing) {
      receiptMap.set(l.id, l);
    } else if (!existing.imagePreview && l.imagePreview) {
      receiptMap.set(l.id, { ...existing, imagePreview: l.imagePreview });
    }
  }
  const mergedReceipts = pruneReceiptThumbnails(
    Array.from(receiptMap.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
    20
  );

  // 4. Combinar coordenadas de comercios (LWW por comercio)
  const mergedCoords: Record<string, StoredStoreCoordinate> = {
    ...(remote.storeCoordinates || {}),
  };
  for (const [key, lCoord] of Object.entries(local.storeCoordinates || {})) {
    const rCoord = mergedCoords[key];
    if (!rCoord || (Number(lCoord.updatedAt) || 0) >= (Number(rCoord.updatedAt) || 0)) {
      mergedCoords[key] = lCoord;
    }
  }

  // 5. Campos escalares / preferencias según snapshot más reciente (evitando sobrescribir con vacío)
  const localIsNewer = (local.updatedAt || 0) >= (remote.updatedAt || 0);
  const preferredPrimary = localIsNewer ? local : remote;
  const fallbackSecondary = localIsNewer ? remote : local;

  const budget =
    preferredPrimary.budget > 0 ? preferredPrimary.budget : fallbackSecondary.budget || 0;

  const primaryOrder = preferredPrimary.locationOrder || [];
  const secondaryOrder = fallbackSecondary.locationOrder || [];
  const locationOrder = Array.from(new Set([...primaryOrder, ...secondaryOrder]));

  const tripsData = preferredPrimary.tripsData || fallbackSecondary.tripsData;
  const origin = preferredPrimary.origin || fallbackSecondary.origin;

  return {
    version: 1,
    revision: Math.max(local.revision || 0, remote.revision || 0),
    updatedAt: Math.max(Date.now(), local.updatedAt || 0, remote.updatedAt || 0),
    items: ensureSequentialSkus(survivingItems),
    budget,
    receipts: mergedReceipts,
    storeCoordinates: mergedCoords,
    locationOrder,
    ...(tripsData ? { tripsData } : {}),
    ...(origin ? { origin } : {}),
    tombstones,
  };
}

export interface ServerStatusResult {
  ok: boolean;
  configured: boolean;
  error?: string;
}

export async function checkCloudSyncServerStatus(
  fetchImpl: typeof fetch = fetch
): Promise<ServerStatusResult> {
  try {
    const res = await fetchImpl('/api/sync?check=1', {
      method: 'GET',
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as {
      configured?: boolean;
      error?: string;
    };
    return {
      ok: res.ok,
      configured: Boolean(data.configured),
      ...(data.error ? { error: data.error } : {}),
    };
  } catch (err: unknown) {
    return {
      ok: false,
      configured: false,
      error: err instanceof Error ? err.message : 'Sin conexión con el servidor.',
    };
  }
}

export interface FetchCloudResult {
  ok: boolean;
  configured: boolean;
  exists: boolean;
  snapshot: CloudSyncSnapshot | null;
  status: number;
  error?: string;
}

export async function fetchCloudSnapshot(
  syncKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<FetchCloudResult> {
  try {
    const res = await fetchImpl('/api/sync', {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'X-Sync-Key': syncKey.trim(),
      },
    });
    const data = (await res.json().catch(() => ({}))) as {
      configured?: boolean;
      exists?: boolean;
      snapshot?: unknown;
      error?: string;
    };
    const configured = data.configured !== undefined ? Boolean(data.configured) : res.status !== 503;
    if (!res.ok) {
      return {
        ok: false,
        configured,
        exists: false,
        snapshot: null,
        status: res.status,
        error: data.error || `Error HTTP ${res.status}`,
      };
    }
    const cleanSnapshot = data.snapshot ? sanitizeCloudSnapshot(data.snapshot) : null;
    return {
      ok: true,
      configured: true,
      exists: Boolean(data.exists && cleanSnapshot),
      snapshot: cleanSnapshot,
      status: res.status,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      configured: true,
      exists: false,
      snapshot: null,
      status: 0,
      error: err instanceof Error ? err.message : 'No se pudo conectar con la nube.',
    };
  }
}

export interface PushCloudResult {
  ok: boolean;
  configured: boolean;
  conflict: boolean;
  revision?: number;
  updatedAt?: number;
  remoteSnapshot?: CloudSyncSnapshot | null;
  status: number;
  error?: string;
}

export async function pushCloudSnapshot(
  syncKey: string,
  snapshot: CloudSyncSnapshot,
  expectedRevision?: number,
  force = false,
  fetchImpl: typeof fetch = fetch
): Promise<PushCloudResult> {
  try {
    const res = await fetchImpl('/api/sync', {
      method: 'PUT',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'X-Sync-Key': syncKey.trim(),
      },
      body: JSON.stringify({
        snapshot,
        ...(expectedRevision !== undefined ? { expectedRevision } : {}),
        force,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      configured?: boolean;
      conflict?: boolean;
      revision?: number;
      updatedAt?: number;
      snapshot?: unknown;
      error?: string;
    };
    const configured = data.configured !== undefined ? Boolean(data.configured) : res.status !== 503;

    if (res.status === 409 && data.conflict) {
      return {
        ok: false,
        configured: true,
        conflict: true,
        remoteSnapshot: data.snapshot ? sanitizeCloudSnapshot(data.snapshot) : null,
        status: 409,
        error: data.error,
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        configured,
        conflict: false,
        status: res.status,
        error: data.error || `Error HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      configured: true,
      conflict: false,
      revision: typeof data.revision === 'number' ? data.revision : snapshot.revision + 1,
      updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
      status: res.status,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      configured: true,
      conflict: false,
      status: 0,
      error: err instanceof Error ? err.message : 'No se pudo subir la lista a la nube.',
    };
  }
}

export interface CloudSyncOrchestratorCallbacks {
  getConfig: () => import('../types').CloudSyncConfig;
  updateConfig: (
    updater: (prev: import('../types').CloudSyncConfig) => import('../types').CloudSyncConfig
  ) => import('../types').CloudSyncConfig;
  buildLocalSnapshot: () => CloudSyncSnapshot;
  applySnapshot: (snapshot: CloudSyncSnapshot) => void;
  setStatus: (status: import('../types').CloudSyncStatus) => void;
  setError: (error: string | null) => void;
}

export async function executeCloudPush(
  cb: CloudSyncOrchestratorCallbacks,
  options?: { force?: boolean }
): Promise<{ ok: boolean; message: string }> {
  const cfg = cb.getConfig();
  if (!cfg.enabled || !cfg.syncKey) {
    return { ok: false, message: 'La sincronización no está activada.' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    cb.setStatus('offline');
    cb.updateConfig((prev) => ({ ...prev, pendingPush: true }));
    return { ok: false, message: 'Sin conexión. Se subirá automáticamente al volver la señal.' };
  }

  cb.setStatus('syncing');
  cb.setError(null);
  const localSnap = cb.buildLocalSnapshot();
  const res = await pushCloudSnapshot(
    cfg.syncKey,
    localSnap,
    options?.force ? undefined : cfg.lastSyncedRevision,
    Boolean(options?.force)
  );

  if (!res.configured) {
    cb.setStatus('unconfigured');
    cb.setError(res.error || null);
    return {
      ok: false,
      message: res.error || 'Falta conectar Upstash Redis en Vercel Storage.',
    };
  }

  if (res.conflict && res.remoteSnapshot) {
    const merged = mergeSyncSnapshots(localSnap, res.remoteSnapshot);
    cb.applySnapshot(merged);
    const retry = await pushCloudSnapshot(
      cfg.syncKey,
      merged,
      res.remoteSnapshot.revision,
      false
    );
    if (retry.ok) {
      const finalRev = retry.revision ?? res.remoteSnapshot.revision + 1;
      const finalAt = retry.updatedAt ?? Date.now();
      cb.updateConfig((prev) => ({
        ...prev,
        lastSyncedRevision: finalRev,
        lastSyncedAt: finalAt,
        pendingPush: false,
      }));
      cb.setStatus('synced');
      return {
        ok: true,
        message: `Se combinaron cambios recientes y se sincronizaron ${merged.items.length} productos.`,
      };
    }
    cb.setStatus('error');
    cb.setError(retry.error || 'No se pudo completar la combinación.');
    return { ok: false, message: retry.error || 'No se pudo completar la combinación.' };
  }

  if (!res.ok) {
    cb.setStatus(res.status === 0 ? 'offline' : 'error');
    cb.setError(res.error || 'Error al subir datos a la nube.');
    return { ok: false, message: res.error || 'Error al subir datos a la nube.' };
  }

  const nextRev = res.revision ?? cfg.lastSyncedRevision + 1;
  const nextAt = res.updatedAt ?? Date.now();
  cb.updateConfig((prev) => ({
    ...prev,
    lastSyncedRevision: nextRev,
    lastSyncedAt: nextAt,
    pendingPush: false,
  }));
  cb.setStatus('synced');
  return {
    ok: true,
    message: `Lista subida correctamente (${localSnap.items.length} productos · Rev. #${nextRev}).`,
  };
}

export async function executeCloudPullOrReconcile(
  cb: CloudSyncOrchestratorCallbacks,
  options?: { forcePull?: boolean; silent?: boolean }
): Promise<{ ok: boolean; message: string }> {
  const cfg = cb.getConfig();
  if (!cfg.enabled || !cfg.syncKey) {
    return { ok: false, message: 'La sincronización no está activada.' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    cb.setStatus('offline');
    return { ok: false, message: 'Sin conexión a internet.' };
  }

  if (!options?.silent) cb.setStatus('syncing');
  cb.setError(null);

  const fetched = await fetchCloudSnapshot(cfg.syncKey);
  if (!fetched.configured) {
    cb.setStatus('unconfigured');
    cb.setError(fetched.error || null);
    return {
      ok: false,
      message: fetched.error || 'Falta conectar Upstash Redis en Vercel Storage.',
    };
  }
  if (!fetched.ok) {
    cb.setStatus(fetched.status === 0 ? 'offline' : 'error');
    cb.setError(fetched.error || 'No se pudo leer la nube.');
    return { ok: false, message: fetched.error || 'No se pudo leer la nube.' };
  }

  const localSnap = cb.buildLocalSnapshot();

  if (!fetched.exists || !fetched.snapshot) {
    if (options?.forcePull) {
      cb.setStatus('synced');
      return {
        ok: false,
        message: 'Todavía no hay ninguna lista guardada en la nube con esta clave.',
      };
    }
    if (localSnap.items.length > 0 || localSnap.receipts.length > 0 || cfg.pendingPush) {
      const pushed = await pushCloudSnapshot(cfg.syncKey, localSnap, 0, true);
      if (pushed.ok) {
        cb.updateConfig((prev) => ({
          ...prev,
          lastSyncedRevision: pushed.revision ?? 1,
          lastSyncedAt: pushed.updatedAt ?? Date.now(),
          pendingPush: false,
        }));
        cb.setStatus('synced');
        return { ok: true, message: `Se subieron ${localSnap.items.length} productos a la nube.` };
      }
    }
    cb.setStatus('synced');
    return { ok: true, message: 'Conectado y al día.' };
  }

  const remoteSnap = fetched.snapshot;

  if (options?.forcePull) {
    cb.applySnapshot(remoteSnap);
    cb.updateConfig((prev) => ({
      ...prev,
      lastSyncedRevision: remoteSnap.revision,
      lastSyncedAt: remoteSnap.updatedAt || Date.now(),
      pendingPush: false,
    }));
    cb.setStatus('synced');
    return {
      ok: true,
      message: `Se descargaron ${remoteSnap.items.length} productos desde la nube.`,
    };
  }

  const hasRemoteUpdates = remoteSnap.revision > cfg.lastSyncedRevision;
  const hasPendingLocal = cfg.pendingPush;

  if (hasRemoteUpdates && !hasPendingLocal) {
    cb.applySnapshot(remoteSnap);
    cb.updateConfig((prev) => ({
      ...prev,
      lastSyncedRevision: remoteSnap.revision,
      lastSyncedAt: remoteSnap.updatedAt || Date.now(),
      pendingPush: false,
    }));
    cb.setStatus('synced');
    return {
      ok: true,
      message: `Lista actualizada desde la nube (${remoteSnap.items.length} productos).`,
    };
  }

  if (hasPendingLocal) {
    const toPush = hasRemoteUpdates ? mergeSyncSnapshots(localSnap, remoteSnap) : localSnap;
    if (hasRemoteUpdates) cb.applySnapshot(toPush);
    const pushed = await pushCloudSnapshot(cfg.syncKey, toPush, remoteSnap.revision, false);
    if (pushed.ok) {
      cb.updateConfig((prev) => ({
        ...prev,
        lastSyncedRevision: pushed.revision ?? remoteSnap.revision + 1,
        lastSyncedAt: pushed.updatedAt ?? Date.now(),
        pendingPush: false,
      }));
      cb.setStatus('synced');
      return { ok: true, message: `Sincronización completada (${toPush.items.length} productos).` };
    }
    cb.setStatus('error');
    cb.setError(pushed.error || 'Error al sincronizar cambios pendientes.');
    return { ok: false, message: pushed.error || 'Error al sincronizar cambios pendientes.' };
  }

  cb.updateConfig((prev) => ({ ...prev, lastSyncedAt: Date.now() }));
  cb.setStatus('synced');
  return {
    ok: true,
    message: `Tu lista ya está al día (${remoteSnap.items.length} productos · Rev. #${remoteSnap.revision}).`,
  };
}

export async function executeCloudConnect(
  rawKey: string,
  cb: CloudSyncOrchestratorCallbacks
): Promise<{ ok: boolean; message: string }> {
  const cleanKey = rawKey.trim();
  if (cleanKey.length < 4) {
    return { ok: false, message: 'La clave debe tener al menos 4 caracteres.' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, message: 'Necesitas conexión a internet para activar la sincronización.' };
  }

  cb.setStatus('syncing');
  cb.setError(null);
  const fetched = await fetchCloudSnapshot(cleanKey);
  if (!fetched.configured) {
    cb.setStatus('unconfigured');
    cb.setError(fetched.error || null);
    return {
      ok: false,
      message:
        fetched.error ||
        'Falta conectar Upstash Redis en tu proyecto de Vercel (Storage → Upstash for Redis).',
    };
  }
  if (!fetched.ok) {
    cb.setStatus('error');
    cb.setError(fetched.error || 'Error al conectar con el servidor.');
    return { ok: false, message: fetched.error || 'Error al conectar con el servidor.' };
  }

  const localSnap = cb.buildLocalSnapshot();
  const localHasData = localSnap.items.length > 0 || localSnap.receipts.length > 0;

  if (!fetched.exists || !fetched.snapshot) {
    const pushed = await pushCloudSnapshot(cleanKey, localSnap, 0, true);
    if (!pushed.ok) {
      cb.setStatus('error');
      cb.setError(pushed.error || 'No se pudo subir la lista inicial.');
      return { ok: false, message: pushed.error || 'No se pudo subir la lista inicial.' };
    }
    cb.updateConfig(() => ({
      enabled: true,
      syncKey: cleanKey,
      lastSyncedRevision: pushed.revision ?? 1,
      lastSyncedAt: pushed.updatedAt ?? Date.now(),
      pendingPush: false,
    }));
    cb.setStatus('synced');
    return {
      ok: true,
      message: localHasData
        ? `¡Listo! Se subieron ${localSnap.items.length} productos a la nube. Ahora ingresa esta misma clave en tu celular.`
        : '¡Sincronización activada! Todo lo que agregues se guardará automáticamente en la nube.',
    };
  }

  const remoteSnap = fetched.snapshot;

  if (!localHasData) {
    cb.applySnapshot(remoteSnap);
    cb.updateConfig(() => ({
      enabled: true,
      syncKey: cleanKey,
      lastSyncedRevision: remoteSnap.revision,
      lastSyncedAt: remoteSnap.updatedAt || Date.now(),
      pendingPush: false,
    }));
    cb.setStatus('synced');
    return {
      ok: true,
      message: `¡Listo! Se descargaron ${remoteSnap.items.length} productos desde la nube.`,
    };
  }

  const merged = mergeSyncSnapshots(localSnap, remoteSnap);
  cb.applySnapshot(merged);
  const pushed = await pushCloudSnapshot(cleanKey, merged, remoteSnap.revision, false);
  const finalRev = pushed.ok ? pushed.revision ?? remoteSnap.revision + 1 : remoteSnap.revision;
  cb.updateConfig(() => ({
    enabled: true,
    syncKey: cleanKey,
    lastSyncedRevision: finalRev,
    lastSyncedAt: pushed.updatedAt ?? Date.now(),
    pendingPush: !pushed.ok,
  }));
  cb.setStatus(pushed.ok ? 'synced' : 'error');
  return {
    ok: pushed.ok,
    message: pushed.ok
      ? `¡Sincronizado! Se combinaron los datos de ambos dispositivos (${merged.items.length} productos).`
      : pushed.error || 'Se combinaron los datos localmente pero falló la subida.',
  };
}

