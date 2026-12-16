import React from 'react';
import {
  Share2,
  Printer,
  Download,
  Upload,
  Moon,
  Sun,
  Receipt,
  Layers,
  Cloud,
  CloudOff,
  RefreshCw,
} from 'lucide-react';
import { formatMoney } from '../utils/formatters';
import { CloudSyncStatus } from '../types';

interface HeaderProps {
  isOnline: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenReceiptScanner: () => void;
  receiptsCount?: number;
  totalItemsCount?: number;
  pendingCount?: number;
  totalPendingAmount?: number;
  totalSpentAmount?: number;
  onOpenShare: () => void;
  onPrint: () => void;
  onExport: () => void;
  onImportClick: () => void;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  cloudSyncStatus?: CloudSyncStatus;
  cloudSyncEnabled?: boolean;
  onOpenCloudSync?: () => void;
}

export const Header: React.FC<HeaderProps> = React.memo(({
  isOnline,
  theme,
  onToggleTheme,
  onOpenReceiptScanner,
  receiptsCount = 0,
  totalItemsCount = 0,
  pendingCount = 0,
  totalPendingAmount = 0,
  totalSpentAmount = 0,
  onOpenShare,
  onPrint,
  onExport,
  onImportClick,
  onFileChange,
  cloudSyncStatus = 'disabled',
  cloudSyncEnabled = false,
  onOpenCloudSync,
}) => {
  const syncBtnClass =
    cloudSyncStatus === 'synced'
      ? 'is-synced'
      : cloudSyncStatus === 'syncing'
      ? 'is-syncing'
      : cloudSyncStatus === 'offline' || cloudSyncStatus === 'unconfigured'
      ? 'is-warn'
      : cloudSyncStatus === 'error'
      ? 'is-error'
      : '';

  const syncBtnLabel =
    cloudSyncStatus === 'syncing'
      ? 'Sincronizando...'
      : cloudSyncStatus === 'synced'
      ? 'En la nube'
      : cloudSyncStatus === 'offline'
      ? 'Pendiente'
      : cloudSyncStatus === 'unconfigured'
      ? 'Configurar nube'
      : cloudSyncStatus === 'error'
      ? 'Error nube'
      : cloudSyncEnabled
      ? 'En la nube'
      : 'Sincronizar';

  const syncBtnTitle =
    cloudSyncStatus === 'synced'
      ? 'Lista sincronizada en la nube (PC y celular). Clic para ver estado o clave.'
      : cloudSyncStatus === 'syncing'
      ? 'Sincronizando cambios con la nube...'
      : cloudSyncStatus === 'offline'
      ? 'Sin conexión: los cambios se subirán automáticamente al volver la señal.'
      : cloudSyncStatus === 'unconfigured'
      ? 'Falta conectar Upstash Redis en Vercel. Clic para ver la guía rápida.'
      : cloudSyncStatus === 'error'
      ? 'Error al sincronizar con la nube. Clic para reintentar o revisar la clave.'
      : 'Sincronizar tu lista entre PC y celular mediante la nube';
  return (
    <header role="banner" className="executive-header">
      <div className="brand">
        <div className="brand-title-row">
          <div className="brand-mark-box" aria-hidden="true">
            <Layers size={18} />
          </div>
          <div className="brand-copy-stack">
            <div className="brand-heading-inline">
              <h1>Lista de Compra</h1>
              <span className="brand-edition-tag">PRO</span>
              <div
                id="networkStatusBadge"
                className={`network-badge ${isOnline ? 'online' : 'offline'}`}
                role="status"
                aria-live="polite"
              >
                <span className="badge-dot" aria-hidden="true"></span>
                <span className="badge-text">{isOnline ? 'En línea' : 'Sin conexión'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Cinta de métricas ejecutivas rápidas en escritorio */}
      <div className="header-executive-ledger" aria-label="Resumen ejecutivo rápido">
        <div className="ledger-metric-item">
          <span className="ledger-metric-label">Catálogo</span>
          <span className="ledger-metric-value tabular-nums">
            {totalItemsCount} <small>({pendingCount} pend.)</small>
          </span>
        </div>
        <span className="ledger-divider" aria-hidden="true" />
        <div className="ledger-metric-item">
          <span className="ledger-metric-label">Por Comprar</span>
          <span className="ledger-metric-value tabular-nums">{formatMoney(totalPendingAmount)}</span>
        </div>
        <span className="ledger-divider" aria-hidden="true" />
        <div className="ledger-metric-item">
          <span className="ledger-metric-label">Ejecutado</span>
          <span className="ledger-metric-value ledger-emerald tabular-nums">
            {formatMoney(totalSpentAmount)}
          </span>
        </div>
      </div>

      <div className="header-actions">
        {onOpenCloudSync && (
          <button
            id="cloudSyncButton"
            className={`btn-cloud-sync-header ${syncBtnClass}`}
            type="button"
            aria-label={syncBtnTitle}
            title={syncBtnTitle}
            onClick={onOpenCloudSync}
          >
            {cloudSyncStatus === 'syncing' ? (
              <RefreshCw size={15} className="spin" aria-hidden="true" />
            ) : cloudSyncStatus === 'offline' || cloudSyncStatus === 'unconfigured' ? (
              <CloudOff size={15} aria-hidden="true" />
            ) : (
              <Cloud size={15} aria-hidden="true" />
            )}
            <span className="cloud-sync-header-label">{syncBtnLabel}</span>
            {cloudSyncEnabled && <span className="cloud-sync-status-dot" aria-hidden="true" />}
          </button>
        )}

        <button
          id="scanReceiptButton"
          className="btn-scan-ticket-header"
          type="button"
          aria-label={
            receiptsCount > 0
              ? `Subir foto de ticket o ver ${receiptsCount} compras procesadas`
              : 'Subir foto de ticket o ver compras procesadas'
          }
          title="Subir foto del ticket para procesar la compra hecha y sus precios"
          onClick={onOpenReceiptScanner}
        >
          <Receipt size={16} aria-hidden="true" />
          <span className="scan-ticket-label">Subir Ticket</span>
          {receiptsCount > 0 && (
            <span className="scan-ticket-count tabular-nums">{receiptsCount}</span>
          )}
        </button>

        <div className="header-utility-group" role="group" aria-label="Herramientas de documento">
          <button
            id="shareButton"
            className="icon-button"
            type="button"
            aria-label="Compartir lista"
            title="Compartir lista por WhatsApp o copiar"
            onClick={onOpenShare}
          >
            <Share2 size={18} aria-hidden="true" />
          </button>

          <button
            id="printButton"
            className="icon-button"
            type="button"
            aria-label="Imprimir lista"
            title="Imprimir o guardar en PDF"
            onClick={onPrint}
          >
            <Printer size={18} aria-hidden="true" />
          </button>

          <button
            id="exportButton"
            className="icon-button"
            type="button"
            aria-label="Exportar lista"
            title="Exportar lista (JSON / CSV)"
            onClick={onExport}
          >
            <Download size={18} aria-hidden="true" />
          </button>

          <button
            id="importButton"
            className="icon-button"
            type="button"
            aria-label="Importar lista"
            title="Importar lista (JSON / CSV)"
            onClick={onImportClick}
          >
            <Upload size={18} aria-hidden="true" />
          </button>
          <input
            type="file"
            id="importFileInput"
            accept=".json,.csv"
            style={{ display: 'none' }}
            aria-hidden="true"
            onChange={onFileChange}
          />

          <button
            id="themeToggle"
            className="icon-button"
            type="button"
            aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            aria-pressed={theme === 'dark'}
            title={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? (
              <Sun size={18} aria-hidden="true" />
            ) : (
              <Moon size={18} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
});

Header.displayName = 'Header';
