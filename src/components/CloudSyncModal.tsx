import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Cloud,
  CloudOff,
  RefreshCw,
  Check,
  Copy,
  Eye,
  EyeOff,
  Sparkles,
  UploadCloud,
  DownloadCloud,
  AlertTriangle,
  Unlink,
  ShieldCheck,
} from 'lucide-react';
import { CloudSyncConfig, CloudSyncStatus } from '../types';
import { checkCloudSyncServerStatus, generateFriendlySyncKey } from '../utils/cloudSync';
import { useModalAccessibility } from '../hooks/useModalAccessibility';

export interface CloudSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: CloudSyncConfig;
  status: CloudSyncStatus;
  errorMessage: string | null;
  localItemsCount: number;
  onConnect: (syncKey: string) => Promise<{ ok: boolean; message: string }>;
  onSyncNow: () => Promise<{ ok: boolean; message: string }>;
  onForcePush: () => Promise<{ ok: boolean; message: string }>;
  onForcePull: () => Promise<{ ok: boolean; message: string }>;
  onDisconnect: () => void;
}

function formatSyncTime(ts: number | null): string {
  if (!ts || !Number.isFinite(ts)) return 'Sin sincronizar aún';
  try {
    return new Date(ts).toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Reciente';
  }
}

export const CloudSyncModal: React.FC<CloudSyncModalProps> = ({
  isOpen,
  onClose,
  config,
  status,
  errorMessage,
  localItemsCount,
  onConnect,
  onSyncNow,
  onForcePush,
  onForcePull,
  onDisconnect,
}) => {
  const [keyInput, setKeyInput] = useState(config.syncKey || '');
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [serverConfigured, setServerConfigured] = useState<boolean | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const modalCardRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useModalAccessibility({
    isOpen,
    onClose,
    containerRef: modalCardRef,
    initialFocusRef: closeBtnRef,
  });

  useEffect(() => {
    if (!isOpen) return;
    setKeyInput(config.syncKey || '');
    setFeedback(null);
    setCopied(false);

    let cancelled = false;
    checkCloudSyncServerStatus().then((res) => {
      if (!cancelled) {
        setServerConfigured(res.configured);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, config.syncKey]);

  if (!isOpen) return null;

  const isConnected = config.enabled && config.syncKey.trim().length >= 4;
  const trimmedKey = keyInput.trim();
  const isKeyValid = trimmedKey.length >= 4 && trimmedKey.length <= 128;

  const handleGenerateKey = () => {
    const generated = generateFriendlySyncKey();
    setKeyInput(generated);
    setShowKey(true);
    setFeedback(null);
  };

  const handleCopyKey = async () => {
    const valueToCopy = isConnected ? config.syncKey : trimmedKey;
    if (!valueToCopy) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(valueToCopy);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      setFeedback({ type: 'error', text: 'No se pudo copiar automáticamente. Cópiala manualmente.' });
    }
  };

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isKeyValid || isBusy) return;
    setIsBusy(true);
    setFeedback(null);
    const res = await onConnect(trimmedKey);
    setIsBusy(false);
    setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
    if (res.ok) {
      setServerConfigured(true);
    }
  };

  const handleManualSync = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setFeedback(null);
    const res = await onSyncNow();
    setIsBusy(false);
    setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
  };

  const handleForcePushClick = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setFeedback(null);
    const res = await onForcePush();
    setIsBusy(false);
    setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
  };

  const handleForcePullClick = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setFeedback(null);
    const res = await onForcePull();
    setIsBusy(false);
    setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
  };

  const handleDisconnectClick = () => {
    onDisconnect();
    setShowAdvanced(false);
    setFeedback({
      type: 'success',
      text: 'Sincronización desactivada en este equipo. Tus datos locales siguen intactos.',
    });
  };

  const statusTone =
    status === 'synced'
      ? 'is-synced'
      : status === 'syncing'
      ? 'is-syncing'
      : status === 'offline' || status === 'unconfigured' || serverConfigured === false
      ? 'is-warn'
      : status === 'error'
      ? 'is-error'
      : 'is-idle';

  const statusHeadline =
    serverConfigured === false || status === 'unconfigured'
      ? 'Falta conectar Upstash Redis en Vercel'
      : status === 'syncing'
      ? 'Sincronizando con la nube...'
      : status === 'synced'
      ? 'Sincronizado en la nube'
      : status === 'offline'
      ? 'Sin conexión (cambios guardados localmente)'
      : status === 'error'
      ? 'Error al sincronizar'
      : isConnected
      ? 'Conectado a la nube'
      : 'Solo almacenamiento local en este navegador';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cloud-sync-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card modal-card-cloud-sync" ref={modalCardRef} tabIndex={-1}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <Cloud size={20} className="text-primary" aria-hidden="true" />
            <h3 id="cloud-sync-modal-title">Sincronización en la Nube</h3>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="modal-close-btn"
            aria-label="Cerrar ventana de sincronización"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body cloud-sync-modal-body">
          {/* Banner de estado actual */}
          <div className={`cloud-sync-status-card ${statusTone}`} role="status" aria-live="polite">
            <div className="cloud-sync-status-icon" aria-hidden="true">
              {status === 'syncing' ? (
                <RefreshCw size={18} className="spin" />
              ) : status === 'offline' || status === 'unconfigured' || serverConfigured === false ? (
                <CloudOff size={18} />
              ) : status === 'error' ? (
                <AlertTriangle size={18} />
              ) : isConnected ? (
                <ShieldCheck size={18} />
              ) : (
                <Cloud size={18} />
              )}
            </div>
            <div className="cloud-sync-status-copy">
              <strong>{statusHeadline}</strong>
              <span className="tabular-nums">
                {isConnected
                  ? `Última sync: ${formatSyncTime(config.lastSyncedAt)} · Rev. #${
                      config.lastSyncedRevision
                    } · ${localItemsCount} prod. locales`
                  : `${localItemsCount} productos guardados hoy solo en este dispositivo`}
              </span>
              {errorMessage && status === 'error' && (
                <span className="cloud-sync-status-err">{errorMessage}</span>
              )}
            </div>
          </div>

          {/* Guía rápida si Upstash Redis aún no está conectado en Vercel */}
          {serverConfigured === false && (
            <div className="cloud-sync-setup-guide">
              <strong>Cómo activar la base gratuita en Vercel (1 minuto):</strong>
              <ol>
                <li>
                  Abre tu proyecto en <strong>Vercel</strong> → pestaña <strong>Storage</strong> →{' '}
                  <strong>Create Database</strong>.
                </li>
                <li>
                  Elige <strong>Upstash</strong> → <strong>Upstash for Redis</strong> (plan gratuito)
                  y conéctalo a tu proyecto.
                </li>
                <li>
                  Haz un <strong>Redeploy</strong> en Vercel: las variables{' '}
                  <code>UPSTASH_REDIS_REST_URL</code> y <code>UPSTASH_REDIS_REST_TOKEN</code> se
                  configuran solas.
                </li>
              </ol>
            </div>
          )}

          {/* Formulario de Clave de Sincronización */}
          <form className="cloud-sync-form" onSubmit={handleConnectSubmit}>
            <div className="cloud-sync-field-head">
              <label htmlFor="cloud-sync-key-input" className="input-label">
                Clave personal de sincronización
              </label>
              <div className="cloud-sync-field-helpers">
                {!isConnected && (
                  <button
                    type="button"
                    className="cloud-sync-text-btn"
                    onClick={handleGenerateKey}
                    title="Generar una clave fácil de escribir en el celular"
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>Generar</span>
                  </button>
                )}
                {(isConnected ? config.syncKey : trimmedKey) && (
                  <button
                    type="button"
                    className="cloud-sync-text-btn"
                    onClick={handleCopyKey}
                    title="Copiar clave para pegarla en tu celular"
                  >
                    {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                    <span>{copied ? 'Copiada' : 'Copiar'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="cloud-sync-key-row">
              <input
                id="cloud-sync-key-input"
                type={showKey ? 'text' : 'password'}
                className="cloud-sync-key-input"
                placeholder="Ej: mi-lista-casa-2026 (mín. 4 caracteres)"
                aria-label="Clave personal de sincronización"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={keyInput}
                disabled={isConnected || isBusy}
                onChange={(e) => {
                  setKeyInput(e.target.value);
                  setFeedback(null);
                }}
              />
              <button
                type="button"
                className="cloud-sync-eye-btn"
                aria-label={showKey ? 'Ocultar clave' : 'Mostrar clave'}
                title={showKey ? 'Ocultar clave' : 'Mostrar clave'}
                onClick={() => setShowKey((prev) => !prev)}
              >
                {showKey ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
              </button>
            </div>

            <p className="cloud-sync-hint">
              Usa exactamente la misma clave en tu <strong>PC</strong> y en tu{' '}
              <strong>celular</strong>. Si tu PC ya tiene productos, primero actívala en la PC para
              subirlos y luego ingresa la misma clave en el celular para descargarlos.
            </p>

            {feedback && (
              <div
                className={`cloud-sync-feedback ${
                  feedback.type === 'success' ? 'is-success' : 'is-error'
                }`}
                role={feedback.type === 'error' ? 'alert' : 'status'}
              >
                {feedback.text}
              </div>
            )}

            <div className="cloud-sync-primary-actions">
              {!isConnected ? (
                <button
                  type="submit"
                  id="btn-activate-cloud-sync"
                  className="btn btn-primary"
                  disabled={!isKeyValid || isBusy}
                >
                  {isBusy ? (
                    <RefreshCw size={16} className="spin" aria-hidden="true" />
                  ) : (
                    <Cloud size={16} aria-hidden="true" />
                  )}
                  <span>{isBusy ? 'Conectando...' : 'Activar y sincronizar'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  id="btn-sync-now"
                  className="btn btn-primary"
                  disabled={isBusy}
                  onClick={handleManualSync}
                >
                  <RefreshCw size={16} className={isBusy ? 'spin' : ''} aria-hidden="true" />
                  <span>{isBusy ? 'Sincronizando...' : 'Sincronizar ahora'}</span>
                </button>
              )}
            </div>
          </form>

          {/* Opciones avanzadas cuando ya está conectado */}
          {isConnected && (
            <div className="cloud-sync-advanced">
              <button
                type="button"
                className="cloud-sync-advanced-toggle"
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced((prev) => !prev)}
              >
                <span>{showAdvanced ? 'Ocultar opciones manuales' : 'Opciones manuales y desconexión'}</span>
              </button>

              {showAdvanced && (
                <div className="cloud-sync-advanced-panel">
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={isBusy}
                    onClick={handleForcePushClick}
                    title="Reemplaza la copia de la nube con los datos actuales de este equipo"
                  >
                    <UploadCloud size={15} aria-hidden="true" />
                    <span>Subir este equipo → Nube</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={isBusy}
                    onClick={handleForcePullClick}
                    title="Reemplaza los datos de este equipo con la copia guardada en la nube"
                  >
                    <DownloadCloud size={15} aria-hidden="true" />
                    <span>Bajar Nube → este equipo</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-outline"
                    disabled={isBusy}
                    onClick={handleDisconnectClick}
                  >
                    <Unlink size={15} aria-hidden="true" />
                    <span>Desconectar este equipo</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
