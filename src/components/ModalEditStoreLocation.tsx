import React, { useState, useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin, X, Search, Check, Crosshair, ExternalLink } from 'lucide-react';
import { StoredStoreCoordinate, RouteOrigin } from '../types';
import { geocodeAddress } from '../utils/mapRoute';
import {
  DEFAULT_ORIGIN,
  loadStoredCoordinates,
  saveStoreCoordinate,
  removeStoreCoordinate,
  normalizeStoreKey,
} from '../utils/storage';
import { useModalAccessibility } from '../hooks/useModalAccessibility';
import { escapeHtml } from '../utils/formatters';

interface ModalEditStoreLocationProps {
  storeName: string | null;
  origin?: RouteOrigin;
  theme?: 'light' | 'dark';
  onClose: () => void;
  onStartMapPicker: (storeName: string) => void;
  onLocationSaved: () => void;
}

export const ModalEditStoreLocation: React.FC<ModalEditStoreLocationProps> = ({
  storeName,
  origin,
  theme = 'light',
  onClose,
  onStartMapPicker,
  onLocationSaved,
}) => {
  const modalCardRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const addressInputRef = useRef<string>('');
  const storeNameRef = useRef<string | null>(storeName);
  storeNameRef.current = storeName;
  const onLocationSavedRef = useRef(onLocationSaved);
  onLocationSavedRef.current = onLocationSaved;

  useModalAccessibility({
    isOpen: Boolean(storeName),
    onClose,
    containerRef: modalCardRef,
    initialFocusRef: inputRef,
  });

  const [savedCoord, setSavedCoord] = useState<StoredStoreCoordinate | undefined>(() => {
    if (!storeName) return undefined;
    const stored = loadStoredCoordinates();
    return stored[normalizeStoreKey(storeName)];
  });
  const [addressInput, setAddressInput] = useState(savedCoord?.address || '');
  addressInputRef.current = addressInput;
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusType, setStatusType] = useState<'info' | 'success' | 'error'>('info');

  useEffect(() => {
    if (!storeName) {
      setSavedCoord(undefined);
      setAddressInput('');
      setStatusMessage(null);
      return;
    }
    const stored = loadStoredCoordinates();
    const coord = stored[normalizeStoreKey(storeName)];
    setSavedCoord(coord);
    setAddressInput(coord?.address || '');
    setStatusMessage(null);
    setStatusType('info');
  }, [storeName]);

  // Inicializar mini-mapa interactivo Leaflet dentro del modal para verificar y ajustar el pin
  useEffect(() => {
    if (!storeName) return;
    const container = mapContainerRef.current;
    if (!container) return;

    let disposed = false;
    const stored = loadStoredCoordinates();
    const initialCoord = stored[normalizeStoreKey(storeName)];
    const fallbackLat = origin?.lat ?? DEFAULT_ORIGIN.lat;
    const fallbackLng = origin?.lng ?? DEFAULT_ORIGIN.lng;
    const initLat = initialCoord?.lat ?? fallbackLat;
    const initLng = initialCoord?.lng ?? fallbackLng;
    const initZoom = initialCoord ? 16 : 14;

    const map = L.map(container, {
      center: [initLat, initLng],
      zoom: initZoom,
      zoomControl: true,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
    });
    mapInstanceRef.current = map;

    const pinIcon = L.divIcon({
      className: 'modal-store-preview-pin-wrap',
      html: `<div class="modal-store-preview-pin" aria-hidden="true"><span></span></div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 26],
    });

    const commitPoint = (lat: number, lng: number) => {
      const activeStore = storeNameRef.current;
      if (!activeStore) return;
      const roundedLat = Math.round(lat * 1e6) / 1e6;
      const roundedLng = Math.round(lng * 1e6) / 1e6;
      const typedAddress = addressInputRef.current.trim();
      const nextCoord: StoredStoreCoordinate = {
        lat: roundedLat,
        lng: roundedLng,
        address: typedAddress || `${roundedLat.toFixed(5)}, ${roundedLng.toFixed(5)}`,
        displayName: activeStore,
        source: 'picker',
      };
      saveStoreCoordinate(activeStore, nextCoord);
      setSavedCoord(nextCoord);
      setStatusType('success');
      setStatusMessage(
        `¡Punto exacto guardado! (${roundedLat.toFixed(5)}, ${roundedLng.toFixed(5)})`
      );
      onLocationSavedRef.current();
    };

    const placeOrMoveMarker = (lat: number, lng: number, label: string) => {
      const safeLabel = escapeHtml(label);
      if (markerRef.current) {
        markerRef.current.setLatLng([lat, lng]);
        markerRef.current.setTooltipContent(safeLabel);
      } else {
        const m = L.marker([lat, lng], {
          icon: pinIcon,
          draggable: true,
        })
          .bindTooltip(safeLabel, {
            permanent: true,
            direction: 'top',
            offset: [0, -24],
            className: 'modal-store-preview-tooltip',
          })
          .addTo(map);
        m.on('dragend', () => {
          const pos = m.getLatLng();
          commitPoint(pos.lat, pos.lng);
        });
        markerRef.current = m;
      }
    };

    if (initialCoord) {
      placeOrMoveMarker(initialCoord.lat, initialCoord.lng, storeName);
    }

    map.on('click', (e: L.LeafletMouseEvent) => {
      const activeStore = storeNameRef.current;
      if (!activeStore) return;
      placeOrMoveMarker(e.latlng.lat, e.latlng.lng, activeStore);
      commitPoint(e.latlng.lat, e.latlng.lng);
    });

    const invalidate = () => {
      if (disposed || !mapInstanceRef.current) return;
      const el = mapInstanceRef.current.getContainer();
      if (!el || !el.isConnected || el.clientWidth <= 0 || el.clientHeight <= 0) return;
      mapInstanceRef.current.invalidateSize({ animate: false });
    };

    const rafId = requestAnimationFrame(invalidate);
    const t1 = window.setTimeout(invalidate, 80);
    const t2 = window.setTimeout(invalidate, 260);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.stop();
          mapInstanceRef.current.remove();
        } catch {
          // Ignorar errores si el nodo ya fue desmontado
        }
        mapInstanceRef.current = null;
      }
      markerRef.current = null;
      tileLayerRef.current = null;
    };
  }, [storeName, origin?.lat, origin?.lng]);

  // Sincronizar mosaicos del mini-mapa con tema claro / oscuro
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
      tileLayerRef.current = null;
    }

    if (theme === 'dark') {
      tileLayerRef.current = L.tileLayer(
        'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
        {
          attribution: '&copy; OpenStreetMap &copy; CARTO',
          subdomains: 'abcd',
          maxZoom: 19,
        }
      ).addTo(map);
    } else {
      tileLayerRef.current = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap',
        maxZoom: 19,
      }).addTo(map);
    }
  }, [theme, storeName]);

  // Sincronizar marcador y vista del mini-mapa cuando cambia savedCoord (por búsqueda o reset)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !storeName) return;

    if (savedCoord) {
      const pinIcon = L.divIcon({
        className: 'modal-store-preview-pin-wrap',
        html: `<div class="modal-store-preview-pin" aria-hidden="true"><span></span></div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 26],
      });

      const safeStoreLabel = escapeHtml(storeName);
      if (markerRef.current) {
        markerRef.current.setLatLng([savedCoord.lat, savedCoord.lng]);
        markerRef.current.setTooltipContent(safeStoreLabel);
      } else {
        const m = L.marker([savedCoord.lat, savedCoord.lng], {
          icon: pinIcon,
          draggable: true,
        })
          .bindTooltip(safeStoreLabel, {
            permanent: true,
            direction: 'top',
            offset: [0, -24],
            className: 'modal-store-preview-tooltip',
          })
          .addTo(map);
        m.on('dragend', () => {
          const pos = m.getLatLng();
          const roundedLat = Math.round(pos.lat * 1e6) / 1e6;
          const roundedLng = Math.round(pos.lng * 1e6) / 1e6;
          const typedAddress = addressInputRef.current.trim();
          const nextCoord: StoredStoreCoordinate = {
            lat: roundedLat,
            lng: roundedLng,
            address: typedAddress || `${roundedLat.toFixed(5)}, ${roundedLng.toFixed(5)}`,
            displayName: storeName,
            source: 'picker',
          };
          saveStoreCoordinate(storeName, nextCoord);
          setSavedCoord(nextCoord);
          setStatusType('success');
          setStatusMessage(
            `¡Punto exacto guardado! (${roundedLat.toFixed(5)}, ${roundedLng.toFixed(5)})`
          );
          onLocationSavedRef.current();
        });
        markerRef.current = m;
      }

      map.invalidateSize({ animate: false });
      map.setView([savedCoord.lat, savedCoord.lng], 17, { animate: false });
    } else {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      const fallbackLat = origin?.lat ?? DEFAULT_ORIGIN.lat;
      const fallbackLng = origin?.lng ?? DEFAULT_ORIGIN.lng;
      map.setView([fallbackLat, fallbackLng], 14, { animate: false });
    }
  }, [savedCoord, storeName, origin?.lat, origin?.lng]);

  if (!storeName) return null;

  const handleSearchAndSave = async () => {
    const query = addressInput.trim();
    if (!query) return;
    setLoading(true);
    setStatusType('info');
    setStatusMessage('Buscando coordenadas exactas...');
    const result = await geocodeAddress(query);
    setLoading(false);

    if (result && result.lat && result.lng) {
      const nextCoord: StoredStoreCoordinate = {
        lat: result.lat,
        lng: result.lng,
        address: result.address || query,
        displayName: storeName,
        source: 'manual',
      };
      saveStoreCoordinate(storeName, nextCoord);
      setSavedCoord(nextCoord);
      setAddressInput(nextCoord.address || query);
      setStatusType('success');
      setStatusMessage(
        '¡Ubicación encontrada y guardada! Verifica abajo en el mapa si es la esquina exacta (puedes arrastrar el pin o hacer clic para ajustarla).'
      );
      onLocationSaved();
    } else {
      setStatusType('error');
      setStatusMessage(
        'No se encontró esa dirección. Puedes marcarla haciendo clic en el mapa de abajo o en "Elegir en el mapa".'
      );
    }
  };

  const handleResetLocation = () => {
    removeStoreCoordinate(storeName);
    setSavedCoord(undefined);
    setAddressInput('');
    setStatusType('info');
    setStatusMessage('Ubicación restablecida a los valores automáticos por defecto.');
    onLocationSaved();
  };

  const handlePickOnMap = () => {
    onClose();
    onStartMapPicker(storeName);
  };

  const googleMapsUrl = savedCoord
    ? `https://www.google.com/maps/search/?api=1&query=${savedCoord.lat},${savedCoord.lng}`
    : null;

  return (
    <div
      id="modal-edit-store-location"
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-store-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card modal-card-store-location" ref={modalCardRef} tabIndex={-1}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <MapPin size={20} aria-hidden="true" />
            <h3 id="modal-store-title">Ubicación de {storeName}</h3>
          </div>
          <button
            type="button"
            id="btn-close-store-modal"
            className="modal-close-btn"
            aria-label="Cerrar ventana"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          <p className="modal-desc">
            Indica la calle y altura, un <strong>Plus Code</strong> de Google Maps o coordenadas (lat, lng), o ajusta el pin directamente en el mapa:
          </p>

          <div className="input-group">
            <label htmlFor="input-store-address" className="input-label">
              Dirección, Plus Code o coordenadas
            </label>
            <div className="input-wrapper">
              <Search className="input-icon" size={18} aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                id="input-store-address"
                placeholder="Ej: Av. 3 de Abril 1200, G5J9+8P Corrientes o -27.4692, -58.8306"
                autoComplete="off"
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSearchAndSave();
                }}
              />
            </div>
          </div>

          <div className="modal-coords-status" id="modal-current-coords-text">
            {savedCoord ? (
              <div className="modal-coords-row">
                <span className="tabular-nums" style={{ color: 'var(--success)', fontSize: '13px', fontWeight: 600 }}>
                  Coordenadas actuales: {savedCoord.lat.toFixed(5)}, {savedCoord.lng.toFixed(5)}
                </span>
                {googleMapsUrl && (
                  <a
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="modal-gmaps-link"
                    title="Verificar punto en Google Maps"
                    aria-label={`Ver ubicación de ${storeName} en Google Maps`}
                  >
                    <ExternalLink size={12} aria-hidden="true" />
                    <span>Ver en Google Maps</span>
                  </a>
                )}
              </div>
            ) : (
              <span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>
                Sin coordenadas exactas guardadas aún. Busca una dirección o haz clic en el mapa.
              </span>
            )}
            {statusMessage && (
              <div
                className={`modal-status-msg is-${statusType}`}
                role="status"
                aria-live="polite"
              >
                {statusMessage}
              </div>
            )}
          </div>

          {/* Vista previa interactiva del mapa dentro del modal */}
          <div className="modal-map-preview-section">
            <div className="modal-map-preview-hint">
              <Crosshair size={13} aria-hidden="true" />
              <span>
                Haz clic en el mapa o arrastra el pin para confirmar la ubicación exacta
              </span>
            </div>
            <div
              ref={mapContainerRef}
              className="modal-map-preview-canvas"
              role="region"
              aria-label={`Mapa interactivo de ubicación para ${storeName}`}
            />
          </div>

          <div className="modal-actions-grid">
            <button
              type="button"
              id="btn-search-store-address"
              className="btn btn-primary"
              disabled={loading || !addressInput.trim()}
              onClick={handleSearchAndSave}
            >
              <Check size={18} aria-hidden="true" />
              <span>{loading ? 'Buscando...' : 'Buscar y Guardar'}</span>
            </button>
            <button
              type="button"
              id="btn-pick-on-map-from-modal"
              className="btn btn-secondary"
              onClick={handlePickOnMap}
            >
              <Crosshair size={18} aria-hidden="true" />
              <span>Elegir en el mapa</span>
            </button>
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            id="btn-reset-store-location"
            className="btn btn-sm btn-danger-outline"
            title="Restablecer ubicación original"
            onClick={handleResetLocation}
          >
            Restablecer por defecto
          </button>
          <button
            type="button"
            id="btn-cancel-store-modal"
            className="btn btn-sm btn-secondary"
            onClick={onClose}
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
