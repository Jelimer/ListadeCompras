import React, { useState, useRef } from 'react';
import { X, FileCode, FileSpreadsheet } from 'lucide-react';
import {
  ShoppingItem,
  PurchaseReceipt,
  StoredStoreCoordinate,
  JsonBackupExtras,
  TripsData,
  RouteOrigin,
} from '../types';
import { exportJSON, exportCSV } from '../utils/exportImport';
import { useModalAccessibility } from '../hooks/useModalAccessibility';

export interface ExportModalProps {
  items: ShoppingItem[];
  budget: number;
  isOpen: boolean;
  onClose: () => void;
  receipts?: PurchaseReceipt[];
  locationOrder?: string[];
  storeCoordinates?: Record<string, StoredStoreCoordinate>;
  tripsData?: TripsData;
  origin?: RouteOrigin;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  items,
  budget,
  isOpen,
  onClose,
  receipts,
  locationOrder,
  storeCoordinates,
  tripsData,
  origin,
}) => {
  const [includeFullBackup, setIncludeFullBackup] = useState(true);
  const modalCardRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useModalAccessibility({
    isOpen,
    onClose,
    containerRef: modalCardRef,
    initialFocusRef: closeBtnRef,
  });

  if (!isOpen) return null;

  const downloadFile = (content: string, filename: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onClose();
  };

  const handleExportJSON = () => {
    const extras: JsonBackupExtras | undefined = includeFullBackup
      ? {
          ...(receipts !== undefined ? { receipts } : {}),
          ...(locationOrder !== undefined ? { locationOrder } : {}),
          ...(storeCoordinates !== undefined ? { storeCoordinates } : {}),
          ...(tripsData !== undefined ? { tripsData } : {}),
          ...(origin !== undefined ? { origin } : {}),
        }
      : undefined;
    const json = exportJSON(items, budget, extras);
    const dateStr = new Date().toISOString().split('T')[0];
    downloadFile(json, `lista-compras-${dateStr}.json`, 'application/json');
  };

  const handleExportCSV = () => {
    const csv = exportCSV(items);
    const dateStr = new Date().toISOString().split('T')[0];
    downloadFile(csv, `lista-compras-${dateStr}.csv`, 'text/csv;charset=utf-8;');
  };

  const receiptsCount = receipts?.length ?? 0;
  const coordsCount = storeCoordinates ? Object.keys(storeCoordinates).length : 0;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" ref={modalCardRef} tabIndex={-1}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <h3 id="export-modal-title">Exportar Lista</h3>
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
            Elige el formato en el que deseas exportar y guardar una copia de tu lista de compras:
          </p>

          <div className="export-backup-option">
            <label className="checkbox-container" style={{ fontSize: '13px', gap: '10px' }}>
              <input
                type="checkbox"
                checked={includeFullBackup}
                onChange={(e) => setIncludeFullBackup(e.target.checked)}
              />
              <span className="checkmark" />
              <span>Incluir historial de tickets y ubicaciones GPS en el respaldo JSON</span>
            </label>
            <p
              className="tabular-nums"
              style={{
                margin: '6px 0 0 28px',
                fontSize: '12px',
                color: 'var(--text-secondary)',
              }}
            >
              Respalda {receiptsCount} {receiptsCount === 1 ? 'ticket' : 'tickets'}, orden de comercios y {coordsCount} {coordsCount === 1 ? 'ubicación guardada' : 'ubicaciones guardadas'}.
            </p>
          </div>

          <div className="modal-actions-grid" style={{ marginTop: '16px' }}>
            <button
              type="button"
              className="btn btn-primary"
              aria-label="Exportar lista de compras como archivo JSON completo"
              onClick={handleExportJSON}
            >
              <FileCode size={18} aria-hidden="true" />
              <span>Exportar como JSON (Completo)</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              aria-label="Exportar lista de compras como archivo CSV para Excel"
              onClick={handleExportCSV}
            >
              <FileSpreadsheet size={18} aria-hidden="true" />
              <span>Exportar como CSV (Excel)</span>
            </button>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-sm btn-secondary" onClick={onClose}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
};
