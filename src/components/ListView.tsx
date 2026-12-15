import React, { useState, useMemo, useDeferredValue, useCallback, useRef, useEffect, Suspense } from 'react';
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
  ArrowUpDown,
  Navigation,
  Store,
} from 'lucide-react';
import { ShoppingItem, ListSortOrder, RouteOrigin } from '../types';
import { getCategoryIcon } from '../utils/categoryIcons';
import { isPendingLocationName, normalizeLocKey } from '../utils/locations';
import { computePriceTrend } from '../utils/priceInsights';
import {
  loadStoredHideEmptyStores,
  saveStoredHideEmptyStores,
  loadStoredSuperMode,
  saveStoredSuperMode,
  loadStoredListSortOrder,
  saveStoredListSortOrder,
  loadStoredCoordinates,
  saveStoreCoordinate,
  normalizeStoreKey,
  formatSkuCode,
  getNextSequentialSku,
} from '../utils/storage';
import { formatMoney, formatNumber, parseLocaleNumber } from '../utils/formatters';
import {
  getTodayFullDate,
  getTodayDayMonth,
  getTomorrowFullDate,
  isItemScheduledForToday,
  isItemScheduledForTomorrow,
  isItemScheduledForNextWeek,
  formatShortDayMonth,
} from '../utils/plannedDates';

const TodayRouteSidePanel = React.lazy(() =>
  import('./TodayRouteSidePanel').then((m) => ({ default: m.TodayRouteSidePanel }))
);

const TodayPanelFallback: React.FC = () => (
  <aside
    className="today-side-panel today-side-panel-skeleton"
    role="status"
    aria-live="polite"
    aria-label="Cargando panel de ruta diaria"
  >
    <div className="today-panel-header">
      <div className="skeleton-block skeleton-line-md" />
    </div>
    <div className="skeleton-panel">
      <div className="skeleton-block skeleton-line-sm" />
      <div className="skeleton-block skeleton-panel-body" />
    </div>
    <span className="sr-only">Cargando ruta del día...</span>
  </aside>
);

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
  origin?: RouteOrigin;
  theme?: 'light' | 'dark';
  coordsVersion?: number;
  onCoordsUpdated?: () => void;
  onEditStoreLocation?: (storeName: string) => void;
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

export interface FilterDropdownOption {
  id: string;
  label: string;
  searchText: string;
  count?: number;
  badge?: string;
  group?: string;
}

export interface ListMultiFilters {
  productFilters: string[];
  storeFilters: string[];
}

export function matchesMultiSelectFilters(
  item: ShoppingItem,
  filters: ListMultiFilters
): boolean {
  const { productFilters, storeFilters } = filters;

  if (storeFilters.length > 0) {
    const storeSet = new Set(storeFilters);
    const isPendingLoc = isPendingLocationName(item.location);
    const locKey = normalizeLocKey((item.location && item.location.trim()) || 'General');
    const storeMatch =
      (isPendingLoc && storeSet.has('__PENDING_STORE__')) ||
      (!isPendingLoc && storeSet.has(locKey));
    if (!storeMatch) return false;
  }

  if (productFilters.length > 0) {
    let requirePending = false;
    let requireUnpriced = false;
    const selectedCats = new Set<string>();
    const selectedProdNames = new Set<string>();

    for (const token of productFilters) {
      if (token === 'status:pending') requirePending = true;
      else if (token === 'status:unpriced') requireUnpriced = true;
      else if (token.startsWith('cat:')) selectedCats.add(token.slice(4));
      else if (token.startsWith('prod:')) selectedProdNames.add(token.slice(5));
    }

    if (requirePending && item.completed) return false;
    if (requireUnpriced && (Number(item.unitPrice) || 0) > 0) return false;

    if (selectedCats.size > 0 || selectedProdNames.size > 0) {
      const itemCat = (item.category && item.category.trim()) || 'General';
      const itemNormName = normalizeLocKey(item.name || '');
      const matchesCat = selectedCats.has(itemCat);
      const matchesProd = selectedProdNames.has(itemNormName);
      if (!matchesCat && !matchesProd) return false;
    }
  }

  return true;
}

interface MultiSelectFilterDropdownProps {
  id: string;
  label: string;
  icon: React.ReactNode;
  placeholder: string;
  options: FilterDropdownOption[];
  selectedIds: string[];
  onToggleOption: (optionId: string) => void;
  onSelectMany: (optionIds: string[]) => void;
  onClear: () => void;
}

