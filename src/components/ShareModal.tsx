import React, { useState, useMemo, useRef, useEffect } from 'react';
import { X, Copy, Check, MessageCircle, Share2 } from 'lucide-react';
import { ShoppingItem } from '../types';
import { formatShoppingList, shareShoppingList } from '../utils/share';
import { isPendingLocationName, normalizeLocKey } from '../utils/locations';
import { useModalAccessibility } from '../hooks/useModalAccessibility';

export interface ShareModalProps {
  items: ShoppingItem[];
  isOpen: boolean;
  onClose: () => void;
  distinctLocations?: string[];
}

export const ShareModal: React.FC<ShareModalProps> = ({
  items,
  isOpen,
  onClose,
  distinctLocations,
}) => {
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [includePrices, setIncludePrices] = useState(true);
  const [storeFilter, setStoreFilter] = useState('ALL');
  const [copied, setCopied] = useState(false);
  const modalCardRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useModalAccessibility({
    isOpen,
    onClose,
    containerRef: modalCardRef,
    initialFocusRef: closeBtnRef,
  });

  const storeOptions = useMemo(() => {
    if (Array.isArray(distinctLocations)) {
      const seen = new Set<string>();
      const clean: string[] = [];
      distinctLocations.forEach((loc) => {
        const trimmed = String(loc || '').trim();
        if (!trimmed) return;
        const key = normalizeLocKey(trimmed);
        if (!seen.has(key)) {
          seen.add(key);
          clean.push(trimmed);
        }
      });
      return clean;
    }

    const map = new Map<string, string>();
    items.forEach((item) => {
      if (item.location && item.location.trim() && !isPendingLocationName(item.location)) {
        const trimmed = item.location.trim();
        const key = normalizeLocKey(trimmed);
        if (!map.has(key)) {
          map.set(key, trimmed);
        }
      }
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'es'));
  }, [distinctLocations, items]);

  useEffect(() => {
    if (isOpen && storeFilter !== 'ALL') {
      const exists = storeOptions.some(
        (loc) => normalizeLocKey(loc) === normalizeLocKey(storeFilter)
      );
      if (!exists) {
        setStoreFilter('ALL');
      }
    }
  }, [isOpen, storeFilter, storeOptions]);

  useEffect(() => {
    if (!isOpen) {
      setCopied(false);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const formattedText = useMemo(
    () =>
      formatShoppingList(items, {
        includeCompleted,
        includePrices,
        storeFilter,
      }),
    [items, includeCompleted, includePrices, storeFilter]
  );

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formattedText);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {}
  };

  const handleWhatsApp = () => {
    const encoded = encodeURIComponent(formattedText);
    window.open(`https://api.whatsapp.com/send?text=${encoded}`, '_blank', 'noopener,noreferrer');
  };

  const handleNativeShare = async () => {
    await shareShoppingList(items, {
      includeCompleted,
      includePrices,
      storeFilter,
    });
  };

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" ref={modalCardRef} tabIndex={-1}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <Share2 size={20} aria-hidden="true" />
            <h3 id="share-modal-title">Compartir Lista de Compras</h3>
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
          <div className="share-store-filter">
            <label htmlFor="share-store-select" className="input-label">
              Comercio:
            </label>
            <select
              id="share-store-select"
              value={storeFilter}
              onChange={(e) => setStoreFilter(e.target.value)}
            >
              <option value="ALL">Todos los comercios</option>
              {storeOptions.map((store) => (
                <option key={store} value={store}>
                  {store}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
            <label className="checkbox-container" style={{ fontSize: '13px', gap: '8px' }}>
              <input
                type="checkbox"
                checked={includeCompleted}
                onChange={(e) => setIncludeCompleted(e.target.checked)}
              />
              <span className="checkmark" />
              <span>Incluir comprados</span>
            </label>
            <label className="checkbox-container" style={{ fontSize: '13px', gap: '8px' }}>
              <input
                type="checkbox"
                checked={includePrices}
                onChange={(e) => setIncludePrices(e.target.checked)}
              />
              <span className="checkmark" />
              <span>Incluir precios</span>
            </label>
          </div>

          <div
            role="region"
            aria-label="Vista previa del texto para compartir"
            tabIndex={0}
            className="tabular-nums"
            style={{
              background: 'var(--bg-input)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              padding: '12px',
              maxHeight: '220px',
              overflowY: 'auto',
              whiteSpace: 'pre-wrap',
              fontSize: '13px',
              fontFamily: 'var(--font-mono)',
              color: 'var(--text-main)',
            }}
          >
            {formattedText}
          </div>

          <div className="modal-actions-grid" style={{ marginTop: '4px' }}>
            <button
              type="button"
              className="btn btn-primary"
              aria-label="Compartir lista por WhatsApp"
              onClick={handleWhatsApp}
            >
              <MessageCircle size={18} aria-hidden="true" />
              <span>WhatsApp</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              aria-label={copied ? 'Texto copiado al portapapeles' : 'Copiar texto de la lista al portapapeles'}
              onClick={handleCopy}
            >
              {copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
              <span>{copied ? '¡Copiado!' : 'Copiar Texto'}</span>
            </button>
            {canNativeShare && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ gridColumn: 'span 2' }}
                onClick={handleNativeShare}
              >
                <Share2 size={18} aria-hidden="true" />
                <span>Compartir en aplicaciones...</span>
              </button>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-sm btn-secondary" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
