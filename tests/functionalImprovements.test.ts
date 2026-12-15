import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ListView, matchesMultiSelectFilters } from '../src/components/ListView';
import { PriceHistoryModal } from '../src/components/PriceHistoryModal';
import { ReplenishModal } from '../src/components/ReplenishModal';
import { ShareModal } from '../src/components/ShareModal';
import { ExportModal } from '../src/components/ExportModal';
import { ViewErrorBoundary } from '../src/components/ViewErrorBoundary';
import { calculateMetrics } from '../src/utils/analytics';
import { saveStoredSuperMode } from '../src/utils/storage';
import { ShoppingItem, PurchaseReceipt, StoredStoreCoordinate } from '../src/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

function makeItem(overrides: Partial<ShoppingItem> = {}): ShoppingItem {
  return {
    id: 'item_1',
    seqNumber: 1,
    skuCode: '#001',
    name: 'Café Molido 500g',
    quantity: 1,
    unitPrice: 4500,
    location: 'Carrefour',
    category: 'Almacén',
    completed: false,
    timestamp: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

const minimalListViewProps = {
  layoutMode: 'list' as const,
  onToggleLayout: () => {},
  onAddItem: () => {},
  onUpdateItem: () => {},
  onDeleteItem: () => {},
  onToggleCompleted: () => {},
  onResetItem: () => {},
  onResetStoreCompleted: () => {},
  onResetAllCompleted: () => {},
  locationOrder: ['Carrefour', 'Verdulería El Bosque'],
  onSetLocationOrder: () => {},
  collapsedGroups: [],
  onToggleGroupCollapse: () => {},
  onSetCollapsedGroups: () => {},
  onReorderLocation: () => {},
  grandTotalPending: 4500,
};

describe('M4: Pruebas funcionales y de integración SSR para mejoras en español', () => {
  afterEach(() => {
    saveStoredSuperMode(false);
  });

  describe('1. ListView: retrocompatibilidad, chips de categoría, Modo Súper, Reponer Habituales y tendencias', () => {
    const sampleItems: ShoppingItem[] = [
      makeItem({
        id: 'it-up',
        seqNumber: 1,
        skuCode: '#001',
        name: 'Café Tostado',
        quantity: 2,
        unitPrice: 4400,
        location: 'Carrefour',
        category: 'Almacén',
        completed: false,
        purchaseHistory: [
          { date: '01/11/2026', storeName: 'Impulso', unitPrice: 4000, quantity: 1 },
        ],
      }),
      makeItem({
        id: 'it-down-zero',
        seqNumber: 2,
        skuCode: '#002',
        name: 'Tomate Redondo',
        quantity: 1,
        unitPrice: 0,
        location: 'Verdulería El Bosque',
        category: 'Verdulería',
        completed: false,
      }),
      makeItem({
        id: 'it-completed-down',
        seqNumber: 3,
        skuCode: '#003',
        name: 'Leche Descremada',
        quantity: 3,
        unitPrice: 1200,
        location: 'Carrefour',
        category: 'Lácteos',
        completed: true,
        lastPurchasedDate: '02/12/2026',
        purchaseHistory: [
          { date: '02/12/2026', storeName: 'Carrefour', unitPrice: 1200, quantity: 3 },
          { date: '20/11/2026', storeName: 'Impulso', unitPrice: 1500, quantity: 2 },
        ],
      }),
    ];

    it('renderiza correctamente con props mínimas (retrocompatibilidad)', () => {
      saveStoredSuperMode(false);
      const html = renderToStaticMarkup(
        React.createElement(ListView, {
          ...minimalListViewProps,
          items: sampleItems,
        })
      );

      assert.ok(html.includes('panel-list'));
      assert.ok(html.includes('Todas (3)'));
      assert.ok(html.includes('id="filterDropdownProducts"'));
      assert.ok(html.includes('id="filterDropdownStores"'));
      assert.ok(html.includes('Productos'));
      assert.ok(html.includes('Locales'));
      assert.ok(html.includes('Modo Súper'));
      assert.ok(!html.includes('id="btnOpenReplenish"'), 'Sin onOpenReplenish no debe mostrar botón Reponer Habituales');
      assert.ok(html.includes('▲ +10%'), 'Debe mostrar badge de subida de precio en Café Tostado');
      assert.ok(html.includes('▼ -20%'), 'Debe mostrar badge de baja de precio en Leche Descremada');
    });

    it('matchesMultiSelectFilters filtra correctamente por múltiples productos, categorías, estado y locales', () => {
      const pendingOnly = sampleItems.filter((it) =>
        matchesMultiSelectFilters(it, {
          productFilters: ['status:pending'],
          storeFilters: [],
        })
      );
      assert.strictEqual(pendingOnly.length, 2);

      const unpricedOnly = sampleItems.filter((it) =>
        matchesMultiSelectFilters(it, {
          productFilters: ['status:unpriced'],
          storeFilters: [],
        })
      );
      assert.strictEqual(unpricedOnly.length, 1);
      assert.strictEqual(unpricedOnly[0].name, 'Tomate Redondo');

      const multiStore = sampleItems.filter((it) =>
        matchesMultiSelectFilters(it, {
          productFilters: [],
          storeFilters: ['carrefour'],
        })
      );
      assert.strictEqual(multiStore.length, 2);

      const combined = sampleItems.filter((it) =>
        matchesMultiSelectFilters(it, {
          productFilters: ['status:pending', 'cat:Almacén', 'prod:tomate redondo'],
          storeFilters: ['carrefour', 'verduleria el bosque'],
        })
      );
      assert.strictEqual(combined.length, 2);
    });

    it('renderiza con props completas: Reponer Habituales, Modo Súper desactivado y botones de historial habilitados', () => {
      saveStoredSuperMode(false);
      const html = renderToStaticMarkup(
        React.createElement(ListView, {
          ...minimalListViewProps,
          items: sampleItems,
          distinctLocations: ['Carrefour', 'Verdulería El Bosque'],
          distinctCategories: ['Almacén', 'Lácteos', 'Verdulería'],
          budget: 50000,
          totalSpent: 3600,
          onOpenReplenish: () => {},
          onOpenPriceHistory: () => {},
        })
      );

      assert.ok(html.includes('id="itemInput"'), 'Con Modo Súper desactivado debe mostrar el formulario superior');
      assert.ok(html.includes('id="btnSuperMode"'));
      assert.ok(html.includes('aria-pressed="false"'));
      assert.ok(html.includes('id="btnOpenReplenish"'));
      assert.ok(html.includes('Reponer Habituales (1)'));
      assert.ok(html.includes('Todas (3)'));
      assert.ok(html.includes('id="filterDropdownProducts"'));
      assert.ok(html.includes('id="filterDropdownStores"'));
      assert.ok(html.includes('▲ +10%'));
      assert.ok(html.includes('▼ -20%'));
      assert.ok(html.includes('Ver historial y tendencia de precios de Café Tostado'));
    });

    it('oculta Reponer Habituales cuando no existen productos comprados', () => {
      saveStoredSuperMode(false);
      const onlyPending = sampleItems.filter((i) => !i.completed);
      const html = renderToStaticMarkup(
        React.createElement(ListView, {
          ...minimalListViewProps,
          items: onlyPending,
          onOpenReplenish: () => {},
        })
      );

      assert.ok(!html.includes('id="btnOpenReplenish"'));
      assert.ok(!html.includes('Reponer Habituales'));
    });

    it('en Modo Súper activo oculta el formulario de alta, oculta comprados y muestra banner de progreso en español', () => {
      saveStoredSuperMode(true);
      const html = renderToStaticMarkup(
        React.createElement(ListView, {
          ...minimalListViewProps,
          items: sampleItems,
          distinctLocations: ['Carrefour', 'Verdulería El Bosque'],
          distinctCategories: ['Almacén', 'Lácteos', 'Verdulería'],
          budget: 25000,
          totalSpent: 3600,
          grandTotalPending: 8800,
          onOpenReplenish: () => {},
          onOpenPriceHistory: () => {},
        })
      );

      assert.ok(html.includes('super-mode-active'));
      assert.ok(!html.includes('id="itemInput"'), 'En Modo Súper el formulario superior debe ocultarse');
      assert.ok(html.includes('Modo Súper activo'));
      assert.ok(html.includes('En carrito:'));
      assert.ok(html.includes('1 / 3'));
      assert.ok(html.includes('Gastado:'));
      assert.ok(html.includes('$3.600,00'));
      assert.ok(html.includes('Por pagar:'));
      assert.ok(html.includes('$8.800,00'));
      assert.ok(html.includes('role="progressbar"'));
      assert.ok(html.includes('Progreso del presupuesto en Modo Súper'));
      assert.ok(!html.includes('Leche Descremada'), 'En Modo Súper los productos comprados deben ocultarse');
      assert.ok(html.includes('Café Tostado'));
    });
  });

  describe('2. PriceHistoryModal: renderizado completo, estados cerrados y estado vacío', () => {
    it('retorna markup vacío cuando isOpen es false o item es null', () => {
      const item = makeItem();
      const closedHtml = renderToStaticMarkup(
        React.createElement(PriceHistoryModal, {
          item,
          isOpen: false,
          onClose: () => {},
        })
      );
      assert.strictEqual(closedHtml, '');

      const nullItemHtml = renderToStaticMarkup(
        React.createElement(PriceHistoryModal, {
          item: null,
          isOpen: true,
          onClose: () => {},
        })
      );
      assert.strictEqual(nullItemHtml, '');
    });

    it('renderiza tarjetas de resumen, mejor comercio, badge de tendencia y tabla cronológica en español', () => {
      const item = makeItem({
        name: 'Aceite de Oliva 500ml',
        skuCode: '#007',
        category: 'Despensa',
        location: 'Carrefour',
        unitPrice: 5400,
        completed: false,
        purchaseHistory: [
          { date: '01/12/2026', storeName: 'Carrefour', unitPrice: 6000, quantity: 1 },
          { date: '15/11/2026', storeName: 'Impulso', unitPrice: 4800, quantity: 2 },
        ],
      });

      const html = renderToStaticMarkup(
        React.createElement(PriceHistoryModal, {
          item,
          isOpen: true,
          onClose: () => {},
        })
      );

      assert.ok(html.includes('Historial de Precios'));
      assert.ok(html.includes('Aceite de Oliva 500ml'));
      assert.ok(html.includes('#007'));
      assert.ok(html.includes('Precio actual'));
      assert.ok(html.includes('$5.400,00'));
      assert.ok(html.includes('Mínimo histórico'));
      assert.ok(html.includes('$4.800,00'));
      assert.ok(html.includes('Mejor comercio: Impulso'));
      assert.ok(html.includes('Promedio histórico'));
      assert.ok(html.includes('2 compras registradas'));
      assert.ok(html.includes('▼'));
      assert.ok(html.includes('-10%'));

      // Encabezados de tabla cronológica
      assert.ok(html.includes('>Fecha<'));
      assert.ok(html.includes('>Comercio<'));
      assert.ok(html.includes('>Cantidad<'));
      assert.ok(html.includes('>Precio Unit.<'));
      assert.ok(html.includes('>Variación<'));
      assert.ok(html.includes('01/12/2026'));
      assert.ok(html.includes('15/11/2026'));
      assert.ok(html.includes('Base'));
    });

    it('muestra estado vacío en español cuando el producto no tiene historial de compras', () => {
      const item = makeItem({ purchaseHistory: [] });
      const html = renderToStaticMarkup(
        React.createElement(PriceHistoryModal, {
          item,
          isOpen: true,
          onClose: () => {},
        })
      );

      assert.ok(html.includes('Sin historial de compras'));
      assert.ok(html.includes('Sin variación previa'));
      assert.ok(html.includes('0 compras registradas'));
    });
  });

  describe('3. ReplenishModal: ranking por frecuencia/antigüedad, textos en español y estado vacío', () => {
    it('retorna markup vacío cuando isOpen es false', () => {
      const html = renderToStaticMarkup(
        React.createElement(ReplenishModal, {
          items: [makeItem({ completed: true })],
          isOpen: false,
          onClose: () => {},
          onReplenishItems: () => {},
        })
      );
      assert.strictEqual(html, '');
    });

    it('renderiza productos comprados ordenados por prioridad, etiquetas en español y excluye pendientes', () => {
      const items: ShoppingItem[] = [
        makeItem({
          id: 'pending_item',
          seqNumber: 1,
          skuCode: '#001',
          name: 'Producto Pendiente Oculto',
          completed: false,
        }),
        makeItem({
          id: 'single_recent',
          seqNumber: 2,
          skuCode: '#002',
          name: 'Pan Lactal Artesanal',
          completed: true,
          location: 'Panadería Sur',
          unitPrice: 2200,
          lastPurchasedDate: '06/12/2026',
          purchaseHistory: [
            { date: '06/12/2026', storeName: 'Panadería Sur', unitPrice: 2200, quantity: 1 },
          ],
        }),
        makeItem({
          id: 'habitual_top',
          seqNumber: 3,
          skuCode: '#003',
          name: 'Yerba Mate Suave',
          completed: true,
          location: 'Carrefour',
          unitPrice: 3800,
          lastPurchasedDate: '10/11/2026',
          purchaseHistory: [
            { date: '10/11/2026', storeName: 'Carrefour', unitPrice: 3800, quantity: 1 },
            { date: '20/10/2026', storeName: 'Carrefour', unitPrice: 3600, quantity: 1 },
            { date: '01/10/2026', storeName: 'Impulso', unitPrice: 3500, quantity: 1 },
          ],
        }),
      ];

      const html = renderToStaticMarkup(
        React.createElement(ReplenishModal, {
          items,
          isOpen: true,
          onClose: () => {},
          onReplenishItems: () => {},
        })
      );

      assert.ok(html.includes('Reponer Habituales'));
      assert.ok(html.includes('Seleccionar todos'));
      assert.ok(html.includes('Ninguno'));
      assert.ok(html.includes('Volver a Pendientes'));
      assert.ok(html.includes('Volver a Pendientes (0)'));
      assert.ok(html.includes('Todos los comercios'));
      assert.ok(html.includes('Habituales (2+ compras)'));
      assert.ok(!html.includes('Producto Pendiente Oculto'), 'No debe listar productos que ya están pendientes');

      const posHabitual = html.indexOf('Yerba Mate Suave');
      const posSingle = html.indexOf('Pan Lactal Artesanal');
      assert.ok(posHabitual > -1 && posSingle > -1);
      assert.ok(posHabitual < posSingle, 'El producto habitual con más compras/antigüedad debe aparecer primero');
      assert.ok(html.includes('3 compras'));
      assert.ok(html.includes('1 compra'));
    });

    it('muestra estado vacío en español cuando no existen productos comprados', () => {
      const html = renderToStaticMarkup(
        React.createElement(ReplenishModal, {
          items: [makeItem({ completed: false })],
          isOpen: true,
          onClose: () => {},
          onReplenishItems: () => {},
        })
      );

      assert.ok(html.includes('No hay productos comprados'));
      assert.ok(html.includes('Volver a Pendientes (0)'));
    });
  });

  describe('4. ShareModal: filtro por comercio y vista previa en español', () => {
    it('retorna markup vacío cuando isOpen es false', () => {
      const html = renderToStaticMarkup(
        React.createElement(ShareModal, {
          items: [makeItem()],
          isOpen: false,
          onClose: () => {},
        })
      );
      assert.strictEqual(html, '');
    });

    it('renderiza selector Comercio: con Todos los comercios, locales y vista previa en español', () => {
      const items: ShoppingItem[] = [
        makeItem({ id: '1', name: 'Leche', location: 'Carrefour', unitPrice: 1200 }),
        makeItem({ id: '2', name: 'Tomates', location: 'Verdulería', unitPrice: 1800 }),
      ];

      const html = renderToStaticMarkup(
        React.createElement(ShareModal, {
          items,
          isOpen: true,
          onClose: () => {},
          distinctLocations: ['Carrefour', 'Verdulería'],
        })
      );

      assert.ok(html.includes('Compartir Lista de Compras'));
      assert.ok(html.includes('Comercio:'));
      assert.ok(html.includes('id="share-store-select"'));
      assert.ok(html.includes('Todos los comercios'));
      assert.ok(html.includes('value="Carrefour"'));
      assert.ok(html.includes('value="Verdulería"'));
      assert.ok(html.includes('Incluir comprados'));
      assert.ok(html.includes('Incluir precios'));
      assert.ok(html.includes('Lista de Compras'));
      assert.ok(html.includes('Leche'));
      assert.ok(html.includes('Tomates'));
      assert.ok(html.includes('WhatsApp'));
      assert.ok(html.includes('Copiar Texto'));
    });
  });

  describe('5. ExportModal: opción de respaldo completo en español', () => {
    it('retorna markup vacío cuando isOpen es false', () => {
      const html = renderToStaticMarkup(
        React.createElement(ExportModal, {
          items: [makeItem()],
          budget: 10000,
          isOpen: false,
          onClose: () => {},
        })
      );
      assert.strictEqual(html, '');
    });

    it('renderiza checkbox de respaldo JSON completo con tickets y ubicaciones GPS en español', () => {
      const receipts: PurchaseReceipt[] = [
        {
          id: 'r1',
          storeName: 'Carrefour',
          date: '05/12/2026',
          total: 4500,
          createdAt: 1700000000000,
          items: [{ name: 'Café', quantity: 1, unitPrice: 4500, lineTotal: 4500, category: 'Almacén' }],
        },
      ];
      const storeCoordinates: Record<string, StoredStoreCoordinate> = {
        carrefour: { lat: -27.469, lng: -58.831 },
        verduleria: { lat: -27.47, lng: -58.832 },
      };

      const html = renderToStaticMarkup(
        React.createElement(ExportModal, {
          items: [makeItem()],
          budget: 10000,
          isOpen: true,
          onClose: () => {},
          receipts,
          locationOrder: ['Carrefour'],
          storeCoordinates,
        })
      );

      assert.ok(html.includes('Exportar Lista'));
      assert.ok(html.includes('Incluir historial de tickets y ubicaciones GPS en el respaldo JSON'));
      assert.ok(html.includes('Respalda 1 ticket, orden de comercios y 2 ubicaciones guardadas.'));
      assert.ok(html.includes('Exportar como JSON (Completo)'));
      assert.ok(html.includes('Exportar como CSV (Excel)'));
    });
  });

  describe('6. StatsView: columna Variación e indicadores de tendencia de precios', () => {
    it('renderiza columna Variación y badges de tendencia cuando los productos tienen purchaseHistory', async () => {
      // Registrar hook ligero de módulo para ignorar imports .css de StatsView en tsx/Node
      const cssLoaderCode =
        "export async function load(url, ctx, next) { if (url.endsWith('.css')) return { format: 'module', shortCircuit: true, source: 'export default {};' }; return next(url, ctx); }";
      register(`data:text/javascript;base64,${Buffer.from(cssLoaderCode).toString('base64')}`);

      const { StatsView } = await import('../src/components/StatsView');

      const items: ShoppingItem[] = [
        makeItem({
          id: 'st-1',
          seqNumber: 1,
          skuCode: '#001',
          name: 'Yerba Mate 1kg',
          quantity: 1,
          unitPrice: 5500,
          location: 'Carrefour',
          completed: false,
          purchaseHistory: [
            { date: '01/11/2026', storeName: 'Impulso', unitPrice: 5000, quantity: 1 },
          ],
        }),
        makeItem({
          id: 'st-2',
          seqNumber: 2,
          skuCode: '#002',
          name: 'Azúcar 1kg',
          quantity: 2,
          unitPrice: 900,
          location: 'Día',
          completed: true,
          lastPurchasedDate: '04/12/2026',
          purchaseHistory: [
            { date: '04/12/2026', storeName: 'Día', unitPrice: 900, quantity: 2 },
            { date: '15/11/2026', storeName: 'Carrefour', unitPrice: 1000, quantity: 1 },
          ],
        }),
      ];

      const html = renderToStaticMarkup(
        React.createElement(StatsView, {
          items,
          budget: 50000,
          onBudgetChange: () => {},
          metrics: calculateMetrics(items, 50000),
          onResetAllCompleted: () => {},
          onOpenPriceHistory: () => {},
          theme: 'light',
        })
      );

      assert.ok(html.includes('<th>Variación</th>'), 'La tabla de auditoría debe incluir la columna Variación');
      assert.ok(html.includes('▲ +10%'), 'Debe renderizar el badge de variación positiva en StatsView');
      assert.ok(html.includes('▼ -10%'), 'Debe renderizar el badge de variación negativa en StatsView');
      assert.ok(html.includes('Mejor comercio histórico: Impulso'));
      assert.ok(html.includes('Mejor comercio histórico: Día'));
    });
  });

  describe('7. Verificaciones estáticas de CSS, WCAG AA, modularidad de chunks y exportaciones', () => {
    it('src/index.css define --text-muted: #475569 en modo claro para cumplir contraste WCAG AA', () => {
      const cssPath = path.join(PROJECT_ROOT, 'src', 'index.css');
      const cssContent = fs.readFileSync(cssPath, 'utf8');

      // Extraer el bloque :root { ... } de modo claro antes de [data-theme="dark"]
      const rootBlockMatch = cssContent.match(/:root\s*\{([\s\S]*?)\}/);
      assert.ok(rootBlockMatch, 'Debe existir bloque :root en src/index.css');
      assert.match(
        rootBlockMatch[1],
        /--text-muted:\s*#475569\s*;/i,
        'En modo claro --text-muted debe ser #475569 (contraste >= 4.5:1 sobre #f1f5f9 y #ffffff)'
      );
    });

    it('ninguno de los componentes SSR/críticos importa archivos .css directamente', () => {
      const forbiddenCssComponents = [
        'ListView.tsx',
        'Header.tsx',
        'ExportModal.tsx',
        'ShareModal.tsx',
        'ReplenishModal.tsx',
        'PriceHistoryModal.tsx',
        'ViewErrorBoundary.tsx',
      ];

      const cssImportRegex = /import\s+(?:[^;]*?from\s+)?['"][^'"]+\.css['"]/;

      for (const fileName of forbiddenCssComponents) {
        const filePath = path.join(PROJECT_ROOT, 'src', 'components', fileName);
        const content = fs.readFileSync(filePath, 'utf8');
        assert.strictEqual(
          cssImportRegex.test(content),
          false,
          `${fileName} no debe importar archivos .css directamente`
        );
      }
    });

    it('App.tsx y ListView.tsx no importan src/utils/exportImport.ts de forma estática', () => {
      const filesToCheck = [
        path.join(PROJECT_ROOT, 'src', 'App.tsx'),
        path.join(PROJECT_ROOT, 'src', 'components', 'ListView.tsx'),
      ];

      const staticExportImportRegex = /^\s*import\s+[\s\S]*?\bfrom\s+['"][^'"]*exportImport['"]/m;

      for (const filePath of filesToCheck) {
        const content = fs.readFileSync(filePath, 'utf8');
        assert.strictEqual(
          staticExportImportRegex.test(content),
          false,
          `${path.basename(filePath)} no debe importar exportImport estáticamente (debe mantenerse chunk separado)`
        );
      }

      // Verificar carga dinámica en App.tsx para exportImport y React.lazy para ReplenishModal y PriceHistoryModal
      const appContent = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'App.tsx'), 'utf8');
      assert.match(appContent, /import\(\s*['"]\.\/utils\/exportImport['"]\s*\)/);
      assert.match(appContent, /React\.lazy\([\s\S]*?ReplenishModal/);
      assert.match(appContent, /React\.lazy\([\s\S]*?PriceHistoryModal/);
      assert.ok(typeof ViewErrorBoundary === 'function');
    });
  });

  describe('8. Regresión: teardown seguro de Leaflet en MapView e icono SVG en index.html', () => {
    it('MapView.tsx desactiva animaciones de zoom/transición y detiene animaciones pendientes al desmontar', () => {
      const mapViewPath = path.join(PROJECT_ROOT, 'src', 'components', 'MapView.tsx');
      const mapViewContent = fs.readFileSync(mapViewPath, 'utf8');

      assert.match(mapViewContent, /zoomAnimation:\s*false/, 'L.map debe configurar zoomAnimation: false');
      assert.match(mapViewContent, /fadeAnimation:\s*false/, 'L.map debe configurar fadeAnimation: false');
      assert.match(mapViewContent, /markerZoomAnimation:\s*false/, 'L.map debe configurar markerZoomAnimation: false');

      assert.match(mapViewContent, /mapRef\.current\.stop\(\)/, 'El teardown debe invocar mapRef.current.stop()');
      assert.match(mapViewContent, /cancelAnimationFrame\(/, 'El teardown debe cancelar requestAnimationFrame pendiente');
      assert.match(mapViewContent, /\.isConnected/, 'Debe comprobar isConnected del contenedor antes de operar sobre el mapa');

      // Todas las llamadas a fitBounds / setView / invalidateSize deben pasar animate: false
      const fitBoundsCalls = mapViewContent.match(/\.fitBounds\([^)]*\)/g) || [];
      assert.ok(fitBoundsCalls.length >= 1, 'Debe existir al menos una llamada a fitBounds');
      for (const call of fitBoundsCalls) {
        assert.match(call, /animate:\s*false/, `fitBounds debe incluir animate: false (${call})`);
      }

      const setViewCalls = mapViewContent.match(/\.setView\([^)]*\)/g) || [];
      assert.ok(setViewCalls.length >= 1, 'Debe existir al menos una llamada a setView');
      for (const call of setViewCalls) {
        assert.match(call, /animate:\s*false/, `setView debe incluir animate: false (${call})`);
      }

      const invalidateCalls = mapViewContent.match(/\.invalidateSize\([^)]*\)/g) || [];
      assert.ok(invalidateCalls.length >= 1, 'Debe existir al menos una llamada a invalidateSize');
      for (const call of invalidateCalls) {
        assert.match(call, /animate:\s*false/, `invalidateSize debe incluir animate: false (${call})`);
      }
    });

    it('index.html incluye el enlace al icono SVG /icons/icon.svg y el recurso existe en public/icons/', () => {
      const indexHtmlPath = path.join(PROJECT_ROOT, 'index.html');
      const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
      const iconSvgPath = path.join(PROJECT_ROOT, 'public', 'icons', 'icon.svg');

      assert.match(
        indexHtml,
        /<link\s+rel=["']icon["']\s+type=["']image\/svg\+xml["']\s+href=["']\/icons\/icon\.svg["']\s*>/i,
        'index.html debe incluir <link rel="icon" type="image/svg+xml" href="/icons/icon.svg">'
      );
      assert.ok(fs.existsSync(iconSvgPath), 'El archivo public/icons/icon.svg debe existir en disco');
    });
  });
});
