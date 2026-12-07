import React, { useState, useMemo, useDeferredValue, useCallback, useRef, useEffect } from 'react';
import {
  Package,
  Hash,
  DollarSign,
  MapPin,
  Tag,
  PlusCircle,
  Search,
  List,
  LayoutGrid,
  HelpCircle,
  Trash2,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Edit2,
  Check,
  X,
  ChevronUp,
  ChevronsUpDown,
  ChevronsDownUp,
  GripVertical,
  Plus,
  Minus,
  Receipt,
  RotateCcw,
  Calendar,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  TrendingDown,
  History,
  SlidersHorizontal,
} from 'lucide-react';
import { ShoppingItem } from '../types';
import { getCategoryIcon } from '../utils/categoryIcons';
import { isPendingLocationName, normalizeLocKey } from '../utils/locations';
import { computePriceTrend } from '../utils/priceInsights';
import {
  loadStoredHideEmptyStores,
  saveStoredHideEmptyStores,
  loadStoredSuperMode,
  saveStoredSuperMode,
  formatSkuCode,
  getNextSequentialSku,
} from '../utils/storage';
import { formatMoney, formatNumber, parseLocaleNumber } from '../utils/formatters';

export { isPendingLocationName };

interface ListViewProps {
  items: ShoppingItem[];
  layoutMode: 'list' | 'grid';
  onToggleLayout: (mode: 'list' | 'grid') => void;
  onAddItem: (item: Omit<ShoppingItem, 'id' | 'timestamp' | 'updatedAt'>) => void;
  onUpdateItem: (id: string, updates: Partial<ShoppingItem>) => void;
  onDeleteItem: (id: string) => void;
  onToggleCompleted: (id: string) => void;
  onResetItem: (id: string) => void;
  onResetStoreCompleted: (location: string) => void;
  onResetAllCompleted: () => void;
  locationOrder: string[];
  onSetLocationOrder: (newOrder: string[]) => void;
  collapsedGroups: string[];
  onToggleGroupCollapse: (location: string) => void;
  onSetCollapsedGroups: (groups: string[]) => void;
  onReorderLocation: (direction: 'up' | 'down', location: string) => void;
  grandTotalPending: number;
  onOpenReceiptScanner?: () => void;
  distinctLocations?: string[];
  distinctCategories?: string[];
  budget?: number;
  totalSpent?: number;
  onOpenReplenish?: () => void;
  onOpenPriceHistory?: (item: ShoppingItem) => void;
}

const PENDING_SECTION_COLLAPSE_KEY = '__pending_unassigned_section__';

export interface CatalogProductSuggestion {
  id: string;
  skuCode: string;
  seqNumber?: number;
  name: string;
  normName: string;
  category: string;
  location: string;
  unitPrice: number;
  completed: boolean;
  quantity?: number;
}

export interface ItemEditRowProps {
  item: ShoppingItem;
  onSave: (id: string, updates: Partial<ShoppingItem>) => void;
  onCancel: () => void;
}

