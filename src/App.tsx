import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react';
import type confettiType from 'canvas-confetti';

const triggerConfetti = async (options?: confettiType.Options) => {
  try {
    const { default: confetti } = await import('canvas-confetti');
    confetti(options);
  } catch (err) {
    console.error('Error al disparar confetti:', err);
  }
};
import {
  ShoppingItem,
  RouteOrigin,
  TripsData,
  UndoAction,
  PurchaseReceipt,
  ReceiptLineItem,
  PurchaseHistoryEntry,
  CloudSyncSnapshot,
  CloudSyncStatus,
} from './types';
import {
  loadStoredItems,
  saveStoredItems,
  loadStoredBudget,
  saveStoredBudget,
  loadStoredTheme,
  saveStoredTheme,
  loadStoredLayout,
  saveStoredLayout,
  loadStoredLocationOrder,
  saveStoredLocationOrder,
  loadStoredCollapsedGroups,
  saveStoredCollapsedGroups,
  loadStoredOrigin,
  loadStoredOrigin as refreshOrigin,
  saveStoredOrigin,
  loadStoredTripsData,
  saveStoredTripsData,
  saveStoreCoordinate,
  removeStoreCoordinate,
  loadStoredCoordinates,
  normalizeStoreKey,
  getNextSequentialSku,
  ensureSequentialSkus,
  recompactSequentialSkus,
  hasSkuGaps,
  loadStoredReceipts,
  saveStoredReceipts,
  formatSkuCode,
  replaceStoredCoordinates,
  hasStoredCloudSyncEnabled,
} from './utils/storage';
import { isPendingLocationName, normalizeLocKey } from './utils/locations';
import { calculateMetrics } from './utils/analytics';
import { formatMoney } from './utils/formatters';
import { detectDuplicateGroups, mergeTwoProducts } from './utils/duplicates';
import { Header } from './components/Header';
import { NavigationTabs, ViewType } from './components/NavigationTabs';
import { ListView } from './components/ListView';
import { UndoToast } from './components/UndoToast';
import { ViewErrorBoundary } from './components/ViewErrorBoundary';

const ManageView = React.lazy(() =>
  import('./components/ManageView').then((m) => ({ default: m.ManageView }))
);
const ModalEditStoreLocation = React.lazy(() =>
  import('./components/ModalEditStoreLocation').then((m) => ({ default: m.ModalEditStoreLocation }))
);
const StatsView = React.lazy(() =>
  import('./components/StatsView').then((m) => ({ default: m.StatsView }))
);
const MapView = React.lazy(() =>
  import('./components/MapView').then((m) => ({ default: m.MapView }))
);
const ReceiptScannerModal = React.lazy(() =>
  import('./components/ReceiptScannerModal').then((m) => ({ default: m.ReceiptScannerModal }))
);
const ExportModal = React.lazy(() =>
  import('./components/ExportModal').then((m) => ({ default: m.ExportModal }))
);
const ShareModal = React.lazy(() =>
  import('./components/ShareModal').then((m) => ({ default: m.ShareModal }))
);
const ReplenishModal = React.lazy(() =>
  import('./components/ReplenishModal').then((m) => ({ default: m.ReplenishModal }))
);
const PriceHistoryModal = React.lazy(() =>
  import('./components/PriceHistoryModal').then((m) => ({ default: m.PriceHistoryModal }))
);
const CloudSyncController = React.lazy(() =>
  import('./components/CloudSyncController').then((m) => ({ default: m.CloudSyncController }))
);

const ViewFallback: React.FC = () => (
  <div
    className="view-loading-skeleton"
    role="status"
    aria-live="polite"
    aria-label="Cargando módulo"
  >
    <div className="skeleton-header-row">
      <div className="skeleton-block skeleton-title" />
      <div className="skeleton-block skeleton-pill" />
    </div>
    <div className="skeleton-cards-grid">
      <div className="skeleton-card">
        <div className="skeleton-block skeleton-line-sm" />
        <div className="skeleton-block skeleton-line-lg" />
        <div className="skeleton-block skeleton-line-md" />
      </div>
      <div className="skeleton-card">
        <div className="skeleton-block skeleton-line-sm" />
        <div className="skeleton-block skeleton-line-lg" />
        <div className="skeleton-block skeleton-line-md" />
      </div>
      <div className="skeleton-card">
        <div className="skeleton-block skeleton-line-sm" />
        <div className="skeleton-block skeleton-line-lg" />
        <div className="skeleton-block skeleton-line-md" />
      </div>
    </div>
    <div className="skeleton-panel">
      <div className="skeleton-block skeleton-line-md" />
      <div className="skeleton-block skeleton-panel-body" />
    </div>
    <span className="skeleton-caption">Cargando módulo...</span>
  </div>
);

