import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  computePriceTrend,
  parseSpanishDate,
  getReplenishmentSuggestions,
} from '../src/utils/priceInsights';
import {
  PENDING_LOCATION_NAMES,
  isPendingLocationName,
  normalizeLocKey,
} from '../src/utils/locations';
import { exportJSON, importJSON } from '../src/utils/exportImport';
import { formatShoppingList, shareShoppingList } from '../src/utils/share';
import {
  loadStoredSuperMode,
  saveStoredSuperMode,
  loadStoredCoordinates,
  replaceStoredCoordinates,
  pruneReceiptThumbnails,
  saveStoredReceipts,
  loadStoredReceipts,
  sanitizeShoppingItem,
  normalizeStoreKey,
} from '../src/utils/storage';
import { fetchOSRMRoute, geocodeAddress } from '../src/utils/mapRoute';
import { ViewErrorBoundary } from '../src/components/ViewErrorBoundary';
import { PurchaseReceipt, ShoppingItem } from '../src/types';

function makeItem(overrides: Partial<ShoppingItem> = {}): ShoppingItem {
  return {
    id: 'item_1',
    seqNumber: 1,
    skuCode: '#001',
    name: 'Leche Entera 1L',
    quantity: 1,
    unitPrice: 1200,
    location: 'Carrefour',
    category: 'Lácteos',
    completed: false,
    timestamp: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

describe('M1: priceInsights, locations, exportImport, share, storage, mapRoute y ViewErrorBoundary', () => {
  const originalWindow = (globalThis as unknown as { window?: unknown }).window;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    if (originalWindow !== undefined) {
      (globalThis as unknown as { window: unknown }).window = originalWindow;
    } else {
      delete (globalThis as unknown as { window?: unknown }).window;
    }
    globalThis.fetch = originalFetch;
  });

  describe('computePriceTrend', () => {
    it('retorna hasHistory=false y direction=none cuando no existe purchaseHistory', () => {
      const item = makeItem({ unitPrice: 1500, location: 'Impulso', purchaseHistory: undefined });
      const trend = computePriceTrend(item);

      assert.strictEqual(trend.hasHistory, false);
      assert.strictEqual(trend.previousPrice, null);
      assert.strictEqual(trend.currentPrice, 1500);
      assert.strictEqual(trend.deltaAmount, 0);
      assert.strictEqual(trend.deltaPercent, null);
      assert.strictEqual(trend.direction, 'none');
      assert.strictEqual(trend.lowestPrice, 1500);
      assert.strictEqual(trend.bestStore, 'Impulso');
      assert.strictEqual(trend.entriesCount, 0);
    });

    it('evita falsa caída -100% cuando producto pendiente tiene unitPrice=0 (sin precio cotizado)', () => {
      const item = makeItem({
        completed: false,
        unitPrice: 0,
        purchaseHistory: [
          { date: '01/11/2026', storeName: 'Impulso', unitPrice: 1000, quantity: 1 },
          { date: '15/10/2026', storeName: 'Carrefour', unitPrice: 900, quantity: 1 },
        ],
      });
      const trend = computePriceTrend(item);

      assert.strictEqual(trend.hasHistory, true);
      assert.strictEqual(trend.previousPrice, 1000);
      assert.strictEqual(trend.currentPrice, 0);
      assert.strictEqual(trend.deltaAmount, 0);
      assert.strictEqual(trend.deltaPercent, null);
      assert.strictEqual(trend.direction, 'none');
      assert.strictEqual(trend.lowestPrice, 900);
      assert.strictEqual(trend.bestStore, 'Carrefour');
      assert.strictEqual(trend.entriesCount, 2);
    });

    it('detecta subida, bajada y precio igual en productos pendientes contra history[0]', () => {
      const sameItem = makeItem({
        completed: false,
        unitPrice: 1200,
        purchaseHistory: [
          { date: '01/11/2026', storeName: 'Carrefour', unitPrice: 1200, quantity: 1 },
        ],
      });
      const sameTrend = computePriceTrend(sameItem);
      assert.strictEqual(sameTrend.direction, 'same');
      assert.strictEqual(sameTrend.deltaAmount, 0);
      assert.strictEqual(sameTrend.deltaPercent, 0);

      const upItem = makeItem({
        completed: false,
        unitPrice: 1350,
        location: 'Impulso',
        purchaseHistory: [
          { date: '01/11/2026', storeName: 'Carrefour', unitPrice: 1200, quantity: 1 },
        ],
      });
      const upTrend = computePriceTrend(upItem);
      assert.strictEqual(upTrend.direction, 'up');
      assert.strictEqual(upTrend.deltaAmount, 150);
      assert.strictEqual(upTrend.deltaPercent, 12.5);
      assert.strictEqual(upTrend.lowestPrice, 1200);
      assert.strictEqual(upTrend.bestStore, 'Carrefour');

      const downItem = makeItem({
        completed: false,
        unitPrice: 900,
        location: 'ChangoMas',
        purchaseHistory: [
          { date: '01/11/2026', storeName: 'Carrefour', unitPrice: 1200, quantity: 1 },
        ],
      });
      const downTrend = computePriceTrend(downItem);
      assert.strictEqual(downTrend.direction, 'down');
      assert.strictEqual(downTrend.deltaAmount, -300);
      assert.strictEqual(downTrend.deltaPercent, -25);
      assert.strictEqual(downTrend.lowestPrice, 900);
      assert.strictEqual(downTrend.bestStore, 'ChangoMas');
    });

    it('en producto completado compara contra history[1] si hay >=2 entradas o devuelve none si solo hay 1', () => {
      const singleCompleted = makeItem({
        completed: true,
        unitPrice: 1500,
        purchaseHistory: [
          { date: '01/11/2026', storeName: 'Carrefour', unitPrice: 1500, quantity: 1 },
        ],
      });
      const singleTrend = computePriceTrend(singleCompleted);
      assert.strictEqual(singleTrend.hasHistory, true);
      assert.strictEqual(singleTrend.previousPrice, null);
      assert.strictEqual(singleTrend.direction, 'none');
      assert.strictEqual(singleTrend.deltaPercent, null);

      const multiCompleted = makeItem({
        completed: true,
        unitPrice: 1100,
        purchaseHistory: [
          { date: '10/11/2026', storeName: 'Carrefour', unitPrice: 1100, quantity: 1 },
          { date: '01/11/2026', storeName: 'Impulso', unitPrice: 1000, quantity: 1 },
        ],
      });
      const multiTrend = computePriceTrend(multiCompleted);
      assert.strictEqual(multiTrend.previousPrice, 1000);
      assert.strictEqual(multiTrend.direction, 'up');
      assert.strictEqual(multiTrend.deltaAmount, 100);
      assert.strictEqual(multiTrend.deltaPercent, 10);
    });

    it('evita división por cero cuando previousPrice <= 0', () => {
      const item = makeItem({
        completed: false,
        unitPrice: 500,
        purchaseHistory: [
          { date: '01/11/2026', storeName: 'Carrefour', unitPrice: 0, quantity: 1 },
        ],
      });
      const trend = computePriceTrend(item);
      assert.strictEqual(trend.previousPrice, 0);
      assert.strictEqual(trend.deltaAmount, 500);
      assert.strictEqual(trend.deltaPercent, null);
      assert.strictEqual(trend.direction, 'up');
    });
  });

  describe('parseSpanishDate & getReplenishmentSuggestions', () => {
    it('parsea DD/MM/YYYY, D/M/YY y YYYY-MM-DD a medianoche UTC y rechaza rollovers inválidos', () => {
      assert.strictEqual(parseSpanishDate('07/12/2026'), Date.UTC(2026, 11, 7));
      assert.strictEqual(parseSpanishDate('7/5/26'), Date.UTC(2026, 4, 7));
      assert.strictEqual(parseSpanishDate('2026-02-28'), Date.UTC(2026, 1, 28));
      assert.strictEqual(parseSpanishDate('29/02/2024'), Date.UTC(2024, 1, 29));

      // Rollovers inválidos y entradas basura
      assert.strictEqual(parseSpanishDate('31/02/2026'), null);
      assert.strictEqual(parseSpanishDate('29/02/2025'), null);
      assert.strictEqual(parseSpanishDate('31/04/2026'), null);
      assert.strictEqual(parseSpanishDate(''), null);
      assert.strictEqual(parseSpanishDate(undefined), null);
      assert.strictEqual(parseSpanishDate('no-es-fecha'), null);
    });

    it('calcula sugerencias de reposición ordenadas por prioridad y acota daysSinceLastPurchase >= 0', () => {
      const refDate = new Date(Date.UTC(2026, 11, 7, 18, 30, 0));
      const items: ShoppingItem[] = [
        makeItem({
          id: 'pending_1',
          seqNumber: 1,
          name: 'Pendiente no incluido',
          completed: false,
          lastPurchasedDate: '01/11/2026',
        }),
        makeItem({
          id: 'recent_once',
          seqNumber: 2,
          name: 'Pan Lactal',
          completed: true,
          lastPurchasedDate: '05/12/2026',
          purchaseHistory: [
            { date: '05/12/2026', storeName: 'Carrefour', unitPrice: 2000, quantity: 1 },
          ],
        }),
        makeItem({
          id: 'frequent_habitual',
          seqNumber: 3,
          name: 'Yerba Mate',
          completed: true,
          lastPurchasedDate: '27/11/2026',
          purchaseHistory: [
            { date: '27/11/2026', storeName: 'Impulso', unitPrice: 3000, quantity: 1 },
            { date: '10/11/2026', storeName: 'Impulso', unitPrice: 2900, quantity: 1 },
            { date: '20/10/2026', storeName: 'Impulso', unitPrice: 2800, quantity: 1 },
          ],
        }),
        makeItem({
          id: 'future_date',
          seqNumber: 4,
          name: 'Fecha Futura',
          completed: true,
          lastPurchasedDate: '20/12/2026',
        }),
      ];

      const suggestions = getReplenishmentSuggestions(items, refDate);
      assert.strictEqual(suggestions.length, 3);
      assert.strictEqual(suggestions[0].item.id, 'frequent_habitual');
      assert.strictEqual(suggestions[0].purchaseCount, 3);
      assert.strictEqual(suggestions[0].daysSinceLastPurchase, 10);

      const future = suggestions.find((s) => s.item.id === 'future_date');
      assert.ok(future);
      assert.strictEqual(future.daysSinceLastPurchase, 0);
    });
  });

  describe('locations utility', () => {
    it('identifica nombres pendientes y normaliza claves de comercio sin afectar normalizeStoreKey', () => {
      assert.ok(PENDING_LOCATION_NAMES.includes('por averiguar'));
      assert.strictEqual(isPendingLocationName(''), true);
      assert.strictEqual(isPendingLocationName(null), true);
      assert.strictEqual(isPendingLocationName('  Por Definir '), true);
      assert.strictEqual(isPendingLocationName('Sin Asignar'), true);
      assert.strictEqual(isPendingLocationName('Carrefour'), false);

      assert.strictEqual(normalizeLocKey(''), 'general');
      assert.strictEqual(normalizeLocKey('   '), 'general');
      assert.strictEqual(normalizeLocKey(undefined), 'general');
      assert.strictEqual(normalizeLocKey('  Súper Álzaga  '), 'super alzaga');
      assert.strictEqual(normalizeStoreKey(''), '');
    });
  });

  describe('exportImport respaldo completo, parcial y polución de prototipo', () => {
    it('exporta e importa respaldo completo v1.0 con historial, coordenadas y orden de comercios', () => {
      const items: ShoppingItem[] = [
        makeItem({
          id: 'p1',
          name: 'Café 500g',
          lastPurchasedDate: '01/12/2026',
          receiptId: 'rcpt_1',
          purchaseHistory: [
            { date: '01/12/2026', storeName: 'Carrefour', unitPrice: 4500, quantity: 1, receiptId: 'rcpt_1' },
          ],
          storeCoords: { lat: -27.469, lng: -58.831 },
        }),
      ];
      const receipts: PurchaseReceipt[] = [
        {
          id: 'rcpt_1',
          storeName: 'Carrefour',
          date: '01/12/2026',
          total: 4500,
          createdAt: 1700000000000,
          items: [{ name: 'Café 500g', quantity: 1, unitPrice: 4500, lineTotal: 4500, category: 'Despensa' }],
        },
      ];
      const storeCoordinates = {
        carrefour: { lat: -27.469, lng: -58.831, displayName: 'Carrefour Centro' },
      };
      const locationOrder = ['Carrefour', 'Verdulería'];

      const json = exportJSON(items, 50000, { receipts, storeCoordinates, locationOrder });
      const parsed = JSON.parse(json);
      assert.strictEqual(parsed.version, '1.0');

      const imported = importJSON(json);
      assert.strictEqual(imported.success, true);
      assert.strictEqual(imported.items[0].lastPurchasedDate, '01/12/2026');
      assert.strictEqual(imported.items[0].receiptId, 'rcpt_1');
      assert.strictEqual(imported.items[0].purchaseHistory?.length, 1);
      assert.deepStrictEqual(imported.items[0].storeCoords, { lat: -27.469, lng: -58.831 });
      assert.strictEqual(imported.receipts?.length, 1);
      assert.strictEqual(imported.storeCoordinates?.carrefour?.lat, -27.469);
      assert.deepStrictEqual(imported.locationOrder, ['Carrefour', 'Verdulería']);
    });

    it('devuelve undefined para campos raíz ausentes en respaldos parciales/legacy', () => {
      const legacyJson = exportJSON([makeItem()], 10000);
      const imported = importJSON(legacyJson);

      assert.strictEqual(imported.success, true);
      assert.strictEqual(imported.receipts, undefined);
      assert.strictEqual(imported.storeCoordinates, undefined);
      assert.strictEqual(imported.locationOrder, undefined);
    });

    it('bloquea claves de polución de prototipo y números inválidos en storeCoordinates', () => {
      const maliciousJson = `{
        "version": "1.0",
        "budget": 1000,
        "items": [{"id": "1", "name": "Pan", "quantity": 1, "unitPrice": 500}],
        "storeCoordinates": {
          "__proto__": {"lat": 1, "lng": 2, "polluted": true},
          "constructor": {"lat": 3, "lng": 4},
          "prototype": {"lat": 5, "lng": 6},
          "Invalida": {"lat": "NaN", "lng": -58.8},
          "Súper Álzaga": {"lat": -27.47, "lng": -58.83, "displayName": "Álzaga"}
        }
      }`;

      const imported = importJSON(maliciousJson);
      assert.strictEqual(imported.success, true);
      assert.strictEqual(({} as Record<string, unknown>).polluted, undefined);
      assert.ok(imported.storeCoordinates);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(imported.storeCoordinates, '__proto__'), false);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(imported.storeCoordinates, 'constructor'), false);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(imported.storeCoordinates, 'prototype'), false);
      assert.strictEqual(imported.storeCoordinates['invalida'], undefined);
      assert.strictEqual(imported.storeCoordinates['super alzaga']?.lat, -27.47);
    });
  });

  describe('share utility con storeFilter', () => {
    const sampleList: ShoppingItem[] = [
      makeItem({ id: '1', skuCode: '#001', name: 'Leche', location: 'Carrefour', unitPrice: 1200, quantity: 1 }),
      makeItem({ id: '2', skuCode: '#002', name: 'Manzanas', location: 'Verdulería', unitPrice: 1800, quantity: 2 }),
      makeItem({ id: '3', skuCode: '#003', name: 'Queso', location: 'Carrefour', unitPrice: 2500, quantity: 1, completed: true }),
    ];

    it('preserva comportamiento por defecto cuando storeFilter se omite o es ALL', () => {
      const defaultText = formatShoppingList(sampleList);
      const allText = formatShoppingList(sampleList, { storeFilter: 'ALL' });
      assert.strictEqual(defaultText, allText);
      assert.ok(defaultText.includes('Carrefour'));
      assert.ok(defaultText.includes('Verdulería'));
      assert.ok(!defaultText.includes('Queso'));
    });

    it('filtra por comercio específico insensible a acentos/mayúsculas y ajusta el título', async () => {
      const filtered = formatShoppingList(sampleList, { storeFilter: 'verduleria' });
      assert.ok(filtered.includes('Lista de Compras - verduleria'));
      assert.ok(filtered.includes('Manzanas'));
      assert.ok(!filtered.includes('Leche'));

      const shared = await shareShoppingList(sampleList, { storeFilter: 'Carrefour', includeCompleted: true });
      assert.strictEqual(shared.success, true);
      assert.ok(shared.text.includes('Leche'));
      assert.ok(shared.text.includes('Queso'));
      assert.ok(!shared.text.includes('Manzanas'));
    });
  });

  describe('storage.ts nuevas funciones y saneamiento', () => {
    it('persiste y lee superMode bajo shopping_super_mode', () => {
      saveStoredSuperMode(true);
      assert.strictEqual(loadStoredSuperMode(), true);
      saveStoredSuperMode(false);
      assert.strictEqual(loadStoredSuperMode(), false);
    });

    it('replaceStoredCoordinates normaliza claves, filtra claves peligrosas y reemplaza el mapa', () => {
      replaceStoredCoordinates({
        'Súper Día': { lat: -27.46, lng: -58.83, displayName: 'Día' },
        Invalido: { lat: Infinity, lng: -58.83 },
      });
      const loaded = loadStoredCoordinates();
      assert.strictEqual(Object.keys(loaded).length, 1);
      assert.strictEqual(loaded['super dia']?.lat, -27.46);

      // Reemplazo completo borra entradas previas
      replaceStoredCoordinates({
        Carrefour: { lat: -27.47, lng: -58.84 },
      });
      const replaced = loadStoredCoordinates();
      assert.strictEqual(replaced['super dia'], undefined);
      assert.strictEqual(replaced['carrefour']?.lat, -27.47);
    });

    it('pruneReceiptThumbnails limita miniaturas y saveStoredReceipts reintenta sin imagePreview ante QuotaExceededError', () => {
      const receipts: PurchaseReceipt[] = Array.from({ length: 25 }, (_, i) => ({
        id: `r_${i}`,
        storeName: 'Carrefour',
        date: '01/12/2026',
        total: 1000 + i,
        createdAt: 1700000000000 - i * 1000,
        imagePreview: `data:image/jpeg;base64,thumb_${i}`,
        items: [{ name: 'Prod', quantity: 1, unitPrice: 1000, lineTotal: 1000, category: 'General' }],
      }));

      const pruned = pruneReceiptThumbnails(receipts, 20);
      assert.strictEqual(pruned.length, 25);
      assert.strictEqual(pruned.filter((r) => Boolean(r.imagePreview)).length, 20);
      assert.ok(pruned[0].imagePreview);
      assert.strictEqual(pruned[24].imagePreview, undefined);

      // Simular QuotaExceededError si contiene imagePreview
      const store = new Map<string, string>();
      (globalThis as unknown as { window: unknown }).window = {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            if (v.includes('imagePreview')) {
              const err = new Error('Quota exceeded');
              err.name = 'QuotaExceededError';
              throw err;
            }
            store.set(k, v);
          },
          removeItem: (k: string) => store.delete(k),
        },
      };

      saveStoredReceipts(receipts);
      const savedRaw = store.get('shopping_receipts_history');
      assert.ok(savedRaw);
      const recovered = loadStoredReceipts();
      assert.strictEqual(recovered.length, 25);
      assert.strictEqual(recovered.filter((r) => Boolean(r.imagePreview)).length, 0);
    });

    it('sanitizeShoppingItem sanea purchaseHistory descartando entradas inválidas', () => {
      const item = sanitizeShoppingItem({
        name: 'Aceite Girasol',
        purchaseHistory: [
          null,
          'malo',
          { date: '', storeName: 'Super', unitPrice: 1000, quantity: 1 },
          { date: '01/12/2026', storeName: 'Super', unitPrice: -50, quantity: 1 },
          { date: ' 02/12/2026 ', storeName: '  ', unitPrice: '2500,5', quantity: -3, receiptId: ' rcpt_9 ' },
        ],
      });

      assert.ok(item);
      assert.strictEqual(item.purchaseHistory?.length, 1);
      assert.deepStrictEqual(item.purchaseHistory?.[0], {
        date: '02/12/2026',
        storeName: 'General',
        unitPrice: 2500.5,
        quantity: 1,
        receiptId: 'rcpt_9',
      });
    });
  });

  describe('mapRoute.ts caché acotado y timeouts', () => {
    it('mantiene osrmCache acotado a 50 entradas y no cachea respuestas fallidas', async () => {
      let fetchCalls = 0;
      globalThis.fetch = (async () => {
        fetchCalls++;
        return new Response(
          JSON.stringify({
            code: 'Ok',
            routes: [
              {
                distance: 1500,
                duration: 180,
                geometry: { coordinates: [[-58.83, -27.46], [-58.82, -27.45]] },
                legs: [{ distance: 1500, duration: 180 }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const origin = { lat: -27.469, lng: -58.83, address: 'Centro', type: 'default' as const, accuracy: null };

      // Llenar más de 50 rutas distintas (0..54 -> 55 rutas)
      for (let i = 0; i < 55; i++) {
        const res = await fetchOSRMRoute(origin, [
          {
            storeName: `Store ${i}`,
            lat: -27.40 - i * 0.001,
            lng: -58.80 - i * 0.001,
            address: 'Dir',
            pendingItems: [],
            itemCount: 1,
            estimatedTotal: 100,
          },
        ]);
        assert.ok(res);
      }
      assert.strictEqual(fetchCalls, 55);

      // La última ruta (#54) sigue en caché -> no incrementa fetchCalls
      await fetchOSRMRoute(origin, [
        {
          storeName: 'Store 54',
          lat: -27.40 - 54 * 0.001,
          lng: -58.80 - 54 * 0.001,
          address: 'Dir',
          pendingItems: [],
          itemCount: 1,
          estimatedTotal: 100,
        },
      ]);
      assert.strictEqual(fetchCalls, 55);

      // La primera ruta (#0) fue expulsada por tope de 50 -> dispara nuevo fetch
      await fetchOSRMRoute(origin, [
        {
          storeName: 'Store 0',
          lat: -27.40,
          lng: -58.80,
          address: 'Dir',
          pendingItems: [],
          itemCount: 1,
          estimatedTotal: 100,
        },
      ]);
      assert.strictEqual(fetchCalls, 56);

      // Respuesta abortada no se cachea y devuelve null
      const controller = new AbortController();
      controller.abort();
      const abortedRes = await fetchOSRMRoute(
        origin,
        [
          {
            storeName: 'Aborted',
            lat: -27.99,
            lng: -58.99,
            address: 'Dir',
            pendingItems: [],
            itemCount: 1,
            estimatedTotal: 100,
          },
        ],
        controller.signal
      );
      assert.strictEqual(abortedRes, null);
      assert.strictEqual(fetchCalls, 56);

      // geocodeAddress con señal ya abortada retorna null sin llamar a fetch
      const abortedGeo = await geocodeAddress('Carrefour', controller.signal);
      assert.strictEqual(abortedGeo, null);
      assert.strictEqual(fetchCalls, 56);
    });
  });

  describe('ViewErrorBoundary SSR y textos en español', () => {
    it('renderiza hijos normalmente sin error y expone UI en español ante error', () => {
      const okHtml = renderToStaticMarkup(
        React.createElement(ViewErrorBoundary, { sectionName: 'Estadísticas' }, React.createElement('div', null, 'Contenido OK'))
      );
      assert.ok(okHtml.includes('Contenido OK'));

      // Simular estado de error directamente sobre la instancia para verificar marcado en español
      const instance = new ViewErrorBoundary({
        sectionName: 'Mapa de Ruta',
        children: React.createElement('div'),
      });
      instance.state = { hasError: true, errorMessage: 'Fallo de prueba' };
      const errHtml = renderToStaticMarkup(instance.render() as React.ReactElement);
      assert.ok(errHtml.includes('Ocurrió un error al cargar esta sección'));
      assert.ok(errHtml.includes('Reintentar'));
      assert.ok(errHtml.includes('Volver a Lista'));
      assert.ok(errHtml.includes('Mapa de Ruta'));
    });
  });
});