export const ItemEditRow: React.FC<ItemEditRowProps> = ({ item, onSave, onCancel }) => {
  const [name, setName] = useState(item.name || '');
  const [qty, setQty] = useState(String(item.quantity || 1));
  const [price, setPrice] = useState(item.unitPrice > 0 ? String(item.unitPrice) : '');
  const [loc, setLoc] = useState(item.location || 'General');
  const [cat, setCat] = useState(item.category || 'General');
  const [date, setDate] = useState(item.lastPurchasedDate || '');

  const sku = item.skuCode || formatSkuCode(item.seqNumber || 1);

  const handleSave = () => {
    if (!name.trim()) return;
    const parsedQty = parseLocaleNumber(qty);
    const parsedPrice = parseLocaleNumber(price);

    onSave(item.id, {
      name: name.trim(),
      quantity: parsedQty > 0 ? Math.round(parsedQty * 1000) / 1000 : 1,
      unitPrice: parsedPrice >= 0 ? Math.round(parsedPrice * 100) / 100 : 0,
      location: loc.trim() || 'General',
      category: cat.trim() || 'General',
      ...(date.trim() ? { lastPurchasedDate: date.trim() } : { lastPurchasedDate: undefined }),
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSave();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <div key={item.id} className="item-row editing-row" onKeyDown={handleKeyDown}>
      <div className="edit-inputs-grid">
        <span className="item-sku-code tabular-nums">{sku}</span>
        <input
          type="text"
          className="edit-input-name"
          value={name}
          placeholder="Producto"
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
        <input
          type="text"
          inputMode="decimal"
          className="edit-input-qty"
          value={qty}
          placeholder="Cant."
          onChange={(e) => setQty(e.target.value)}
        />
        <input
          type="text"
          inputMode="decimal"
          className="edit-input-price"
          value={price}
          placeholder="Precio unit."
          onChange={(e) => setPrice(e.target.value)}
        />
        <input
          type="text"
          className="edit-input-loc"
          value={loc}
          placeholder="Lugar"
          list="location-suggestions"
          onChange={(e) => setLoc(e.target.value)}
        />
        <input
          type="text"
          className="edit-input-cat"
          value={cat}
          placeholder="Categoría"
          list="category-suggestions"
          onChange={(e) => setCat(e.target.value)}
        />
        <input
          type="text"
          className="edit-input-cat"
          value={date}
          placeholder="Fecha compra (DD/MM/AAAA)"
          title="Fecha de compra (opcional)"
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div className="edit-actions">
        <button
          type="button"
          className="btn-save-edit"
          title="Guardar cambios"
          aria-label="Guardar cambios"
          onClick={handleSave}
        >
          <Check size={16} />
        </button>
        <button
          type="button"
          className="btn-cancel-edit"
          title="Cancelar"
          aria-label="Cancelar edición"
          onClick={onCancel}
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
};
ItemEditRow.displayName = 'ItemEditRow';

export interface ItemRowProps {
  item: ShoppingItem;
  isEditing: boolean;
  onSaveEditing: (id: string, updates: Partial<ShoppingItem>) => void;
  onCancelEditing: () => void;
  onToggleCompleted: (id: string) => void;
  onStartEditing: (item: ShoppingItem) => void;
  onStepQuantity: (item: ShoppingItem, delta: number) => void;
  onResetItem: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onOpenPriceHistory?: (item: ShoppingItem) => void;
}

export const ItemRow = React.memo<ItemRowProps>(
  ({
    item,
    isEditing,
    onSaveEditing,
    onCancelEditing,
    onToggleCompleted,
    onStartEditing,
    onStepQuantity,
    onResetItem,
    onDeleteItem,
    onOpenPriceHistory,
  }) => {
    if (isEditing) {
      return (
        <ItemEditRow
          item={item}
          onSave={onSaveEditing}
          onCancel={onCancelEditing}
        />
      );
    }

    const CategoryIcon = getCategoryIcon(item.category);
    const itemTotal = (item.unitPrice || 0) * (item.quantity || 1);
    const sku = item.skuCode || formatSkuCode(item.seqNumber || 1);
    const lastHistoryEntry = item.purchaseHistory?.[0];
    const priceTrend = computePriceTrend(item);

    const trendClass =
      priceTrend.direction === 'up'
        ? 'price-trend-up'
        : priceTrend.direction === 'down'
        ? 'price-trend-down'
        : priceTrend.direction === 'same'
        ? 'price-trend-same'
        : '';

    const trendText =
      priceTrend.direction === 'up'
        ? priceTrend.deltaPercent !== null
          ? `▲ +${formatNumber(priceTrend.deltaPercent, 1)}%`
          : `▲ +${formatMoney(Math.abs(priceTrend.deltaAmount))}`
        : priceTrend.direction === 'down'
        ? priceTrend.deltaPercent !== null
          ? `▼ -${formatNumber(Math.abs(priceTrend.deltaPercent), 1)}%`
          : `▼ -${formatMoney(Math.abs(priceTrend.deltaAmount))}`
        : priceTrend.direction === 'same'
        ? '= Igual'
        : `Hist. (${priceTrend.entriesCount})`;

    const trendTooltip =
      priceTrend.bestStore && priceTrend.lowestPrice !== null
        ? `Historial de precios (${priceTrend.entriesCount} reg.). Mínimo: ${formatMoney(priceTrend.lowestPrice)} en ${priceTrend.bestStore}.${onOpenPriceHistory ? ' Clic para ver detalle.' : ''}`
        : `Historial de precios (${priceTrend.entriesCount} registros)`;

    return (
      <div
        key={item.id}
        className={`item-row ${item.completed ? 'completed' : ''}`}
        data-id={item.id}
      >
        <div className="item-left">
          <label className="checkbox-container">
            <input
              type="checkbox"
              checked={item.completed}
              onChange={() => onToggleCompleted(item.id)}
              aria-label={`Marcar ${sku} ${item.name} como ${
                item.completed ? 'pendiente' : 'comprado'
              }`}
            />
            <span className="checkmark" />
          </label>

          <div
            className="category-avatar-pill"
            title={`Categoría: ${item.category || 'General'}`}
          >
            <CategoryIcon size={16} aria-hidden="true" />
          </div>

          <span
            className="item-sku-code tabular-nums"
            title={`ID de producto ${sku}`}
          >
            {sku}
          </span>

          <span
            className="item-name"
            title="Haga clic para editar nombre o datos"
            onClick={() => onStartEditing(item)}
          >
            {item.name}
          </span>

          {item.completed ? (
            <span
              className={`item-purchase-date-badge tabular-nums ${
                item.lastPurchasedDate ? 'has-date' : 'no-date'
              }`}
              title={
                item.lastPurchasedDate
                  ? `Comprado el ${item.lastPurchasedDate}`
                  : 'Comprado sin fecha registrada — puedes pulsar Resetear (↺) para iniciar el registro con fecha'
              }
            >
              <Calendar size={11} aria-hidden="true" />
              <span>
                {item.lastPurchasedDate || 'Sin fecha'}
              </span>
            </span>
          ) : (
            lastHistoryEntry?.date && (
              <span
                className="item-purchase-date-badge prev-date tabular-nums"
                title={`Última compra registrada el ${lastHistoryEntry.date} en ${lastHistoryEntry.storeName} (${formatMoney(lastHistoryEntry.unitPrice)})`}
              >
                <Calendar size={11} aria-hidden="true" />
                <span>Últ.: {lastHistoryEntry.date}</span>
              </span>
            )
          )}

          {priceTrend.entriesCount >= 1 && (
            <button
              type="button"
              className={`price-trend-badge tabular-nums ${trendClass}`}
              title={trendTooltip}
              aria-label={`Ver historial y tendencia de precios de ${item.name}: ${trendText}`}
              disabled={!onOpenPriceHistory}
              onClick={() => onOpenPriceHistory?.(item)}
            >
              {priceTrend.direction === 'up' ? (
                <TrendingUp size={11} aria-hidden="true" />
              ) : priceTrend.direction === 'down' ? (
                <TrendingDown size={11} aria-hidden="true" />
              ) : (
                <History size={11} aria-hidden="true" />
              )}
              <span>{trendText}</span>
            </button>
          )}
        </div>

        <div className="item-right">
          <div className="item-pricing tabular-nums">
            {!item.completed ? (
              <div className="qty-stepper-inline">
                <button
                  type="button"
                  className="btn-qty-step"
                  title="Restar 1"
                  aria-label={`Restar cantidad a ${item.name}`}
                  disabled={item.quantity <= 1}
                  onClick={() => onStepQuantity(item, -1)}
                >
                  <Minus size={12} />
                </button>
                <span className="item-qty-tag">
                  {formatNumber(item.quantity)} un.
                </span>
                <button
                  type="button"
                  className="btn-qty-step"
                  title="Sumar 1"
                  aria-label={`Sumar cantidad a ${item.name}`}
                  onClick={() => onStepQuantity(item, 1)}
                >
                  <Plus size={12} />
                </button>
              </div>
            ) : (
              <span className="item-qty-tag">
                {formatNumber(item.quantity)} un.
              </span>
            )}

            {item.unitPrice > 0 && (
              <span className="item-price-tag">
                {formatMoney(itemTotal)}
                {item.quantity > 1 && (
                  <small className="unit-price-sub">
                    {' '}
                    ({formatMoney(item.unitPrice)} c/u)
                  </small>
                )}
              </span>
            )}
          </div>

          <div className="item-actions">
            <button
              type="button"
              className={`btn-item-action btn-reset-item ${
                item.completed ? 'is-completed-reset' : ''
              }`}
              title={
                item.completed
                  ? 'Resetear producto: volver a pendiente (sin borrarlo) para registrar nueva compra con fecha'
                  : 'Resetear fecha/estado del producto'
              }
              aria-label={`Resetear ${item.name}`}
              onClick={() => onResetItem(item.id)}
            >
              <RotateCcw size={15} />
            </button>
            <button
              type="button"
              className="btn-item-action"
              title="Editar nombre, precio o fecha del producto"
              aria-label={`Editar ${item.name}`}
              onClick={() => onStartEditing(item)}
            >
              <Edit2 size={16} />
            </button>
            <button
              type="button"
              className="btn-item-action btn-delete-item"
              title="Eliminar producto del catálogo"
              aria-label={`Eliminar ${item.name}`}
              onClick={() => onDeleteItem(item.id)}
            >
              <Trash2 size={16} />
            </button>
          </div>
        </div>
      </div>
    );
  },
  (prevProps, nextProps) => {
    if (prevProps.isEditing !== nextProps.isEditing) return false;
    if (prevProps.item !== nextProps.item) return false;
    if (prevProps.onToggleCompleted !== nextProps.onToggleCompleted) return false;
    if (prevProps.onStepQuantity !== nextProps.onStepQuantity) return false;
    if (prevProps.onResetItem !== nextProps.onResetItem) return false;
    if (prevProps.onDeleteItem !== nextProps.onDeleteItem) return false;
    if (prevProps.onStartEditing !== nextProps.onStartEditing) return false;
    if (prevProps.onSaveEditing !== nextProps.onSaveEditing) return false;
    if (prevProps.onCancelEditing !== nextProps.onCancelEditing) return false;
    if (prevProps.onOpenPriceHistory !== nextProps.onOpenPriceHistory) return false;
    return true;
  }
);
ItemRow.displayName = 'ItemRow';

export interface CardQuickAddFormProps {
  storeName: string;
  catalogProducts: CatalogProductSuggestion[];
  findItemById: (id: string) => ShoppingItem | undefined;
  onAddItem: (item: Omit<ShoppingItem, 'id' | 'timestamp' | 'updatedAt'>) => void;
  onUpdateItem: (id: string, updates: Partial<ShoppingItem>) => void;
  onCancel: () => void;
}

export const CardQuickAddForm: React.FC<CardQuickAddFormProps> = React.memo(({
  storeName,
  catalogProducts,
  findItemById,
  onAddItem,
  onUpdateItem,
  onCancel,
}) => {
  const [quickAddName, setQuickAddName] = useState('');
  const [quickAddQty, setQuickAddQty] = useState('1');
  const [quickAddPrice, setQuickAddPrice] = useState('');
  const [quickAddCat, setQuickAddCat] = useState('');
  const [quickAddSelectedExisting, setQuickAddSelectedExisting] = useState<CatalogProductSuggestion | null>(null);
  const [showQuickAddSuggestions, setShowQuickAddSuggestions] = useState(false);
  const [quickAddHighlightedIndex, setQuickAddHighlightedIndex] = useState(-1);

  const quickAddNameSuggestions = useMemo(() => {
    const q = normalizeLocKey(quickAddName);
    if (!q) return [];
    const cleanQ = q.replace(/^#/, '');
    return catalogProducts
      .filter((prod) => {
        const skuFull = prod.skuCode.toLowerCase();
        const skuDigits = skuFull.replace('#', '');
        return prod.normName.includes(q) || skuFull.includes(q) || (cleanQ && skuDigits.includes(cleanQ));
      })
      .sort((a, b) => {
        const startsA = a.normName.startsWith(q);
        const startsB = b.normName.startsWith(q);
        if (startsA && !startsB) return -1;
        if (!startsA && startsB) return 1;
        return a.normName.localeCompare(b.normName, 'es');
      })
      .slice(0, 6);
  }, [quickAddName, catalogProducts]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmedName = quickAddName.trim();
    if (!trimmedName) return;

    const parsedQty = parseLocaleNumber(quickAddQty);
    const parsedPrice = parseLocaleNumber(quickAddPrice);
    const finalQty = parsedQty > 0 ? Math.round(parsedQty * 1000) / 1000 : 1;
    const finalPrice = parsedPrice >= 0 ? Math.round(parsedPrice * 100) / 100 : 0;
    const finalCat = quickAddCat.trim() || 'General';

    const existing =
      quickAddSelectedExisting ||
      catalogProducts.find((p) => p.name.toLowerCase() === trimmedName.toLowerCase());

    if (existing) {
      const targetInList = findItemById(existing.id);
      if (targetInList) {
        if (targetInList.completed) {
          onUpdateItem(targetInList.id, {
            completed: false,
            quantity: finalQty,
            unitPrice: finalPrice > 0 ? finalPrice : targetInList.unitPrice,
            location: storeName,
            category: finalCat !== 'General' ? finalCat : targetInList.category,
          });
        } else {
          const updatedQty = Math.round(((targetInList.quantity || 1) + finalQty) * 1000) / 1000;
          onUpdateItem(targetInList.id, {
            quantity: updatedQty,
            unitPrice: finalPrice > 0 ? finalPrice : targetInList.unitPrice,
            location: storeName,
            category: finalCat !== 'General' ? finalCat : targetInList.category,
          });
        }
        onCancel();
        return;
      }
    }

    onAddItem({
      name: trimmedName,
      quantity: finalQty,
      unitPrice: finalPrice,
      location: storeName,
      category: finalCat,
      completed: false,
    });

    onCancel();
  };

  return (
    <form
      className="card-quick-add-box"
      onSubmit={handleSubmit}
    >
      <div className="card-quick-add-title">
        <PlusCircle size={14} aria-hidden="true" />
        <span>Añadir producto a {storeName}</span>
      </div>
      <div className="card-quick-add-row">
        <div className="card-quick-input-name-wrap">
          <Package size={14} className="card-quick-icon" aria-hidden="true" />
          <input
            type="text"
            className="card-quick-input-name"
            placeholder="Nombre del producto..."
            value={quickAddName}
            autoFocus
            autoComplete="off"
            onChange={(e) => {
              const val = e.target.value;
              setQuickAddName(val);
              setShowQuickAddSuggestions(true);
              setQuickAddHighlightedIndex(-1);
              if (
                quickAddSelectedExisting &&
                quickAddSelectedExisting.name.toLowerCase() !== val.trim().toLowerCase()
              ) {
                setQuickAddSelectedExisting(null);
              }
            }}
            onFocus={() => {
              if (quickAddName.trim()) setShowQuickAddSuggestions(true);
            }}
            onBlur={() => {
              setTimeout(() => setShowQuickAddSuggestions(false), 200);
            }}
            onKeyDown={(e) => {
              if (!showQuickAddSuggestions || quickAddNameSuggestions.length === 0) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setQuickAddHighlightedIndex((prev) => (prev + 1) % quickAddNameSuggestions.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setQuickAddHighlightedIndex((prev) =>
                  prev <= 0 ? quickAddNameSuggestions.length - 1 : prev - 1
                );
              } else if (e.key === 'Enter' && quickAddHighlightedIndex >= 0) {
                e.preventDefault();
                const picked = quickAddNameSuggestions[quickAddHighlightedIndex];
                setQuickAddName(picked.name);
                setQuickAddSelectedExisting(picked);
                setQuickAddCat(picked.category || '');
                if (picked.unitPrice > 0 && !quickAddPrice) {
                  setQuickAddPrice(String(picked.unitPrice));
                }
                setShowQuickAddSuggestions(false);
              } else if (e.key === 'Escape') {
                setShowQuickAddSuggestions(false);
              }
            }}
          />

          {showQuickAddSuggestions && quickAddNameSuggestions.length > 0 && (
            <div className="product-suggestions-dropdown card-sug-dropdown" role="listbox">
              {quickAddNameSuggestions.map((sug, sIdx) => {
                const CatIcon = getCategoryIcon(sug.category);
                const isHigh = quickAddHighlightedIndex === sIdx;
                return (
                  <div
                    key={sug.id}
                    className={`suggestion-item ${isHigh ? 'highlighted' : ''}`}
                    role="option"
                    aria-selected={isHigh}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setQuickAddName(sug.name);
                      setQuickAddSelectedExisting(sug);
                      setQuickAddCat(sug.category || '');
                      if (sug.unitPrice > 0 && !quickAddPrice) {
                        setQuickAddPrice(String(sug.unitPrice));
                      }
                      setShowQuickAddSuggestions(false);
                    }}
                  >
                    <div className="sug-left">
                      <span className="item-sku-code tabular-nums">{sug.skuCode}</span>
                      <div className="sug-icon-pill">
                        <CatIcon size={13} aria-hidden="true" />
                      </div>
                      <span className="sug-name">{sug.name}</span>
                    </div>
                    <div className="sug-right">
                      {sug.unitPrice > 0 && (
                        <span className="sug-price tabular-nums">{formatMoney(sug.unitPrice)}</span>
                      )}
                      <span
                        className={`sug-status-badge ${
                          sug.completed ? 'is-completed' : 'is-pending'
                        }`}
                      >
                        {sug.completed ? '✓ Comprado' : '⏳ En lista'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <input
          type="text"
          inputMode="decimal"
          className="card-quick-input-qty"
          placeholder="Cant."
          value={quickAddQty}
          onChange={(e) => setQuickAddQty(e.target.value)}
        />

        <input
          type="text"
          inputMode="decimal"
          className="card-quick-input-price"
          placeholder="$ Precio"
          value={quickAddPrice}
          onChange={(e) => setQuickAddPrice(e.target.value)}
        />

        <button
          type="submit"
          className="btn btn-primary btn-sm btn-card-quick-submit"
          title="Añadir a este comercio"
        >
          <Plus size={14} aria-hidden="true" />
          <span>Añadir</span>
        </button>
        <button
          type="button"
          className="btn-card-quick-cancel"
          onClick={onCancel}
          title="Cancelar"
          aria-label="Cancelar"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
    </form>
  );
});
CardQuickAddForm.displayName = 'CardQuickAddForm';

export interface StoreGroupCardProps {
  group: {
    location: string;
    items: ShoppingItem[];
    subtotal: number;
    pendingCount: number;
    completedCount: number;
  };
  groupIdx: number;
  totalGroups: number;
  isCollapsed: boolean;
  isDragging: boolean;
  isDragOver: boolean;
  isQuickAddOpen: boolean;
  editingId: string | null;
  catalogProducts: CatalogProductSuggestion[];
  findItemById: (id: string) => ShoppingItem | undefined;
  onToggleGroupCollapse: (location: string) => void;
  onToggleCardQuickAdd: (location: string) => void;
  onCloseCardQuickAdd: () => void;
  onAddItem: (item: Omit<ShoppingItem, 'id' | 'timestamp' | 'updatedAt'>) => void;
  onUpdateItem: (id: string, updates: Partial<ShoppingItem>) => void;
  onResetStoreCompleted: (location: string) => void;
  onReorderLocation: (direction: 'up' | 'down', location: string) => void;
  onStoreDragStart: (e: React.DragEvent, location: string) => void;
  onStoreDragOver: (e: React.DragEvent, location: string) => void;
  onStoreDrop: (e: React.DragEvent, location: string) => void;
  onStoreDragEnd: () => void;
  onToggleCompleted: (id: string) => void;
  onStartEditing: (item: ShoppingItem) => void;
  onSaveEditing: (id: string, updates: Partial<ShoppingItem>) => void;
  onCancelEditing: () => void;
  onStepQuantity: (item: ShoppingItem, delta: number) => void;
  onResetItem: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onOpenPriceHistory?: (item: ShoppingItem) => void;
}

export const StoreGroupCard = React.memo<StoreGroupCardProps>(
  ({
    group,
    groupIdx,
    totalGroups,
    isCollapsed,
    isDragging,
    isDragOver,
    isQuickAddOpen,
    editingId,
    catalogProducts,
    findItemById,
    onToggleGroupCollapse,
    onToggleCardQuickAdd,
    onCloseCardQuickAdd,
    onAddItem,
    onUpdateItem,
    onResetStoreCompleted,
    onReorderLocation,
    onStoreDragStart,
    onStoreDragOver,
    onStoreDrop,
    onStoreDragEnd,
    onToggleCompleted,
    onStartEditing,
    onSaveEditing,
    onCancelEditing,
    onStepQuantity,
    onResetItem,
    onDeleteItem,
    onOpenPriceHistory,
  }) => {
    return (
      <div
        key={group.location}
        className={`location-group-card ${isCollapsed ? 'is-collapsed' : ''} ${
          group.pendingCount === 0 ? 'has-zero-pending' : ''
        } ${isDragging ? 'sortable-ghost' : ''} ${
          isDragOver ? 'drag-over-card' : ''
        }`}
        draggable
        onDragStart={(e) => onStoreDragStart(e, group.location)}
        onDragOver={(e) => onStoreDragOver(e, group.location)}
        onDrop={(e) => onStoreDrop(e, group.location)}
        onDragEnd={onStoreDragEnd}
      >
        <div
          className="location-header"
          role="button"
          tabIndex={0}
          aria-expanded={!isCollapsed}
          onClick={() => onToggleGroupCollapse(group.location)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onToggleGroupCollapse(group.location);
            }
          }}
        >
          <div className="location-title-toggle">
            <span
              className="store-drag-grip"
              title="Arrastrar para reordenar comercio"
              onClick={(e) => e.stopPropagation()}
            >
              <GripVertical size={16} aria-hidden="true" />
            </span>
            <ChevronDown
              size={18}
              className={`store-collapse-chevron ${isCollapsed ? 'is-collapsed' : ''}`}
              aria-hidden="true"
            />
            <MapPin size={17} className="loc-pin-icon" aria-hidden="true" />
            <span className="location-name" title={group.location}>
              {group.location}
            </span>
            <span
              className={`location-count-badge tabular-nums ${
                group.pendingCount === 0 ? 'badge-zero' : ''
              }`}
            >
              {formatNumber(group.pendingCount, 0)}{' '}
              {group.pendingCount === 1 ? 'pendiente' : 'pendientes'}
            </span>
          </div>

          <div className="location-actions" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="btn-card-header-add"
              title={`Añadir producto a ${group.location}`}
              aria-label={`Añadir producto a ${group.location}`}
              onClick={(e) => {
                e.stopPropagation();
                onToggleCardQuickAdd(group.location);
              }}
            >
              <Plus size={13} aria-hidden="true" />
              <span>Producto</span>
            </button>

            {group.completedCount > 0 && (
              <button
                type="button"
                className="btn-collapse-section-inline"
                title={`Resetear los ${group.completedCount} productos comprados de ${group.location} a pendientes (sin borrarlos)`}
                onClick={() => onResetStoreCompleted(group.location)}
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>Resetear ({formatNumber(group.completedCount, 0)})</span>
              </button>
            )}

            {group.subtotal > 0 && (
              <span
                className="location-subtotal-badge tabular-nums"
                title="Subtotal estimado para este comercio"
              >
                {formatMoney(group.subtotal)}
              </span>
            )}

            <div className="location-reorder-buttons">
              <button
                type="button"
                className="btn-order-arrow"
                title="Subir comercio"
                aria-label={`Subir comercio ${group.location}`}
                disabled={groupIdx === 0}
                onClick={() => onReorderLocation('up', group.location)}
              >
                <ChevronUp size={15} />
              </button>
              <button
                type="button"
                className="btn-order-arrow"
                title="Bajar comercio"
                aria-label={`Bajar comercio ${group.location}`}
                disabled={groupIdx === totalGroups - 1}
                onClick={() => onReorderLocation('down', group.location)}
              >
                <ChevronDown size={15} />
              </button>
            </div>
          </div>
        </div>

        {/* Vista previa de productos para comercios contraídos en cuadrícula */}
        {isCollapsed && group.items.length > 0 && (
          <div className="card-collapsed-preview">
            <div className="preview-items-list">
              {group.items.slice(0, 3).map((it) => {
                const CategoryIcon = getCategoryIcon(it.category);
                const sku = it.skuCode || formatSkuCode(it.seqNumber || 1);
                return (
                  <div
                    key={it.id}
                    className={`preview-item-row ${it.completed ? 'completed' : ''}`}
                    onClick={() => onToggleGroupCollapse(group.location)}
                  >
                    <div className="preview-left">
                      <span className="item-sku-code tabular-nums">{sku}</span>
                      <div className="preview-cat-icon">
                        <CategoryIcon size={13} aria-hidden="true" />
                      </div>
                      <span className="preview-name">{it.name}</span>
                    </div>
                    <div className="preview-right">
                      <span className="preview-qty tabular-nums">
                        {formatNumber(it.quantity)} un.
                      </span>
                      {it.unitPrice > 0 && (
                        <span className="preview-price tabular-nums">
                          {formatMoney(it.unitPrice * it.quantity)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="preview-footer">
              <button
                type="button"
                className="btn-preview-expand"
                onClick={() => onToggleGroupCollapse(group.location)}
              >
                {group.items.length > 3
                  ? `Ver todos (${formatNumber(group.items.length, 0)} productos)`
                  : 'Abrir lista completa'}
              </button>
              <button
                type="button"
                className="btn-preview-quick-add"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCardQuickAdd(group.location);
                }}
              >
                <Plus size={13} aria-hidden="true" />
                <span>Producto</span>
              </button>
            </div>
          </div>
        )}

        {/* Formulario rápido desplegable dentro de la tarjeta */}
        {isQuickAddOpen && (
          <CardQuickAddForm
            storeName={group.location}
            catalogProducts={catalogProducts}
            findItemById={findItemById}
            onAddItem={onAddItem}
            onUpdateItem={onUpdateItem}
            onCancel={onCloseCardQuickAdd}
          />
        )}

        <div
          className={`store-accordion-collapse ${isCollapsed ? 'is-collapsed' : ''}`}
          aria-hidden={isCollapsed}
        >
          <div className="store-accordion-inner">
            <div className="items-list">
              {group.items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  isEditing={editingId === item.id}
                  onSaveEditing={onSaveEditing}
                  onCancelEditing={onCancelEditing}
                  onToggleCompleted={onToggleCompleted}
                  onStartEditing={onStartEditing}
                  onStepQuantity={onStepQuantity}
                  onResetItem={onResetItem}
                  onDeleteItem={onDeleteItem}
                  onOpenPriceHistory={onOpenPriceHistory}
                />
              ))}

              <button
                type="button"
                className="btn-card-bottom-add"
                title={`Añadir nuevo producto a ${group.location}`}
                onClick={() => onToggleCardQuickAdd(group.location)}
              >
                <Plus size={14} aria-hidden="true" />
                <span>Agregar producto a {group.location}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  },
  (prev, next) => {
    if (prev.isCollapsed !== next.isCollapsed) return false;
    if (prev.isDragging !== next.isDragging) return false;
    if (prev.isDragOver !== next.isDragOver) return false;
    if (prev.isQuickAddOpen !== next.isQuickAddOpen) return false;
    if (prev.groupIdx !== next.groupIdx) return false;
    if (prev.totalGroups !== next.totalGroups) return false;

    // Verificar si el elemento en edición pertenece o pertenecía a este comercio
    const prevAffects = prev.editingId ? prev.group.items.some((i) => i.id === prev.editingId) : false;
    const nextAffects = next.editingId ? next.group.items.some((i) => i.id === next.editingId) : false;
    if (prevAffects !== nextAffects) return false;
    if (nextAffects && prev.editingId !== next.editingId) return false;

    // Verificar si el grupo o sus datos cambiaron
    if (prev.group !== next.group) {
      if (prev.group.location !== next.group.location) return false;
      if (prev.group.subtotal !== next.group.subtotal) return false;
      if (prev.group.pendingCount !== next.group.pendingCount) return false;
      if (prev.group.completedCount !== next.group.completedCount) return false;
      if (prev.group.items !== next.group.items) {
        if (prev.group.items.length !== next.group.items.length) return false;
        for (let i = 0; i < prev.group.items.length; i++) {
          if (prev.group.items[i] !== next.group.items[i]) return false;
        }
      }
    }

    if (next.isQuickAddOpen) {
      if (prev.catalogProducts !== next.catalogProducts || prev.findItemById !== next.findItemById) {
        return false;
      }
    }

    if (prev.onToggleGroupCollapse !== next.onToggleGroupCollapse) return false;
    if (prev.onToggleCardQuickAdd !== next.onToggleCardQuickAdd) return false;
    if (prev.onCloseCardQuickAdd !== next.onCloseCardQuickAdd) return false;
    if (prev.onAddItem !== next.onAddItem) return false;
    if (prev.onUpdateItem !== next.onUpdateItem) return false;
    if (prev.onResetStoreCompleted !== next.onResetStoreCompleted) return false;
    if (prev.onReorderLocation !== next.onReorderLocation) return false;
    if (prev.onStoreDragStart !== next.onStoreDragStart) return false;
    if (prev.onStoreDragOver !== next.onStoreDragOver) return false;
    if (prev.onStoreDrop !== next.onStoreDrop) return false;
    if (prev.onStoreDragEnd !== next.onStoreDragEnd) return false;
    if (prev.onToggleCompleted !== next.onToggleCompleted) return false;
    if (prev.onStartEditing !== next.onStartEditing) return false;
    if (prev.onSaveEditing !== next.onSaveEditing) return false;
    if (prev.onCancelEditing !== next.onCancelEditing) return false;
    if (prev.onStepQuantity !== next.onStepQuantity) return false;
    if (prev.onResetItem !== next.onResetItem) return false;
    if (prev.onDeleteItem !== next.onDeleteItem) return false;
    if (prev.onOpenPriceHistory !== next.onOpenPriceHistory) return false;

    return true;
  }
);
StoreGroupCard.displayName = 'StoreGroupCard';

interface AddItemFormProps {
  catalogProducts: CatalogProductSuggestion[];
  distinctCategories: string[];
  distinctLocations: string[];
  nextSeqSkuCode: string;
  findItemById: (id: string) => ShoppingItem | undefined;
  onAddItem: (item: Omit<ShoppingItem, 'id' | 'timestamp' | 'updatedAt'>) => void;
  onUpdateItem: (id: string, updates: Partial<ShoppingItem>) => void;
}

const AddItemForm: React.FC<AddItemFormProps> = React.memo(({
  catalogProducts,
  distinctCategories,
  distinctLocations,
  nextSeqSkuCode,
  findItemById,
  onAddItem,
  onUpdateItem,
}) => {
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState('');

  const [selectedExistingItem, setSelectedExistingItem] = useState<CatalogProductSuggestion | null>(null);
  const [showNameSuggestions, setShowNameSuggestions] = useState(false);
  const [highlightedSugIndex, setHighlightedSugIndex] = useState(-1);

  const nameSuggestions = useMemo(() => {
    const q = normalizeLocKey(name);
    if (!q) return [];
    const cleanQ = q.replace(/^#/, '');
    return catalogProducts
      .filter((prod) => {
        const skuFull = prod.skuCode.toLowerCase();
        const skuDigits = skuFull.replace('#', '');
        return prod.normName.includes(q) || skuFull.includes(q) || (cleanQ && skuDigits.includes(cleanQ));
      })
      .sort((a, b) => {
        const startsA = a.normName.startsWith(q);
        const startsB = b.normName.startsWith(q);
        if (startsA && !startsB) return -1;
        if (!startsA && startsB) return 1;
        return a.normName.localeCompare(b.normName, 'es');
      })
      .slice(0, 6);
  }, [name, catalogProducts]);

  const exactCatalogMatch = useMemo(() => {
    if (selectedExistingItem) return selectedExistingItem;
    const trimmedLower = name.trim().toLowerCase();
    if (!trimmedLower) return null;
    return catalogProducts.find((p) => p.name.toLowerCase() === trimmedLower) || null;
  }, [selectedExistingItem, name, catalogProducts]);

  const isExistingInCatalog = Boolean(exactCatalogMatch);
  const nextSkuCode = exactCatalogMatch ? exactCatalogMatch.skuCode : nextSeqSkuCode;

  const handleSelectSuggestion = (sug: CatalogProductSuggestion) => {
    setName(sug.name);
    setSelectedExistingItem(sug);
    setShowNameSuggestions(false);
    setHighlightedSugIndex(-1);
    if (!category.trim() || category === 'General') {
      setCategory(sug.category || 'General');
    }
    if (!location.trim() || location === 'General' || isPendingLocationName(location)) {
      setLocation(sug.location || 'General');
    }
    if ((!unitPrice.trim() || unitPrice === '0') && sug.unitPrice > 0) {
      setUnitPrice(String(sug.unitPrice));
    }
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;

    const parsedQty = parseLocaleNumber(quantity);
    const parsedPrice = parseLocaleNumber(unitPrice);
    const finalQty = parsedQty > 0 ? Math.round(parsedQty * 1000) / 1000 : 1;
    const finalPrice = parsedPrice >= 0 ? Math.round(parsedPrice * 100) / 100 : 0;
    const finalLoc = location.trim() || 'General';
    const finalCat = category.trim() || 'General';

    if (exactCatalogMatch) {
      const targetInList = findItemById(exactCatalogMatch.id);
      if (targetInList) {
        if (targetInList.completed) {
          onUpdateItem(targetInList.id, {
            completed: false,
            quantity: finalQty,
            unitPrice: finalPrice > 0 ? finalPrice : targetInList.unitPrice,
            location: finalLoc !== 'General' ? finalLoc : targetInList.location,
            category: finalCat !== 'General' ? finalCat : targetInList.category,
          });
        } else {
          const updatedQty = Math.round(((targetInList.quantity || 1) + finalQty) * 1000) / 1000;
          onUpdateItem(targetInList.id, {
            quantity: updatedQty,
            unitPrice: finalPrice > 0 ? finalPrice : targetInList.unitPrice,
            location: finalLoc !== 'General' ? finalLoc : targetInList.location,
            category: finalCat !== 'General' ? finalCat : targetInList.category,
          });
        }
        setName('');
        setQuantity('1');
        setUnitPrice('');
        setSelectedExistingItem(null);
        setShowNameSuggestions(false);
        return;
      }
    }

    onAddItem({
      name: trimmedName,
      quantity: finalQty,
      unitPrice: finalPrice,
      location: finalLoc,
      category: finalCat,
      completed: false,
    });

    setName('');
    setQuantity('1');
    setUnitPrice('');
    setSelectedExistingItem(null);
    setShowNameSuggestions(false);
  };

  return (
    <form
      className="input-section"
      role="form"
      aria-label="Añadir nuevo producto"
      onSubmit={handleAddSubmit}
    >
      <div className="input-wrapper input-wrapper-item product-suggestions-wrapper">
        <Package className="input-icon" size={18} aria-hidden="true" />
        <label htmlFor="itemInput" className="sr-only">
          Nombre del producto
        </label>
        <input
          type="text"
          id="itemInput"
          placeholder="Producto"
          aria-label="Nombre del producto"
          autoComplete="off"
          required
          value={name}
          onChange={(e) => {
            const val = e.target.value;
            setName(val);
            setShowNameSuggestions(true);
            setHighlightedSugIndex(-1);
            if (
              selectedExistingItem &&
              selectedExistingItem.name.toLowerCase() !== val.trim().toLowerCase()
            ) {
              setSelectedExistingItem(null);
            }
          }}
          onFocus={() => {
            if (name.trim()) setShowNameSuggestions(true);
          }}
          onBlur={() => {
            setTimeout(() => setShowNameSuggestions(false), 200);
          }}
          onKeyDown={(e) => {
            if (!showNameSuggestions || nameSuggestions.length === 0) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setHighlightedSugIndex((prev) => (prev + 1) % nameSuggestions.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHighlightedSugIndex((prev) =>
                prev <= 0 ? nameSuggestions.length - 1 : prev - 1
              );
            } else if (e.key === 'Enter' && highlightedSugIndex >= 0) {
              e.preventDefault();
              handleSelectSuggestion(nameSuggestions[highlightedSugIndex]);
            } else if (e.key === 'Escape') {
              setShowNameSuggestions(false);
            }
          }}
        />

        {showNameSuggestions && nameSuggestions.length > 0 && (
          <div className="product-suggestions-dropdown" role="listbox">
            <div className="suggestions-header">
              <span>Productos existentes en catálogo (reutilizar ID)</span>
            </div>
            {nameSuggestions.map((sug, idx) => {
              const CategoryIcon = getCategoryIcon(sug.category);
              const isHighlighted = highlightedSugIndex === idx;
              return (
                <div
                  key={sug.id}
                  className={`suggestion-item ${isHighlighted ? 'highlighted' : ''}`}
                  role="option"
                  aria-selected={isHighlighted}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectSuggestion(sug);
                  }}
                >
                  <div className="sug-left">
                    <span className="item-sku-code tabular-nums" title={`ID #${sug.skuCode}`}>
                      {sug.skuCode}
                    </span>
                    <div className="sug-icon-pill">
                      <CategoryIcon size={14} aria-hidden="true" />
                    </div>
                    <span className="sug-name">{sug.name}</span>
                  </div>
                  <div className="sug-right">
                    {sug.category && (
                      <span className="sug-tag sug-category">{sug.category}</span>
                    )}
                    {sug.location && !isPendingLocationName(sug.location) && (
                      <span className="sug-tag sug-location">📍 {sug.location}</span>
                    )}
                    {sug.unitPrice > 0 && (
                      <span className="sug-price tabular-nums">{formatMoney(sug.unitPrice)}</span>
                    )}
                    <span
                      className={`sug-status-badge ${
                        sug.completed ? 'is-completed' : 'is-pending'
                      }`}
                    >
                      {sug.completed ? '✓ Comprado' : '⏳ En lista'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div
        className={`form-sku-indicator ${isExistingInCatalog ? 'is-reused' : 'is-new'}`}
        title={
          isExistingInCatalog
            ? `Reutilizando ${nextSkuCode} (Producto existente en catálogo)`
            : `Nuevo código ID consecutivo: ${nextSkuCode}`
        }
      >
        <span className="form-sku-code tabular-nums">{nextSkuCode}</span>
        <span className="form-sku-label">{isExistingInCatalog ? 'Existente' : 'Nuevo'}</span>
      </div>

      <div className="input-wrapper input-wrapper-qty">
        <Hash className="input-icon" size={18} aria-hidden="true" />
        <label htmlFor="quantityInput" className="sr-only">
          Cantidad
        </label>
        <input
          type="text"
          inputMode="decimal"
          id="quantityInput"
          placeholder="Cant."
          aria-label="Cantidad"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
      </div>

      <div className="input-wrapper input-wrapper-price">
        <DollarSign className="input-icon" size={18} aria-hidden="true" />
        <label htmlFor="unitPriceInput" className="sr-only">
          Precio Unitario
        </label>
        <input
          type="text"
          inputMode="decimal"
          id="unitPriceInput"
          placeholder="Precio Unit."
          aria-label="Precio Unitario"
          value={unitPrice}
          onChange={(e) => setUnitPrice(e.target.value)}
        />
      </div>

      <div className="input-wrapper input-wrapper-loc">
        <MapPin className="input-icon" size={18} aria-hidden="true" />
        <label htmlFor="locationInput" className="sr-only">
          Lugar o Supermercado
        </label>
        <input
          type="text"
          id="locationInput"
          placeholder="Lugar / Super (o Por averiguar)"
          list="location-suggestions"
          aria-label="Lugar o Supermercado"
          autoComplete="off"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
        />
        <datalist id="location-suggestions">
          <option value="Por averiguar" />
          {distinctLocations.map((loc) => (
            <option key={loc} value={loc} />
          ))}
        </datalist>
      </div>

      <div className="input-wrapper input-wrapper-cat">
        <Tag className="input-icon" size={18} aria-hidden="true" />
        <label htmlFor="categoryInput" className="sr-only">
          Categoría
        </label>
        <input
          type="text"
          id="categoryInput"
          placeholder="Categoría"
          list="category-suggestions"
          aria-label="Categoría"
          autoComplete="off"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        />
        <datalist id="category-suggestions">
          {distinctCategories.map((cat) => (
            <option key={cat} value={cat} />
          ))}
        </datalist>
      </div>

      <button
        id="addItemButton"
        className="btn btn-primary"
        type="submit"
        aria-label="Añadir producto a la lista"
      >
        <PlusCircle size={18} aria-hidden="true" />
        <span>Añadir</span>
      </button>
    </form>
  );
});
AddItemForm.displayName = 'AddItemForm';

export const ListView: React.FC<ListViewProps> = React.memo(({
  items,
  layoutMode,
  onToggleLayout,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onToggleCompleted,
  onResetItem,
  onResetStoreCompleted,
  onResetAllCompleted,
  locationOrder,
  onSetLocationOrder,
  collapsedGroups,
  onToggleGroupCollapse,
  onSetCollapsedGroups,
  onReorderLocation,
  grandTotalPending,
  onOpenReceiptScanner,
  distinctLocations: distinctLocationsProp,
  distinctCategories: distinctCategoriesProp,
  budget: budgetProp = 0,
  totalSpent: totalSpentProp,
  onOpenReplenish,
  onOpenPriceHistory,
}) => {
  // Quick-Add directo en tarjeta de comercio (comercio con formulario activo)
  const [quickAddStore, setQuickAddStore] = useState<string | null>(null);
  const quickAddStoreRef = useRef<string | null>(quickAddStore);
  quickAddStoreRef.current = quickAddStore;

  const itemsRef = useRef<ShoppingItem[]>(items);
  itemsRef.current = items;

  const findItemById = useCallback(
    (id: string) => itemsRef.current.find((it) => it.id === id),
    []
  );

  const pendingQtyRef = useRef<Map<string, { baseQty: number; latestQty: number }>>(new Map());
  useEffect(() => {
    pendingQtyRef.current.clear();
  }, [items]);

  // Filters state
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [hideCompleted, setHideCompleted] = useState(false);
  const [hideEmptyStores, setHideEmptyStores] = useState<boolean>(() =>
    loadStoredHideEmptyStores()
  );
  const [shoppingMode, setShoppingMode] = useState<boolean>(() => loadStoredSuperMode());
  const [activeFilterChip, setActiveFilterChip] = useState<string>('__ALL__');

  const effectiveHideCompleted = shoppingMode || hideCompleted;
  const effectiveHideEmptyStores = shoppingMode || hideEmptyStores;

  const handleToggleSuperMode = useCallback(() => {
    setShoppingMode((prev) => {
      const next = !prev;
      saveStoredSuperMode(next);
      return next;
    });
  }, []);

  // Drag & Drop state for store cards
  const [draggedLocation, setDraggedLocation] = useState<string | null>(null);
  const [dragOverLocation, setDragOverLocation] = useState<string | null>(null);
  const draggedLocationRef = useRef<string | null>(draggedLocation);
  draggedLocationRef.current = draggedLocation;
  const dragOverLocationRef = useRef<string | null>(dragOverLocation);
  dragOverLocationRef.current = dragOverLocation;
  const locationOrderRef = useRef<string[]>(locationOrder);
  locationOrderRef.current = locationOrder;
  const onSetLocationOrderRef = useRef(onSetLocationOrder);
  onSetLocationOrderRef.current = onSetLocationOrder;

  // Editing item state (almacena el ID del ítem en edición inline)
  const [editingId, setEditingId] = useState<string | null>(null);

  // Pending item assign state
  const [pendingAssignMap, setPendingAssignMap] = useState<Record<string, string>>({});
  const [pendingCustomStoreMap, setPendingCustomStoreMap] = useState<Record<string, string>>({});

  const { totalCompletedCount, computedTotalSpent, pendingOnlyCount, unpricedCount, categoryCounts } = useMemo(() => {
    let completed = 0;
    let spentCents = 0;
    let pendingOnly = 0;
    let unpriced = 0;
    const catMap = new Map<string, number>();

    for (const it of items) {
      const cat = (it.category && it.category.trim()) || 'General';
      catMap.set(cat, (catMap.get(cat) || 0) + 1);
      const price = Number(it.unitPrice) || 0;
      const qty = Number(it.quantity) || 1;
      if (price <= 0) unpriced++;
      if (it.completed) {
        completed++;
        spentCents += Math.round(qty * Math.round(price * 100));
      } else {
        pendingOnly++;
      }
    }

    return {
      totalCompletedCount: completed,
      computedTotalSpent: Math.round(spentCents) / 100,
      pendingOnlyCount: pendingOnly,
      unpricedCount: unpriced,
      categoryCounts: catMap,
    };
  }, [items]);

  const resolvedTotalSpent = totalSpentProp !== undefined ? totalSpentProp : computedTotalSpent;
  const resolvedBudget = Math.max(0, Number(budgetProp) || 0);
  const totalCommitted = Math.round((resolvedTotalSpent + grandTotalPending) * 100) / 100;
  const superModeBudgetPct =
    resolvedBudget > 0 ? Math.min(100, Math.round((totalCommitted / resolvedBudget) * 100)) : 0;

  const handleToggleHideEmptyStores = useCallback((checked: boolean) => {
    setHideEmptyStores(checked);
    saveStoredHideEmptyStores(checked);
  }, []);

  // Precomputar cadenas normalizadas NFD por item.id para evitar doble normalización en filtrado
  const searchableTextById = useMemo(() => {
    const map = new Map<string, string>();
    items.forEach((it, idx) => {
      const sku = it.skuCode || formatSkuCode(it.seqNumber || idx + 1);
      const norm = `${sku} ${it.name} ${it.location} ${it.category}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      map.set(it.id, norm);
    });
    return map;
  }, [items]);

  // Catálogo deduplicado de productos para autocompletado y reuso de ID (con normName precalculado)
  const catalogProducts = useMemo(() => {
    const map = new Map<string, CatalogProductSuggestion>();
    for (const it of items) {
      const cleanName = it.name?.trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      const normName = normalizeLocKey(cleanName);
      const sku = it.skuCode || formatSkuCode(it.seqNumber || 1);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          id: it.id,
          skuCode: sku,
          seqNumber: it.seqNumber,
          name: cleanName,
          normName,
          category: it.category || 'General',
          location: it.location || 'General',
          unitPrice: Number(it.unitPrice) || 0,
          completed: Boolean(it.completed),
          quantity: Number(it.quantity) || 1,
        });
      } else {
        if (!it.completed && existing.completed) {
          map.set(key, {
            id: it.id,
            skuCode: sku,
            seqNumber: it.seqNumber,
            name: cleanName,
            normName,
            category: it.category || existing.category,
            location: it.location || existing.location,
            unitPrice: (Number(it.unitPrice) || 0) > 0 ? Number(it.unitPrice) : existing.unitPrice,
            completed: false,
            quantity: Number(it.quantity) || 1,
          });
        }
      }
    }
    return Array.from(map.values());
  }, [items]);

  const nextSeqSkuCode = useMemo(() => getNextSequentialSku(items).skuCode, [items]);

  // Suggestions (reutiliza props de App si están disponibles)
  const computedCategories = useMemo(() => {
    if (distinctCategoriesProp) return distinctCategoriesProp;
    const set = new Set<string>();
    items.forEach((i) => {
      if (i.category && i.category.trim()) set.add(i.category.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [distinctCategoriesProp, items]);

  const computedLocations = useMemo(() => {
    if (distinctLocationsProp) return distinctLocationsProp;
    const set = new Set<string>();
    items.forEach((i) => {
      if (i.location && i.location.trim() && !isPendingLocationName(i.location)) {
        set.add(i.location.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [distinctLocationsProp, items]);

  const distinctCategories = computedCategories;
  const distinctLocations = computedLocations;

  const matchesChipFilter = useCallback(
    (item: ShoppingItem): boolean => {
      if (activeFilterChip === '__ALL__') return true;
      if (activeFilterChip === '__PENDING__') return !item.completed;
      if (activeFilterChip === '__UNPRICED__') return (Number(item.unitPrice) || 0) <= 0;
      if (activeFilterChip.startsWith('cat:')) {
        const targetCat = activeFilterChip.slice(4);
        return ((item.category && item.category.trim()) || 'General') === targetCat;
      }
      return true;
    },
    [activeFilterChip]
  );

  // Normalized collapse check (includes both store cards and the "Por averiguar" section)
  const collapsedSet = useMemo(() => {
    return new Set(collapsedGroups.map(normalizeLocKey));
  }, [collapsedGroups]);

  const collapsedSetRef = useRef<Set<string>>(collapsedSet);
  collapsedSetRef.current = collapsedSet;

  const handleToggleCardQuickAdd = useCallback((loc: string) => {
    const isClosing = quickAddStoreRef.current === loc;
    const nextStore = isClosing ? null : loc;
    quickAddStoreRef.current = nextStore;
    setQuickAddStore(nextStore);

    if (!isClosing && collapsedSetRef.current.has(normalizeLocKey(loc))) {
      onToggleGroupCollapse(loc);
    }
  }, [onToggleGroupCollapse]);

  const handleCloseCardQuickAdd = useCallback(() => {
    quickAddStoreRef.current = null;
    setQuickAddStore(null);
  }, []);

  const startEditing = useCallback((item: ShoppingItem) => {
    setEditingId(item.id);
  }, []);

  const cancelEditing = useCallback(() => {
    setEditingId(null);
  }, []);

  const saveEditing = useCallback((id: string, updates: Partial<ShoppingItem>) => {
    onUpdateItem(id, updates);
    setEditingId(null);
  }, [onUpdateItem]);

  const handleStepQuantity = useCallback((item: ShoppingItem, delta: number) => {
    const latestItem = itemsRef.current.find((it) => it.id === item.id) || item;
    const baseQty = Number(latestItem.quantity) || 1;
    const pending = pendingQtyRef.current.get(item.id);
    const currentQty = pending && pending.baseQty === baseQty ? pending.latestQty : baseQty;
    const nextQty = Math.round((currentQty + delta) * 1000) / 1000;
    if (nextQty <= 0) return;
    pendingQtyRef.current.set(item.id, { baseQty, latestQty: nextQty });
    onUpdateItem(item.id, { quantity: nextQty });
  }, [onUpdateItem]);

  const normalizedSearchTokens = useMemo(() => {
    const query = deferredSearchQuery
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
    return query ? query.split(/\s+/) : [];
  }, [deferredSearchQuery]);

  // Pending location items (also filtered by searchQuery and quick filter chip if active)
  const pendingItems = useMemo(() => {
    return items.filter((it) => {
      if (it.completed || !isPendingLocationName(it.location)) return false;
      if (!matchesChipFilter(it)) return false;
      if (normalizedSearchTokens.length === 0) return true;
      const haystack = searchableTextById.get(it.id) || '';
      return normalizedSearchTokens.every((tok) => haystack.includes(tok));
    });
  }, [items, matchesChipFilter, normalizedSearchTokens, searchableTextById]);

  const handleAssignPending = (itemId: string) => {
    const targetStore = pendingAssignMap[itemId];
    if (!targetStore) return;

    if (targetStore === '__new_store__') {
      const customStore = (pendingCustomStoreMap[itemId] || '').trim();
      if (customStore) {
        onUpdateItem(itemId, { location: customStore });
      }
    } else {
      onUpdateItem(itemId, { location: targetStore });
    }
  };

  // Filtered and grouped items
  const groupedItems = useMemo(() => {
    const filtered = items.filter((item) => {
      if (!item.completed && isPendingLocationName(item.location)) return false;
      if (effectiveHideCompleted && item.completed) return false;
      if (!matchesChipFilter(item)) return false;
      if (normalizedSearchTokens.length === 0) return true;

      const haystack = searchableTextById.get(item.id) || '';
      return normalizedSearchTokens.every((tok) => haystack.includes(tok));
    });

    const groups: Record<string, ShoppingItem[]> = {};

    filtered.forEach((it) => {
      const loc = (it.location && it.location.trim()) || 'General';
      if (!groups[loc]) groups[loc] = [];
      groups[loc].push(it);
    });

    Object.keys(groups).forEach((loc) => {
      groups[loc].sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        const seqA = Number(a.seqNumber || 0);
        const seqB = Number(b.seqNumber || 0);
        if (seqA !== seqB) return seqB - seqA;
        const timeA = Number(a.timestamp || 0);
        const timeB = Number(b.timestamp || 0);
        if (timeA !== timeB) return timeB - timeA;
        return a.name.localeCompare(b.name, 'es');
      });
    });

    const normalizedOrder = locationOrder.map(normalizeLocKey);
    const sortedLocations = Object.keys(groups).sort((a, b) => {
      const ia = normalizedOrder.indexOf(normalizeLocKey(a));
      const ib = normalizedOrder.indexOf(normalizeLocKey(b));
      if (ia === -1 && ib === -1) return a.localeCompare(b, 'es');
      return (ia === -1 ? Infinity : ia) - (ib === -1 ? Infinity : ib);
    });

    const result: Array<{
      location: string;
      items: ShoppingItem[];
      subtotal: number;
      pendingCount: number;
      completedCount: number;
    }> = [];

    sortedLocations.forEach((loc) => {
      const groupList = groups[loc];
      let subtotalCents = 0;
      let pendingCount = 0;
      let completedCount = 0;

      groupList.forEach((it) => {
        if (!it.completed) {
          pendingCount++;
          const qty = Number(it.quantity) || 1;
          const price = Number(it.unitPrice) || 0;
          subtotalCents += Math.round(qty * Math.round(price * 100));
        } else {
          completedCount++;
        }
      });

      if (effectiveHideEmptyStores && pendingCount === 0) {
        return;
      }

      result.push({
        location: loc,
        items: groupList,
        subtotal: Math.round(subtotalCents) / 100,
        pendingCount,
        completedCount,
      });
    });

    return result;
  }, [
    items,
    effectiveHideCompleted,
    effectiveHideEmptyStores,
    matchesChipFilter,
    normalizedSearchTokens,
    searchableTextById,
    locationOrder,
  ]);

  const groupedItemsRef = useRef(groupedItems);
  groupedItemsRef.current = groupedItems;

  const isGroupCollapsed = (loc: string) => collapsedSet.has(normalizeLocKey(loc));
  const isPendingSectionCollapsed = collapsedSet.has(
    normalizeLocKey(PENDING_SECTION_COLLAPSE_KEY)
  );

  const areAllVisibleCollapsed = useMemo(() => {
    const hasStores = groupedItems.length > 0;
    const hasPendingBox = pendingItems.length > 0;
    if (!hasStores && !hasPendingBox) return false;

    const storesCollapsed = groupedItems.every((g) =>
      collapsedSet.has(normalizeLocKey(g.location))
    );
    const pendingCollapsed =
      !hasPendingBox || collapsedSet.has(normalizeLocKey(PENDING_SECTION_COLLAPSE_KEY));

    return storesCollapsed && pendingCollapsed;
  }, [groupedItems, pendingItems.length, collapsedSet]);

  const handleToggleCollapseAll = () => {
    if (areAllVisibleCollapsed) {
      // Expand all visible store groups AND the pending section
      const visibleKeys = new Set(groupedItems.map((g) => normalizeLocKey(g.location)));
      visibleKeys.add(normalizeLocKey(PENDING_SECTION_COLLAPSE_KEY));
      const remaining = collapsedGroups.filter((loc) => !visibleKeys.has(normalizeLocKey(loc)));
      onSetCollapsedGroups(remaining);
    } else {
      // Collapse 100% of visible store groups AND the pending section
      const nextSet = new Set(collapsedGroups.map((l) => l.trim()));
      groupedItems.forEach((g) => nextSet.add(g.location.trim()));
      if (pendingItems.length > 0) {
        nextSet.add(PENDING_SECTION_COLLAPSE_KEY);
      }
      onSetCollapsedGroups(Array.from(nextSet));
    }
  };

  // Drag & Drop handlers for store cards
  const handleStoreDragStart = useCallback((e: React.DragEvent, loc: string) => {
    draggedLocationRef.current = loc;
    setDraggedLocation(loc);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', loc);
  }, []);

  const handleStoreDragOver = useCallback((e: React.DragEvent, loc: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const curr = draggedLocationRef.current;
    if (curr && curr !== loc && dragOverLocationRef.current !== loc) {
      dragOverLocationRef.current = loc;
      setDragOverLocation(loc);
    }
  }, []);

  const handleStoreDrop = useCallback((e: React.DragEvent, targetLoc: string) => {
    e.preventDefault();
    const sourceLoc = draggedLocationRef.current || e.dataTransfer.getData('text/plain');
    draggedLocationRef.current = null;
    dragOverLocationRef.current = null;
    setDraggedLocation(null);
    setDragOverLocation(null);

    if (!sourceLoc || sourceLoc === targetLoc) return;

    const currentVisibleLocs = groupedItemsRef.current.map((g) => g.location);
    const allLocs = Array.from(new Set([...currentVisibleLocs, ...locationOrderRef.current]));

    const fromIdx = allLocs.findIndex((l) => normalizeLocKey(l) === normalizeLocKey(sourceLoc));
    const toIdx = allLocs.findIndex((l) => normalizeLocKey(l) === normalizeLocKey(targetLoc));
    if (fromIdx === -1 || toIdx === -1) return;

    const reordered = [...allLocs];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);

    onSetLocationOrderRef.current(reordered);
  }, []);

  const handleStoreDragEnd = useCallback(() => {
    draggedLocationRef.current = null;
    dragOverLocationRef.current = null;
    setDraggedLocation(null);
    setDragOverLocation(null);
  }, []);

  const hasActiveFilters = activeFilterChip !== '__ALL__' || searchQuery.trim().length > 0;

  return (
    <section
      id="panel-list"
      className={`view-panel active ${shoppingMode ? 'super-mode-active' : ''}`}
      role="tabpanel"
      aria-labelledby="tab-list"
      tabIndex={0}
    >
      {/* Formulario Superior de Ingesta (oculto en Modo Súper) */}
      {!shoppingMode && (
        <AddItemForm
          catalogProducts={catalogProducts}
          distinctCategories={distinctCategories}
          distinctLocations={distinctLocations}
          nextSeqSkuCode={nextSeqSkuCode}
          findItemById={findItemById}
          onAddItem={onAddItem}
          onUpdateItem={onUpdateItem}
        />
      )}

      <div className="main-content">
        {/* Barra de herramientas y filtros */}
        <div
          className="toolbar-section"
          role="toolbar"
          aria-label="Herramientas de filtrado y búsqueda"
        >
          <div className="input-wrapper toolbar-search">
            <Search className="input-icon" size={18} aria-hidden="true" />
            <label htmlFor="searchInput" className="sr-only">
              Buscar por #ID, nombre, comercio o categoría
            </label>
            <input
              type="search"
              id="searchInput"
              placeholder="Buscar por #ID (#001), producto o comercio..."
              aria-label="Buscar productos por ID o nombre"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="toolbar-controls-group">
            <div className="form-check">
              <input
                type="checkbox"
                id="hideCompletedSwitch"
                role="switch"
                aria-checked={effectiveHideCompleted}
                checked={effectiveHideCompleted}
                disabled={shoppingMode}
                title={
                  shoppingMode
                    ? 'Controlado automáticamente mientras Modo Súper está activo'
                    : 'Ocultar productos ya comprados'
                }
                onChange={(e) => setHideCompleted(e.target.checked)}
              />
              <label htmlFor="hideCompletedSwitch">Ocultar Comprados</label>
            </div>

            <div className="form-check">
              <input
                type="checkbox"
                id="hideEmptyStoresSwitch"
                role="switch"
                aria-checked={effectiveHideEmptyStores}
                checked={effectiveHideEmptyStores}
                disabled={shoppingMode}
                title={
                  shoppingMode
                    ? 'Controlado automáticamente mientras Modo Súper está activo'
                    : 'Ocultar comercios sin productos pendientes'
                }
                onChange={(e) => handleToggleHideEmptyStores(e.target.checked)}
              />
              <label htmlFor="hideEmptyStoresSwitch">Ocultar 0 pendientes</label>
            </div>

            <button
              type="button"
              id="btnSuperMode"
              className={`super-mode-toggle ${shoppingMode ? 'super-mode-toggle-active' : ''}`}
              aria-pressed={shoppingMode}
              onClick={handleToggleSuperMode}
              title={
                shoppingMode
                  ? 'Desactivar Modo Súper y restaurar vista completa'
                  : 'Activar Modo Súper para compra rápida en pasillo con botones grandes'
              }
            >
              <ShoppingBag size={16} aria-hidden="true" />
              <span>Modo Súper</span>
            </button>

            {onOpenReplenish && totalCompletedCount > 0 && (
              <button
                type="button"
                id="btnOpenReplenish"
                className="btn-collapse-all btn-replenish-toolbar"
                onClick={onOpenReplenish}
                title="Seleccionar productos habituales comprados anteriormente para volver a pedirlos"
              >
                <Sparkles size={15} aria-hidden="true" />
                <span>Reponer Habituales ({formatNumber(totalCompletedCount, 0)})</span>
              </button>
            )}

            {onOpenReceiptScanner && (
              <button
                type="button"
                className="btn-collapse-all"
                onClick={onOpenReceiptScanner}
                title="Subir foto de ticket y registrar compra con fecha"
              >
                <Receipt size={16} aria-hidden="true" />
                <span>Escanear Ticket</span>
              </button>
            )}

            {totalCompletedCount > 0 && (
              <button
                type="button"
                className="btn-collapse-all btn-reset-completed-toolbar"
                onClick={onResetAllCompleted}
                title="Resetear todos los productos comprados a pendientes sin borrarlos, para iniciar registro con fechas"
              >
                <RotateCcw size={15} aria-hidden="true" />
                <span>Resetear Comprados ({formatNumber(totalCompletedCount, 0)})</span>
              </button>
            )}

            {(groupedItems.length > 0 || pendingItems.length > 0) && (
              <button
                type="button"
                id="btnToggleCollapseAll"
                className="btn-collapse-all"
                onClick={handleToggleCollapseAll}
                title={
                  areAllVisibleCollapsed
                    ? 'Expandir todas las listas y comercios'
                    : 'Contraer todas las listas y comercios'
                }
                aria-label={
                  areAllVisibleCollapsed
                    ? 'Expandir todas las listas y comercios'
                    : 'Contraer todas las listas y comercios'
                }
              >
                {areAllVisibleCollapsed ? (
                  <>
                    <ChevronsUpDown size={16} aria-hidden="true" />
                    <span>Expandir todo</span>
                  </>
                ) : (
                  <>
                    <ChevronsDownUp size={16} aria-hidden="true" />
                    <span>Contraer todo</span>
                  </>
                )}
              </button>
            )}

            <div className="view-layout-toggle" role="group" aria-label="Diseño de visualización">
              <button
                type="button"
                id="btnViewList"
                className={`btn-layout-toggle ${layoutMode === 'list' ? 'active' : ''}`}
                title="Ver en lista"
                aria-label="Ver en lista"
                aria-pressed={layoutMode === 'list'}
                onClick={() => onToggleLayout('list')}
              >
                <List size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                id="btnViewGrid"
                className={`btn-layout-toggle ${layoutMode === 'grid' ? 'active' : ''}`}
                title="Ver en cuadrícula"
                aria-label="Ver en cuadrícula"
                aria-pressed={layoutMode === 'grid'}
                onClick={() => onToggleLayout('grid')}
              >
                <LayoutGrid size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Barra deslizable de filtros rápidos y categorías */}
        {items.length > 0 && (
          <div
            className="category-chips-bar"
            role="group"
            aria-label="Filtros rápidos por estado y categoría"
          >
            <span className="category-chips-label" aria-hidden="true">
              <SlidersHorizontal size={14} />
            </span>

            <button
              type="button"
              className={`category-chip ${activeFilterChip === '__ALL__' ? 'category-chip-active' : ''}`}
              aria-pressed={activeFilterChip === '__ALL__'}
              onClick={() => setActiveFilterChip('__ALL__')}
            >
              <span>Todas ({formatNumber(items.length, 0)})</span>
            </button>

            <button
              type="button"
              className={`category-chip ${activeFilterChip === '__PENDING__' ? 'category-chip-active' : ''}`}
              aria-pressed={activeFilterChip === '__PENDING__'}
              onClick={() =>
                setActiveFilterChip((prev) => (prev === '__PENDING__' ? '__ALL__' : '__PENDING__'))
              }
            >
              <span>Solo pendientes ({formatNumber(pendingOnlyCount, 0)})</span>
            </button>

            {unpricedCount > 0 && (
              <button
                type="button"
                className={`category-chip ${activeFilterChip === '__UNPRICED__' ? 'category-chip-active' : ''}`}
                aria-pressed={activeFilterChip === '__UNPRICED__'}
                onClick={() =>
                  setActiveFilterChip((prev) => (prev === '__UNPRICED__' ? '__ALL__' : '__UNPRICED__'))
                }
              >
                <span>Sin precio ($0) ({formatNumber(unpricedCount, 0)})</span>
              </button>
            )}

            {distinctCategories.map((cat) => {
              const CatIcon = getCategoryIcon(cat);
              const chipKey = `cat:${cat}`;
              const catCount = categoryCounts.get(cat) || 0;
              const isSelected = activeFilterChip === chipKey;
              return (
                <button
                  key={cat}
                  type="button"
                  className={`category-chip ${isSelected ? 'category-chip-active' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() =>
                    setActiveFilterChip((prev) => (prev === chipKey ? '__ALL__' : chipKey))
                  }
                >
                  <CatIcon size={14} aria-hidden="true" />
                  <span>
                    {cat} ({formatNumber(catCount, 0)})
                  </span>
                </button>
              );
            })}

            {hasActiveFilters && (
              <button
                type="button"
                className="category-chip category-chip-reset"
                onClick={() => {
                  setActiveFilterChip('__ALL__');
                  setSearchQuery('');
                }}
                title="Restablecer búsqueda y filtro de categoría"
              >
                <X size={13} aria-hidden="true" />
                <span>Limpiar filtros</span>
              </button>
            )}
          </div>
        )}

        {/* Banner en tiempo real de Modo Súper */}
        {shoppingMode && (
          <div className="super-mode-banner" role="region" aria-label="Resumen de compra en Modo Súper">
            <div className="super-mode-banner-main">
              <span className="super-mode-banner-title">
                <ShoppingBag size={16} aria-hidden="true" />
                <strong>Modo Súper activo</strong>
              </span>
              <span className="super-mode-banner-stats tabular-nums">
                En carrito: <strong>{formatNumber(totalCompletedCount, 0)} / {formatNumber(items.length, 0)}</strong> prod. · Gastado:{' '}
                <strong>{formatMoney(resolvedTotalSpent)}</strong> · Por pagar:{' '}
                <strong>{formatMoney(grandTotalPending)}</strong>
              </span>
            </div>
            {resolvedBudget > 0 && (
              <div
                className="super-mode-progress-track"
                role="progressbar"
                aria-label="Progreso del presupuesto en Modo Súper"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={superModeBudgetPct}
                aria-valuetext={`${formatNumber(superModeBudgetPct, 0)}% del presupuesto comprometido`}
              >
                <div
                  className={`super-mode-progress-fill ${
                    totalCommitted > resolvedBudget
                      ? 'is-over'
                      : superModeBudgetPct >= 80
                      ? 'is-warn'
                      : ''
                  }`}
                  style={{ width: `${superModeBudgetPct}%` }}
                />
              </div>
            )}
          </div>
        )}

        {/* Sección Plegable: Por averiguar / Sin lugar asignado */}
        {pendingItems.length > 0 && (
          <section
            id="pendingLocationSection"
            className={`pending-location-section ${
              isPendingSectionCollapsed ? 'is-collapsed' : ''
            }`}
            aria-label="Productos por averiguar o sin lugar asignado"
          >
            <div
              className="pending-location-header pending-collapsible-trigger"
              role="button"
              tabIndex={0}
              aria-expanded={!isPendingSectionCollapsed}
              onClick={() => onToggleGroupCollapse(PENDING_SECTION_COLLAPSE_KEY)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggleGroupCollapse(PENDING_SECTION_COLLAPSE_KEY);
                }
              }}
            >
              <div className="pending-header-top-row">
                <div className="pending-title-group">
                  {isPendingSectionCollapsed ? (
                    <ChevronRight size={19} className="pending-chevron" aria-hidden="true" />
                  ) : (
                    <ChevronDown size={19} className="pending-chevron" aria-hidden="true" />
                  )}
                  <HelpCircle className="pending-icon" size={20} aria-hidden="true" />
                  <h3>Por averiguar / Sin lugar asignado</h3>
                  <span id="pendingLocationCountBadge" className="pending-badge tabular-nums">
                    {formatNumber(pendingItems.length, 0)} por asignar
                  </span>
                </div>

                <button
                  type="button"
                  className="btn-collapse-section-inline"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleGroupCollapse(PENDING_SECTION_COLLAPSE_KEY);
                  }}
                  aria-label={
                    isPendingSectionCollapsed
                      ? 'Expandir lista Por averiguar'
                      : 'Contraer lista Por averiguar'
                  }
                >
                  {isPendingSectionCollapsed ? 'Expandir' : 'Contraer'}
                </button>
              </div>

              {!isPendingSectionCollapsed && (
                <p className="pending-hint">
                  Productos agregados sin comercio definido. Elige el comercio en el menú y pulsa la
                  flecha para guardarlo en su lugar.
                </p>
              )}
            </div>

            {!isPendingSectionCollapsed && (
              <div id="pendingLocationList" className="pending-items-grid">
                {pendingItems.map((item) => {
                  const itemTotalPrice = (item.unitPrice || 0) * (item.quantity || 1);
                  const sku = item.skuCode || formatSkuCode(item.seqNumber || 1);
                  return (
                    <div key={item.id} className="pending-item-card" data-id={item.id}>
                      <div className="pending-item-main">
                        <div className="pending-item-info">
                          <div className="pending-item-title-line">
                            <span className="item-sku-code tabular-nums">{sku}</span>
                            <span className="pending-item-name" title={item.name}>
                              {item.name}
                            </span>
                          </div>
                          <div className="pending-item-details tabular-nums">
                            <span className="pending-qty-badge">
                              Cant: {formatNumber(item.quantity)}
                            </span>
                            {itemTotalPrice > 0 && (
                              <span className="pending-price-badge">
                                {formatMoney(itemTotalPrice)}
                              </span>
                            )}
                            <span className="pending-cat-badge">{item.category || 'General'}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn-remove-pending"
                          data-id={item.id}
                          title="Eliminar producto"
                          aria-label={`Eliminar ${item.name}`}
                          onClick={() => onDeleteItem(item.id)}
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>

                      <div className="pending-assign-row">
                        <select
                          className="pending-assign-select"
                          data-id={item.id}
                          aria-label={`Elegir comercio para ${item.name}`}
                          value={pendingAssignMap[item.id] || ''}
                          onChange={(e) =>
                            setPendingAssignMap({
                              ...pendingAssignMap,
                              [item.id]: e.target.value,
                            })
                          }
                        >
                          <option value="" disabled>
                            Elegir comercio...
                          </option>
                          {distinctLocations.map((store) => (
                            <option key={store} value={store}>
                              {store}
                            </option>
                          ))}
                          <option value="__new_store__">+ Nuevo comercio...</option>
                        </select>
                        {pendingAssignMap[item.id] === '__new_store__' && (
                          <input
                            type="text"
                            className="pending-custom-store-input"
                            placeholder="Nombre del comercio..."
                            value={pendingCustomStoreMap[item.id] || ''}
                            onChange={(e) =>
                              setPendingCustomStoreMap({
                                ...pendingCustomStoreMap,
                                [item.id]: e.target.value,
                              })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleAssignPending(item.id);
                            }}
                          />
                        )}
                        <button
                          type="button"
                          className="btn-assign-arrow"
                          data-id={item.id}
                          title="Asignar y guardar en este comercio"
                          aria-label={`Asignar ${item.name} al comercio seleccionado`}
                          disabled={
                            !pendingAssignMap[item.id] ||
                            (pendingAssignMap[item.id] === '__new_store__' &&
                              !(pendingCustomStoreMap[item.id] || '').trim())
                          }
                          onClick={() => handleAssignPending(item.id)}
                        >
                          <ArrowRight size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Lista de compras agrupada por ubicación */}
        <div
          id="shoppingListContainer"
          className={`shopping-list-container ${layoutMode === 'grid' ? 'view-grid' : ''}`}
          role="region"
          aria-live="polite"
          aria-label="Lista de compras agrupada por ubicación"
        >
          {groupedItems.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon-wrap" aria-hidden="true">
                <Package size={44} className="empty-icon" aria-hidden="true" />
              </div>
              <h3>
                {items.length > 0
                  ? 'No hay comercios que coincidan con el filtro'
                  : 'Tu lista está vacía'}
              </h3>
              <p>
                {items.length > 0
                  ? shoppingMode
                    ? 'Todos los productos visibles están completados o filtrados. Puedes desactivar Modo Súper o limpiar los filtros.'
                    : 'Prueba desactivando "Ocultar 0 pendientes", "Ocultar Comprados" o limpiando los filtros activos.'
                  : 'Agrega productos usando el formulario superior o escanea un ticket para comenzar a organizarte.'}
              </p>
              {hasActiveFilters && items.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => {
                    setActiveFilterChip('__ALL__');
                    setSearchQuery('');
                  }}
                >
                  <X size={14} aria-hidden="true" />
                  <span>Limpiar filtros activos</span>
                </button>
              )}
            </div>
          ) : (
            groupedItems.map((group, groupIdx) => {
              const isCollapsed = isGroupCollapsed(group.location);
              const isDragging = draggedLocation === group.location;
              const isDragOver = dragOverLocation === group.location;
              const isQuickAddOpen = quickAddStore === group.location;

              return (
                <StoreGroupCard
                  key={group.location}
                  group={group}
                  groupIdx={groupIdx}
                  totalGroups={groupedItems.length}
                  isCollapsed={isCollapsed}
                  isDragging={isDragging}
                  isDragOver={isDragOver}
                  isQuickAddOpen={isQuickAddOpen}
                  editingId={editingId}
                  catalogProducts={catalogProducts}
                  findItemById={findItemById}
                  onToggleGroupCollapse={onToggleGroupCollapse}
                  onToggleCardQuickAdd={handleToggleCardQuickAdd}
                  onCloseCardQuickAdd={handleCloseCardQuickAdd}
                  onAddItem={onAddItem}
                  onUpdateItem={onUpdateItem}
                  onResetStoreCompleted={onResetStoreCompleted}
                  onReorderLocation={onReorderLocation}
                  onStoreDragStart={handleStoreDragStart}
                  onStoreDragOver={handleStoreDragOver}
                  onStoreDrop={handleStoreDrop}
                  onStoreDragEnd={handleStoreDragEnd}
                  onToggleCompleted={onToggleCompleted}
                  onStartEditing={startEditing}
                  onSaveEditing={saveEditing}
                  onCancelEditing={cancelEditing}
                  onStepQuantity={handleStepQuantity}
                  onResetItem={onResetItem}
                  onDeleteItem={onDeleteItem}
                  onOpenPriceHistory={onOpenPriceHistory}
                />
              );
            })
          )}
        </div>

        {/* Resumen exclusivo para impresión / guardado en PDF */}
        <div id="printListSummary" className="print-list-summary" aria-hidden="true">
          <div className="print-summary-content">
            <span className="print-summary-title">Total Estimado de Compra:</span>
            <span id="printGrandTotalValue" className="print-summary-value tabular-nums">
              {formatMoney(grandTotalPending)}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
});
ListView.displayName = 'ListView';