export const App: React.FC = () => {
  // State Initialization from Persistent LocalStorage
  const [items, setItems] = useState<ShoppingItem[]>(() => loadStoredItems());
  const itemsRef = useRef<ShoppingItem[]>(items);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const isApplyingRemoteRef = useRef(false);

  const applyItemsUpdate = useCallback(
    (updater: (prev: ShoppingItem[]) => ShoppingItem[]): { prev: ShoppingItem[]; next: ShoppingItem[] } => {
      const prev = itemsRef.current;
      const next = updater(prev);
      if (next !== prev) {
        itemsRef.current = next;
        setItems(next);
      }
      return { prev, next };
    },
    []
  );
  const [budget, setBudget] = useState<number>(() => loadStoredBudget());
  const budgetRef = useRef<number>(budget);
  budgetRef.current = budget;
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadStoredTheme());
  const [layoutMode, setLayoutMode] = useState<'list' | 'grid'>(() => loadStoredLayout());
  const [currentView, setCurrentView] = useState<ViewType>('list');
  const currentViewRef = useRef<ViewType>(currentView);
  currentViewRef.current = currentView;
  const pickerReturnViewRef = useRef<ViewType | null>(null);
  const [locationOrder, setLocationOrder] = useState<string[]>(() => loadStoredLocationOrder());
  const locationOrderRef = useRef<string[]>(locationOrder);
  locationOrderRef.current = locationOrder;
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>(() => loadStoredCollapsedGroups());
  const collapsedGroupsRef = useRef<string[]>(collapsedGroups);
  collapsedGroupsRef.current = collapsedGroups;
  const [origin, setOrigin] = useState<RouteOrigin>(() => loadStoredOrigin());
  const [tripsData, setTripsData] = useState<TripsData>(() => loadStoredTripsData());
  const [receipts, setReceipts] = useState<PurchaseReceipt[]>(() => loadStoredReceipts());
  const receiptsRef = useRef<PurchaseReceipt[]>(receipts);
  receiptsRef.current = receipts;

  // Estado ligero de Cloud Sync (el controlador completo se carga en chunk diferido)
  const [cloudSyncEnabled, setCloudSyncEnabled] = useState<boolean>(() =>
    hasStoredCloudSyncEnabled()
  );
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>(() =>
    hasStoredCloudSyncEnabled()
      ? typeof navigator !== 'undefined' && !navigator.onLine
        ? 'offline'
        : 'idle'
      : 'disabled'
  );
  const [isCloudSyncOpen, setIsCloudSyncOpen] = useState(false);

  // Network Online Status
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Undo Stack
  const [undoStack, setUndoStack] = useState<UndoAction[]>([]);
  const undoStackRef = useRef<UndoAction[]>(undoStack);
  undoStackRef.current = undoStack;
  const [lastUndoAction, setLastUndoAction] = useState<UndoAction | null>(null);

  // Import Feedback & Coords Revision
  const [importFeedback, setImportFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);
  const [coordsRevision, setCoordsRevision] = useState(0);

  // Modals & Map Picker State
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isReceiptScannerOpen, setIsReceiptScannerOpen] = useState(false);
  const [isReplenishOpen, setIsReplenishOpen] = useState(false);
  const [priceHistoryItem, setPriceHistoryItem] = useState<ShoppingItem | null>(null);
  const [editStoreModalName, setEditStoreModalName] = useState<string | null>(null);
  const [pickerStore, setPickerStore] = useState<string | null>(null);

  const isFirstThemeSyncRef = useRef(true);
  const isFirstItemsSaveRef = useRef(true);
  const isFirstBudgetSaveRef = useRef(true);
  const isFirstLocationOrderSaveRef = useRef(true);
  const isFirstCollapsedSaveRef = useRef(true);
  const isFirstReceiptsSaveRef = useRef(true);

  // Sync theme with document element and meta theme-color
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', theme === 'dark' ? '#070b14' : '#f4f6fb');
    }
    if (isFirstThemeSyncRef.current) {
      isFirstThemeSyncRef.current = false;
      return;
    }
    saveStoredTheme(theme);
  }, [theme]);

  // Sync online/offline listener
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Sync store coordinate changes emitted from ManageView or other views
  useEffect(() => {
    const handleStoreCoordsChanged = () => {
      setCoordsRevision((c) => c + 1);
    };
    window.addEventListener('store-coords-changed', handleStoreCoordsChanged);
    return () => {
      window.removeEventListener('store-coords-changed', handleStoreCoordsChanged);
    };
  }, []);

  // Save items when changed
  useEffect(() => {
    if (isFirstItemsSaveRef.current) {
      isFirstItemsSaveRef.current = false;
      return;
    }
    saveStoredItems(items);
  }, [items]);

  // Save budget when changed
  useEffect(() => {
    if (isFirstBudgetSaveRef.current) {
      isFirstBudgetSaveRef.current = false;
      return;
    }
    saveStoredBudget(budget);
  }, [budget]);

  // Save location order
  useEffect(() => {
    if (isFirstLocationOrderSaveRef.current) {
      isFirstLocationOrderSaveRef.current = false;
      return;
    }
    saveStoredLocationOrder(locationOrder);
  }, [locationOrder]);

  // Save collapsed groups
  useEffect(() => {
    if (isFirstCollapsedSaveRef.current) {
      isFirstCollapsedSaveRef.current = false;
      return;
    }
    saveStoredCollapsedGroups(collapsedGroups);
  }, [collapsedGroups]);

  // Save receipts when changed
  useEffect(() => {
    if (isFirstReceiptsSaveRef.current) {
      isFirstReceiptsSaveRef.current = false;
      return;
    }
    saveStoredReceipts(receipts);
  }, [receipts]);

  useEffect(() => {
    if (!importFeedback) return;
    const timer = setTimeout(() => setImportFeedback(null), 5000);
    return () => clearTimeout(timer);
  }, [importFeedback]);

  const handleSyncMetaChange = useCallback((nextStatus: CloudSyncStatus, nextEnabled: boolean) => {
    setCloudSyncStatus(nextStatus);
    setCloudSyncEnabled(nextEnabled);
  }, []);

  const applyCloudSnapshotLocally = useCallback((snapshot: CloudSyncSnapshot) => {
    isApplyingRemoteRef.current = true;
    try {
      const cleanItems = ensureSequentialSkus(snapshot.items || []);
      itemsRef.current = cleanItems;
      setItems(cleanItems);
      saveStoredItems(cleanItems);

      budgetRef.current = snapshot.budget;
      setBudget(snapshot.budget);
      saveStoredBudget(snapshot.budget);

      receiptsRef.current = snapshot.receipts;
      setReceipts(snapshot.receipts);
      saveStoredReceipts(snapshot.receipts);

      locationOrderRef.current = snapshot.locationOrder;
      setLocationOrder(snapshot.locationOrder);
      saveStoredLocationOrder(snapshot.locationOrder);

      replaceStoredCoordinates(snapshot.storeCoordinates || {});
      setCoordsRevision((c) => c + 1);

      if (snapshot.tripsData) {
        setTripsData(snapshot.tripsData);
        saveStoredTripsData(snapshot.tripsData);
      }
      if (snapshot.origin) {
        setOrigin(snapshot.origin);
        saveStoredOrigin(snapshot.origin);
      }
    } finally {
      window.setTimeout(() => {
        isApplyingRemoteRef.current = false;
      }, 60);
    }
  }, []);

  // Financial Metrics & Pending Count
  const metrics = useMemo(() => calculateMetrics(items, budget), [items, budget]);
  const pendingCount = useMemo(
    () => items.reduce((acc, i) => (i.completed ? acc : acc + 1), 0),
    [items]
  );

  // Distinct locations and categories for autocomplete in ReceiptScannerModal
  const distinctLocations = useMemo(() => {
    const set = new Set<string>();
    items.forEach((i) => {
      if (i.location && i.location.trim() && !isPendingLocationName(i.location)) {
        set.add(i.location.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [items]);

  const distinctCategories = useMemo(() => {
    const set = new Set<string>();
    items.forEach((i) => {
      if (i.category && i.category.trim()) set.add(i.category.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [items]);

  // Push Undo Helper
  const pushUndo = useCallback((action: UndoAction) => {
    setUndoStack((prev) => [...prev.slice(-29), action]);
    setLastUndoAction(action);
  }, []);

  // Item Actions
  const handleAddItem = useCallback(
    (itemData: Omit<ShoppingItem, 'id' | 'timestamp' | 'updatedAt'>) => {
      const { next } = applyItemsUpdate((prev) => {
        const { seqNumber, skuCode } = getNextSequentialSku(prev);
        const now = Date.now();
        const newItem: ShoppingItem = {
          id:
            typeof crypto !== 'undefined' && crypto.randomUUID
              ? crypto.randomUUID()
              : `item_${now}_${Math.random().toString(36).substring(2, 7)}`,
          seqNumber,
          skuCode,
          ...itemData,
          timestamp: now,
          updatedAt: now,
        };
        return [newItem, ...prev];
      });

      const createdItem = next[0];
      if (createdItem) {
        pushUndo({
          type: 'ADD_ITEM',
          timestamp: Date.now(),
          payload: { id: createdItem.id },
          description: `Se añadió ${createdItem.skuCode} "${createdItem.name}"`,
        });
      }
    },
    [applyItemsUpdate, pushUndo]
  );

  const handleUpdateItem = useCallback(
    (id: string, updates: Partial<ShoppingItem>) => {
      const { prev, next } = applyItemsUpdate((current) => {
        if (!current.some((i) => i.id === id)) return current;
        return current.map((i) => (i.id === id ? { ...i, ...updates, updatedAt: Date.now() } : i));
      });

      if (next !== prev) {
        const snap = prev.find((i) => i.id === id);
        if (snap) {
          const updatedName = updates.name || snap.name;
          pushUndo({
            type: 'UPDATE_ITEM',
            timestamp: Date.now(),
            payload: { previousItem: { ...snap } },
            description: `Se actualizó ${snap.skuCode || ''} "${updatedName}"`,
          });
        }
      }
    },
    [applyItemsUpdate, pushUndo]
  );

  const handleDeleteItem = useCallback(
    (id: string) => {
      const { prev, next } = applyItemsUpdate((current) => {
        if (!current.some((i) => i.id === id)) return current;
        const remaining = current.filter((i) => i.id !== id);
        return recompactSequentialSkus(remaining);
      });

      if (next !== prev) {
        const index = prev.findIndex((i) => i.id === id);
        if (index !== -1) {
          const itemToDelete = { ...prev[index] };
          pushUndo({
            type: 'DELETE_ITEM',
            timestamp: Date.now(),
            payload: {
              item: itemToDelete,
              index,
              previousItems: prev.map((i) => ({ ...i })),
            },
            description: `Se eliminó ${itemToDelete.skuCode || ''} "${itemToDelete.name}"`,
          });
        }
      }
    },
    [applyItemsUpdate, pushUndo]
  );

  const handleToggleCompleted = useCallback(
    (id: string) => {
      const todayStr = new Date().toLocaleDateString('es-AR');
      const { prev, next } = applyItemsUpdate((current) => {
        const item = current.find((i) => i.id === id);
        if (!item) return current;
        const nextCompleted = !item.completed;

        return current.map((i) => {
          if (i.id !== id) return i;
          if (nextCompleted) {
            const entry: PurchaseHistoryEntry = {
              date: todayStr,
              storeName: i.location || 'General',
              unitPrice: i.unitPrice || 0,
              quantity: i.quantity || 1,
            };
            const prevHist = Array.isArray(i.purchaseHistory) ? i.purchaseHistory : [];
            return {
              ...i,
              completed: true,
              lastPurchasedDate: todayStr,
              purchaseHistory: [entry, ...prevHist.slice(0, 19)],
              updatedAt: Date.now(),
            };
          } else {
            return {
              ...i,
              completed: false,
              lastPurchasedDate: undefined,
              receiptId: undefined,
              updatedAt: Date.now(),
            };
          }
        });
      });

      if (next !== prev) {
        const item = prev.find((i) => i.id === id);
        if (item) {
          const previousCompleted = item.completed;
          const nextCompleted = !previousCompleted;
          const pendingRemaining = next.filter((i) => !i.completed).length;

          if (nextCompleted && pendingRemaining === 0 && next.length > 0) {
            triggerConfetti({
              particleCount: 100,
              spread: 70,
              origin: { y: 0.6 },
            });
          }

          const previousItemSnapshot: ShoppingItem = {
            ...item,
            ...(Array.isArray(item.purchaseHistory)
              ? { purchaseHistory: item.purchaseHistory.map((h) => ({ ...h })) }
              : {}),
          };

          pushUndo({
            type: 'UPDATE_ITEM',
            timestamp: Date.now(),
            payload: { previousItem: previousItemSnapshot },
            description: previousCompleted
              ? `Pendiente nuevamente: ${item.skuCode || ''} "${item.name}"`
              : `Comprado (${todayStr}): ${item.skuCode || ''} "${item.name}"`,
          });
        }
      }
    },
    [applyItemsUpdate, pushUndo]
  );

  // Reset a single product to pending (keeping the product, its #ID, name, store, and reference price)
  const handleResetProduct = useCallback(
    (id: string) => {
      const { prev, next } = applyItemsUpdate((current) => {
        if (!current.some((i) => i.id === id)) return current;
        return current.map((i) =>
          i.id === id
            ? {
                ...i,
                completed: false,
                plannedDate: undefined,
                lastPurchasedDate: undefined,
                receiptId: undefined,
                updatedAt: Date.now(),
              }
            : i
        );
      });

      if (next !== prev) {
        const s = prev.find((i) => i.id === id);
        if (s) {
          pushUndo({
            type: 'RESET_ITEMS',
            timestamp: Date.now(),
            payload: { previousItems: [{ ...s }] },
            description: `Producto reseteado a pendiente: ${s.skuCode || ''} "${s.name}"`,
          });
        }
      }
    },
    [applyItemsUpdate, pushUndo]
  );

  // Reset all completed products of a specific store (keeping all products intact)
  const handleResetStoreCompleted = useCallback(
    (location: string) => {
      const targetNorm = normalizeLocKey(location);
      const { prev, next } = applyItemsUpdate((current) => {
        const hasAffected = current.some(
          (i) => i.completed && normalizeLocKey(i.location) === targetNorm
        );
        if (!hasAffected) return current;

        return current.map((i) =>
          i.completed && normalizeLocKey(i.location) === targetNorm
            ? {
                ...i,
                completed: false,
                lastPurchasedDate: undefined,
                receiptId: undefined,
                updatedAt: Date.now(),
              }
            : i
        );
      });

      if (next !== prev) {
        const snaps = prev
          .filter((i) => i.completed && normalizeLocKey(i.location) === targetNorm)
          .map((i) => ({ ...i }));
        if (snaps.length > 0) {
          pushUndo({
            type: 'RESET_ITEMS',
            timestamp: Date.now(),
            payload: { previousItems: snaps },
            description: `Se resetearon ${snaps.length} productos en "${location}" (conservados en tu lista)`,
          });
        }
      }
    },
    [applyItemsUpdate, pushUndo]
  );

  // Reset all completed products across the list (keeping 100% of products intact to start tracking with dates)
  const handleResetAllCompleted = useCallback(() => {
    const { prev, next } = applyItemsUpdate((current) => {
      const hasCompleted = current.some((i) => i.completed);
      if (!hasCompleted) return current;

      return current.map((i) =>
        i.completed
          ? {
              ...i,
              completed: false,
              lastPurchasedDate: undefined,
              receiptId: undefined,
              updatedAt: Date.now(),
            }
          : i
      );
    });

    if (next !== prev) {
      const snaps = prev.filter((i) => i.completed).map((i) => ({ ...i }));
      if (snaps.length > 0) {
        pushUndo({
          type: 'RESET_ITEMS',
          timestamp: Date.now(),
          payload: { previousItems: snaps },
          description: `Se resetearon ${snaps.length} productos a pendientes (sin borrar ninguno)`,
        });
      }
    }
  }, [applyItemsUpdate, pushUndo]);

  const handleReplenishItems = useCallback(
    (ids: string[]) => {
      if (!Array.isArray(ids) || ids.length === 0) return;
      const idSet = new Set(ids);
      const { prev, next } = applyItemsUpdate((current) => {
        const hasMatchingCompleted = current.some(
          (i) => i.completed && idSet.has(i.id)
        );
        if (!hasMatchingCompleted) return current;

        return current.map((i) =>
          i.completed && idSet.has(i.id)
            ? {
                ...i,
                completed: false,
                lastPurchasedDate: undefined,
                receiptId: undefined,
                updatedAt: Date.now(),
              }
            : i
        );
      });

      if (next !== prev) {
        const snaps = prev
          .filter((i) => i.completed && idSet.has(i.id))
          .map((i) => ({ ...i }));
        if (snaps.length > 0) {
          pushUndo({
            type: 'RESET_ITEMS',
            timestamp: Date.now(),
            payload: { previousItems: snaps },
            description: `${snaps.length} ${snaps.length === 1 ? 'producto devuelto' : 'productos devueltos'} a pendientes`,
          });
        }
      }
    },
    [applyItemsUpdate, pushUndo]
  );

  // Process & Confirm Uploaded Receipt
  const handleConfirmReceipt = useCallback(
    (payload: {
      storeName: string;
      storeAddress: string;
      date: string;
      receiptNumber: string;
      items: ReceiptLineItem[];
      total: number;
      thumbnailDataUrl?: string;
      syncEditedNamesToList: boolean;
    }) => {
      const receiptId = `rcpt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const cleanStoreName = payload.storeName.trim() || 'General';
      const purchaseDate = payload.date.trim() || new Date().toLocaleDateString('es-AR');

      let workingItems = [...itemsRef.current];
      const receiptSavedItems: PurchaseReceipt['items'] = [];

      payload.items.forEach((lineItem, idx) => {
        const qty = Math.max(0.01, Number(lineItem.quantity) || 1);
        const price = Math.max(0, Number(lineItem.unitPrice) || 0);
        const lineTotal = Math.round(qty * price * 100) / 100;
        const cleanEditedName = lineItem.name.trim();

        // Check if linked to an existing item in the list
        const existingIndex = lineItem.matchedItemId
          ? workingItems.findIndex((w) => w.id === lineItem.matchedItemId)
          : -1;

        const historyEntry: PurchaseHistoryEntry = {
          date: purchaseDate,
          storeName: cleanStoreName,
          unitPrice: price,
          quantity: qty,
          receiptId,
          rawTicketName: lineItem.rawTicketName,
        };

        if (existingIndex !== -1) {
          const existing = workingItems[existingIndex];
          const sku = existing.skuCode || formatSkuCode(existing.seqNumber || existingIndex + 1);
          const finalProductName =
            payload.syncEditedNamesToList && cleanEditedName ? cleanEditedName : existing.name;
          const prevHist = Array.isArray(existing.purchaseHistory) ? existing.purchaseHistory : [];

          workingItems[existingIndex] = {
            ...existing,
            name: finalProductName,
            quantity: qty,
            unitPrice: price,
            location: cleanStoreName,
            category: lineItem.category || existing.category || 'General',
            completed: true,
            lastPurchasedDate: purchaseDate,
            receiptId,
            purchaseHistory: [historyEntry, ...prevHist.slice(0, 19)],
            updatedAt: Date.now(),
          };
          receiptSavedItems.push({
            name: cleanEditedName || existing.name,
            rawTicketName: lineItem.rawTicketName,
            quantity: qty,
            unitPrice: price,
            lineTotal,
            category: lineItem.category || existing.category || 'General',
            skuCode: sku,
            matchedItemId: existing.id,
          });
        } else {
          // Add as a new purchased item with next sequential #ID
          const { seqNumber, skuCode } = getNextSequentialSku(workingItems);
          const newItemId = `item_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
          const newItem: ShoppingItem = {
            id: newItemId,
            seqNumber,
            skuCode,
            name: cleanEditedName,
            quantity: qty,
            unitPrice: price,
            location: cleanStoreName,
            category: lineItem.category.trim() || 'General',
            completed: true,
            lastPurchasedDate: purchaseDate,
            receiptId,
            purchaseHistory: [historyEntry],
            timestamp: Date.now(),
            updatedAt: Date.now(),
          };
          workingItems = [newItem, ...workingItems];
          receiptSavedItems.push({
            name: newItem.name,
            rawTicketName: lineItem.rawTicketName,
            quantity: qty,
            unitPrice: price,
            lineTotal,
            category: newItem.category,
            skuCode,
            matchedItemId: newItemId,
          });
        }
      });

      const newReceipt: PurchaseReceipt = {
        id: receiptId,
        storeName: cleanStoreName,
        storeAddress: payload.storeAddress || undefined,
        date: purchaseDate,
        receiptNumber: payload.receiptNumber || undefined,
        items: receiptSavedItems,
        total: payload.total,
        imagePreview: payload.thumbnailDataUrl,
        createdAt: Date.now(),
      };

      const previousItems = itemsRef.current.map((i) => ({ ...i }));
      const previousReceipts = receiptsRef.current.map((r) => ({ ...r }));

      applyItemsUpdate(() => ensureSequentialSkus(workingItems));
      setReceipts((prev) => [newReceipt, ...prev]);

      triggerConfetti({
        particleCount: 70,
        spread: 60,
        origin: { y: 0.65 },
      });

      pushUndo({
        type: 'RESTORE_SNAPSHOT',
        timestamp: Date.now(),
        payload: {
          previousItems,
          previousReceipts,
        },
        description: `Ticket de "${cleanStoreName}" (${purchaseDate}) registrado por ${formatMoney(payload.total)}`,
      });
    },
    [applyItemsUpdate, pushUndo]
  );

  // Update a saved receipt in History (and sync corrected names/prices to linked items in the main list)
  const handleUpdateReceipt = useCallback(
    (updatedReceipt: PurchaseReceipt) => {
      setReceipts((prev) =>
        prev.map((r) => (r.id === updatedReceipt.id ? updatedReceipt : r))
      );

      applyItemsUpdate((prevItems) =>
        prevItems.map((item) => {
          // Match by matchedItemId or skuCode from the edited receipt
          const editedLine = updatedReceipt.items.find(
            (ri) =>
              (ri.matchedItemId && ri.matchedItemId === item.id) ||
              (ri.skuCode && ri.skuCode === item.skuCode && item.receiptId === updatedReceipt.id)
          );
          if (!editedLine) return item;

          return {
            ...item,
            name: editedLine.name.trim() || item.name,
            category: editedLine.category.trim() || item.category,
            quantity: editedLine.quantity > 0 ? editedLine.quantity : item.quantity,
            unitPrice: editedLine.unitPrice >= 0 ? editedLine.unitPrice : item.unitPrice,
            location: updatedReceipt.storeName.trim() || item.location,
            lastPurchasedDate: updatedReceipt.date.trim() || item.lastPurchasedDate,
            updatedAt: Date.now(),
          };
        })
      );
    },
    [applyItemsUpdate]
  );

  const handleDeleteReceipt = useCallback(
    (receiptId: string) => {
      const prevReceipts = receiptsRef.current;
      const target = prevReceipts.find((r) => r.id === receiptId);
      if (!target) return;

      const snapshotReceipts = prevReceipts.map((r) => ({ ...r }));
      const snapshotItems = itemsRef.current.map((i) => ({ ...i }));

      setReceipts((prev) => prev.filter((r) => r.id !== receiptId));
      pushUndo({
        type: 'RESTORE_SNAPSHOT',
        timestamp: Date.now(),
        payload: {
          previousItems: snapshotItems,
          previousReceipts: snapshotReceipts,
        },
        description: `Ticket de "${target.storeName}" eliminado`,
      });
    },
    [pushUndo]
  );

  const handleDismissUndo = useCallback(() => {
    setLastUndoAction(null);
  }, []);

  // Undo execution
  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const action = stack[stack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setLastUndoAction(null);

    switch (action.type) {
      case 'ADD_ITEM':
        if (action.payload.id) {
          applyItemsUpdate((prev) => prev.filter((i) => i.id !== action.payload.id));
        }
        break;
      case 'DELETE_ITEM': {
        if (action.payload.previousItems) {
          const snapshot = action.payload.previousItems.map((i) => ({ ...i }));
          applyItemsUpdate(() => snapshot);
        } else {
          const restored = { ...action.payload.item };
          const idx = action.payload.index;
          applyItemsUpdate((prev) => {
            const next = [...prev];
            next.splice(idx, 0, restored);
            return ensureSequentialSkus(next);
          });
        }
        break;
      }
      case 'UPDATE_ITEM':
        applyItemsUpdate((prev) =>
          prev.map((i) =>
            i.id === action.payload.previousItem.id
              ? {
                  ...action.payload.previousItem,
                  ...(Array.isArray(action.payload.previousItem.purchaseHistory)
                    ? {
                        purchaseHistory: action.payload.previousItem.purchaseHistory.map((h) => ({
                          ...h,
                        })),
                      }
                    : {}),
                }
              : i
          )
        );
        break;
      case 'TOGGLE_COMPLETED':
        applyItemsUpdate((prev) =>
          prev.map((i) =>
            i.id === action.payload.id
              ? {
                  ...i,
                  completed: action.payload.previousCompleted,
                  lastPurchasedDate: action.payload.previousDate,
                }
              : i
          )
        );
        break;
      case 'RESET_ITEMS': {
        const mapById = new Map(action.payload.previousItems.map((p) => [p.id, p]));
        applyItemsUpdate((prev) =>
          prev.map((i) => (mapById.has(i.id) ? { ...mapById.get(i.id)! } : i))
        );
        break;
      }
      case 'CLEAR_COMPLETED':
        applyItemsUpdate((prev) => ensureSequentialSkus([...prev, ...action.payload.items]));
        break;
      case 'RESTORE_SNAPSHOT': {
        const snapshot = action.payload.previousItems.map((i) => ({ ...i }));
        applyItemsUpdate(() => snapshot);
        if (action.payload.previousBudget !== undefined) {
          setBudget(action.payload.previousBudget);
        }
        if (action.payload.previousReceipts !== undefined) {
          setReceipts(action.payload.previousReceipts.map((r) => ({ ...r })));
        }
        if (action.payload.previousLocationOrder !== undefined) {
          setLocationOrder([...action.payload.previousLocationOrder]);
        }
        if (action.payload.previousCollapsedGroups !== undefined) {
          setCollapsedGroups([...action.payload.previousCollapsedGroups]);
        }
        if (action.payload.previousStoreCoordinates !== undefined) {
          replaceStoredCoordinates(action.payload.previousStoreCoordinates);
          setCoordsRevision((c) => c + 1);
        }
        if (action.payload.storeCoordsRollback) {
          const { remove, restore } = action.payload.storeCoordsRollback;
          if (remove) {
            remove.forEach((storeName) => removeStoreCoordinate(storeName));
          }
          if (restore) {
            restore.forEach(({ storeName, coord }) => saveStoreCoordinate(storeName, coord));
          }
          setCoordsRevision((c) => c + 1);
        }
        break;
      }
    }
  }, [applyItemsUpdate]);

  // Layout mode
  const handleToggleLayout = useCallback((mode: 'list' | 'grid') => {
    setLayoutMode(mode);
    saveStoredLayout(mode);
  }, []);

  // Group Collapse (normalized so 100% of groups and sections can be collapsed/expanded cleanly)
  const handleToggleGroupCollapse = useCallback((loc: string) => {
    const targetNorm = normalizeLocKey(loc);
    setCollapsedGroups((prev) => {
      const exists = prev.some((l) => normalizeLocKey(l) === targetNorm);
      if (exists) {
        return prev.filter((l) => normalizeLocKey(l) !== targetNorm);
      }
      return [...prev, loc.trim()];
    });
  }, []);

  // Reorder Locations
  const handleReorderLocation = useCallback((direction: 'up' | 'down', targetLoc: string) => {
    const distinctLocs = Array.from(
      new Set(itemsRef.current.map((i) => (i.location && i.location.trim()) || 'General'))
    );
    setLocationOrder((prevOrder) => {
      const fullOrder = [...prevOrder];
      distinctLocs.forEach((l) => {
        if (!fullOrder.some((existing) => normalizeLocKey(existing) === normalizeLocKey(l))) {
          fullOrder.push(l);
        }
      });

      const index = fullOrder.findIndex((l) => normalizeLocKey(l) === normalizeLocKey(targetLoc));
      if (index === -1) return prevOrder;
      const targetIdx = direction === 'up' ? index - 1 : index + 1;
      if (targetIdx < 0 || targetIdx >= fullOrder.length) return prevOrder;

      const temp = fullOrder[index];
      fullOrder[index] = fullOrder[targetIdx];
      fullOrder[targetIdx] = temp;

      return fullOrder;
    });
  }, []);

  // Theme Toggle
  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  // Print
  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  // File Import (.json, .csv) with dynamic loading
  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = async (event) => {
        const content = event.target?.result as string;
        if (!content) {
          setImportFeedback({
            type: 'error',
            message: 'El archivo seleccionado está vacío o no se pudo leer.',
          });
          return;
        }

        try {
          const { importCSV, importJSON } = await import('./utils/exportImport');

          if (file.name.toLowerCase().endsWith('.csv')) {
            const res = importCSV(content);
            if (res.success && res.items.length > 0) {
              const previousItems = itemsRef.current.map((i) => ({ ...i }));
              applyItemsUpdate(() => ensureSequentialSkus(res.items));
              setImportFeedback({
                type: 'success',
                message: `¡${res.items.length} productos importados desde CSV!`,
              });
              pushUndo({
                type: 'RESTORE_SNAPSHOT',
                timestamp: Date.now(),
                payload: { previousItems },
                description: `¡${res.items.length} productos importados desde CSV!`,
              });
            } else {
              setImportFeedback({
                type: 'error',
                message:
                  res.error ||
                  'No se encontraron productos válidos en el archivo CSV.',
              });
            }
          } else {
            const res = importJSON(content);
            if (res.success) {
              const previousItems = itemsRef.current.map((i) => ({ ...i }));
              const previousBudget = res.budget > 0 ? budgetRef.current : undefined;
              const previousReceipts =
                res.receipts !== undefined
                  ? receiptsRef.current.map((r) => ({ ...r }))
                  : undefined;
              const previousLocationOrder =
                res.locationOrder !== undefined
                  ? [...locationOrderRef.current]
                  : undefined;
              const previousStoreCoordinates =
                res.storeCoordinates !== undefined
                  ? loadStoredCoordinates()
                  : undefined;

              applyItemsUpdate(() => ensureSequentialSkus(res.items));
              if (res.budget > 0) setBudget(res.budget);
              if (res.receipts !== undefined) {
                setReceipts(res.receipts);
              }
              if (res.locationOrder !== undefined) {
                setLocationOrder(res.locationOrder);
              }
              if (res.storeCoordinates !== undefined) {
                replaceStoredCoordinates(res.storeCoordinates);
                setCoordsRevision((c) => c + 1);
              }
              if (res.tripsData !== undefined) {
                setTripsData(res.tripsData);
                saveStoredTripsData(res.tripsData);
              }
              if (res.origin !== undefined) {
                setOrigin(res.origin);
                saveStoredOrigin(res.origin);
              }

              setImportFeedback({
                type: 'success',
                message: `¡${res.items.length} productos importados desde JSON!`,
              });
              pushUndo({
                type: 'RESTORE_SNAPSHOT',
                timestamp: Date.now(),
                payload: {
                  previousItems,
                  ...(previousBudget !== undefined ? { previousBudget } : {}),
                  ...(previousReceipts !== undefined ? { previousReceipts } : {}),
                  ...(previousLocationOrder !== undefined ? { previousLocationOrder } : {}),
                  ...(previousStoreCoordinates !== undefined
                    ? { previousStoreCoordinates }
                    : {}),
                },
                description: `¡${res.items.length} productos importados desde JSON!`,
              });
            } else {
              setImportFeedback({
                type: 'error',
                message:
                  res.error || 'No se pudo importar el archivo JSON: formato inválido.',
              });
            }
          }
        } catch {
          setImportFeedback({
            type: 'error',
            message: 'Ocurrió un error inesperado al procesar el archivo importado.',
          });
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    },
    [applyItemsUpdate, pushUndo]
  );

  const handleImportClick = useCallback(() => {
    const input = document.getElementById('importFileInput') as HTMLInputElement;
    input?.click();
  }, []);

  const handleOpenReceiptScanner = useCallback(() => {
    setIsReceiptScannerOpen(true);
  }, []);

  const handleCloseReceiptScanner = useCallback(() => {
    setIsReceiptScannerOpen(false);
  }, []);

  const handleOpenCloudSync = useCallback(() => {
    setIsCloudSyncOpen(true);
  }, []);

  const handleCloseCloudSync = useCallback(() => {
    setIsCloudSyncOpen(false);
  }, []);

  const handleOpenShare = useCallback(() => {
    setIsShareOpen(true);
  }, []);

  const handleCloseShare = useCallback(() => {
    setIsShareOpen(false);
  }, []);

  const handleOpenExport = useCallback(() => {
    setIsExportOpen(true);
  }, []);

  const handleCloseExport = useCallback(() => {
    setIsExportOpen(false);
  }, []);

  const handleOpenReplenish = useCallback(() => {
    setIsReplenishOpen(true);
  }, []);

  const handleCloseReplenish = useCallback(() => {
    setIsReplenishOpen(false);
  }, []);

  const handleOpenPriceHistory = useCallback((item: ShoppingItem) => {
    setPriceHistoryItem(item);
  }, []);

  const handleClosePriceHistory = useCallback(() => {
    setPriceHistoryItem(null);
  }, []);

  const handleOpenEditStore = useCallback((store: string) => {
    setEditStoreModalName(store);
  }, []);

  const handleCloseEditStore = useCallback(() => {
    setEditStoreModalName(null);
  }, []);

  const handleStartMapPicker = useCallback((store: string) => {
    if (currentViewRef.current !== 'map') {
      pickerReturnViewRef.current = currentViewRef.current;
    }
    setPickerStore(store);
    setCurrentView('map');
  }, []);

  const handleCancelPicker = useCallback(() => {
    setPickerStore(null);
    const returnView = pickerReturnViewRef.current;
    pickerReturnViewRef.current = null;
    if (returnView && returnView !== 'map') {
      setCurrentView(returnView);
    }
  }, []);

  const handleLocationSaved = useCallback(() => {
    setCoordsRevision((c) => c + 1);
  }, []);

  // Map Picker coordinates picked callback
  const handleCoordPicked = useCallback((storeName: string, lat: number, lng: number) => {
    const roundedLat = Math.round(lat * 1e6) / 1e6;
    const roundedLng = Math.round(lng * 1e6) / 1e6;
    const existingCoord = loadStoredCoordinates()[normalizeStoreKey(storeName)];
    const preservedAddress =
      existingCoord?.address && !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(existingCoord.address.trim())
        ? existingCoord.address
        : `${roundedLat.toFixed(5)}, ${roundedLng.toFixed(5)}`;

    saveStoreCoordinate(storeName, {
      lat: roundedLat,
      lng: roundedLng,
      displayName: storeName,
      address: preservedAddress,
      source: 'picker',
    });
    setPickerStore(null);
    setOrigin(refreshOrigin());
    setCoordsRevision((c) => c + 1);

    const returnView = pickerReturnViewRef.current;
    pickerReturnViewRef.current = null;
    if (returnView && returnView !== 'map') {
      setCurrentView(returnView);
    }

    setImportFeedback({
      type: 'success',
      message: `Ubicación de "${storeName}" fijada en el mapa (${roundedLat.toFixed(5)}, ${roundedLng.toFixed(5)}).`,
    });
  }, []);

  // Detección compartida de grupos de duplicados para NavigationTabs y ManageView
  const duplicateGroups = useMemo(() => detectDuplicateGroups(items), [items]);
  const duplicateCount = duplicateGroups.length;

  const activePriceHistoryItem = useMemo(() => {
    if (!priceHistoryItem) return null;
    return items.find((i) => i.id === priceHistoryItem.id) ?? priceHistoryItem;
  }, [items, priceHistoryItem]);

  const exportStoreCoordinates = useMemo(
    () => (isExportOpen ? loadStoredCoordinates() : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isExportOpen, coordsRevision]
  );

  // Fusión de productos duplicados
  const handleMergeItems = useCallback(
    (primaryId: string, duplicateId: string) => {
      const { prev, next } = applyItemsUpdate((current) => {
        const prim = current.find((i) => i.id === primaryId);
        const sec = current.find((i) => i.id === duplicateId);
        if (!prim || !sec) return current;

        const merged = mergeTwoProducts(prim, sec);
        const remaining = current
          .filter((i) => i.id !== duplicateId)
          .map((i) => (i.id === primaryId ? merged : i));
        return recompactSequentialSkus(remaining);
      });

      if (next !== prev) {
        const merged = next.find((i) => i.id === primaryId);
        if (merged) {
          pushUndo({
            type: 'RESTORE_SNAPSHOT',
            timestamp: Date.now(),
            payload: { previousItems: prev.map((i) => ({ ...i })) },
            description: `Se fusionó duplicado en ${merged.skuCode || ''} "${merged.name}"`,
          });
        }
      }
    },
    [applyItemsUpdate, pushUndo]
  );

  // Renumerar y compactar todos los IDs consecutivamente (1 a N) sin huecos
  const handleRecompactSkus = useCallback(() => {
    const { prev, next } = applyItemsUpdate((current) => {
      if (current.length === 0) return current;
      const recompacted = recompactSequentialSkus(current);
      const changed =
        recompacted.length !== current.length ||
        recompacted.some((item, idx) => item !== current[idx]);
      return changed ? recompacted : current;
    });

    if (next !== prev) {
      pushUndo({
        type: 'RESTORE_SNAPSHOT',
        timestamp: Date.now(),
        payload: { previousItems: prev.map((i) => ({ ...i })) },
        description: `Se renumeraron los #IDs consecutivamente (1 a ${prev.length})`,
      });
    }
  }, [applyItemsUpdate, pushUndo]);

  // Renombrar comercio y propagar a todos sus productos y coordenadas
  const handleRenameStore = useCallback(
    (oldName: string, newName: string) => {
      const cleanOld = oldName.trim();
      const cleanNew = newName.trim();
      if (!cleanOld || !cleanNew || cleanOld.toLowerCase() === cleanNew.toLowerCase()) return;

      const prevLocationOrder = [...locationOrderRef.current];
      const prevCollapsedGroups = [...collapsedGroupsRef.current];
      const coords = loadStoredCoordinates();
      const oldKey = normalizeStoreKey(cleanOld);
      const newKey = normalizeStoreKey(cleanNew);
      const prevOldCoord = coords[oldKey];
      const prevNewCoord = coords[newKey];

      const { prev } = applyItemsUpdate((current) =>
        current.map((i) =>
          (i.location || '').trim().toLowerCase() === cleanOld.toLowerCase()
            ? { ...i, location: cleanNew, updatedAt: Date.now() }
            : i
        )
      );

      setLocationOrder((prevOrder) =>
        prevOrder.map((loc) =>
          loc.trim().toLowerCase() === cleanOld.toLowerCase() ? cleanNew : loc
        )
      );

      setCollapsedGroups((prevGroups) =>
        prevGroups.map((loc) =>
          loc.trim().toLowerCase() === cleanOld.toLowerCase() ? cleanNew : loc
        )
      );

      if (prevOldCoord) {
        saveStoreCoordinate(cleanNew, {
          ...prevOldCoord,
          displayName: cleanNew,
        });
        removeStoreCoordinate(cleanOld);
        setCoordsRevision((c) => c + 1);
      }

      const storeCoordsRollback = prevOldCoord
        ? {
            restore: [
              { storeName: cleanOld, coord: prevOldCoord },
              ...(prevNewCoord ? [{ storeName: cleanNew, coord: prevNewCoord }] : []),
            ],
            ...(prevNewCoord ? {} : { remove: [cleanNew] }),
          }
        : undefined;

      pushUndo({
        type: 'RESTORE_SNAPSHOT',
        timestamp: Date.now(),
        payload: {
          previousItems: prev.map((i) => ({ ...i })),
          previousLocationOrder: prevLocationOrder,
          previousCollapsedGroups: prevCollapsedGroups,
          ...(storeCoordsRollback ? { storeCoordsRollback } : {}),
        },
        description: `Se renombró comercio "${cleanOld}" a "${cleanNew}"`,
      });
    },
    [applyItemsUpdate, pushUndo]
  );

  // Fusionar comercio en otro existente
  const handleMergeStores = useCallback(
    (sourceStoreName: string, targetStoreName: string) => {
      const cleanSrc = sourceStoreName.trim();
      const cleanTgt = targetStoreName.trim();
      if (!cleanSrc || !cleanTgt || cleanSrc.toLowerCase() === cleanTgt.toLowerCase()) return;

      const prevLocationOrder = [...locationOrderRef.current];
      const prevCollapsedGroups = [...collapsedGroupsRef.current];
      const coords = loadStoredCoordinates();
      const srcKey = normalizeStoreKey(cleanSrc);
      const prevSrcCoord = coords[srcKey];

      const { prev } = applyItemsUpdate((current) =>
        current.map((i) =>
          (i.location || '').trim().toLowerCase() === cleanSrc.toLowerCase()
            ? { ...i, location: cleanTgt, updatedAt: Date.now() }
            : i
        )
      );

      setLocationOrder((prevOrder) =>
        prevOrder.filter((loc) => loc.trim().toLowerCase() !== cleanSrc.toLowerCase())
      );

      setCollapsedGroups((prevGroups) =>
        prevGroups.filter((loc) => loc.trim().toLowerCase() !== cleanSrc.toLowerCase())
      );

      removeStoreCoordinate(cleanSrc);
      if (prevSrcCoord) {
        setCoordsRevision((c) => c + 1);
      }

      pushUndo({
        type: 'RESTORE_SNAPSHOT',
        timestamp: Date.now(),
        payload: {
          previousItems: prev.map((i) => ({ ...i })),
          previousLocationOrder: prevLocationOrder,
          previousCollapsedGroups: prevCollapsedGroups,
          ...(prevSrcCoord
            ? { storeCoordsRollback: { restore: [{ storeName: cleanSrc, coord: prevSrcCoord }] } }
            : {}),
        },
        description: `Se unificó "${cleanSrc}" en "${cleanTgt}"`,
      });
    },
    [applyItemsUpdate, pushUndo]
  );

  return (
    <div className={`container ${currentView === 'map' ? 'map-panoramic-mode' : ''}`}>
      {/* Skip link for accessibility */}
      <a href="#main-content" className="skip-link sr-only focusable">
        Saltar al contenido principal
      </a>

      {/* Cabecera y Navegación Ejecutiva Unificada */}
      <div className="executive-topbar-shell">
        <Header
          isOnline={isOnline}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onOpenReceiptScanner={handleOpenReceiptScanner}
          receiptsCount={receipts.length}
          totalItemsCount={items.length}
          pendingCount={pendingCount}
          totalPendingAmount={metrics.totalPending}
          totalSpentAmount={metrics.totalSpent}
          onOpenShare={handleOpenShare}
          onPrint={handlePrint}
          onExport={handleOpenExport}
          onImportClick={handleImportClick}
          onFileChange={handleFileChange}
          cloudSyncStatus={cloudSyncStatus}
          cloudSyncEnabled={cloudSyncEnabled}
          onOpenCloudSync={handleOpenCloudSync}
        />

        {/* Main Tabs */}
        <NavigationTabs
          currentView={currentView}
          onSelectView={setCurrentView}
          totalItemsCount={items.length}
          storesCount={distinctLocations.length}
          receiptsCount={receipts.length}
          duplicateCount={duplicateCount}
        />
      </div>

      {/* Main Panels */}
      <main id="main-content" className="dashboard-grid" role="main">
        {currentView === 'list' && (
          <ListView
            items={items}
            layoutMode={layoutMode}
            onToggleLayout={handleToggleLayout}
            onAddItem={handleAddItem}
            onUpdateItem={handleUpdateItem}
            onDeleteItem={handleDeleteItem}
            onToggleCompleted={handleToggleCompleted}
            onResetItem={handleResetProduct}
            onResetStoreCompleted={handleResetStoreCompleted}
            onResetAllCompleted={handleResetAllCompleted}
            locationOrder={locationOrder}
            onSetLocationOrder={setLocationOrder}
            collapsedGroups={collapsedGroups}
            onToggleGroupCollapse={handleToggleGroupCollapse}
            onSetCollapsedGroups={setCollapsedGroups}
            onReorderLocation={handleReorderLocation}
            grandTotalPending={metrics.totalPending}
            onOpenReceiptScanner={handleOpenReceiptScanner}
            distinctLocations={distinctLocations}
            distinctCategories={distinctCategories}
            budget={budget}
            totalSpent={metrics.totalSpent}
            onOpenReplenish={handleOpenReplenish}
            onOpenPriceHistory={handleOpenPriceHistory}
            origin={origin}
            theme={theme}
            coordsVersion={coordsRevision}
            onCoordsUpdated={handleLocationSaved}
            onEditStoreLocation={handleOpenEditStore}
          />
        )}

        {currentView === 'stats' && (
          <ViewErrorBoundary
            sectionName="Estadísticas Financieras"
            onBackToList={() => setCurrentView('list')}
          >
            <Suspense fallback={<ViewFallback />}>
              <StatsView
                items={items}
                budget={budget}
                onBudgetChange={setBudget}
                metrics={metrics}
                onResetAllCompleted={handleResetAllCompleted}
                onResetItem={handleResetProduct}
                onToggleCompleted={handleToggleCompleted}
                receipts={receipts}
                onOpenReceiptScanner={handleOpenReceiptScanner}
                onDeleteReceipt={handleDeleteReceipt}
                onOpenPriceHistory={handleOpenPriceHistory}
                theme={theme}
              />
            </Suspense>
          </ViewErrorBoundary>
        )}

        {currentView === 'map' && (
          <ViewErrorBoundary
            sectionName="Ruta en Mapa"
            onBackToList={() => setCurrentView('list')}
          >
            <Suspense fallback={<ViewFallback />}>
              <MapView
                items={items}
                origin={origin}
                onOriginChange={setOrigin}
                tripsData={tripsData}
                onTripsDataChange={setTripsData}
                theme={theme}
                coordsRevision={coordsRevision}
                onEditStoreLocation={handleOpenEditStore}
                pickerStore={pickerStore}
                onCancelPicker={handleCancelPicker}
                onCoordPicked={handleCoordPicked}
                onToggleCompleted={handleToggleCompleted}
              />
            </Suspense>
          </ViewErrorBoundary>
        )}

        {currentView === 'manage' && (
          <ViewErrorBoundary
            sectionName="Catálogo y Locales"
            onBackToList={() => setCurrentView('list')}
          >
            <Suspense fallback={<ViewFallback />}>
              <ManageView
                items={items}
                duplicateGroups={duplicateGroups}
                coordsRevision={coordsRevision}
                onUpdateItem={handleUpdateItem}
                onDeleteItem={handleDeleteItem}
                onAddItem={handleAddItem}
                onMergeItems={handleMergeItems}
                onRecompactSkus={handleRecompactSkus}
                onRenameStore={handleRenameStore}
                onMergeStores={handleMergeStores}
                onEditStoreLocation={handleOpenEditStore}
                onOpenPriceHistory={handleOpenPriceHistory}
                theme={theme}
              />
            </Suspense>
          </ViewErrorBoundary>
        )}
      </main>

      {/* Modals & Popups */}
      {isReceiptScannerOpen && (
        <ViewErrorBoundary
          sectionName="Escáner de Tickets"
          onBackToList={() => {
            setIsReceiptScannerOpen(false);
            setCurrentView('list');
          }}
        >
          <Suspense fallback={null}>
            <ReceiptScannerModal
              isOpen={isReceiptScannerOpen}
              onClose={handleCloseReceiptScanner}
              items={items}
              receipts={receipts}
              distinctLocations={distinctLocations}
              distinctCategories={distinctCategories}
              onConfirmReceipt={handleConfirmReceipt}
              onUpdateReceipt={handleUpdateReceipt}
              onDeleteReceipt={handleDeleteReceipt}
            />
          </Suspense>
        </ViewErrorBoundary>
      )}

      {isShareOpen && (
        <ViewErrorBoundary
          sectionName="Compartir Lista"
          onBackToList={() => {
            setIsShareOpen(false);
            setCurrentView('list');
          }}
        >
          <Suspense fallback={null}>
            <ShareModal
              items={items}
              isOpen={isShareOpen}
              onClose={handleCloseShare}
              distinctLocations={distinctLocations}
            />
          </Suspense>
        </ViewErrorBoundary>
      )}

      {isExportOpen && (
        <ViewErrorBoundary
          sectionName="Exportar Respaldo"
          onBackToList={() => {
            setIsExportOpen(false);
            setCurrentView('list');
          }}
        >
          <Suspense fallback={null}>
            <ExportModal
              items={items}
              budget={budget}
              isOpen={isExportOpen}
              onClose={handleCloseExport}
              receipts={receipts}
              locationOrder={locationOrder}
              storeCoordinates={exportStoreCoordinates}
              tripsData={tripsData}
              origin={origin}
            />
          </Suspense>
        </ViewErrorBoundary>
      )}

      {(isCloudSyncOpen || cloudSyncEnabled) && (
        <ViewErrorBoundary
          sectionName="Sincronización en la Nube"
          onBackToList={() => {
            setIsCloudSyncOpen(false);
            setCurrentView('list');
          }}
        >
          <Suspense fallback={null}>
            <CloudSyncController
              isOpen={isCloudSyncOpen}
              onClose={handleCloseCloudSync}
              isOnline={isOnline}
              items={items}
              budget={budget}
              receipts={receipts}
              locationOrder={locationOrder}
              tripsData={tripsData}
              origin={origin}
              coordsRevision={coordsRevision}
              isApplyingRemoteRef={isApplyingRemoteRef}
              onApplySnapshot={applyCloudSnapshotLocally}
              onSyncMetaChange={handleSyncMetaChange}
            />
          </Suspense>
        </ViewErrorBoundary>
      )}

      {isReplenishOpen && (
        <ViewErrorBoundary
          sectionName="Reponer Habituales"
          onBackToList={() => {
            setIsReplenishOpen(false);
            setCurrentView('list');
          }}
        >
          <Suspense fallback={null}>
            <ReplenishModal
              items={items}
              isOpen={isReplenishOpen}
              onClose={handleCloseReplenish}
              onReplenishItems={handleReplenishItems}
            />
          </Suspense>
        </ViewErrorBoundary>
      )}

      {activePriceHistoryItem && (
        <ViewErrorBoundary
          sectionName="Historial de Precios"
          onBackToList={() => {
            setPriceHistoryItem(null);
            setCurrentView('list');
          }}
        >
          <Suspense fallback={null}>
            <PriceHistoryModal
              item={activePriceHistoryItem}
              isOpen={Boolean(activePriceHistoryItem)}
              onClose={handleClosePriceHistory}
            />
          </Suspense>
        </ViewErrorBoundary>
      )}

      {editStoreModalName && (
        <ViewErrorBoundary
          sectionName="Ubicación de Comercio"
          onBackToList={() => {
            setEditStoreModalName(null);
            setCurrentView('list');
          }}
        >
          <Suspense fallback={null}>
            <ModalEditStoreLocation
              storeName={editStoreModalName}
              origin={origin}
              theme={theme}
              onClose={handleCloseEditStore}
              onStartMapPicker={handleStartMapPicker}
              onLocationSaved={handleLocationSaved}
            />
          </Suspense>
        </ViewErrorBoundary>
      )}

      {/* Notificación de Importación */}
      {importFeedback && (
        <div
          className={`import-feedback-toast ${importFeedback.type === 'error' ? 'is-error' : 'is-success'}`}
          role={importFeedback.type === 'error' ? 'alert' : 'status'}
          aria-live="assertive"
        >
          <span>{importFeedback.message}</span>
          <button
            type="button"
            className="import-feedback-close"
            aria-label="Cerrar notificación de importación"
            onClick={() => setImportFeedback(null)}
          >
            ✕
          </button>
        </div>
      )}

      {/* Undo Toast */}
      <UndoToast
        lastAction={lastUndoAction}
        onUndo={handleUndo}
        onDismiss={handleDismissUndo}
      />

      {/* Live Region for Screen Readers */}
      <div
        id="ariaAnnouncer"
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      />
    </div>
  );
};
export default App;