const MultiSelectFilterDropdown: React.FC<MultiSelectFilterDropdownProps> = React.memo(
  ({
    id,
    label,
    icon,
    placeholder,
    options,
    selectedIds,
    onToggleOption,
    onSelectMany,
    onClear,
  }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [query, setQuery] = useState('');
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      return () => {
        if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      };
    }, []);

    useEffect(() => {
      if (!isOpen) return;
      const handlePointerDownOutside = (e: PointerEvent) => {
        if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
          setIsOpen(false);
          setQuery('');
        }
      };
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setIsOpen(false);
          setQuery('');
        }
      };
      document.addEventListener('pointerdown', handlePointerDownOutside);
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        document.removeEventListener('pointerdown', handlePointerDownOutside);
        document.removeEventListener('keydown', handleKeyDown);
      };
    }, [isOpen]);

    const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

    const filteredOptions = useMemo(() => {
      const q = normalizeLocKey(query);
      if (!q) return options;
      const tokens = q.split(/\s+/).filter(Boolean);
      return options.filter((opt) => tokens.every((tok) => opt.searchText.includes(tok)));
    }, [options, query]);

    const uncheckedVisibleIds = useMemo(
      () => filteredOptions.filter((opt) => !selectedSet.has(opt.id)).map((opt) => opt.id),
      [filteredOptions, selectedSet]
    );

    const handleToggleOpen = () => {
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
      if (isOpen) {
        setIsOpen(false);
        setQuery('');
      } else {
        setIsOpen(true);
        setQuery('');
        focusTimerRef.current = setTimeout(() => {
          focusTimerRef.current = null;
          inputRef.current?.focus();
        }, 15);
      }
    };

    const hasSelections = selectedIds.length > 0;
    let lastGroup: string | undefined;

    return (
      <div
        ref={wrapRef}
        className={`filter-dropdown-wrap ${isOpen ? 'is-open' : ''}`}
      >
        <button
          type="button"
          id={id}
          className={`category-chip filter-dropdown-trigger ${
            hasSelections ? 'category-chip-active' : ''
          }`}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-label={`Filtrar por ${label}${
            hasSelections ? ` (${selectedIds.length} seleccionados)` : ''
          }`}
          onClick={handleToggleOpen}
        >
          {icon}
          <span>{label}</span>
          {hasSelections && (
            <span className="filter-dropdown-badge tabular-nums">{selectedIds.length}</span>
          )}
          <ChevronDown
            size={14}
            className={`filter-dropdown-caret ${isOpen ? 'is-open' : ''}`}
            aria-hidden="true"
          />
        </button>

        {isOpen && (
          <div
            className="filter-dropdown-popover"
            role="dialog"
            aria-label={`Opciones de filtro por ${label}`}
          >
            <div className="filter-dropdown-search-box">
              <Search size={13} className="filter-dropdown-search-icon" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                className="filter-dropdown-search-input"
                placeholder={placeholder}
                aria-label={placeholder}
                autoComplete="off"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="filter-dropdown-search-clear"
                  aria-label="Limpiar búsqueda del desplegable"
                  title="Limpiar"
                  onClick={() => {
                    setQuery('');
                    inputRef.current?.focus();
                  }}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="filter-dropdown-actions">
              <span className="filter-dropdown-summary tabular-nums">
                {hasSelections
                  ? `${formatNumber(selectedIds.length, 0)} ${
                      selectedIds.length === 1 ? 'tildado' : 'tildados'
                    }`
                  : `${formatNumber(filteredOptions.length, 0)} ${
                      filteredOptions.length === 1 ? 'opción' : 'opciones'
                    }`}
              </span>
              <div className="filter-dropdown-action-btns">
                {uncheckedVisibleIds.length > 0 && (
                  <button
                    type="button"
                    className="filter-dropdown-action-link"
                    onClick={() => onSelectMany(uncheckedVisibleIds)}
                  >
                    Tildar visibles
                  </button>
                )}
                {hasSelections && (
                  <button
                    type="button"
                    className="filter-dropdown-action-link is-clear"
                    onClick={onClear}
                  >
                    Limpiar
                  </button>
                )}
              </div>
            </div>

            <div className="filter-dropdown-list">
              {filteredOptions.length === 0 ? (
                <div className="filter-dropdown-empty">
                  Sin coincidencias para &ldquo;{query.trim()}&rdquo;
                </div>
              ) : (
                filteredOptions.map((opt) => {
                  const isChecked = selectedSet.has(opt.id);
                  const showGroupHeader = Boolean(opt.group && opt.group !== lastGroup);
                  if (opt.group) lastGroup = opt.group;
                  return (
                    <React.Fragment key={opt.id}>
                      {showGroupHeader && (
                        <div className="filter-dropdown-group-title">{opt.group}</div>
                      )}
                      <label
                        className={`filter-dropdown-option ${isChecked ? 'is-checked' : ''}`}
                      >
                        <input
                          type="checkbox"
                          className="filter-dropdown-checkbox"
                          checked={isChecked}
                          onChange={() => onToggleOption(opt.id)}
                        />
                        {opt.badge && (
                          <span className="item-sku-code filter-opt-sku tabular-nums">
                            {opt.badge}
                          </span>
                        )}
                        <span className="filter-opt-label" title={opt.label}>
                          {opt.label}
                        </span>
                        {opt.count !== undefined && (
                          <span className="filter-opt-count tabular-nums">
                            ({formatNumber(opt.count, 0)})
                          </span>
                        )}
                      </label>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    );
  }
);
MultiSelectFilterDropdown.displayName = 'MultiSelectFilterDropdown';

interface DateOptionItem {
  value: string;
  label: string;
}

function buildQuickPurchaseDateOptions(): DateOptionItem[] {
  const now = new Date();
  const options: DateOptionItem[] = [];
  for (let offset = 0; offset <= 8; offset++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    const fullVal = `${dd}/${mm}/${yyyy}`;
    const shortDM = `${dd}/${mm}`;
    if (offset === 0) {
      options.push({ value: fullVal, label: `HOY (${shortDM})` });
    } else if (offset === 1) {
      options.push({ value: fullVal, label: `Mañana (${shortDM})` });
    } else {
      options.push({ value: fullVal, label: shortDM });
    }
  }
  return options;
}

interface ProductPurchaseDateSelectProps {
  item: ShoppingItem;
  onChangeDate: (newDate: string) => void;
  compact?: boolean;
}

const ProductPurchaseDateSelect: React.FC<ProductPurchaseDateSelectProps> = React.memo(({
  item,
  onChangeDate,
  compact = false,
}) => {
  const dateInputRef = useRef<HTMLInputElement>(null);
  const baseOptions = useMemo(() => buildQuickPurchaseDateOptions(), []);
  const todayFull = getTodayFullDate();
  const todayDM = getTodayDayMonth();

  const rawCurrent = (item.plannedDate || '').trim();
  const isTodaySelected = isItemScheduledForToday(item);
  const normalizedValue = isTodaySelected ? todayFull : rawCurrent;

  const hasCustomValue =
    Boolean(normalizedValue) && !baseOptions.some((o) => o.value === normalizedValue);

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (val === '__custom__') {
      if (dateInputRef.current) {
        if (typeof dateInputRef.current.showPicker === 'function') {
          try {
            dateInputRef.current.showPicker();
            return;
          } catch {
            // Fallback
          }
        }
        dateInputRef.current.focus();
        dateInputRef.current.click();
      }
      return;
    }
    onChangeDate(val);
  };

  const handleNativeDatePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const iso = e.target.value;
    if (!iso) return;
    const parts = iso.split('-');
    if (parts.length === 3) {
      const formatted = `${parts[2]}/${parts[1]}/${parts[0]}`;
      onChangeDate(formatted);
    }
  };

  return (
    <div
      className={`product-date-select-wrap ${compact ? 'is-compact' : ''} ${
        isTodaySelected ? 'is-today' : normalizedValue ? 'has-date' : 'no-date'
      }`}
      onClick={(e) => e.stopPropagation()}
      title={
        isTodaySelected
          ? `Programado para comprar HOY (${todayDM}) — Visible en el mapa de hoy a la derecha`
          : normalizedValue
          ? `Fecha de compra programada: ${formatShortDayMonth(normalizedValue)}`
          : 'Seleccionar fecha de compra (HOY o Día/Mes)'
      }
    >
      <Calendar size={compact ? 11 : 12} className="product-date-select-icon" aria-hidden="true" />
      <select
        className="product-date-select tabular-nums"
        aria-label={`Fecha de compra para ${item.name}`}
        value={normalizedValue}
        onChange={handleSelectChange}
      >
        <option value="">Sin fecha</option>
        {baseOptions.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
        {hasCustomValue && (
          <option value={normalizedValue}>{formatShortDayMonth(normalizedValue)}</option>
        )}
        <option value="__custom__">Elegir fecha...</option>
      </select>
      <input
        ref={dateInputRef}
        type="date"
        className="product-date-hidden-picker"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleNativeDatePicked}
      />
    </div>
  );
});
ProductPurchaseDateSelect.displayName = 'ProductPurchaseDateSelect';

interface ProductStoreSelectProps {
  item: ShoppingItem;
  stores: string[];
  onChangeStore: (newStore: string) => void;
  compact?: boolean;
}

const ProductStoreSelect: React.FC<ProductStoreSelectProps> = React.memo(({
  item,
  stores,
  onChangeStore,
  compact = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDownOutside = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setFilterText('');
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
    };
  }, [isOpen]);

  const currentStore = (item.location && item.location.trim()) || 'General';

  const filteredStores = useMemo(() => {
    const q = normalizeLocKey(filterText);
    const allCandidates = Array.from(new Set([...stores, 'Por averiguar']));
    if (!q) return allCandidates;

    return allCandidates
      .filter((s) => normalizeLocKey(s).includes(q))
      .sort((a, b) => {
        const na = normalizeLocKey(a);
        const nb = normalizeLocKey(b);
        const sa = na.startsWith(q);
        const sb = nb.startsWith(q);
        if (sa && !sb) return -1;
        if (!sa && sb) return 1;
        return na.localeCompare(nb, 'es');
      });
  }, [stores, filterText]);

  const trimmedQuery = filterText.trim();
  const exactMatchExists = useMemo(() => {
    if (!trimmedQuery) return true;
    const normQ = normalizeLocKey(trimmedQuery);
    return (
      stores.some((s) => normalizeLocKey(s) === normQ) ||
      normQ === normalizeLocKey('Por averiguar')
    );
  }, [stores, trimmedQuery]);

  const handleOpenToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    if (isOpen) {
      setIsOpen(false);
      setFilterText('');
    } else {
      setIsOpen(true);
      setFilterText('');
      setHighlightIdx(0);
      focusTimerRef.current = setTimeout(() => {
        focusTimerRef.current = null;
        inputRef.current?.focus();
      }, 20);
    }
  };

  const handlePickStore = (targetStore: string) => {
    const clean = targetStore.trim();
    setIsOpen(false);
    setFilterText('');
    if (clean && normalizeLocKey(clean) !== normalizeLocKey(currentStore)) {
      onChangeStore(clean);
    }
  };

  return (
    <div
      ref={wrapRef}
      className={`product-store-select-wrap ${compact ? 'is-compact' : ''} ${
        isOpen ? 'is-open' : ''
      }`}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => {
        if (wrapRef.current && !wrapRef.current.contains(e.relatedTarget as Node)) {
          setIsOpen(false);
          setFilterText('');
        }
      }}
    >
      <button
        type="button"
        className="product-store-select-btn"
        onClick={handleOpenToggle}
        title={`Cambiar lugar de "${item.name}" (actual: ${currentStore})`}
        aria-label={`Cambiar lugar de ${item.name}`}
        aria-expanded={isOpen}
      >
        <MapPin size={compact ? 11 : 12} className="product-store-select-icon" aria-hidden="true" />
        <span className="product-store-select-label">{currentStore}</span>
        <ChevronDown size={compact ? 11 : 12} className="product-store-select-caret" aria-hidden="true" />
      </button>

      {isOpen && (
        <div className="product-store-popover" role="dialog" aria-label="Cambiar comercio">
          <div className="product-store-search-box">
            <Search size={12} className="product-store-search-icon" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              className="product-store-search-input"
              placeholder="Buscar o nuevo local..."
              aria-label={`Buscar o crear nuevo local para ${item.name}`}
              value={filterText}
              onChange={(e) => {
                setFilterText(e.target.value);
                setHighlightIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsOpen(false);
                  setFilterText('');
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  const maxLen = filteredStores.length + (!exactMatchExists ? 1 : 0);
                  if (maxLen > 0) setHighlightIdx((prev) => (prev + 1) % maxLen);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  const maxLen = filteredStores.length + (!exactMatchExists ? 1 : 0);
                  if (maxLen > 0) setHighlightIdx((prev) => (prev <= 0 ? maxLen - 1 : prev - 1));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  if (filteredStores.length > 0 && highlightIdx < filteredStores.length) {
                    handlePickStore(filteredStores[highlightIdx]);
                  } else if (trimmedQuery) {
                    handlePickStore(trimmedQuery);
                  }
                }
              }}
            />
          </div>

          <div className="product-store-options-list" role="listbox">
            {filteredStores.map((st, idx) => {
              const isCurrent = normalizeLocKey(st) === normalizeLocKey(currentStore);
              const isHighlighted = highlightIdx === idx;
              return (
                <button
                  key={st}
                  type="button"
                  role="option"
                  aria-selected={isCurrent}
                  className={`product-store-option ${isCurrent ? 'is-current' : ''} ${
                    isHighlighted ? 'is-highlighted' : ''
                  }`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                  }}
                  onClick={() => handlePickStore(st)}
                >
                  <MapPin size={12} className="opt-pin" aria-hidden="true" />
                  <span className="opt-name">{st}</span>
                  {isCurrent && <Check size={12} className="opt-check" aria-hidden="true" />}
                </button>
              );
            })}

            {!exactMatchExists && trimmedQuery && (
              <button
                type="button"
                role="option"
                aria-selected={false}
                className={`product-store-option is-create-new ${
                  highlightIdx === filteredStores.length ? 'is-highlighted' : ''
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                }}
                onClick={() => handlePickStore(trimmedQuery)}
              >
                <Plus size={12} className="opt-pin" aria-hidden="true" />
                <span className="opt-name">Enviar a &ldquo;{trimmedQuery}&rdquo;</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
ProductStoreSelect.displayName = 'ProductStoreSelect';

function getSavedAddressForStore(locName: string): string {
  const clean = (locName || '').trim();
  if (!clean || isPendingLocationName(clean) || clean.toLowerCase() === 'general') {
    return '';
  }
  const coordsMap = loadStoredCoordinates();
  const key = normalizeStoreKey(clean);
  const entry = coordsMap[key] || coordsMap[clean.toLowerCase()];
  return entry?.address || '';
}

function getEffectiveItemActivityTime(item: ShoppingItem): number {
  return Math.max(Number(item.timestamp || 0), Number(item.updatedAt || 0));
}

function compareItemsByLoadDateDesc(a: ShoppingItem, b: ShoppingItem): number {
  const todayA = !a.completed && isItemScheduledForToday(a);
  const todayB = !b.completed && isItemScheduledForToday(b);

  const actA = getEffectiveItemActivityTime(a);
  const actB = getEffectiveItemActivityTime(b);

  if (todayA !== todayB) {
    const now = Date.now();
    const aIsRecentSession = now - actA < 1000 * 60 * 60 * 12;
    const bIsRecentSession = now - actB < 1000 * 60 * 60 * 12;

    if (todayA && !bIsRecentSession) return -1;
    if (todayB && !aIsRecentSession) return 1;
  }

  if (Math.abs(actA - actB) > 500) {
    return actB - actA;
  }

  if (todayA !== todayB) {
    return todayA ? -1 : 1;
  }

  const seqA = Number(a.seqNumber || 0);
  const seqB = Number(b.seqNumber || 0);
  if (seqA !== seqB) {
    return seqB - seqA;
  }
  return a.name.localeCompare(b.name, 'es');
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
          aria-label="Nombre del producto"
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
        <input
          type="text"
          inputMode="decimal"
          className="edit-input-qty"
          value={qty}
          placeholder="Cant."
          aria-label="Cantidad"
          onChange={(e) => setQty(e.target.value)}
        />
        <input
          type="text"
          inputMode="decimal"
          className="edit-input-price"
          value={price}
          placeholder="Precio unit."
          aria-label="Precio unitario"
          onChange={(e) => setPrice(e.target.value)}
        />
        <input
          type="text"
          className="edit-input-loc"
          value={loc}
          placeholder="Lugar"
          aria-label="Lugar o comercio"
          list="location-suggestions"
          onChange={(e) => setLoc(e.target.value)}
        />
        <input
          type="text"
          className="edit-input-cat"
          value={cat}
          placeholder="Categoría"
          aria-label="Categoría"
          list="category-suggestions"
          onChange={(e) => setCat(e.target.value)}
        />
        <input
          type="text"
          className="edit-input-cat"
          value={date}
          placeholder="Fecha compra (DD/MM/AAAA)"
          aria-label="Fecha de compra"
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
          <Check size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn-cancel-edit"
          title="Cancelar"
          aria-label="Cancelar edición"
          onClick={onCancel}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
ItemEditRow.displayName = 'ItemEditRow';

export interface ItemRowProps {
  item: ShoppingItem;
  isEditing: boolean;
  distinctLocations: string[];
  onSaveEditing: (id: string, updates: Partial<ShoppingItem>) => void;
  onCancelEditing: () => void;
  onToggleCompleted: (id: string) => void;
  onStartEditing: (item: ShoppingItem) => void;
  onStepQuantity: (item: ShoppingItem, delta: number) => void;
  onResetItem: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onProductDateChange: (item: ShoppingItem, newDate: string) => void;
  onMoveItemToStore: (item: ShoppingItem, newStore: string) => void;
  onOpenPriceHistory?: (item: ShoppingItem) => void;
}

export const ItemRow = React.memo<ItemRowProps>(
  ({
    item,
    isEditing,
    distinctLocations,
    onSaveEditing,
    onCancelEditing,
    onToggleCompleted,
    onStartEditing,
    onStepQuantity,
    onResetItem,
    onDeleteItem,
    onProductDateChange,
    onMoveItemToStore,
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
          <div className="item-identity">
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
          </div>

          <div className="item-meta-controls">
            <ProductPurchaseDateSelect
              item={item}
              onChangeDate={(newDate) => onProductDateChange(item, newDate)}
            />

            <ProductStoreSelect
              item={item}
              stores={distinctLocations}
              onChangeStore={(newStore) => onMoveItemToStore(item, newStore)}
            />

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
    if (prevProps.distinctLocations !== nextProps.distinctLocations) return false;
    if (prevProps.onProductDateChange !== nextProps.onProductDateChange) return false;
    if (prevProps.onMoveItemToStore !== nextProps.onMoveItemToStore) return false;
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
  onPromoteStoreToTop?: (storeName: string) => void;
  onCancel: () => void;
}

export const CardQuickAddForm: React.FC<CardQuickAddFormProps> = React.memo(({
  storeName,
  catalogProducts,
  findItemById,
  onAddItem,
  onUpdateItem,
  onPromoteStoreToTop,
  onCancel,
}) => {
  const [quickAddName, setQuickAddName] = useState('');
  const [quickAddQty, setQuickAddQty] = useState('1');
  const [quickAddPrice, setQuickAddPrice] = useState('');
  const [quickAddCat, setQuickAddCat] = useState('');
  const [quickAddSelectedExisting, setQuickAddSelectedExisting] = useState<CatalogProductSuggestion | null>(null);
  const [showQuickAddSuggestions, setShowQuickAddSuggestions] = useState(false);
  const [quickAddHighlightedIndex, setQuickAddHighlightedIndex] = useState(-1);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) {
        clearTimeout(blurTimerRef.current);
      }
    };
  }, []);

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
        const now = Date.now();
        if (targetInList.completed) {
          onUpdateItem(targetInList.id, {
            completed: false,
            quantity: finalQty,
            unitPrice: finalPrice > 0 ? finalPrice : targetInList.unitPrice,
            location: storeName,
            category: finalCat !== 'General' ? finalCat : targetInList.category,
            timestamp: now,
          });
        } else {
          const updatedQty = Math.round(((targetInList.quantity || 1) + finalQty) * 1000) / 1000;
          onUpdateItem(targetInList.id, {
            quantity: updatedQty,
            unitPrice: finalPrice > 0 ? finalPrice : targetInList.unitPrice,
            location: storeName,
            category: finalCat !== 'General' ? finalCat : targetInList.category,
            timestamp: now,
          });
        }
        onPromoteStoreToTop?.(storeName);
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

    onPromoteStoreToTop?.(storeName);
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
            aria-label={`Nombre del producto para ${storeName}`}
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
              if (blurTimerRef.current) {
                clearTimeout(blurTimerRef.current);
                blurTimerRef.current = null;
              }
              if (quickAddName.trim()) setShowQuickAddSuggestions(true);
            }}
            onBlur={() => {
              if (blurTimerRef.current) {
                clearTimeout(blurTimerRef.current);
              }
              blurTimerRef.current = setTimeout(() => {
                blurTimerRef.current = null;
                setShowQuickAddSuggestions(false);
              }, 200);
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
          aria-label={`Cantidad para ${storeName}`}
          value={quickAddQty}
          onChange={(e) => setQuickAddQty(e.target.value)}
        />

        <input
          type="text"
          inputMode="decimal"
          className="card-quick-input-price"
          placeholder="$ Precio"
          aria-label={`Precio unitario para ${storeName}`}
          value={quickAddPrice}
          onChange={(e) => setQuickAddPrice(e.target.value)}
        />

        <button
          type="submit"
          className="btn btn-primary btn-sm btn-card-quick-submit"
          title="Añadir a este comercio"
          aria-label={`Añadir producto a ${storeName}`}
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

const EMPTY_STORE_ITEMS: ShoppingItem[] = [];

interface StoreInlineSearchAddProps {
  storeName: string;
  storeAllItems: ShoppingItem[];
  catalogProducts: CatalogProductSuggestion[];
  getCatalogProducts?: () => CatalogProductSuggestion[];
  onOpenChange?: (storeName: string, isOpen: boolean) => void;
  findItemById: (id: string) => ShoppingItem | undefined;
  onAddItem: (item: Omit<ShoppingItem, 'id' | 'timestamp' | 'updatedAt'>) => void;
  onUpdateItem: (id: string, updates: Partial<ShoppingItem>) => void;
  onStepQuantity: (item: ShoppingItem, delta: number) => void;
  onPromoteStoreToTop: (storeName: string) => void;
}

const StoreInlineSearchAdd: React.FC<StoreInlineSearchAddProps> = React.memo(({
  storeName,
  storeAllItems,
  catalogProducts,
  getCatalogProducts,
  onOpenChange,
  findItemById,
  onAddItem,
  onUpdateItem,
  onStepQuantity,
  onPromoteStoreToTop,
}) => {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDownOutside = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
    };
  }, [isOpen]);

  const flashFeedback = useCallback((msg: string) => {
    setFeedback(msg);
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, 2200);
  }, []);

  const trimmedQuery = query.trim();
  const normQuery = useMemo(() => normalizeLocKey(trimmedQuery), [trimmedQuery]);
  const cleanSkuQuery = normQuery.replace(/^#/, '');
  const normStoreKey = useMemo(() => normalizeLocKey(storeName), [storeName]);

  const storeMatches = useMemo(() => {
    if (!normQuery) return [];
    return storeAllItems
      .filter((it) => {
        const normName = normalizeLocKey(it.name);
        const skuFull = (it.skuCode || formatSkuCode(it.seqNumber || 1)).toLowerCase();
        const skuDigits = skuFull.replace('#', '');
        return (
          normName.includes(normQuery) ||
          skuFull.includes(normQuery) ||
          (cleanSkuQuery.length > 0 && skuDigits.includes(cleanSkuQuery))
        );
      })
      .sort((a, b) => {
        const na = normalizeLocKey(a.name);
        const nb = normalizeLocKey(b.name);
        const exactA = na === normQuery;
        const exactB = nb === normQuery;
        if (exactA !== exactB) return exactA ? -1 : 1;
        const startsA = na.startsWith(normQuery);
        const startsB = nb.startsWith(normQuery);
        if (startsA !== startsB) return startsA ? -1 : 1;
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return na.localeCompare(nb, 'es');
      })
      .slice(0, 6);
  }, [storeAllItems, normQuery, cleanSkuQuery]);

  const hasExactStoreMatch = useMemo(() => {
    if (!normQuery) return false;
    return storeAllItems.some((it) => normalizeLocKey(it.name) === normQuery);
  }, [storeAllItems, normQuery]);

  const otherStoreMatches = useMemo(() => {
    if (!normQuery || !isOpen) return [];
    const activeCatalog = getCatalogProducts ? getCatalogProducts() : catalogProducts;
    const storeNamesSet = new Set(storeMatches.map((m) => normalizeLocKey(m.name)));
    return activeCatalog
      .filter((prod) => {
        if (normalizeLocKey(prod.location) === normStoreKey) return false;
        if (storeNamesSet.has(prod.normName)) return false;
        const skuFull = prod.skuCode.toLowerCase();
        const skuDigits = skuFull.replace('#', '');
        return (
          prod.normName.includes(normQuery) ||
          skuFull.includes(normQuery) ||
          (cleanSkuQuery.length > 0 && skuDigits.includes(cleanSkuQuery))
        );
      })
      .slice(0, 3);
  }, [isOpen, getCatalogProducts, catalogProducts, storeMatches, normStoreKey, normQuery, cleanSkuQuery]);

  const canCreateNew = trimmedQuery.length > 0 && !hasExactStoreMatch;

  type DropdownAction =
    | { kind: 'create' }
    | { kind: 'store'; item: ShoppingItem }
    | { kind: 'other'; suggestion: CatalogProductSuggestion };

  const actions = useMemo<DropdownAction[]>(() => {
    const list: DropdownAction[] = [];
    if (storeMatches.length === 0 && canCreateNew) {
      list.push({ kind: 'create' });
    }
    storeMatches.forEach((item) => list.push({ kind: 'store', item }));
    if (storeMatches.length > 0 && canCreateNew) {
      list.push({ kind: 'create' });
    }
    otherStoreMatches.forEach((suggestion) => list.push({ kind: 'other', suggestion }));
    return list;
  }, [storeMatches, canCreateNew, otherStoreMatches]);

  const handleCreateNew = useCallback(() => {
    if (!trimmedQuery) return;
    onAddItem({
      name: trimmedQuery,
      quantity: 1,
      unitPrice: 0,
      location: storeName,
      category: 'General',
      completed: false,
    });
    onPromoteStoreToTop(storeName);
    setQuery('');
    setIsOpen(false);
    setHighlightIdx(0);
    flashFeedback('✓ Agregado');
  }, [trimmedQuery, onAddItem, storeName, onPromoteStoreToTop, flashFeedback]);

  const handleSelectStoreItem = useCallback(
    (item: ShoppingItem) => {
      if (item.completed) {
        onUpdateItem(item.id, {
          completed: false,
          timestamp: Date.now(),
        });
        onPromoteStoreToTop(storeName);
        flashFeedback('✓ Reactivado');
      } else {
        onStepQuantity(item, 1);
        onPromoteStoreToTop(storeName);
        flashFeedback('✓ +1 un.');
      }
      setQuery('');
      setIsOpen(false);
      setHighlightIdx(0);
    },
    [onUpdateItem, onStepQuantity, onPromoteStoreToTop, storeName, flashFeedback]
  );

  const handleBringOtherItem = useCallback(
    (sug: CatalogProductSuggestion) => {
      const targetInList = findItemById(sug.id);
      if (targetInList) {
        onUpdateItem(targetInList.id, {
          location: storeName,
          completed: false,
          timestamp: Date.now(),
        });
      } else {
        onAddItem({
          name: sug.name,
          quantity: 1,
          unitPrice: sug.unitPrice || 0,
          location: storeName,
          category: sug.category || 'General',
          completed: false,
        });
      }
      onPromoteStoreToTop(storeName);
      setQuery('');
      setIsOpen(false);
      setHighlightIdx(0);
      flashFeedback('✓ Traído aquí');
    },
    [findItemById, onUpdateItem, onAddItem, storeName, onPromoteStoreToTop, flashFeedback]
  );

  const executeAction = useCallback(
    (action: DropdownAction | undefined) => {
      if (!action) return;
      if (action.kind === 'create') handleCreateNew();
      else if (action.kind === 'store') handleSelectStoreItem(action.item);
      else handleBringOtherItem(action.suggestion);
    },
    [handleCreateNew, handleSelectStoreItem, handleBringOtherItem]
  );

  const showDropdown = isOpen && trimmedQuery.length > 0;
  const prevShowDropdownRef = useRef(false);

  useEffect(() => {
    if (prevShowDropdownRef.current !== showDropdown) {
      prevShowDropdownRef.current = showDropdown;
      onOpenChange?.(storeName, showDropdown);
    }
  }, [showDropdown, storeName, onOpenChange]);

  useEffect(() => {
    return () => {
      if (prevShowDropdownRef.current) {
        prevShowDropdownRef.current = false;
        onOpenChange?.(storeName, false);
      }
    };
  }, [storeName, onOpenChange]);

  let runningIdx = 0;

  return (
    <div
      ref={wrapRef}
      className={`store-inline-search-wrap ${showDropdown ? 'is-open' : ''}`}
      draggable={false}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onBlur={(e) => {
        if (wrapRef.current && !wrapRef.current.contains(e.relatedTarget as Node)) {
          setIsOpen(false);
        }
      }}
    >
      <div className="store-inline-search-box">
        <Search size={13} className="store-inline-search-icon" aria-hidden="true" />
        <input
          type="text"
          className="store-inline-search-input"
          placeholder={`Buscar o agregar en ${storeName}...`}
          aria-label={`Buscar si un producto ya existe en ${storeName} o agregarlo`}
          autoComplete="off"
          value={query}
          onFocus={() => {
            if (query.trim().length > 0) setIsOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(e.target.value.trim().length > 0);
            setHighlightIdx(0);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
              e.preventDefault();
              setIsOpen(false);
              setQuery('');
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (actions.length > 0) {
                setIsOpen(true);
                setHighlightIdx((prev) => (prev + 1) % actions.length);
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (actions.length > 0) {
                setIsOpen(true);
                setHighlightIdx((prev) => (prev <= 0 ? actions.length - 1 : prev - 1));
              }
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (actions.length > 0) {
                executeAction(actions[highlightIdx] || actions[0]);
              } else if (canCreateNew) {
                handleCreateNew();
              }
            }
          }}
        />
        {query && (
          <button
            type="button"
            className="store-inline-search-clear"
            aria-label={`Limpiar búsqueda en ${storeName}`}
            title="Limpiar"
            onClick={() => {
              setQuery('');
              setIsOpen(false);
            }}
          >
            <X size={12} aria-hidden="true" />
          </button>
        )}
        {feedback && !query && (
          <span className="store-inline-search-feedback" role="status" aria-live="polite">
            {feedback}
          </span>
        )}
      </div>

      {showDropdown && (
        <div
          className="store-inline-search-dropdown"
          role="listbox"
          aria-label={`Resultados en ${storeName}`}
        >
          <div
            className={`store-inline-dropdown-status ${
              storeMatches.length > 0 ? 'is-found' : 'is-missing'
            }`}
          >
            {storeMatches.length > 0 ? (
              <span>
                Ya cargado en <strong>{storeName}</strong> ({storeMatches.length})
              </span>
            ) : (
              <span>
                No está en <strong>{storeName}</strong> · Pulsa Enter para agregar
              </span>
            )}
          </div>

          {storeMatches.length === 0 && canCreateNew && (() => {
            const idx = runningIdx++;
            return (
              <button
                type="button"
                role="option"
                aria-selected={highlightIdx === idx}
                className={`store-inline-add-btn ${highlightIdx === idx ? 'is-highlighted' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                }}
                onClick={handleCreateNew}
              >
                <Plus size={14} aria-hidden="true" />
                <span>
                  Agregar <strong>&ldquo;{trimmedQuery}&rdquo;</strong> a {storeName}
                </span>
              </button>
            );
          })()}

          {storeMatches.map((it) => {
            const idx = runningIdx++;
            const CatIcon = getCategoryIcon(it.category);
            const sku = it.skuCode || formatSkuCode(it.seqNumber || 1);
            return (
              <button
                key={it.id}
                type="button"
                role="option"
                aria-selected={highlightIdx === idx}
                className={`store-inline-match-row ${highlightIdx === idx ? 'is-highlighted' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                }}
                onClick={() => handleSelectStoreItem(it)}
              >
                <div className="store-inline-match-left">
                  <span className="item-sku-code tabular-nums">{sku}</span>
                  <CatIcon size={13} className="store-inline-match-icon" aria-hidden="true" />
                  <span className="store-inline-match-name">{it.name}</span>
                </div>
                <div className="store-inline-match-right">
                  {it.unitPrice > 0 && (
                    <span className="store-inline-match-price tabular-nums">
                      {formatMoney(it.unitPrice)}
                    </span>
                  )}
                  <span
                    className={`sug-status-badge ${it.completed ? 'is-completed' : 'is-pending'}`}
                  >
                    {it.completed ? '✓ Comprado' : `⏳ ${formatNumber(it.quantity)} un.`}
                  </span>
                  <span className="store-inline-match-action">
                    {it.completed ? 'Reactivar' : '+1'}
                  </span>
                </div>
              </button>
            );
          })}

          {storeMatches.length > 0 && canCreateNew && (() => {
            const idx = runningIdx++;
            return (
              <button
                type="button"
                role="option"
                aria-selected={highlightIdx === idx}
                className={`store-inline-add-btn is-secondary-add ${
                  highlightIdx === idx ? 'is-highlighted' : ''
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                }}
                onClick={handleCreateNew}
              >
                <Plus size={14} aria-hidden="true" />
                <span>
                  Agregar nuevo <strong>&ldquo;{trimmedQuery}&rdquo;</strong> a {storeName}
                </span>
              </button>
            );
          })()}

          {otherStoreMatches.length > 0 && (
            <>
              <div className="store-inline-dropdown-divider">
                En otros comercios (reutilizar #ID)
              </div>
              {otherStoreMatches.map((sug) => {
                const idx = runningIdx++;
                return (
                  <button
                    key={sug.id}
                    type="button"
                    role="option"
                    aria-selected={highlightIdx === idx}
                    className={`store-inline-match-row is-other-store ${
                      highlightIdx === idx ? 'is-highlighted' : ''
                    }`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                    }}
                    onClick={() => handleBringOtherItem(sug)}
                  >
                    <div className="store-inline-match-left">
                      <span className="item-sku-code tabular-nums">{sug.skuCode}</span>
                      <span className="store-inline-match-name">{sug.name}</span>
                      <span className="store-inline-other-loc">en {sug.location}</span>
                    </div>
                    <span className="store-inline-match-action">Traer aquí</span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
});
StoreInlineSearchAdd.displayName = 'StoreInlineSearchAdd';

export interface StoreGroupCardProps {
  group: {
    location: string;
    items: ShoppingItem[];
    subtotal: number;
    pendingCount: number;
    completedCount: number;
  };
  storeAllItems: ShoppingItem[];
  groupIdx: number;
  totalGroups: number;
  isCollapsed: boolean;
  isDragging: boolean;
  isDragOver: boolean;
  isQuickAddOpen: boolean;
  isInlineSearchOpen?: boolean;
  editingId: string | null;
  catalogProducts: CatalogProductSuggestion[];
  getCatalogProducts?: () => CatalogProductSuggestion[];
  onInlineSearchOpenChange?: (storeName: string, isOpen: boolean) => void;
  distinctLocations: string[];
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
  onProductDateChange: (item: ShoppingItem, newDate: string) => void;
  onMoveItemToStore: (item: ShoppingItem, newStore: string) => void;
  onPromoteStoreToTop: (storeName: string) => void;
  onOpenPriceHistory?: (item: ShoppingItem) => void;
}

export const StoreGroupCard = React.memo<StoreGroupCardProps>(
  ({
    group,
    storeAllItems,
    groupIdx,
    totalGroups,
    isCollapsed,
    isDragging,
    isDragOver,
    isQuickAddOpen,
    editingId,
    catalogProducts,
    getCatalogProducts,
    onInlineSearchOpenChange,
    distinctLocations,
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
    onProductDateChange,
    onMoveItemToStore,
    onPromoteStoreToTop,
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
        <div className="location-header">
          <div className="location-title-toggle">
            <span
              className="store-drag-grip"
              title="Arrastrar para reordenar comercio"
              aria-hidden="true"
              onClick={(e) => e.stopPropagation()}
            >
              <GripVertical size={16} aria-hidden="true" />
            </span>
            <div
              className="location-title-trigger"
              role="button"
              tabIndex={0}
              aria-expanded={!isCollapsed}
              aria-label={`${isCollapsed ? 'Expandir' : 'Contraer'} comercio ${group.location}`}
              onClick={() => onToggleGroupCollapse(group.location)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggleGroupCollapse(group.location);
                }
              }}
            >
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
            <StoreInlineSearchAdd
              storeName={group.location}
              storeAllItems={storeAllItems}
              catalogProducts={catalogProducts}
              getCatalogProducts={getCatalogProducts}
              onOpenChange={onInlineSearchOpenChange}
              findItemById={findItemById}
              onAddItem={onAddItem}
              onUpdateItem={onUpdateItem}
              onStepQuantity={onStepQuantity}
              onPromoteStoreToTop={onPromoteStoreToTop}
            />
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
                aria-label={`Resetear ${formatNumber(group.completedCount, 0)} productos comprados de ${group.location}`}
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
                <ChevronUp size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn-order-arrow"
                title="Bajar comercio"
                aria-label={`Bajar comercio ${group.location}`}
                disabled={groupIdx === totalGroups - 1}
                onClick={() => onReorderLocation('down', group.location)}
              >
                <ChevronDown size={15} aria-hidden="true" />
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
                      <span className="preview-name" title={it.name}>
                        {it.name}
                      </span>
                    </div>
                    <div className="preview-right">
                      <ProductStoreSelect
                        item={it}
                        stores={distinctLocations}
                        compact
                        onChangeStore={(newStore) => onMoveItemToStore(it, newStore)}
                      />
                      <ProductPurchaseDateSelect
                        item={it}
                        compact
                        onChangeDate={(newDate) => onProductDateChange(it, newDate)}
                      />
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
            onPromoteStoreToTop={onPromoteStoreToTop}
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
                  distinctLocations={distinctLocations}
                  onSaveEditing={onSaveEditing}
                  onCancelEditing={onCancelEditing}
                  onToggleCompleted={onToggleCompleted}
                  onStartEditing={onStartEditing}
                  onStepQuantity={onStepQuantity}
                  onResetItem={onResetItem}
                  onDeleteItem={onDeleteItem}
                  onProductDateChange={onProductDateChange}
                  onMoveItemToStore={onMoveItemToStore}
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
    if (Boolean(prev.isInlineSearchOpen) !== Boolean(next.isInlineSearchOpen)) return false;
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

    if (prev.storeAllItems !== next.storeAllItems) {
      if (prev.storeAllItems.length !== next.storeAllItems.length) return false;
      for (let i = 0; i < prev.storeAllItems.length; i++) {
        if (prev.storeAllItems[i] !== next.storeAllItems[i]) return false;
      }
    }

    if (
      prev.getCatalogProducts !== next.getCatalogProducts ||
      prev.onInlineSearchOpenChange !== next.onInlineSearchOpenChange ||
      prev.findItemById !== next.findItemById
    ) {
      return false;
    }

    if (
      (!next.getCatalogProducts ||
        next.isQuickAddOpen ||
        prev.isQuickAddOpen ||
        Boolean(next.isInlineSearchOpen) ||
        Boolean(prev.isInlineSearchOpen)) &&
      prev.catalogProducts !== next.catalogProducts
    ) {
      return false;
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
    if (prev.distinctLocations !== next.distinctLocations) {
      if (prev.distinctLocations.length !== next.distinctLocations.length) return false;
      for (let i = 0; i < prev.distinctLocations.length; i++) {
        if (prev.distinctLocations[i] !== next.distinctLocations[i]) return false;
      }
    }
    if (prev.onProductDateChange !== next.onProductDateChange) return false;
    if (prev.onMoveItemToStore !== next.onMoveItemToStore) return false;
    if (prev.onPromoteStoreToTop !== next.onPromoteStoreToTop) return false;

    return true;
  }
);
StoreGroupCard.displayName = 'StoreGroupCard';

interface AddItemFormProps {
  catalogProducts: CatalogProductSuggestion[];
  distinctCategories: string[];
  distinctLocations: string[];
  nextSeqSkuCode: string;
  origin?: RouteOrigin;
  findItemById: (id: string) => ShoppingItem | undefined;
  onAddItem: (item: Omit<ShoppingItem, 'id' | 'timestamp' | 'updatedAt'>) => void;
  onUpdateItem: (id: string, updates: Partial<ShoppingItem>) => void;
  onPromoteStoreToTop: (storeName: string) => void;
  onCoordsUpdated: () => void;
}

const AddItemForm: React.FC<AddItemFormProps> = React.memo(({
  catalogProducts,
  distinctCategories,
  distinctLocations,
  nextSeqSkuCode,
  origin,
  findItemById,
  onAddItem,
  onUpdateItem,
  onPromoteStoreToTop,
  onCoordsUpdated,
}) => {
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [location, setLocation] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [isAddressAutoFilled, setIsAddressAutoFilled] = useState(false);
  const [category, setCategory] = useState('');

  const [selectedExistingItem, setSelectedExistingItem] = useState<CatalogProductSuggestion | null>(null);
  const [showNameSuggestions, setShowNameSuggestions] = useState(false);
  const [highlightedSugIndex, setHighlightedSugIndex] = useState(-1);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) {
        clearTimeout(blurTimerRef.current);
      }
    };
  }, []);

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

  const handleLocationInputChange = (nextLoc: string) => {
    setLocation(nextLoc);
    const savedAddr = getSavedAddressForStore(nextLoc);
    if (savedAddr) {
      setStoreAddress(savedAddr);
      setIsAddressAutoFilled(true);
    } else if (isAddressAutoFilled) {
      setStoreAddress('');
      setIsAddressAutoFilled(false);
    }
  };

  const persistAndGeocodeStoreAddress = (storeName: string, rawAddress: string) => {
    const cleanStore = (storeName || '').trim();
    const cleanAddr = (rawAddress || '').trim();
    if (!cleanStore || isPendingLocationName(cleanStore) || !cleanAddr) return;

    const currentSaved = getSavedAddressForStore(cleanStore);
    const existingMap = loadStoredCoordinates();
    const key = normalizeStoreKey(cleanStore);
    const existingEntry = existingMap[key];

    saveStoreCoordinate(cleanStore, {
      lat: existingEntry?.lat ?? origin?.lat ?? -27.469213,
      lng: existingEntry?.lng ?? origin?.lng ?? -58.830635,
      address: cleanAddr,
      displayName: cleanStore,
      source: 'manual',
    });
    onCoordsUpdated();

    if (cleanAddr.toLowerCase() !== currentSaved.toLowerCase() || !existingEntry) {
      import('../utils/mapRoute')
        .then(({ geocodeAddress }) => geocodeAddress(cleanAddr))
        .then((resolved) => {
          if (resolved && resolved.lat && resolved.lng) {
            saveStoreCoordinate(cleanStore, {
              lat: resolved.lat,
              lng: resolved.lng,
              address: cleanAddr,
              displayName: cleanStore,
              source: 'manual',
            });
            onCoordsUpdated();
          }
        })
        .catch(() => {
          // Geocoding en segundo plano no bloqueante
        });
    }
  };

  const handleSelectSuggestion = (sug: CatalogProductSuggestion) => {
    setName(sug.name);
    setSelectedExistingItem(sug);
    setShowNameSuggestions(false);
    setHighlightedSugIndex(-1);
    if (!category.trim() || category === 'General') {
      setCategory(sug.category || 'General');
    }
    if (!location.trim() || location === 'General' || isPendingLocationName(location)) {
      handleLocationInputChange(sug.location || 'General');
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
    const now = Date.now();

    if (storeAddress.trim() && !isPendingLocationName(finalLoc)) {
      persistAndGeocodeStoreAddress(finalLoc, storeAddress.trim());
    }

    if (exactCatalogMatch) {
      const targetInList = findItemById(exactCatalogMatch.id);
      if (targetInList) {
        const resolvedLoc =
          finalLoc !== 'General' ? finalLoc : targetInList.location || 'General';
        if (targetInList.completed) {
          onUpdateItem(targetInList.id, {
            completed: false,
            quantity: finalQty,
            unitPrice: finalPrice > 0 ? finalPrice : targetInList.unitPrice,
            location: resolvedLoc,
            category: finalCat !== 'General' ? finalCat : targetInList.category,
            timestamp: now,
          });
        } else {
          const updatedQty = Math.round(((targetInList.quantity || 1) + finalQty) * 1000) / 1000;
          onUpdateItem(targetInList.id, {
            quantity: updatedQty,
            unitPrice: finalPrice > 0 ? finalPrice : targetInList.unitPrice,
            location: resolvedLoc,
            category: finalCat !== 'General' ? finalCat : targetInList.category,
            timestamp: now,
          });
        }
        if (storeAddress.trim() && !isPendingLocationName(resolvedLoc)) {
          persistAndGeocodeStoreAddress(resolvedLoc, storeAddress.trim());
        }
        onPromoteStoreToTop(resolvedLoc);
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

    onPromoteStoreToTop(finalLoc);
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
            if (blurTimerRef.current) {
              clearTimeout(blurTimerRef.current);
              blurTimerRef.current = null;
            }
            if (name.trim()) setShowNameSuggestions(true);
          }}
          onBlur={() => {
            if (blurTimerRef.current) {
              clearTimeout(blurTimerRef.current);
            }
            blurTimerRef.current = setTimeout(() => {
              blurTimerRef.current = null;
              setShowNameSuggestions(false);
            }, 200);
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
          onChange={(e) => handleLocationInputChange(e.target.value)}
        />
        <datalist id="location-suggestions">
          <option value="Por averiguar" />
          {distinctLocations.map((loc) => (
            <option key={loc} value={loc} />
          ))}
        </datalist>
      </div>

      <div
        className={`input-wrapper input-wrapper-addr ${
          isAddressAutoFilled && storeAddress ? 'has-saved-addr' : ''
        }`}
        title={
          isAddressAutoFilled && storeAddress
            ? `Dirección registrada de ${location}: ${storeAddress}`
            : 'Dirección del local (se guarda automáticamente con el comercio)'
        }
      >
        <Navigation className="input-icon" size={17} aria-hidden="true" />
        <label htmlFor="storeAddressInput" className="sr-only">
          Dirección del local
        </label>
        <input
          type="text"
          id="storeAddressInput"
          placeholder="Dirección, Plus Code o coordenadas"
          aria-label="Dirección del local, Plus Code o coordenadas"
          autoComplete="off"
          value={storeAddress}
          onChange={(e) => {
            setStoreAddress(e.target.value);
            setIsAddressAutoFilled(false);
          }}
        />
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
  origin,
  theme = 'light',
  coordsVersion: coordsVersionProp = 0,
  onCoordsUpdated: onCoordsUpdatedProp,
  onEditStoreLocation,
}) => {
  // Versión de coordenadas para refrescar el mapa lateral al guardar direcciones
  const [localCoordsVersion, setLocalCoordsVersion] = useState(0);
  const handleCoordsUpdated = useCallback(() => {
    setLocalCoordsVersion((v) => v + 1);
    onCoordsUpdatedProp?.();
  }, [onCoordsUpdatedProp]);
  const effectiveCoordsVersion = coordsVersionProp + localCoordsVersion;

  // Quick-Add directo en tarjeta de comercio (comercio con formulario activo)
  const [quickAddStore, setQuickAddStore] = useState<string | null>(null);
  const quickAddStoreRef = useRef<string | null>(quickAddStore);
  quickAddStoreRef.current = quickAddStore;

  const [openInlineSearchStore, setOpenInlineSearchStore] = useState<string | null>(null);
  const handleInlineSearchOpenChange = useCallback((storeName: string, open: boolean) => {
    setOpenInlineSearchStore((prev) => {
      if (open) return storeName;
      return prev === storeName ? null : prev;
    });
  }, []);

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
  const [sortOrder, setSortOrder] = useState<ListSortOrder>(() =>
    loadStoredListSortOrder()
  );
  const sortOrderRef = useRef<ListSortOrder>(sortOrder);
  sortOrderRef.current = sortOrder;
  const [shoppingMode, setShoppingMode] = useState<boolean>(() => loadStoredSuperMode());
  const [selectedProductFilters, setSelectedProductFilters] = useState<string[]>([]);
  const [selectedStoreFilters, setSelectedStoreFilters] = useState<string[]>([]);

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
  const collapsedGroupsRef = useRef<string[]>(collapsedGroups);
  collapsedGroupsRef.current = collapsedGroups;
  const onSetCollapsedGroupsRef = useRef(onSetCollapsedGroups);
  onSetCollapsedGroupsRef.current = onSetCollapsedGroups;

  const handleSortOrderChange = useCallback((nextOrder: ListSortOrder) => {
    sortOrderRef.current = nextOrder;
    setSortOrder(nextOrder);
    saveStoredListSortOrder(nextOrder);
  }, []);

  const promoteStoreToTop = useCallback((storeName: string) => {
    const clean = (storeName || '').trim();
    if (!clean || isPendingLocationName(clean)) return;

    if (sortOrderRef.current === 'oldest') {
      handleSortOrderChange('newest');
    }

    const normTarget = normalizeLocKey(clean);
    const filteredOrder = locationOrderRef.current.filter((l) => normalizeLocKey(l) !== normTarget);
    onSetLocationOrderRef.current([clean, ...filteredOrder]);

    if (collapsedGroupsRef.current.some((g) => normalizeLocKey(g) === normTarget)) {
      onSetCollapsedGroupsRef.current(
        collapsedGroupsRef.current.filter((g) => normalizeLocKey(g) !== normTarget)
      );
    }
  }, [handleSortOrderChange]);

  const handleProductDateChange = useCallback(
    (item: ShoppingItem, newDate: string) => {
      const now = Date.now();
      const tempItem: ShoppingItem = { ...item, plannedDate: newDate || undefined };
      const markedToday = isItemScheduledForToday(tempItem);

      onUpdateItem(item.id, {
        plannedDate: newDate || undefined,
        ...(markedToday ? { timestamp: now } : {}),
      });

      if (markedToday && item.location) {
        promoteStoreToTop(item.location);
      }
    },
    [onUpdateItem, promoteStoreToTop]
  );

  const handleMoveItemToStore = useCallback(
    (item: ShoppingItem, targetStore: string) => {
      const cleanStore = targetStore.trim() || 'General';
      const now = Date.now();
      onUpdateItem(item.id, {
        location: cleanStore,
        timestamp: now,
      });
      if (!isPendingLocationName(cleanStore)) {
        promoteStoreToTop(cleanStore);
      }
    },
    [onUpdateItem, promoteStoreToTop]
  );

  const handleReorderLocationManual = useCallback(
    (direction: 'up' | 'down', loc: string) => {
      if (sortOrderRef.current !== 'manual') {
        handleSortOrderChange('manual');
      }
      onReorderLocation(direction, loc);
    },
    [handleSortOrderChange, onReorderLocation]
  );

  const handleClearTodayDate = useCallback(
    (id: string) => {
      onUpdateItem(id, { plannedDate: undefined });
    },
    [onUpdateItem]
  );

  const handleMoveToToday = useCallback(
    (id: string) => {
      onUpdateItem(id, { plannedDate: 'HOY', timestamp: Date.now() });
    },
    [onUpdateItem]
  );

  const handleMoveToTomorrow = useCallback(
    (id: string) => {
      onUpdateItem(id, { plannedDate: getTomorrowFullDate(), timestamp: Date.now() });
    },
    [onUpdateItem]
  );

  // Productos programados para comprar HOY, MAÑANA y PRÓXIMA SEMANA
  const todayScheduledItems = useMemo(
    () => items.filter((i) => isItemScheduledForToday(i)),
    [items]
  );

  const tomorrowScheduledItems = useMemo(
    () => items.filter((i) => isItemScheduledForTomorrow(i)),
    [items]
  );

  const upcomingWeekScheduledItems = useMemo(
    () => items.filter((i) => isItemScheduledForNextWeek(i)),
    [items]
  );

  const hasRoutePanelItems =
    todayScheduledItems.length > 0 ||
    tomorrowScheduledItems.length > 0 ||
    upcomingWeekScheduledItems.length > 0;

  // Editing item state (almacena el ID del ítem en edición inline)
  const [editingId, setEditingId] = useState<string | null>(null);

  // Pending item assign state
  const [pendingAssignMap, setPendingAssignMap] = useState<Record<string, string>>({});
  const [pendingCustomStoreMap, setPendingCustomStoreMap] = useState<Record<string, string>>({});

  const {
    totalCompletedCount,
    computedTotalSpent,
    pendingOnlyCount,
    unpricedCount,
    categoryCounts,
    storeCounts,
    pendingStoreCount,
    productNameCounts,
  } = useMemo(() => {
    let completed = 0;
    let spentCents = 0;
    let pendingOnly = 0;
    let unpriced = 0;
    let pendingStore = 0;
    const catMap = new Map<string, number>();
    const stMap = new Map<string, { label: string; count: number }>();
    const prodMap = new Map<string, number>();

    for (const it of items) {
      const cat = (it.category && it.category.trim()) || 'General';
      catMap.set(cat, (catMap.get(cat) || 0) + 1);

      const normProd = normalizeLocKey(it.name || '');
      if (normProd) {
        prodMap.set(normProd, (prodMap.get(normProd) || 0) + 1);
      }

      if (isPendingLocationName(it.location)) {
        pendingStore++;
      } else {
        const loc = (it.location && it.location.trim()) || 'General';
        const locKey = normalizeLocKey(loc);
        const existingSt = stMap.get(locKey);
        if (existingSt) {
          existingSt.count += 1;
        } else {
          stMap.set(locKey, { label: loc, count: 1 });
        }
      }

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
      storeCounts: stMap,
      pendingStoreCount: pendingStore,
      productNameCounts: prodMap,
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

  // Mapa completo de productos por comercio (pendientes y comprados) para buscador en cabecera de tarjeta
  const storeAllItemsMap = useMemo(() => {
    const map = new Map<string, ShoppingItem[]>();
    for (const it of items) {
      const loc = (it.location && it.location.trim()) || 'General';
      const key = normalizeLocKey(loc);
      const arr = map.get(key);
      if (arr) arr.push(it);
      else map.set(key, [it]);
    }
    return map;
  }, [items]);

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

  // Catálogo deduplicado de productos para autocompletado y reuso de ID (con normName precalculado y referencias estables)
  const prevCatalogMapRef = useRef<Map<string, CatalogProductSuggestion>>(new Map());
  const prevCatalogListRef = useRef<CatalogProductSuggestion[]>([]);
  const catalogProducts = useMemo(() => {
    const map = new Map<string, CatalogProductSuggestion>();
    for (const it of items) {
      const cleanName = it.name?.trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      const normName = normalizeLocKey(cleanName);
      const sku = it.skuCode || formatSkuCode(it.seqNumber || 1);
      const unitPrice = Number(it.unitPrice) || 0;
      const completed = Boolean(it.completed);
      const category = it.category || 'General';
      const location = it.location || 'General';
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          id: it.id,
          skuCode: sku,
          seqNumber: it.seqNumber,
          name: cleanName,
          normName,
          category,
          location,
          unitPrice,
          completed,
        });
      } else if (!completed && existing.completed) {
        map.set(key, {
          id: it.id,
          skuCode: sku,
          seqNumber: it.seqNumber,
          name: cleanName,
          normName,
          category: category || existing.category,
          location: location || existing.location,
          unitPrice: unitPrice > 0 ? unitPrice : existing.unitPrice,
          completed: false,
        });
      }
    }

    const prevMap = prevCatalogMapRef.current;
    const nextList: CatalogProductSuggestion[] = [];
    const nextMap = new Map<string, CatalogProductSuggestion>();
    let changed = map.size !== prevCatalogListRef.current.length;

    let idx = 0;
    for (const [key, candidate] of map) {
      const prevEntry = prevMap.get(key);
      if (
        prevEntry &&
        prevEntry.id === candidate.id &&
        prevEntry.skuCode === candidate.skuCode &&
        prevEntry.name === candidate.name &&
        prevEntry.category === candidate.category &&
        prevEntry.location === candidate.location &&
        prevEntry.unitPrice === candidate.unitPrice &&
        prevEntry.completed === candidate.completed
      ) {
        nextList.push(prevEntry);
        nextMap.set(key, prevEntry);
        if (prevCatalogListRef.current[idx] !== prevEntry) changed = true;
      } else {
        nextList.push(candidate);
        nextMap.set(key, candidate);
        changed = true;
      }
      idx++;
    }

    if (!changed) {
      return prevCatalogListRef.current;
    }
    prevCatalogMapRef.current = nextMap;
    prevCatalogListRef.current = nextList;
    return nextList;
  }, [items]);

  const catalogProductsRef = useRef<CatalogProductSuggestion[]>(catalogProducts);
  catalogProductsRef.current = catalogProducts;
  const getCatalogProducts = useCallback(() => catalogProductsRef.current, []);

  const nextSeqSkuCode = useMemo(() => getNextSequentialSku(items).skuCode, [items]);

  // Suggestions (reutiliza props de App si están disponibles, estabilizando referencia)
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

  const prevDistinctCategoriesRef = useRef<string[]>([]);
  const distinctCategories = useMemo(() => {
    const prev = prevDistinctCategoriesRef.current;
    if (
      prev.length === computedCategories.length &&
      prev.every((val, i) => val === computedCategories[i])
    ) {
      return prev;
    }
    prevDistinctCategoriesRef.current = computedCategories;
    return computedCategories;
  }, [computedCategories]);

  const prevDistinctLocationsRef = useRef<string[]>([]);
  const distinctLocations = useMemo(() => {
    const prev = prevDistinctLocationsRef.current;
    if (
      prev.length === computedLocations.length &&
      prev.every((val, i) => val === computedLocations[i])
    ) {
      return prev;
    }
    prevDistinctLocationsRef.current = computedLocations;
    return computedLocations;
  }, [computedLocations]);

  const productFilterOptions = useMemo<FilterDropdownOption[]>(() => {
    const opts: FilterDropdownOption[] = [
      {
        id: 'status:pending',
        label: 'Solo pendientes',
        searchText: 'solo pendientes estado faltantes por comprar',
        count: pendingOnlyCount,
        group: 'Estado',
      },
    ];

    if (unpricedCount > 0) {
      opts.push({
        id: 'status:unpriced',
        label: 'Sin precio ($0)',
        searchText: 'sin precio $0 cero cotizar estado',
        count: unpricedCount,
        group: 'Estado',
      });
    }

    distinctCategories.forEach((cat) => {
      const count = categoryCounts.get(cat) || 0;
      if (count > 0) {
        opts.push({
          id: `cat:${cat}`,
          label: cat,
          searchText: normalizeLocKey(`categoria ${cat}`),
          count,
          group: 'Categorías',
        });
      }
    });

    const sortedCatalog = [...catalogProducts].sort((a, b) =>
      a.name.localeCompare(b.name, 'es')
    );

    sortedCatalog.forEach((prod) => {
      const count = productNameCounts.get(prod.normName) || 1;
      opts.push({
        id: `prod:${prod.normName}`,
        label: prod.name,
        badge: prod.skuCode,
        searchText: normalizeLocKey(`${prod.skuCode} ${prod.name} ${prod.category}`),
        count: count > 1 ? count : undefined,
        group: 'Productos',
      });
    });

    return opts;
  }, [pendingOnlyCount, unpricedCount, distinctCategories, categoryCounts, catalogProducts, productNameCounts]);

  const storeFilterOptions = useMemo<FilterDropdownOption[]>(() => {
    const entries = Array.from(storeCounts.entries())
      .map(([key, info]) => ({
        id: key,
        label: info.label,
        searchText: normalizeLocKey(info.label),
        count: info.count,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'es'));

    if (pendingStoreCount > 0) {
      entries.push({
        id: '__PENDING_STORE__',
        label: 'Por averiguar / Sin lugar',
        searchText: 'por averiguar sin lugar asignar pendiente',
        count: pendingStoreCount,
      });
    }

    return entries;
  }, [storeCounts, pendingStoreCount]);

  const productFilterLabelsMap = useMemo(() => {
    const map = new Map<string, string>();
    productFilterOptions.forEach((opt) => map.set(opt.id, opt.label));
    return map;
  }, [productFilterOptions]);

  const storeFilterLabelsMap = useMemo(() => {
    const map = new Map<string, string>();
    storeFilterOptions.forEach((opt) => map.set(opt.id, opt.label));
    return map;
  }, [storeFilterOptions]);

  const handleToggleProductFilter = useCallback((optionId: string) => {
    setSelectedProductFilters((prev) =>
      prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId]
    );
  }, []);

  const handleSelectManyProductFilters = useCallback((optionIds: string[]) => {
    setSelectedProductFilters((prev) => Array.from(new Set([...prev, ...optionIds])));
  }, []);

  const handleClearProductFilters = useCallback(() => {
    setSelectedProductFilters([]);
  }, []);

  const handleToggleStoreFilter = useCallback((optionId: string) => {
    setSelectedStoreFilters((prev) =>
      prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId]
    );
  }, []);

  const handleSelectManyStoreFilters = useCallback((optionIds: string[]) => {
    setSelectedStoreFilters((prev) => Array.from(new Set([...prev, ...optionIds])));
  }, []);

  const handleClearStoreFilters = useCallback(() => {
    setSelectedStoreFilters([]);
  }, []);

  const matchesChipFilter = useCallback(
    (item: ShoppingItem): boolean =>
      matchesMultiSelectFilters(item, {
        productFilters: selectedProductFilters,
        storeFilters: selectedStoreFilters,
      }),
    [selectedProductFilters, selectedStoreFilters]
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

  // Pending location items (also filtered by searchQuery, chip and sorted by load date)
  const pendingItems = useMemo(() => {
    const list = items.filter((it) => {
      if (it.completed || !isPendingLocationName(it.location)) return false;
      if (!matchesChipFilter(it)) return false;
      if (normalizedSearchTokens.length === 0) return true;
      const haystack = searchableTextById.get(it.id) || '';
      return normalizedSearchTokens.every((tok) => haystack.includes(tok));
    });

    return list.sort((a, b) => {
      const cmp = compareItemsByLoadDateDesc(a, b);
      return sortOrder === 'oldest' ? -cmp : cmp;
    });
  }, [items, matchesChipFilter, normalizedSearchTokens, searchableTextById, sortOrder]);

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
        const cmp = compareItemsByLoadDateDesc(a, b);
        return sortOrder === 'oldest' ? -cmp : cmp;
      });
    });

    const normalizedOrder = locationOrder.map(normalizeLocKey);

    const getRepresentativeItemForStore = (loc: string): ShoppingItem | undefined => {
      const storeItems = groups[loc] || [];
      if (storeItems.length === 0) return undefined;
      const pendingInStore = storeItems.filter((i) => !i.completed);
      const pool = pendingInStore.length > 0 ? pendingInStore : storeItems;
      return pool[0];
    };

    const sortedLocations = Object.keys(groups).sort((a, b) => {
      if (sortOrder === 'newest' || sortOrder === 'oldest') {
        const repA = getRepresentativeItemForStore(a);
        const repB = getRepresentativeItemForStore(b);
        if (repA && repB) {
          if (repA.completed !== repB.completed) {
            return repA.completed ? 1 : -1;
          }
          const cmp = compareItemsByLoadDateDesc(repA, repB);
          if (cmp !== 0) {
            return sortOrder === 'oldest' ? -cmp : cmp;
          }
        }
      }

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
    sortOrder,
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

    if (sortOrderRef.current !== 'manual') {
      handleSortOrderChange('manual');
    }
    onSetLocationOrderRef.current(reordered);
  }, [handleSortOrderChange]);

  const handleStoreDragEnd = useCallback(() => {
    draggedLocationRef.current = null;
    dragOverLocationRef.current = null;
    setDraggedLocation(null);
    setDragOverLocation(null);
  }, []);

  const isAllFilterActive =
    selectedProductFilters.length === 0 && selectedStoreFilters.length === 0;

  const hasActiveFilters = !isAllFilterActive || searchQuery.trim().length > 0;

  const activeFilterTags = useMemo(() => {
    const tags: Array<{ kind: 'product' | 'store'; id: string; label: string }> = [];
    selectedProductFilters.forEach((id) => {
      tags.push({
        kind: 'product',
        id,
        label: productFilterLabelsMap.get(id) || id,
      });
    });
    selectedStoreFilters.forEach((id) => {
      tags.push({
        kind: 'store',
        id,
        label: storeFilterLabelsMap.get(id) || id,
      });
    });
    return tags;
  }, [selectedProductFilters, selectedStoreFilters, productFilterLabelsMap, storeFilterLabelsMap]);

  const handleResetAllFilters = useCallback(() => {
    setSelectedProductFilters([]);
    setSelectedStoreFilters([]);
    setSearchQuery('');
  }, []);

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
          origin={origin}
          findItemById={findItemById}
          onAddItem={onAddItem}
          onUpdateItem={onUpdateItem}
          onPromoteStoreToTop={promoteStoreToTop}
          onCoordsUpdated={handleCoordsUpdated}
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
            <div className="toolbar-sort-wrapper" title="Ordenar productos y comercios por fecha de carga">
              <ArrowUpDown size={14} className="toolbar-sort-icon" aria-hidden="true" />
              <label htmlFor="sortOrderSelect" className="toolbar-sort-label">
                Fecha de carga:
              </label>
              <select
                id="sortOrderSelect"
                className="toolbar-sort-select"
                aria-label="Ordenar por fecha de carga"
                value={sortOrder}
                onChange={(e) => handleSortOrderChange(e.target.value as ListSortOrder)}
              >
                <option value="newest">Últimos primero</option>
                <option value="oldest">Más antiguos primero</option>
                <option value="manual">Orden manual de locales</option>
              </select>
            </div>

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

        {/* Barra de filtros desplegables: Todas + Productos + Locales */}
        {items.length > 0 && (
          <div
            className="category-chips-bar"
            role="group"
            aria-label="Filtros por productos y locales"
          >
            <span className="category-chips-label" aria-hidden="true">
              <SlidersHorizontal size={14} />
            </span>

            <button
              type="button"
              className={`category-chip ${isAllFilterActive ? 'category-chip-active' : ''}`}
              aria-pressed={isAllFilterActive}
              onClick={() => {
                setSelectedProductFilters([]);
                setSelectedStoreFilters([]);
              }}
            >
              <span>Todas ({formatNumber(items.length, 0)})</span>
            </button>

            <MultiSelectFilterDropdown
              id="filterDropdownProducts"
              label="Productos"
              icon={<Package size={14} aria-hidden="true" />}
              placeholder="Buscar producto, categoría o estado..."
              options={productFilterOptions}
              selectedIds={selectedProductFilters}
              onToggleOption={handleToggleProductFilter}
              onSelectMany={handleSelectManyProductFilters}
              onClear={handleClearProductFilters}
            />

            <MultiSelectFilterDropdown
              id="filterDropdownStores"
              label="Locales"
              icon={<Store size={14} aria-hidden="true" />}
              placeholder="Buscar local o comercio..."
              options={storeFilterOptions}
              selectedIds={selectedStoreFilters}
              onToggleOption={handleToggleStoreFilter}
              onSelectMany={handleSelectManyStoreFilters}
              onClear={handleClearStoreFilters}
            />

            {activeFilterTags.slice(0, 4).map((tag) => (
              <button
                key={`${tag.kind}:${tag.id}`}
                type="button"
                className="category-chip active-selection-pill"
                title={`Quitar filtro "${tag.label}"`}
                aria-label={`Quitar filtro ${tag.label}`}
                onClick={() =>
                  tag.kind === 'product'
                    ? handleToggleProductFilter(tag.id)
                    : handleToggleStoreFilter(tag.id)
                }
              >
                <span>{tag.label}</span>
                <X size={12} aria-hidden="true" />
              </button>
            ))}

            {activeFilterTags.length > 4 && (
              <span className="filter-more-pill tabular-nums">
                +{formatNumber(activeFilterTags.length - 4, 0)} más
              </span>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                className="category-chip category-chip-reset"
                onClick={handleResetAllFilters}
                title="Restablecer búsqueda y filtros seleccionados"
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
            <div className="pending-location-header">
              <div className="pending-header-top-row">
                <div
                  className="pending-title-group pending-collapsible-trigger"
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
                  onClick={() => onToggleGroupCollapse(PENDING_SECTION_COLLAPSE_KEY)}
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
                            <ProductPurchaseDateSelect
                              item={item}
                              compact
                              onChangeDate={(newDate) => handleProductDateChange(item, newDate)}
                            />
                            <ProductStoreSelect
                              item={item}
                              stores={distinctLocations}
                              compact
                              onChangeStore={(newStore) => handleMoveItemToStore(item, newStore)}
                            />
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
                            aria-label={`Nombre del nuevo comercio para ${item.name}`}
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

        {/* Layout dividido cuando hay productos marcados para HOY o Mañana */}
        <div
          className={`list-workspace-split ${
            hasRoutePanelItems ? 'has-today-route' : ''
          }`}
        >
          <div className="list-workspace-main">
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
                      onClick={handleResetAllFilters}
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
                      storeAllItems={
                        storeAllItemsMap.get(normalizeLocKey(group.location)) || EMPTY_STORE_ITEMS
                      }
                      groupIdx={groupIdx}
                      totalGroups={groupedItems.length}
                      isCollapsed={isCollapsed}
                      isDragging={isDragging}
                      isDragOver={isDragOver}
                      isQuickAddOpen={isQuickAddOpen}
                      isInlineSearchOpen={openInlineSearchStore === group.location}
                      editingId={editingId}
                      catalogProducts={catalogProducts}
                      getCatalogProducts={getCatalogProducts}
                      onInlineSearchOpenChange={handleInlineSearchOpenChange}
                      distinctLocations={distinctLocations}
                      findItemById={findItemById}
                      onToggleGroupCollapse={onToggleGroupCollapse}
                      onToggleCardQuickAdd={handleToggleCardQuickAdd}
                      onCloseCardQuickAdd={handleCloseCardQuickAdd}
                      onAddItem={onAddItem}
                      onUpdateItem={onUpdateItem}
                      onResetStoreCompleted={onResetStoreCompleted}
                      onReorderLocation={handleReorderLocationManual}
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
                      onProductDateChange={handleProductDateChange}
                      onMoveItemToStore={handleMoveItemToStore}
                      onPromoteStoreToTop={promoteStoreToTop}
                      onOpenPriceHistory={onOpenPriceHistory}
                    />
                  );
                })
              )}
            </div>
          </div>

          {hasRoutePanelItems && (
            <Suspense fallback={<TodayPanelFallback />}>
              <TodayRouteSidePanel
                todayItems={todayScheduledItems}
                tomorrowItems={tomorrowScheduledItems}
                upcomingWeekItems={upcomingWeekScheduledItems}
                origin={origin}
                theme={theme}
                coordsVersion={effectiveCoordsVersion}
                onToggleCompleted={onToggleCompleted}
                onClearTodayDate={handleClearTodayDate}
                onMoveToToday={handleMoveToToday}
                onMoveToTomorrow={handleMoveToTomorrow}
                onEditStoreLocation={onEditStoreLocation}
              />
            </Suspense>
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
