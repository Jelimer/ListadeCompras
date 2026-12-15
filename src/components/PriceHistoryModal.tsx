import React, { useMemo, useRef } from 'react';
import { X, TrendingUp, Store, Tag } from 'lucide-react';
import { ShoppingItem } from '../types';
import { useModalAccessibility } from '../hooks/useModalAccessibility';
import { computePriceTrend } from '../utils/priceInsights';
import { formatMoney, formatNumber } from '../utils/formatters';

export interface PriceHistoryModalProps {
  item: ShoppingItem | null;
  isOpen: boolean;
  onClose: () => void;
}

function renderTrendBadge(
  direction: 'up' | 'down' | 'same' | 'none',
  deltaPercent: number | null
): React.ReactNode {
  if (direction === 'none') {
    return (
      <span className="price-trend-badge price-trend-same">
        Sin variación previa
      </span>
    );
  }
  if (direction === 'same') {
    return (
      <span className="price-trend-badge price-trend-same">
        = Sin cambios (0%)
      </span>
    );
  }
  if (direction === 'up') {
    const pctText =
      deltaPercent !== null ? ` +${formatNumber(deltaPercent, 1)}%` : ' Subió';
    return (
      <span className="price-trend-badge price-trend-up">
        ▲{pctText}
      </span>
    );
  }
  const pctText =
    deltaPercent !== null ? ` ${formatNumber(deltaPercent, 1)}%` : ' Bajó';
  return (
    <span className="price-trend-badge price-trend-down">
      ▼{pctText}
    </span>
  );
}

function renderRowVariation(
  currentPrice: number,
  olderPrice: number | undefined
): React.ReactNode {
  if (olderPrice === undefined || !Number.isFinite(olderPrice)) {
    return <span className="price-trend-badge price-trend-same">Base</span>;
  }
  if (olderPrice <= 0) {
    if (currentPrice > 0) {
      return <span className="price-trend-badge price-trend-up">▲ Nuevo</span>;
    }
    return <span className="price-trend-badge price-trend-same">= 0%</span>;
  }
  const diff = Math.round((currentPrice - olderPrice) * 100) / 100;
  if (Math.abs(diff) < 0.005) {
    return <span className="price-trend-badge price-trend-same">= 0%</span>;
  }
  const pct = Math.round(((currentPrice - olderPrice) / olderPrice) * 1000) / 10;
  if (diff > 0) {
    return (
      <span className="price-trend-badge price-trend-up">
        ▲ +{formatNumber(pct, 1)}%
      </span>
    );
  }
  return (
    <span className="price-trend-badge price-trend-down">
      ▼ {formatNumber(pct, 1)}%
    </span>
  );
}

export const PriceHistoryModal: React.FC<PriceHistoryModalProps> = ({
  item,
  isOpen,
  onClose,
}) => {
  const modalCardRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const effectiveOpen = Boolean(isOpen && item);

  useModalAccessibility({
    isOpen: effectiveOpen,
    onClose,
    containerRef: modalCardRef,
    initialFocusRef: closeBtnRef,
  });

  const trend = useMemo(
    () => (item ? computePriceTrend(item) : null),
    [item]
  );

  const history = useMemo(
    () => (item && Array.isArray(item.purchaseHistory) ? item.purchaseHistory : []),
    [item]
  );

  const averagePrice = useMemo(() => {
    const validPrices = history
      .map((entry) => Number(entry?.unitPrice))
      .filter((p) => Number.isFinite(p) && p > 0);
    if (validPrices.length === 0) return null;
    const sum = validPrices.reduce((acc, p) => acc + p, 0);
    return Math.round((sum / validPrices.length) * 100) / 100;
  }, [history]);

  if (!effectiveOpen || !item || !trend) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="price-history-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card price-history-modal-box" ref={modalCardRef} tabIndex={-1}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <TrendingUp size={20} aria-hidden="true" />
            <h3 id="price-history-modal-title">Historial de Precios</h3>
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
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
            }}
          >
            {item.skuCode && <span className="item-sku-code">{item.skuCode}</span>}
            <strong style={{ fontSize: '1.05rem', color: 'var(--text-main)' }}>
              {item.name}
            </strong>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '0.8rem',
                color: 'var(--text-secondary)',
              }}
            >
              <Tag size={13} aria-hidden="true" />
              {item.category || 'General'}
            </span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '0.8rem',
                color: 'var(--text-secondary)',
              }}
            >
              <Store size={13} aria-hidden="true" />
              {item.location || 'General'}
            </span>
          </div>

          <div className="price-summary-grid" role="region" aria-label="Resumen histórico de precios">
            <div className="price-summary-card">
              <span className="ledger-metric-label">Precio actual</span>
              <strong className="tabular-nums" style={{ fontSize: '1.1rem' }}>
                {trend.currentPrice > 0 ? formatMoney(trend.currentPrice) : 'Sin precio'}
              </strong>
              <div>{renderTrendBadge(trend.direction, trend.deltaPercent)}</div>
            </div>

            <div className="price-summary-card">
              <span className="ledger-metric-label">Mínimo histórico</span>
              <strong className="tabular-nums" style={{ fontSize: '1.1rem' }}>
                {trend.lowestPrice !== null ? formatMoney(trend.lowestPrice) : 'Sin registros'}
              </strong>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {trend.bestStore ? `Mejor comercio: ${trend.bestStore}` : 'Sin comercio registrado'}
              </span>
            </div>

            <div className="price-summary-card">
              <span className="ledger-metric-label">Promedio histórico</span>
              <strong className="tabular-nums" style={{ fontSize: '1.1rem' }}>
                {averagePrice !== null ? formatMoney(averagePrice) : 'Sin registros'}
              </strong>
              <span className="tabular-nums" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {trend.entriesCount === 1
                  ? '1 compra registrada'
                  : `${trend.entriesCount} compras registradas`}
              </span>
            </div>
          </div>

          <div className="price-table-wrap" style={{ overflowX: 'auto' }}>
            {history.length === 0 ? (
              <div className="empty-state" style={{ padding: '24px 16px' }}>
                <h3>Sin historial de compras</h3>
                <p>
                  Cuando marques este producto como comprado o escanees un ticket, aquí verás la evolución de su precio por comercio.
                </p>
              </div>
            ) : (
              <table className="price-history-table">
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Comercio</th>
                    <th scope="col">Cantidad</th>
                    <th scope="col">Precio Unit.</th>
                    <th scope="col">Variación</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((entry, idx) => {
                    const olderEntry = history[idx + 1];
                    return (
                      <tr key={`${entry.date}-${entry.storeName}-${idx}`}>
                        <td className="tabular-nums">{entry.date || '—'}</td>
                        <td>{entry.storeName || 'General'}</td>
                        <td className="tabular-nums">{formatNumber(entry.quantity || 1)}</td>
                        <td className="tabular-nums">
                          {entry.unitPrice > 0 ? formatMoney(entry.unitPrice) : '$0,00'}
                        </td>
                        <td>{renderRowVariation(entry.unitPrice, olderEntry?.unitPrice)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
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

export default PriceHistoryModal;
