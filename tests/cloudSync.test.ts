import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  resolveUpstashCredentials,
  normalizeSyncPassphrase,
  hashSyncKeyToRedisKey,
  createUpstashAdapter,
  handleSyncApiRequest,
  SyncStorageAdapter,
} from '../api/sync';
import {
  mergeSyncSnapshots,
  generateFriendlySyncKey,
  sanitizeCloudSnapshot,
} from '../src/utils/cloudSync';
import { exportJSON, importJSON } from '../src/utils/exportImport';
import { CloudSyncModal } from '../src/components/CloudSyncModal';
import { Header } from '../src/components/Header';
import { CloudSyncSnapshot, ShoppingItem } from '../src/types';

function makeItem(overrides: Partial<ShoppingItem> = {}): ShoppingItem {
  return {
    id: 'item_1',
    seqNumber: 1,
    skuCode: '#001',
    name: 'Leche Entera',
    quantity: 1,
    unitPrice: 1500,
    location: 'Carrefour',
    category: 'Lácteos',
    completed: false,
    timestamp: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

function makeMemoryAdapter(): SyncStorageAdapter & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async set(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('Sincronización en la nube (/api/sync + cloudSync + respaldo JSON completo)', () => {
  describe('1. Credenciales Upstash/Vercel KV y hashing seguro de clave', () => {
    it('detecta credenciales UPSTASH_REDIS_REST_* y fallback KV_REST_API_*', () => {
      const upstash = resolveUpstashCredentials({
        UPSTASH_REDIS_REST_URL: 'https://demo.upstash.io/',
        UPSTASH_REDIS_REST_TOKEN: 'tok_upstash',
      });
      assert.deepStrictEqual(upstash, {
        url: 'https://demo.upstash.io',
        token: 'tok_upstash',
      });

      const vercelKv = resolveUpstashCredentials({
        KV_REST_API_URL: 'https://kv.upstash.io',
        KV_REST_API_TOKEN: 'tok_kv',
      });
      assert.deepStrictEqual(vercelKv, {
        url: 'https://kv.upstash.io',
        token: 'tok_kv',
      });

      assert.strictEqual(resolveUpstashCredentials({}), null);
    });

    it('normaliza mayúsculas/espacios y genera la misma clave SHA-256 para PC y celular', () => {
      const k1 = normalizeSyncPassphrase('  Mi-Casa-2026 ');
      const k2 = normalizeSyncPassphrase('mi-casa-2026');
      assert.strictEqual(k1, 'mi-casa-2026');
      assert.strictEqual(k1, k2);
      assert.strictEqual(hashSyncKeyToRedisKey(k1!), hashSyncKeyToRedisKey(k2!));
      assert.ok(hashSyncKeyToRedisKey(k1!).startsWith('lista_compras_sync_v1:'));
      assert.strictEqual(normalizeSyncPassphrase('abc'), null);
    });

    it('createUpstashAdapter invoca comandos REST GET y SET con Bearer token', async () => {
      const calls: Array<{ url: string; auth: string | null; body: unknown }> = [];
      const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        const parsedBody = JSON.parse(String(init?.body || '[]'));
        calls.push({
          url: String(input),
          auth: headers.get('Authorization'),
          body: parsedBody,
        });
        if (parsedBody[0] === 'GET') {
          return new Response(JSON.stringify({ result: '{"ok":1}' }), { status: 200 });
        }
        return new Response(JSON.stringify({ result: 'OK' }), { status: 200 });
      }) as typeof fetch;

      const adapter = createUpstashAdapter(
        { url: 'https://demo.upstash.io', token: 'secret_tok' },
        mockFetch
      );
      await adapter.set('k1', '{"ok":1}');
      const read = await adapter.get('k1');

      assert.strictEqual(read, '{"ok":1}');
      assert.strictEqual(calls.length, 2);
      assert.strictEqual(calls[0].auth, 'Bearer secret_tok');
      assert.deepStrictEqual(calls[0].body, ['SET', 'k1', '{"ok":1}']);
      assert.deepStrictEqual(calls[1].body, ['GET', 'k1']);
    });
  });

  describe('2. Flujo HTTP de handleSyncApiRequest y control de conflictos', () => {
    it('responde configured: false cuando Upstash no está configurado', async () => {
      const checkRes = await handleSyncApiRequest(
        { method: 'GET', headers: {}, query: { check: '1' } },
        { adapter: null }
      );
      assert.strictEqual(checkRes.status, 200);
      assert.strictEqual(checkRes.body.configured, false);

      const getRes = await handleSyncApiRequest(
        { method: 'GET', headers: { 'x-sync-key': 'casa-2026' } },
        { adapter: null }
      );
      assert.strictEqual(getRes.status, 503);
      assert.strictEqual(getRes.body.configured, false);
    });

    it('permite subir desde PC, bajar desde celular y detecta conflictos 409 en ediciones simultáneas', async () => {
      const adapter = makeMemoryAdapter();

      // 1. Estado inicial vacío
      const emptyGet = await handleSyncApiRequest(
        { method: 'GET', headers: { 'x-sync-key': 'Casa-2026' } },
        { adapter }
      );
      assert.strictEqual(emptyGet.status, 200);
      assert.strictEqual(emptyGet.body.exists, false);

      // 2. PC sube revisión 1
      const put1 = await handleSyncApiRequest(
        {
          method: 'PUT',
          headers: { 'x-sync-key': 'Casa-2026' },
          body: {
            expectedRevision: 0,
            snapshot: {
              items: [makeItem({ id: 'p1', name: 'Yerba 1kg', plannedDate: 'HOY' })],
              budget: 50000,
              receipts: [],
              storeCoordinates: {},
              locationOrder: ['Carrefour'],
              tombstones: {},
            },
          },
        },
        { adapter }
      );
      assert.strictEqual(put1.status, 200);
      assert.strictEqual(put1.body.revision, 1);

      // 3. Celular descarga con distinta capitalización de la misma clave
      const phoneGet = await handleSyncApiRequest(
        { method: 'GET', headers: { 'x-sync-key': 'casa-2026' } },
        { adapter }
      );
      assert.strictEqual(phoneGet.status, 200);
      assert.strictEqual(phoneGet.body.exists, true);
      const snap = sanitizeCloudSnapshot(phoneGet.body.snapshot);
      assert.ok(snap);
      assert.strictEqual(snap.revision, 1);
      assert.strictEqual(snap.items.length, 1);
      assert.strictEqual(snap.items[0].plannedDate, 'HOY');

      // 4. Otro dispositivo intenta escribir con revisión obsoleta (0 en vez de 1) -> 409 Conflict
      const conflictPut = await handleSyncApiRequest(
        {
          method: 'PUT',
          headers: { 'x-sync-key': 'casa-2026' },
          body: {
            expectedRevision: 0,
            snapshot: {
              items: [],
              budget: 0,
              receipts: [],
              storeCoordinates: {},
              locationOrder: [],
              tombstones: {},
            },
          },
        },
        { adapter }
      );
      assert.strictEqual(conflictPut.status, 409);
      assert.strictEqual(conflictPut.body.conflict, true);
      assert.ok(conflictPut.body.snapshot);

      // 5. Force push permite sobrescribir explícitamente
      const forcePut = await handleSyncApiRequest(
        {
          method: 'PUT',
          headers: { 'x-sync-key': 'casa-2026' },
          body: {
            force: true,
            snapshot: {
              items: [makeItem({ id: 'p2', name: 'Café' })],
              budget: 60000,
              receipts: [],
              storeCoordinates: {},
              locationOrder: ['Carrefour'],
              tombstones: {},
            },
          },
        },
        { adapter }
      );
      assert.strictEqual(forcePut.status, 200);
      assert.strictEqual(forcePut.body.revision, 2);
    });
  });

  describe('3. Motor de combinación inteligente (mergeSyncSnapshots)', () => {
    it('combina productos nuevos de PC y celular, respeta LWW y propaga borrados vía tombstones', () => {
      const now = Date.now();
      const local: CloudSyncSnapshot = {
        version: 1,
        revision: 2,
        updatedAt: now - 1000,
        items: [
          makeItem({ id: 'a', name: 'Pan', completed: true, updatedAt: now - 500 }),
          makeItem({ id: 'pc_only', name: 'Fideos', updatedAt: now - 2000 }),
        ],
        budget: 45000,
        receipts: [],
        storeCoordinates: {
          carrefour: { lat: -27.47, lng: -58.82, address: 'Av. Ferré', updatedAt: now - 1000 },
        },
        locationOrder: ['Carrefour'],
        tombstones: { deleted_on_pc: now - 300 },
      };

      const remote: CloudSyncSnapshot = {
        version: 1,
        revision: 3,
        updatedAt: now - 200,
        items: [
          makeItem({ id: 'a', name: 'Pan', completed: false, updatedAt: now - 5000 }),
          makeItem({ id: 'phone_only', name: 'Manzanas', updatedAt: now - 1000 }),
          makeItem({ id: 'deleted_on_pc', name: 'Galletitas viejas', updatedAt: now - 6000 }),
        ],
        budget: 52000,
        receipts: [],
        storeCoordinates: {
          verduleria: { lat: -27.46, lng: -58.83, address: 'Centro', updatedAt: now - 500 },
        },
        locationOrder: ['Verdulería'],
        tombstones: {},
      };

      const merged = mergeSyncSnapshots(local, remote);

      const ids = new Set(merged.items.map((i) => i.id));
      assert.ok(ids.has('a'), 'Debe conservar ítem compartido');
      assert.ok(ids.has('pc_only'), 'Debe conservar ítem creado en PC');
      assert.ok(ids.has('phone_only'), 'Debe conservar ítem creado en celular');
      assert.ok(!ids.has('deleted_on_pc'), 'Debe respetar borrado más reciente (tombstone)');

      const pan = merged.items.find((i) => i.id === 'a')!;
      assert.strictEqual(pan.completed, true, 'Debe ganar la edición más reciente de Pan');
      assert.strictEqual(merged.budget, 52000, 'Debe tomar el presupuesto del snapshot más reciente');
      assert.ok(merged.storeCoordinates.carrefour && merged.storeCoordinates.verduleria);
      assert.deepStrictEqual(merged.locationOrder, ['Verdulería', 'Carrefour']);
    });

    it('generateFriendlySyncKey genera claves memorables válidas', () => {
      const key = generateFriendlySyncKey();
      assert.ok(key.length >= 10);
      assert.match(key, /^[a-z]+-[a-z]+-\d{4}$/);
    });
  });

  describe('4. Respaldo JSON completo (plannedDate, tripsData y origin) y SSR de UI', () => {
    it('exportJSON e importJSON preservan plannedDate, tripsData y origin', () => {
      const json = exportJSON(
        [makeItem({ id: 'it-1', name: 'Asado', plannedDate: '21/12/2026' })],
        80000,
        {
          tripsData: {
            activeTripId: 'trip_2',
            trips: [
              { id: 'trip_1', name: 'Viaje 1', includedStores: null, customOrder: null },
              { id: 'trip_2', name: 'Finde', includedStores: ['Carrefour'], customOrder: ['Carrefour'] },
            ],
          },
          origin: {
            lat: -27.47,
            lng: -58.83,
            address: 'Mi Casa, Corrientes',
            type: 'manual',
            accuracy: null,
          },
        }
      );

      const imported = importJSON(json);
      assert.strictEqual(imported.success, true);
      assert.strictEqual(imported.items[0].plannedDate, '21/12/2026');
      assert.strictEqual(imported.tripsData?.activeTripId, 'trip_2');
      assert.strictEqual(imported.origin?.address, 'Mi Casa, Corrientes');
    });

    it('CloudSyncModal y Header renderizan controles de sincronización en español', () => {
      const modalHtml = renderToStaticMarkup(
        React.createElement(CloudSyncModal, {
          isOpen: true,
          onClose: () => {},
          config: {
            enabled: false,
            syncKey: '',
            lastSyncedRevision: 0,
            lastSyncedAt: null,
            pendingPush: false,
          },
          status: 'disabled',
          errorMessage: null,
          localItemsCount: 117,
          onConnect: async () => ({ ok: true, message: 'ok' }),
          onSyncNow: async () => ({ ok: true, message: 'ok' }),
          onForcePush: async () => ({ ok: true, message: 'ok' }),
          onForcePull: async () => ({ ok: true, message: 'ok' }),
          onDisconnect: () => {},
        })
      );

      assert.ok(modalHtml.includes('Sincronización en la Nube'));
      assert.ok(modalHtml.includes('Clave personal de sincronización'));
      assert.ok(modalHtml.includes('Activar y sincronizar'));
      assert.ok(modalHtml.includes('117 productos guardados hoy solo en este dispositivo'));

      const headerHtml = renderToStaticMarkup(
        React.createElement(Header, {
          isOnline: true,
          theme: 'light',
          onToggleTheme: () => {},
          onOpenReceiptScanner: () => {},
          onOpenShare: () => {},
          onPrint: () => {},
          onExport: () => {},
          onImportClick: () => {},
          onFileChange: () => {},
          cloudSyncStatus: 'synced',
          cloudSyncEnabled: true,
          onOpenCloudSync: () => {},
        })
      );

      assert.ok(headerHtml.includes('id="cloudSyncButton"'));
      assert.ok(headerHtml.includes('En la nube'));
    });
  });
});
