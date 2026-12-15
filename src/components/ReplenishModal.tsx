import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  X,
  RotateCcw,
  Search,
  CheckSquare,
  Square,
  Store,
  Calendar,
  Clock,
} from 'lucide-react';
import { ShoppingItem } from '../types';
import { useModalAccessibility } from '../hooks/useModalAccessibility';
import { getReplenishmentSuggestions } from '../utils/priceInsights';
import { formatMoney, formatNumber } from '../utils/formatters';
import { normalizeLocKey } from '../utils/locations';

export interface ReplenishModalProps {
  items: ShoppingItem[];
  isOpen: boolean;
  onClose: () => void;
  onReplenishItems: (ids: string[]) => void;
}

function normalizeSearchText(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function formatFrequencyLabel(count: number): string {
  return count === 1 ? '1 compra' : `${count} compras`;
}

function formatRecencyLabel(days: number | null, lastDate: string | null): string {
  if (days === null) {
    return lastDate ? `Última: ${lastDate}` : 'Sin fecha';
  }
  if (days === 0) return 'Comprado hoy';
  if (days === 1) return 'Hace 1 día';
  return `Hace ${days} días`;
}

export const ReplenishModal: React.FC<ReplenishModalProps> = ({
  items,
  isOpen,
  onClose,
  onReplenishItems,
}) => {
  const modalCardRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [storeFilter, setStoreFilter] = useState('ALL');
  const [frequencyFilter, setFrequencyFilter] = useState<'ALL' | 'frequent' | 'stale'>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  useModalAccessibility({
    isOpen,
    onClose,
    containerRef: modalCardRef,
    initialFocusRef: closeBtnRef,
  });

  const suggestions = useMemo(() => getReplenishmentSuggestions(items), [items]);

  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setStoreFilter('ALL');
      setFrequencyFilter('ALL');
      setSelectedIds(new Set());
    }
  }, [isOpen]);

  useEffect(() => {
    const validIds = new Set(suggestions.map((s) => s.item.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [suggestions]);

  const distinctStores = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of suggestions) {
      const store = (s.item.location && s.item.location.trim()) || 'General';
      const key = normalizeLocKey(store);
      if (!map.has(key)) {
        map.set(key, store);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  }, [suggestions]);

  const filteredSuggestions = useMemo(() => {
    const normQuery = normalizeSearchText(searchQuery);
    const hasStoreFilter = storeFilter !== 'ALL';
    const targetStoreKey = hasStoreFilter ? normalizeLocKey(storeFilter) : '';

    return suggestions.filter((s) => {
      if (hasStoreFilter && normalizeLocKey(s.item.location) !== targetStoreKey) {
        return false;
      }
      if (frequencyFilter === 'frequent' && s.purchaseCount < 2) {
        return false;
      }
      if (
        frequencyFilter === 'stale' &&
        (s.daysSinceLastPurchase === null || s.daysSinceLastPurchase < 7)
      ) {
        return false;
      }
      if (normQuery) {
        const haystack = normalizeSearchText(
          `${s.item.skuCode || ''} ${s.item.name} ${s.item.category || ''} ${s.item.location || ''}`
        );
        if (!haystack.includes(normQuery)) {
          return false;
        }
      }
      return true;
    });
  }, [suggestions, searchQuery, storeFilter, frequencyFilter]);

  if (!isOpen) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredSuggestions.forEach((s) => next.add(s.item.id));
      return next;
    });
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleBatchReplenish = () => {
    if (selectedIds.size === 0) return;
    onReplenishItems(Array.from(selectedIds));
    onClose();
  };

  const handleSingleReplenish = (id: string) => {
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    onReplenishItems([id]);
    if (suggestions.length <= 1) {
      onClose();
    }
  };

  const selectedCount = selectedIds.size;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="replenish-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card replenish-modal-box" ref={modalCardRef} tabIndex={-1}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <RotateCcw size={20} aria-hidden="true" />
            <h3 id="replenish-modal-title">Reponer Habituales</h3>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="modal-close-btn"
            aria-label="Cerrar ventana"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          <p className="modal-desc">
            Selecciona productos ya comprados para devolverlos a tu lista pendiente conservando su #ID, comercio, precio de referencia e historial.
          </p>

          <div className="replenish-toolbar">
            <div className="input-wrapper">
              <Search className="input-icon" size={16} aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nombre, #ID o categoría..."
                aria-label="Buscar productos comprados para reponer"
              />
            </div>

            <select
              value={storeFilter}
              onChange={(e) => setStoreFilter(e.target.value)}
              aria-label="Filtrar por comercio"
            >
              <option value="ALL">Todos los comercios</option>
              {distinctStores.map((store) => (
                <option key={store} value={store}>
                  {store}
                </option>
              ))}
            </select>

            <select
              value={frequencyFilter}
              onChange={(e) =>
                setFrequencyFilter(e.target.value as 'ALL' | 'frequent' | 'stale')
              }
              aria-label="Filtrar por frecuencia o antigüedad"
            >
              <option value="ALL">Todos los comprados</option>
              <option value="frequent">Habituales (2+ compras)</option>
              <option value="stale">Hace 7 días o más</option>
            </select>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={handleSelectAllFiltered}
                disabled={filteredSuggestions.length === 0}
              >
                <CheckSquare size={15} aria-hidden="true" />
                <span>Seleccionar todos</span>
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={handleClearSelection}
                disabled={selectedCount === 0}
              >
                <Square size={15} aria-hidden="true" />
                <span>Ninguno</span>
              </button>
            </div>
          </div>

          <div
            className="replenish-list"
            role={filteredSuggestions.length > 0 ? 'list' : undefined}
            aria-label={filteredSuggestions.length > 0 ? 'Productos comprados disponibles para reponer' : undefined}
            style={{ overflowX: 'auto' }}
          >
            {suggestions.length === 0 ? (
              <div className="empty-state" style={{ padding: '28px 16px' }}>
                <h3>No hay productos comprados</h3>
                <p>
                  Cuando marques productos como comprados aparecerán aquí ordenados por frecuencia y antigüedad para reponerlos en un clic.
                </p>
              </div>
            ) : filteredSuggestions.length === 0 ? (
              <div className="empty-state" style={{ padding: '24px 16px' }}>
                <h3>Sin coincidencias</h3>
                <p>Prueba cambiando el texto de búsqueda o los filtros seleccionados.</p>
              </div>
            ) : (
              filteredSuggestions.map((suggestion) => {
                const { item, purchaseCount, daysSinceLastPurchase, lastPurchasedDate } =
                  suggestion;
                const isSelected = selectedIds.has(item.id);

                return (
                  <div
                    key={item.id}
                    role="listitem"
                    className={`replenish-row ${isSelected ? 'replenish-row-selected' : ''}`}
                  >
                    <label className="checkbox-container" style={{ gap: '10px', flex: 1, minWidth: 0 }}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(item.id)}
                        aria-label={`Seleccionar ${item.name} para reponer`}
                      />
                      <span className="checkmark" />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            flexWrap: 'wrap',
                          }}
                        >
                          {item.skuCode && (
                            <span className="item-sku-code tabular-nums">{item.skuCode}</span>
                          )}
                          <strong style={{ color: 'var(--text-main)' }}>{item.name}</strong>
                          <span className="replenish-freq-badge tabular-nums">
                            {formatFrequencyLabel(purchaseCount)}
                          </span>
                        </div>
                        <div className="replenish-meta tabular-nums">
                          <span>
                            <Store size={12} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: '3px' }} />
                            {item.location || 'General'}
                          </span>
                          <span>
                            {formatNumber(item.quantity)} un. ·{' '}
                            {item.unitPrice > 0 ? formatMoney(item.unitPrice) : 'Sin precio'}
                          </span>
                          <span>
                            {daysSinceLastPurchase !== null ? (
                              <Clock size={12} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: '3px' }} />
                            ) : (
                              <Calendar size={12} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: '3px' }} />
                            )}
                            {formatRecencyLabel(daysSinceLastPurchase, lastPurchasedDate)}
                          </span>
                        </div>
                      </div>
                    </label>

                    <button
                      type="button"
                      className="btn btn-sm btn-outline-primary"
                      onClick={() => handleSingleReplenish(item.id)}
                      aria-label={`Volver ${item.name} a pendientes`}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>Volver a Pendientes</span>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-sm btn-secondary" onClick={onClose}>
            Cerrar
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary tabular-nums"
            disabled={selectedCount === 0}
            aria-label={`Volver ${selectedCount} productos seleccionados a pendientes`}
            onClick={handleBatchReplenish}
          >
            <RotateCcw size={15} aria-hidden="true" />
            <span>Volver a Pendientes ({selectedCount})</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default ReplenishModal;
