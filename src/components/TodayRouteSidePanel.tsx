import React, { useEffect, useRef, useState, useMemo } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '../styles/TodayRouteSidePanel.css';
import {
  MapPin,
  Navigation,
  Calendar,
  ExternalLink,
  ChevronRight,
  ChevronLeft,
  X,
  Compass,
  ArrowRightLeft,
} from 'lucide-react';
import { ShoppingItem, RouteOrigin } from '../types';
import { calculateOptimalRoute, fetchOSRMRoute, OSRMRouteData } from '../utils/mapRoute';
import { formatSkuCode, loadStoredOrigin } from '../utils/storage';
import { formatMoney, formatNumber, escapeHtml } from '../utils/formatters';
import {
  getTodayFullDate,
  getTodayDayMonth,
  getTomorrowFullDate,
  getTomorrowDayMonth,
  getUpcomingWeekDateRangeLabel,
  isItemScheduledForToday,
  isItemScheduledForTomorrow,
  isItemScheduledForNextWeek,
  formatShortDayMonth,
  parsePlannedDate,
} from '../utils/plannedDates';
import { normalizeLocKey } from '../utils/locations';

export {
  getTodayFullDate,
  getTodayDayMonth,
  getTomorrowFullDate,
  getTomorrowDayMonth,
  getUpcomingWeekDateRangeLabel,
  isItemScheduledForToday,
  isItemScheduledForTomorrow,
  isItemScheduledForNextWeek,
  formatShortDayMonth,
};

interface TodayRouteSidePanelProps {
  todayItems: ShoppingItem[];
  tomorrowItems?: ShoppingItem[];
  upcomingWeekItems?: ShoppingItem[];
  origin?: RouteOrigin;
  theme?: 'light' | 'dark';
  coordsVersion?: number;
  onToggleCompleted: (id: string) => void;
  onClearTodayDate: (id: string) => void;
  onMoveToToday?: (id: string) => void;
  onMoveToTomorrow?: (id: string) => void;
  onEditStoreLocation?: (storeName: string) => void;
}

export const TodayRouteSidePanel: React.FC<TodayRouteSidePanelProps> = ({
  todayItems,
  tomorrowItems = [],
  upcomingWeekItems = [],
  origin: propOrigin,
  theme = 'light',
  coordsVersion = 0,
  onToggleCompleted,
  onClearTodayDate,
  onMoveToToday,
  onMoveToTomorrow,
  onEditStoreLocation,
}) => {
  const [isMinimized, setIsMinimized] = useState(false);
  const [includeTomorrow, setIncludeTomorrow] = useState<boolean>(
    () => todayItems.length === 0 && tomorrowItems.length > 0
  );
  const [includeUpcomingWeek, setIncludeUpcomingWeek] = useState<boolean>(false);
  const [osrmData, setOsrmData] = useState<OSRMRouteData | null>(null);
  const [tomorrowOsrmData, setTomorrowOsrmData] = useState<OSRMRouteData | null>(null);
  const [upcomingOsrmData, setUpcomingOsrmData] = useState<OSRMRouteData | null>(null);
  const [focusedStopName, setFocusedStopName] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);

  const shouldAutoShowTomorrow = todayItems.length === 0 && tomorrowItems.length > 0;
  const prevShouldAutoShowTomorrowRef = useRef<boolean>(shouldAutoShowTomorrow);

  // Si pasa a no haber productos para hoy pero sí para mañana, activar automáticamente la vista de mañana una sola vez por transición
  useEffect(() => {
    if (shouldAutoShowTomorrow && !prevShouldAutoShowTomorrowRef.current) {
      setIncludeTomorrow(true);
    }
    prevShouldAutoShowTomorrowRef.current = shouldAutoShowTomorrow;
  }, [shouldAutoShowTomorrow]);

  const activeOrigin = useMemo(() => propOrigin || loadStoredOrigin(), [propOrigin]);

  const routeResult = useMemo(() => {
    return calculateOptimalRoute(todayItems, activeOrigin);
  }, [todayItems, activeOrigin, coordsVersion]);

  const tomorrowRouteResult = useMemo(() => {
    if (!includeTomorrow || tomorrowItems.length === 0) {
      return calculateOptimalRoute([], activeOrigin);
    }
    return calculateOptimalRoute(tomorrowItems, activeOrigin);
  }, [includeTomorrow, tomorrowItems, activeOrigin, coordsVersion]);

  const upcomingWeekRouteResult = useMemo(() => {
    if (!includeUpcomingWeek || upcomingWeekItems.length === 0) {
      return calculateOptimalRoute([], activeOrigin);
    }
    return calculateOptimalRoute(upcomingWeekItems, activeOrigin);
  }, [includeUpcomingWeek, upcomingWeekItems, activeOrigin, coordsVersion]);

  // Fetch OSRM street geometry for TODAY's route
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    if (routeResult.orderedStops.length === 0) {
      setOsrmData(null);
      return;
    }

    fetchOSRMRoute(routeResult.origin, routeResult.orderedStops, controller.signal).then(
      (res) => {
        if (!cancelled) {
          setOsrmData(res);
        }
      }
    );

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [routeResult]);

  // Fetch OSRM street geometry for TOMORROW's route when checked
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    if (!includeTomorrow || tomorrowRouteResult.orderedStops.length === 0) {
      setTomorrowOsrmData(null);
      return;
    }

    fetchOSRMRoute(
      tomorrowRouteResult.origin,
      tomorrowRouteResult.orderedStops,
      controller.signal
    ).then((res) => {
      if (!cancelled) {
        setTomorrowOsrmData(res);
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [includeTomorrow, tomorrowRouteResult]);

  // Fetch OSRM street geometry for UPCOMING WEEK's route when checked
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    if (!includeUpcomingWeek || upcomingWeekRouteResult.orderedStops.length === 0) {
      setUpcomingOsrmData(null);
      return;
    }

    fetchOSRMRoute(
      upcomingWeekRouteResult.origin,
      upcomingWeekRouteResult.orderedStops,
      controller.signal
    ).then((res) => {
      if (!cancelled) {
        setUpcomingOsrmData(res);
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [includeUpcomingWeek, upcomingWeekRouteResult]);

  // Initialize & update Leaflet map with two separate colored routes (HOY vs MAÑANA)
  useEffect(() => {
    if (isMinimized) {
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.stop();
          mapInstanceRef.current.remove();
        } catch {
          // Ignore teardown errors when collapsing
        }
        mapInstanceRef.current = null;
        layerGroupRef.current = null;
        tileLayerRef.current = null;
      }
      return;
    }

    if (!mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [activeOrigin.lat, activeOrigin.lng],
        zoom: 14,
        zoomControl: false,
        zoomAnimation: false,
        fadeAnimation: false,
        markerZoomAnimation: false,
      });

      L.control.zoom({ position: 'bottomright' }).addTo(map);

      const lg = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
      layerGroupRef.current = lg;
    }

    const map = mapInstanceRef.current;
    const lg = layerGroupRef.current;
    if (!map || !lg) return;

    lg.clearLayers();

    const boundsPoints: [number, number][] = [[activeOrigin.lat, activeOrigin.lng]];

    // Origin marker
    const escapedOriginAddr = escapeHtml(activeOrigin.address);
    const originIcon = L.divIcon({
      className: 'custom-leaflet-marker',
      html: `<div class="today-map-pin origin-pin" title="Punto de partida: ${escapedOriginAddr}">P</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });

    L.marker([activeOrigin.lat, activeOrigin.lng], { icon: originIcon })
      .bindPopup(
        `<div class="map-popup-box"><strong>Punto de Partida</strong><div class="map-popup-addr">${escapedOriginAddr}</div></div>`
      )
      .addTo(lg);

    const todayStoreCoordsSet = new Set<string>();

    // 1. Store markers for TODAY (Índigo #4338ca / #818cf8)
    routeResult.orderedStops.forEach((stop, index) => {
      const stepNum = stop.stepIndex || index + 1;
      boundsPoints.push([stop.lat, stop.lng]);
      todayStoreCoordsSet.add(`${stop.lat.toFixed(4)}_${stop.lng.toFixed(4)}`);

      const allItemsAtStop = [...(stop.pendingItems || []), ...(stop.completedItems || [])];
      const allCompleted = stop.pendingItems.length === 0 && allItemsAtStop.length > 0;
      const escapedStore = escapeHtml(stop.storeName);
      const escapedAddr = escapeHtml(stop.address);

      const stopIcon = L.divIcon({
        className: 'custom-leaflet-marker',
        html: `<div class="today-map-pin ${allCompleted ? 'done-pin' : 'stop-pin'}">${stepNum}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });

      const itemsHtml = allItemsAtStop
        .slice(0, 6)
        .map((it) => {
          const sku = escapeHtml(it.skuCode || formatSkuCode(it.seqNumber || 1));
          return `<li><span class="tabular-nums">${sku}</span> ${escapeHtml(it.name)} (${escapeHtml(
            formatNumber(it.quantity)
          )} un.)</li>`;
        })
        .join('');

      L.marker([stop.lat, stop.lng], { icon: stopIcon })
        .bindTooltip(`HOY ${stepNum}. ${escapedStore}`, {
          permanent: true,
          direction: 'top',
          offset: [0, -14],
          className: 'today-map-tooltip tooltip-today-route',
        })
        .bindPopup(
          `<div class="map-popup-box">
            <strong>HOY #${stepNum} · ${escapedStore}</strong>
            <div class="map-popup-addr">${escapedAddr}</div>
            <ul class="map-popup-list">${itemsHtml}</ul>
            ${
              stop.estimatedTotal > 0
                ? `<div class="map-popup-footer tabular-nums">Subtotal HOY: ${escapeHtml(
                    formatMoney(stop.estimatedTotal)
                  )}</div>`
                : ''
            }
          </div>`
        )
        .addTo(lg);
    });

    // Draw TODAY route polyline
    const todayPolylineColor = theme === 'dark' ? '#818cf8' : '#4338ca';
    if (osrmData && osrmData.coordinates.length > 1) {
      L.polyline(osrmData.coordinates, {
        color: todayPolylineColor,
        weight: 4,
        opacity: 0.88,
      }).addTo(lg);
    } else if (routeResult.orderedStops.length > 0) {
      const fallbackLatLngs: [number, number][] = [
        [activeOrigin.lat, activeOrigin.lng],
        ...routeResult.orderedStops.map((s) => [s.lat, s.lng] as [number, number]),
      ];
      L.polyline(fallbackLatLngs, {
        color: todayPolylineColor,
        weight: 3.5,
        dashArray: '6, 6',
        opacity: 0.82,
      }).addTo(lg);
    }

    // 2. Store markers & polyline for TOMORROW (Executive Amber #D97706) when checked
    if (includeTomorrow && tomorrowRouteResult.orderedStops.length > 0) {
      tomorrowRouteResult.orderedStops.forEach((stop, index) => {
        const stepNum = stop.stepIndex || index + 1;
        const coordKey = `${stop.lat.toFixed(4)}_${stop.lng.toFixed(4)}`;
        const overlapsWithToday = todayStoreCoordsSet.has(coordKey);
        const markerLat = overlapsWithToday ? stop.lat + 0.00022 : stop.lat;
        const markerLng = overlapsWithToday ? stop.lng + 0.00022 : stop.lng;

        boundsPoints.push([markerLat, markerLng]);

        const allItemsAtStop = [...(stop.pendingItems || []), ...(stop.completedItems || [])];
        const allCompleted = stop.pendingItems.length === 0 && allItemsAtStop.length > 0;
        const escapedStore = escapeHtml(stop.storeName);
        const escapedAddr = escapeHtml(stop.address);

        const tomorrowIcon = L.divIcon({
          className: 'custom-leaflet-marker',
          html: `<div class="today-map-pin ${
            allCompleted ? 'done-pin' : 'tomorrow-pin'
          }">M${stepNum}</div>`,
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });

        const itemsHtml = allItemsAtStop
          .slice(0, 6)
          .map((it) => {
            const sku = escapeHtml(it.skuCode || formatSkuCode(it.seqNumber || 1));
            return `<li><span class="tabular-nums">${sku}</span> ${escapeHtml(it.name)} (${escapeHtml(
              formatNumber(it.quantity)
            )} un.)</li>`;
          })
          .join('');

        L.marker([markerLat, markerLng], { icon: tomorrowIcon })
          .bindTooltip(`MAÑANA M${stepNum}. ${escapedStore}`, {
            permanent: true,
            direction: overlapsWithToday ? 'bottom' : 'top',
            offset: overlapsWithToday ? [0, 14] : [0, -14],
            className: 'today-map-tooltip tooltip-tomorrow-route',
          })
          .bindPopup(
            `<div class="map-popup-box">
              <strong>MAÑANA M${stepNum} · ${escapedStore}</strong>
              <div class="map-popup-addr">${escapedAddr}</div>
              <ul class="map-popup-list">${itemsHtml}</ul>
              ${
                stop.estimatedTotal > 0
                  ? `<div class="map-popup-footer tabular-nums">Subtotal Mañana: ${escapeHtml(
                      formatMoney(stop.estimatedTotal)
                    )}</div>`
                  : ''
              }
            </div>`
          )
          .addTo(lg);
      });

      // Draw TOMORROW route polyline (Distinct Amber/Orange #d97706 dashed/styled line)
      if (tomorrowOsrmData && tomorrowOsrmData.coordinates.length > 1) {
        L.polyline(tomorrowOsrmData.coordinates, {
          color: '#d97706',
          weight: 4,
          dashArray: '10, 7',
          opacity: 0.92,
        }).addTo(lg);
      } else {
        const fallbackTomorrowLatLngs: [number, number][] = [
          [activeOrigin.lat, activeOrigin.lng],
          ...tomorrowRouteResult.orderedStops.map((s) => [s.lat, s.lng] as [number, number]),
        ];
        L.polyline(fallbackTomorrowLatLngs, {
          color: '#d97706',
          weight: 3.5,
          dashArray: '8, 6',
          opacity: 0.88,
        }).addTo(lg);
      }
    }

    // 3. Store markers & separate route for UPCOMING WEEK (Emerald/Teal #059669) when checked
    if (includeUpcomingWeek && upcomingWeekRouteResult.orderedStops.length > 0) {
      upcomingWeekRouteResult.orderedStops.forEach((stop, index) => {
        const stepNum = stop.stepIndex || index + 1;
        const coordKey = `${stop.lat.toFixed(4)}_${stop.lng.toFixed(4)}`;
        const isShared = todayStoreCoordsSet.has(coordKey);
        const markerLat = isShared ? stop.lat - 0.00018 : stop.lat;
        const markerLng = isShared ? stop.lng - 0.00018 : stop.lng;

        boundsPoints.push([markerLat, markerLng]);

        const allItemsAtStop = [...(stop.pendingItems || []), ...(stop.completedItems || [])];
        const allCompleted = stop.pendingItems.length === 0 && allItemsAtStop.length > 0;
        const escapedStore = escapeHtml(stop.storeName);
        const escapedAddr = escapeHtml(stop.address);

        const upcomingIcon = L.divIcon({
          className: 'custom-leaflet-marker',
          html: `<div class="today-map-pin ${allCompleted ? 'done-pin' : 'upcoming-pin'}">S${stepNum}</div>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        });

        const itemsHtml = allItemsAtStop
          .slice(0, 6)
          .map((it) => {
            const sku = escapeHtml(it.skuCode || formatSkuCode(it.seqNumber || 1));
            const dateTag = formatShortDayMonth(it.plannedDate);
            return `<li><span class="tabular-nums">${sku}</span> ${escapeHtml(it.name)} (${escapeHtml(
              formatNumber(it.quantity)
            )} un.${dateTag ? ` · ${escapeHtml(dateTag)}` : ''})</li>`;
          })
          .join('');

        L.marker([markerLat, markerLng], { icon: upcomingIcon })
          .bindTooltip(`SEMANA S${stepNum}. ${escapedStore}`, {
            permanent: true,
            direction: isShared ? 'left' : 'top',
            offset: isShared ? [-14, 0] : [0, -14],
            className: 'today-map-tooltip tooltip-upcoming-route',
          })
          .bindPopup(
            `<div class="map-popup-box">
              <strong>SEMANA S${stepNum} · ${escapedStore}</strong>
              <div class="map-popup-addr">${escapedAddr}</div>
              <ul class="map-popup-list">${itemsHtml}</ul>
              ${
                stop.estimatedTotal > 0
                  ? `<div class="map-popup-footer tabular-nums">Subtotal Semana: ${escapeHtml(
                      formatMoney(stop.estimatedTotal)
                    )}</div>`
                  : ''
              }
            </div>`
          )
          .addTo(lg);
      });

      if (upcomingOsrmData && upcomingOsrmData.coordinates.length > 1) {
        L.polyline(upcomingOsrmData.coordinates, {
          color: '#059669',
          weight: 3.8,
          dashArray: '5, 7',
          opacity: 0.9,
        }).addTo(lg);
      } else {
        const fallbackUpcomingLatLngs: [number, number][] = [
          [activeOrigin.lat, activeOrigin.lng],
          ...upcomingWeekRouteResult.orderedStops.map((s) => [s.lat, s.lng] as [number, number]),
        ];
        L.polyline(fallbackUpcomingLatLngs, {
          color: '#059669',
          weight: 3.2,
          dashArray: '5, 7',
          opacity: 0.85,
        }).addTo(lg);
      }
    }

    const timerId = window.setTimeout(() => {
      if (!mapInstanceRef.current || mapInstanceRef.current !== map) return;
      const container = map.getContainer();
      if (!container || !container.isConnected) return;
      map.invalidateSize({ animate: false });
      if (focusedStopName) {
        const target =
          routeResult.orderedStops.find((s) => s.storeName === focusedStopName) ||
          (includeTomorrow
            ? tomorrowRouteResult.orderedStops.find((s) => s.storeName === focusedStopName)
            : undefined) ||
          (includeUpcomingWeek
            ? upcomingWeekRouteResult.orderedStops.find((s) => s.storeName === focusedStopName)
            : undefined);
        if (target) {
          map.setView([target.lat, target.lng], 16, { animate: false });
          return;
        }
      }
      if (boundsPoints.length > 1) {
        map.fitBounds(L.latLngBounds(boundsPoints), {
          padding: [36, 36],
          maxZoom: 16,
          animate: false,
        });
      } else {
        map.setView([activeOrigin.lat, activeOrigin.lng], 14, { animate: false });
      }
    }, 80);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [
    activeOrigin,
    routeResult,
    tomorrowRouteResult,
    upcomingWeekRouteResult,
    osrmData,
    tomorrowOsrmData,
    upcomingOsrmData,
    includeTomorrow,
    includeUpcomingWeek,
    isMinimized,
    focusedStopName,
    theme,
  ]);

  // Adaptive tile layer for light/dark theme (CARTO dark_all with automatic OSM fallback)
  useEffect(() => {
    if (isMinimized) return;
    const map = mapInstanceRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
      tileLayerRef.current = null;
    }

    const container = mapContainerRef.current;
    container?.classList.remove('today-map-osm-dark-fallback');

    if (theme === 'dark') {
      let darkErrorCount = 0;
      const darkLayer = L.tileLayer(
        'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
        {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
          subdomains: 'abcd',
          maxZoom: 19,
        }
      );

      darkLayer.on('tileerror', () => {
        darkErrorCount++;
        if (
          darkErrorCount >= 4 &&
          mapInstanceRef.current &&
          tileLayerRef.current === darkLayer
        ) {
          darkLayer.remove();
          container?.classList.add('today-map-osm-dark-fallback');
          tileLayerRef.current = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap',
            maxZoom: 19,
          }).addTo(mapInstanceRef.current);
        }
      });

      tileLayerRef.current = darkLayer.addTo(map);
    } else {
      tileLayerRef.current = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap',
        maxZoom: 19,
      }).addTo(map);
    }
  }, [theme, isMinimized]);

  // Clean up map instance on unmount
  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.stop();
          mapInstanceRef.current.remove();
        } catch {
          // Ignore teardown errors if DOM node already detached
        }
        mapInstanceRef.current = null;
        layerGroupRef.current = null;
        tileLayerRef.current = null;
      }
    };
  }, []);

  const handleFitRoute = () => {
    setFocusedStopName(null);
    const map = mapInstanceRef.current;
    if (!map) return;
    const pts: [number, number][] = [
      [activeOrigin.lat, activeOrigin.lng],
      ...routeResult.orderedStops.map((s) => [s.lat, s.lng] as [number, number]),
      ...(includeTomorrow
        ? tomorrowRouteResult.orderedStops.map((s) => [s.lat, s.lng] as [number, number])
        : []),
      ...(includeUpcomingWeek
        ? upcomingWeekRouteResult.orderedStops.map((s) => [s.lat, s.lng] as [number, number])
        : []),
    ];
    if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 16, animate: false });
    } else {
      map.setView([activeOrigin.lat, activeOrigin.lng], 14, { animate: false });
    }
  };

  const totalTodayAmount = useMemo(() => {
    return todayItems.reduce((acc, it) => {
      if (it.completed) return acc;
      return acc + (Number(it.unitPrice) || 0) * (Number(it.quantity) || 1);
    }, 0);
  }, [todayItems]);

  const totalTomorrowAmount = useMemo(() => {
    return tomorrowItems.reduce((acc, it) => {
      if (it.completed) return acc;
      return acc + (Number(it.unitPrice) || 0) * (Number(it.quantity) || 1);
    }, 0);
  }, [tomorrowItems]);

  const totalUpcomingAmount = useMemo(() => {
    return upcomingWeekItems.reduce((acc, it) => {
      if (it.completed) return acc;
      return acc + (Number(it.unitPrice) || 0) * (Number(it.quantity) || 1);
    }, 0);
  }, [upcomingWeekItems]);

  const upcomingWeekPreview = useMemo(() => {
    const storeSet = new Set<string>();
    const byDateMap = new Map<
      string,
      {
        dateLabel: string;
        sortTime: number;
        stores: Map<string, { storeName: string; count: number; pendingCount: number }>;
      }
    >();

    for (const it of upcomingWeekItems) {
      const storeName = (it.location && it.location.trim()) || 'General';
      const storeKey = normalizeLocKey(storeName);
      storeSet.add(storeKey);

      const parsed = parsePlannedDate(it.plannedDate);
      const dateLabel = formatShortDayMonth(it.plannedDate) || 'Próx.';
      const sortTime = parsed ? parsed.getTime() : Number.MAX_SAFE_INTEGER;

      let dateEntry = byDateMap.get(dateLabel);
      if (!dateEntry) {
        dateEntry = { dateLabel, sortTime, stores: new Map() };
        byDateMap.set(dateLabel, dateEntry);
      } else if (sortTime < dateEntry.sortTime) {
        dateEntry.sortTime = sortTime;
      }

      const stEntry = dateEntry.stores.get(storeKey);
      if (stEntry) {
        stEntry.count += 1;
        if (!it.completed) stEntry.pendingCount += 1;
      } else {
        dateEntry.stores.set(storeKey, {
          storeName,
          count: 1,
          pendingCount: it.completed ? 0 : 1,
        });
      }
    }

    const byDate = Array.from(byDateMap.values())
      .sort((a, b) => a.sortTime - b.sortTime)
      .map((entry) => ({
        dateLabel: entry.dateLabel,
        stores: Array.from(entry.stores.values()).sort((a, b) =>
          a.storeName.localeCompare(b.storeName, 'es')
        ),
      }));

    return {
      totalStores: storeSet.size,
      totalItems: upcomingWeekItems.length,
      byDate,
    };
  }, [upcomingWeekItems]);

  const totalDistanceKm = osrmData
    ? osrmData.totalDistanceKm
    : routeResult.totalUrbanDistanceKm;
  const totalMinutes = osrmData
    ? osrmData.totalDurationMinutes
    : routeResult.estimatedDurationMinutes;

  const tomorrowDistanceKm = tomorrowOsrmData
    ? tomorrowOsrmData.totalDistanceKm
    : tomorrowRouteResult.totalUrbanDistanceKm;
  const tomorrowMinutes = tomorrowOsrmData
    ? tomorrowOsrmData.totalDurationMinutes
    : tomorrowRouteResult.estimatedDurationMinutes;

  const upcomingDistanceKm = upcomingOsrmData
    ? upcomingOsrmData.totalDistanceKm
    : upcomingWeekRouteResult.totalUrbanDistanceKm;
  const upcomingMinutes = upcomingOsrmData
    ? upcomingOsrmData.totalDurationMinutes
    : upcomingWeekRouteResult.estimatedDurationMinutes;

  const todayDM = getTodayDayMonth();
  const tomorrowDM = getTomorrowDayMonth();
  const upcomingWeekRange = getUpcomingWeekDateRangeLabel();

  if (isMinimized) {
    return (
      <aside className="today-side-panel-collapsed" aria-label="Panel de Ruta de HOY contraído">
        <button
          type="button"
          className="btn-expand-today-panel"
          onClick={() => setIsMinimized(false)}
          title="Desplegar mapa y lista de compras de HOY y Mañana"
          aria-label="Desplegar mapa y lista de compras de HOY y Mañana"
        >
          <ChevronLeft size={18} aria-hidden="true" />
          <span className="today-collapsed-badge tabular-nums">
            {routeResult.orderedStops.length +
              (includeTomorrow ? tomorrowRouteResult.orderedStops.length : 0)}
          </span>
          <span>
            RUTA HOY ({todayDM})
            {includeTomorrow && tomorrowItems.length > 0 ? ` + MAÑANA` : ''}
          </span>
        </button>
      </aside>
    );
  }

  return (
    <aside className="today-side-panel" aria-label="Mapa y lugares para comprar HOY y Mañana">
      {/* Cabecera Ejecutiva del Panel de HOY */}
      <div className="today-panel-header">
        <div className="today-panel-title-row">
          <div className="today-panel-badge-pulse" aria-hidden="true">
            <Calendar size={16} />
          </div>
          <div>
            <h3 className="today-panel-title">
              <span>Lugares a visitar</span>
              <span className="today-panel-date-tag tabular-nums">HOY · {todayDM}</span>
              {includeTomorrow && (
                <span className="today-panel-date-tag tomorrow-date-tag tabular-nums">
                  MAÑANA · {tomorrowDM}
                </span>
              )}
              {upcomingWeekItems.length > 0 && (
                <span className="today-panel-date-tag upcoming-date-tag tabular-nums">
                  PRÓX. SEMANA · {upcomingWeekItems.length} prod.
                </span>
              )}
            </h3>
            <p className="today-panel-subtitle">
              Trayectos separados por color para Hoy, Mañana y próximos días
            </p>
          </div>
        </div>
        <button
          type="button"
          className="btn-collapse-today-panel"
          onClick={() => setIsMinimized(true)}
          title="Contraer panel lateral de ruta"
          aria-label="Contraer panel lateral de ruta"
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>

      {/* BARRA PARA TILDAR Y COMPARAR MAÑANA Y PRÓXIMOS VIAJES DE LA SEMANA */}
      <div className="today-tomorrow-toggle-bar">
        <div className="today-toggle-checkboxes">
          <label className="tomorrow-checkbox-label">
            <input
              type="checkbox"
              checked={includeTomorrow}
              onChange={(e) => setIncludeTomorrow(e.target.checked)}
            />
            <span className="tomorrow-checkbox-text">
              Ver también posible viaje de <strong>Mañana ({tomorrowDM})</strong>
            </span>
          </label>

          <label className="tomorrow-checkbox-label upcoming-checkbox-label">
            <input
              type="checkbox"
              checked={includeUpcomingWeek}
              onChange={(e) => setIncludeUpcomingWeek(e.target.checked)}
            />
            <span className="upcoming-checkbox-text">
              Ver próximos viajes de la semana <strong>({upcomingWeekRange})</strong>
              {upcomingWeekPreview.totalItems > 0 ? (
                <span className="upcoming-checkbox-meta tabular-nums">
                  {' '}
                  · {upcomingWeekPreview.totalStores}{' '}
                  {upcomingWeekPreview.totalStores === 1 ? 'local' : 'locales'} (
                  {upcomingWeekPreview.totalItems} prod.)
                </span>
              ) : (
                <span className="upcoming-checkbox-meta is-empty"> · Sin viajes aún</span>
              )}
            </span>
          </label>
        </div>

        <div className="route-color-legend tabular-nums">
          <span className="legend-route-pill legend-today">
            <span className="legend-color-dot dot-today" />
            HOY ({routeResult.orderedStops.length})
          </span>
          <span
            className={`legend-route-pill legend-tomorrow ${
              includeTomorrow ? 'is-active' : ''
            }`}
          >
            <span className="legend-color-dot dot-tomorrow" />
            Mañana ({tomorrowItems.length} prod.)
          </span>
          <span
            className={`legend-route-pill legend-upcoming ${
              includeUpcomingWeek ? 'is-active' : ''
            }`}
          >
            <span className="legend-color-dot dot-upcoming" />
            Semana ({upcomingWeekItems.length} prod.)
          </span>
        </div>
      </div>

      {/* Cinta de KPIs de HOY */}
      <div className="today-panel-kpis tabular-nums">
        <div className="today-kpi-item">
          <span className="today-kpi-label">Paradas HOY</span>
          <span className="today-kpi-val">
            {routeResult.orderedStops.length}{' '}
            {routeResult.orderedStops.length === 1 ? 'local' : 'locales'} ({todayItems.length} prod.)
          </span>
        </div>
        <div className="today-kpi-item">
          <span className="today-kpi-label">Trayecto HOY</span>
          <span className="today-kpi-val">
            {totalDistanceKm > 0
              ? `${formatNumber(totalDistanceKm, 1)} km (~${totalMinutes} min)`
              : routeResult.orderedStops.length > 0
              ? 'Directo'
              : '0,0 km'}
          </span>
        </div>
        <div className="today-kpi-item">
          <span className="today-kpi-label">Presupuesto HOY</span>
          <span className="today-kpi-val today-kpi-money">
            {formatMoney(totalTodayAmount)}
          </span>
        </div>
      </div>

      {/* Cinta de KPIs de MAÑANA (visible cuando se tilda la opción de Mañana) */}
      {includeTomorrow && (
        <div className="today-panel-kpis tomorrow-panel-kpis tabular-nums">
          <div className="today-kpi-item">
            <span className="today-kpi-label tomorrow-kpi-label">Paradas Mañana ({tomorrowDM})</span>
            <span className="today-kpi-val">
              {tomorrowRouteResult.orderedStops.length}{' '}
              {tomorrowRouteResult.orderedStops.length === 1 ? 'local' : 'locales'} (
              {tomorrowItems.length} prod.)
            </span>
          </div>
          <div className="today-kpi-item">
            <span className="today-kpi-label tomorrow-kpi-label">Trayecto Mañana</span>
            <span className="today-kpi-val">
              {tomorrowDistanceKm > 0
                ? `${formatNumber(tomorrowDistanceKm, 1)} km (~${tomorrowMinutes} min)`
                : tomorrowRouteResult.orderedStops.length > 0
                ? 'Directo'
                : 'Sin paradas'}
            </span>
          </div>
          <div className="today-kpi-item">
            <span className="today-kpi-label tomorrow-kpi-label">Presupuesto Mañana</span>
            <span className="today-kpi-val tomorrow-kpi-money">
              {formatMoney(totalTomorrowAmount)}
            </span>
          </div>
        </div>
      )}

      {/* Cinta de KPIs de PRÓXIMA SEMANA (visible al tildar) o resumen compacto previo (sin tildar) */}
      {includeUpcomingWeek ? (
        <div className="today-panel-kpis upcoming-panel-kpis tabular-nums">
          <div className="today-kpi-item">
            <span className="today-kpi-label upcoming-kpi-label">
              Paradas Semana ({upcomingWeekRange})
            </span>
            <span className="today-kpi-val">
              {upcomingWeekRouteResult.orderedStops.length}{' '}
              {upcomingWeekRouteResult.orderedStops.length === 1 ? 'local' : 'locales'} (
              {upcomingWeekItems.length} prod.)
            </span>
          </div>
          <div className="today-kpi-item">
            <span className="today-kpi-label upcoming-kpi-label">Trayecto Semana</span>
            <span className="today-kpi-val">
              {upcomingDistanceKm > 0
                ? `${formatNumber(upcomingDistanceKm, 1)} km (~${upcomingMinutes} min)`
                : upcomingWeekRouteResult.orderedStops.length > 0
                ? 'Directo'
                : 'Sin paradas'}
            </span>
          </div>
          <div className="today-kpi-item">
            <span className="today-kpi-label upcoming-kpi-label">Presupuesto Semana</span>
            <span className="today-kpi-val upcoming-kpi-money">
              {formatMoney(totalUpcomingAmount)}
            </span>
          </div>
        </div>
      ) : (
        <div
          className={`upcoming-preview-strip ${
            upcomingWeekPreview.totalItems === 0 ? 'is-empty' : ''
          }`}
        >
          <div className="upcoming-preview-strip-text">
            <span className="legend-color-dot dot-upcoming" aria-hidden="true" />
            {upcomingWeekPreview.totalItems > 0 ? (
              <span>
                <strong>Próx. semana ({upcomingWeekRange}):</strong>{' '}
                <span className="tabular-nums">
                  {upcomingWeekPreview.totalStores}{' '}
                  {upcomingWeekPreview.totalStores === 1 ? 'local' : 'locales'} (
                  {upcomingWeekPreview.totalItems} prod.)
                </span>
                {' · '}
                {upcomingWeekPreview.byDate
                  .map(
                    (d) =>
                      `${d.dateLabel}: ${d.stores
                        .map((s) => `${s.storeName} (${s.count})`)
                        .join(', ')}`
                  )
                  .join(' · ')}
              </span>
            ) : (
              <span>
                <strong>Próx. semana ({upcomingWeekRange}):</strong> Sin viajes programados aún.
              </span>
            )}
          </div>
          {upcomingWeekPreview.totalItems > 0 && (
            <button
              type="button"
              className="btn-upcoming-preview-show"
              onClick={() => setIncludeUpcomingWeek(true)}
            >
              Ver en mapa
            </button>
          )}
        </div>
      )}

      {/* ARRIBA: Mapa Interactivo con Rutas Separadas por Color (Azul = HOY, Ámbar = MAÑANA) */}
      <div className="today-map-section">
        <div
          ref={mapContainerRef}
          className="today-map-box"
          aria-label="Mapa comparativo de lugares para ir hoy y mañana"
        />
        <div className="today-map-overlay-controls">
          <button
            type="button"
            className="btn-today-map-tool"
            onClick={handleFitRoute}
            title="Encuadrar todos los lugares activos en el mapa"
            aria-label="Encuadrar todos los lugares activos en el mapa"
          >
            <Compass size={13} aria-hidden="true" />
            <span>Encuadrar</span>
          </button>
          {routeResult.googleMapsUrl && (
            <a
              href={routeResult.googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-today-map-tool btn-today-gmaps"
              title="Abrir recorrido de HOY en Google Maps"
            >
              <Navigation size={12} />
              <span>Maps HOY</span>
              <ExternalLink size={11} />
            </a>
          )}
          {includeTomorrow && tomorrowRouteResult.googleMapsUrl && (
            <a
              href={tomorrowRouteResult.googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-today-map-tool btn-tomorrow-gmaps"
              title="Abrir recorrido de MAÑANA en Google Maps"
            >
              <Navigation size={12} />
              <span>Maps Mañana</span>
              <ExternalLink size={11} />
            </a>
          )}
          {includeUpcomingWeek && upcomingWeekRouteResult.googleMapsUrl && (
            <a
              href={upcomingWeekRouteResult.googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-today-map-tool btn-upcoming-gmaps"
              title="Abrir recorridos de la semana siguiente en Google Maps"
            >
              <Navigation size={12} />
              <span>Maps Semana</span>
              <ExternalLink size={11} />
            </a>
          )}
        </div>
      </div>

      {/* ABAJO: Lista de Paradas y Productos de HOY, MAÑANA y (si está tildado) PRÓXIMA SEMANA */}
      <div className="today-stops-list-section">
        <div className="today-stops-list-header">
          <span>
            Itinerario HOY ({routeResult.orderedStops.length})
            {includeTomorrow
              ? ` · Mañana (${tomorrowRouteResult.orderedStops.length})`
              : ''}
            {includeUpcomingWeek
              ? ` · Semana (${upcomingWeekRouteResult.orderedStops.length})`
              : upcomingWeekPreview.totalStores > 0
              ? ` · Próx. semana (${upcomingWeekPreview.totalStores})`
              : ''}
          </span>
          <span className="today-stops-count tabular-nums">
            {formatMoney(
              totalTodayAmount +
                (includeTomorrow ? totalTomorrowAmount : 0) +
                (includeUpcomingWeek ? totalUpcomingAmount : 0)
            )}
          </span>
        </div>

        <div className="today-stops-scroll">
          {/* SECCIÓN 1: PARADAS DE HOY */}
          {routeResult.orderedStops.length === 0 ? (
            <div className="tomorrow-empty-box">
              No hay productos marcados para <strong>HOY ({todayDM})</strong>.
            </div>
          ) : (
            routeResult.orderedStops.map((stop, idx) => {
              const stepNum = stop.stepIndex || idx + 1;
              const legDist =
                osrmData?.legs?.[idx]?.distanceKm ?? stop.stepUrbanDistanceKm ?? 0;
              const legMin = osrmData?.legs?.[idx]?.durationMinutes ?? stop.stepMinutes ?? 0;
              const allStopItems = [
                ...(stop.pendingItems || []),
                ...(stop.completedItems || []),
              ];
              const isFocused = focusedStopName === stop.storeName;

              return (
                <div
                  key={`today_${stop.storeName}`}
                  className={`today-stop-card ${isFocused ? 'is-focused' : ''} ${
                    stop.pendingItems.length === 0 ? 'is-stop-done' : ''
                  }`}
                >
                  <div className="today-stop-card-header">
                    <div
                      className="today-stop-title-group"
                      role="button"
                      tabIndex={0}
                      aria-expanded={isFocused}
                      aria-label={`Enfocar ${stop.storeName} en el mapa superior`}
                      title="Clic para enfocar este comercio en el mapa superior"
                      onClick={() =>
                        setFocusedStopName((prev) =>
                          prev === stop.storeName ? null : stop.storeName
                        )
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setFocusedStopName((prev) =>
                            prev === stop.storeName ? null : stop.storeName
                          );
                        }
                      }}
                    >
                      <span className="today-stop-index tabular-nums">{stepNum}</span>
                      <div className="today-stop-text">
                        <div className="today-stop-name-row">
                          <span className="today-stop-name">{stop.storeName}</span>
                          <span className="route-day-chip chip-today">HOY</span>
                          {stop.estimatedTotal > 0 && (
                            <span className="today-stop-subtotal tabular-nums">
                              {formatMoney(stop.estimatedTotal)}
                            </span>
                          )}
                        </div>
                        <span className="today-stop-address" title={stop.address}>
                          {stop.address}
                          {legDist > 0 ? ` · +${formatNumber(legDist, 1)} km (${legMin} min)` : ''}
                        </span>
                      </div>
                    </div>

                    {onEditStoreLocation && (
                      <button
                        type="button"
                        className="btn-today-edit-pin"
                        onClick={() => onEditStoreLocation(stop.storeName)}
                        title={`Ajustar dirección o coordenadas de ${stop.storeName}`}
                        aria-label={`Ajustar dirección o coordenadas de ${stop.storeName}`}
                      >
                        <MapPin size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <ul className="today-stop-items">
                    {allStopItems.map((it) => {
                      const sku = it.skuCode || formatSkuCode(it.seqNumber || 1);
                      const lineTotal = (Number(it.unitPrice) || 0) * (Number(it.quantity) || 1);
                      return (
                        <li
                          key={it.id}
                          className={`today-stop-item-row ${it.completed ? 'completed' : ''}`}
                        >
                          <label className="today-item-check-label">
                            <input
                              type="checkbox"
                              checked={it.completed}
                              onChange={() => onToggleCompleted(it.id)}
                            />
                            <span className="today-item-sku tabular-nums">{sku}</span>
                            <span className="today-item-name" title={it.name}>
                              {it.name}
                            </span>
                          </label>
                          <div className="today-item-meta tabular-nums">
                            <span className="today-item-qty">{formatNumber(it.quantity)} un.</span>
                            {lineTotal > 0 && (
                              <span className="today-stop-subtotal">{formatMoney(lineTotal)}</span>
                            )}
                            {onMoveToTomorrow && (
                              <button
                                type="button"
                                className="btn-move-route-day to-tomorrow"
                                title={`Pasar "${it.name}" al viaje de Mañana (${tomorrowDM})`}
                                aria-label={`Pasar ${it.name} al viaje de Mañana`}
                                onClick={() => onMoveToTomorrow(it.id)}
                              >
                                <ArrowRightLeft size={11} aria-hidden="true" />
                                <span>Mañana</span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn-today-unschedule"
                              title="Quitar fecha programada"
                              aria-label={`Quitar fecha programada de ${it.name}`}
                              onClick={() => onClearTodayDate(it.id)}
                            >
                              <X size={13} aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })
          )}

          {/* SECCIÓN 2: PARADAS DE MAÑANA (CUANDO ESTÁ TILDADO) */}
          {includeTomorrow && (
            <div className="tomorrow-stops-divider-block">
              <div className="tomorrow-stops-banner">
                <span>Viaje Programado para Mañana ({tomorrowDM})</span>
                <span className="tabular-nums">
                  {tomorrowRouteResult.orderedStops.length}{' '}
                  {tomorrowRouteResult.orderedStops.length === 1 ? 'parada' : 'paradas'} ·{' '}
                  {formatMoney(totalTomorrowAmount)}
                </span>
              </div>

              {tomorrowRouteResult.orderedStops.length === 0 ? (
                <div className="tomorrow-empty-box">
                  Aún no hay productos con fecha <strong>Mañana ({tomorrowDM})</strong>. Elige{' '}
                  <strong>"Mañana ({tomorrowDM})"</strong> en el selector de fecha de cualquier
                  producto para comparar su ruta en el mapa.
                </div>
              ) : (
                tomorrowRouteResult.orderedStops.map((stop, idx) => {
                  const stepNum = stop.stepIndex || idx + 1;
                  const legDist =
                    tomorrowOsrmData?.legs?.[idx]?.distanceKm ?? stop.stepUrbanDistanceKm ?? 0;
                  const legMin =
                    tomorrowOsrmData?.legs?.[idx]?.durationMinutes ?? stop.stepMinutes ?? 0;
                  const allStopItems = [
                    ...(stop.pendingItems || []),
                    ...(stop.completedItems || []),
                  ];
                  const isFocused = focusedStopName === stop.storeName;

                  return (
                    <div
                      key={`tomorrow_${stop.storeName}`}
                      className={`today-stop-card tomorrow-stop-card ${
                        isFocused ? 'is-focused' : ''
                      } ${stop.pendingItems.length === 0 ? 'is-stop-done' : ''}`}
                    >
                      <div className="today-stop-card-header tomorrow-stop-card-header">
                        <div
                          className="today-stop-title-group"
                          role="button"
                          tabIndex={0}
                          aria-expanded={isFocused}
                          aria-label={`Enfocar ${stop.storeName} de Mañana en el mapa`}
                          title="Clic para enfocar este comercio de Mañana en el mapa"
                          onClick={() =>
                            setFocusedStopName((prev) =>
                              prev === stop.storeName ? null : stop.storeName
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setFocusedStopName((prev) =>
                                prev === stop.storeName ? null : stop.storeName
                              );
                            }
                          }}
                        >
                          <span className="today-stop-index tomorrow-stop-index tabular-nums">
                            M{stepNum}
                          </span>
                          <div className="today-stop-text">
                            <div className="today-stop-name-row">
                              <span className="today-stop-name">{stop.storeName}</span>
                              <span className="route-day-chip chip-tomorrow">
                                MAÑANA · {tomorrowDM}
                              </span>
                              {stop.estimatedTotal > 0 && (
                                <span className="today-stop-subtotal tomorrow-stop-subtotal tabular-nums">
                                  {formatMoney(stop.estimatedTotal)}
                                </span>
                              )}
                            </div>
                            <span className="today-stop-address" title={stop.address}>
                              {stop.address}
                              {legDist > 0
                                ? ` · +${formatNumber(legDist, 1)} km (${legMin} min)`
                                : ''}
                            </span>
                          </div>
                        </div>

                        {onEditStoreLocation && (
                          <button
                            type="button"
                            className="btn-today-edit-pin"
                            onClick={() => onEditStoreLocation(stop.storeName)}
                            title={`Ajustar dirección o coordenadas de ${stop.storeName}`}
                            aria-label={`Ajustar dirección o coordenadas de ${stop.storeName}`}
                          >
                            <MapPin size={13} aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      <ul className="today-stop-items">
                        {allStopItems.map((it) => {
                          const sku = it.skuCode || formatSkuCode(it.seqNumber || 1);
                          const lineTotal =
                            (Number(it.unitPrice) || 0) * (Number(it.quantity) || 1);
                          return (
                            <li
                              key={it.id}
                              className={`today-stop-item-row ${it.completed ? 'completed' : ''}`}
                            >
                              <label className="today-item-check-label">
                                <input
                                  type="checkbox"
                                  checked={it.completed}
                                  onChange={() => onToggleCompleted(it.id)}
                                />
                                <span className="today-item-sku tabular-nums">{sku}</span>
                                <span className="today-item-name" title={it.name}>
                                  {it.name}
                                </span>
                              </label>
                              <div className="today-item-meta tabular-nums">
                                <span className="today-item-qty">
                                  {formatNumber(it.quantity)} un.
                                </span>
                                {lineTotal > 0 && (
                                  <span className="today-stop-subtotal tomorrow-stop-subtotal">
                                    {formatMoney(lineTotal)}
                                  </span>
                                )}
                                {onMoveToToday && (
                                  <button
                                    type="button"
                                    className="btn-move-route-day to-today"
                                    title={`Adelantar "${it.name}" al viaje de HOY`}
                                    aria-label={`Adelantar ${it.name} al viaje de HOY`}
                                    onClick={() => onMoveToToday(it.id)}
                                  >
                                    <ArrowRightLeft size={11} aria-hidden="true" />
                                    <span>Pasar a HOY</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn-today-unschedule"
                                  title="Quitar fecha programada"
                                  aria-label={`Quitar fecha programada de ${it.name}`}
                                  onClick={() => onClearTodayDate(it.id)}
                                >
                                  <X size={13} aria-hidden="true" />
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* SECCIÓN 3: PRÓXIMOS VIAJES DE LA SEMANA (VISTA PREVIA SIEMPRE VISIBLE; DETALLE Y MAPA AL TILDAR) */}
          {includeUpcomingWeek ? (
            <div className="upcoming-stops-divider-block">
              <div className="upcoming-stops-banner">
                <span>Próximos Viajes de la Semana ({upcomingWeekRange})</span>
                <span className="tabular-nums">
                  {upcomingWeekRouteResult.orderedStops.length}{' '}
                  {upcomingWeekRouteResult.orderedStops.length === 1 ? 'parada' : 'paradas'} ·{' '}
                  {formatMoney(totalUpcomingAmount)}
                </span>
              </div>

              {upcomingWeekRouteResult.orderedStops.length === 0 ? (
                <div className="tomorrow-empty-box">
                  No hay productos programados para los próximos días ({upcomingWeekRange}).
                  Asigna una fecha futura en cualquier producto para visualizarlo aquí y en el mapa.
                </div>
              ) : (
                upcomingWeekRouteResult.orderedStops.map((stop, idx) => {
                  const stepNum = stop.stepIndex || idx + 1;
                  const legDist =
                    upcomingOsrmData?.legs?.[idx]?.distanceKm ?? stop.stepUrbanDistanceKm ?? 0;
                  const legMin =
                    upcomingOsrmData?.legs?.[idx]?.durationMinutes ?? stop.stepMinutes ?? 0;
                  const allStopItems = [
                    ...(stop.pendingItems || []),
                    ...(stop.completedItems || []),
                  ];
                  const isFocused = focusedStopName === stop.storeName;

                  return (
                    <div
                      key={`upcoming_${stop.storeName}`}
                      className={`today-stop-card upcoming-stop-card ${
                        isFocused ? 'is-focused' : ''
                      } ${stop.pendingItems.length === 0 ? 'is-stop-done' : ''}`}
                    >
                      <div className="today-stop-card-header upcoming-stop-card-header">
                        <div
                          className="today-stop-title-group"
                          role="button"
                          tabIndex={0}
                          aria-expanded={isFocused}
                          aria-label={`Enfocar ${stop.storeName} de la semana en el mapa`}
                          title="Clic para enfocar este comercio de la semana en el mapa"
                          onClick={() =>
                            setFocusedStopName((prev) =>
                              prev === stop.storeName ? null : stop.storeName
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setFocusedStopName((prev) =>
                                prev === stop.storeName ? null : stop.storeName
                              );
                            }
                          }}
                        >
                          <span className="today-stop-index upcoming-stop-index tabular-nums">
                            S{stepNum}
                          </span>
                          <div className="today-stop-text">
                            <div className="today-stop-name-row">
                              <span className="today-stop-name">{stop.storeName}</span>
                              <span className="route-day-chip chip-upcoming">SEMANA</span>
                              {stop.estimatedTotal > 0 && (
                                <span className="today-stop-subtotal upcoming-stop-subtotal tabular-nums">
                                  {formatMoney(stop.estimatedTotal)}
                                </span>
                              )}
                            </div>
                            <span className="today-stop-address" title={stop.address}>
                              {stop.address}
                              {legDist > 0
                                ? ` · +${formatNumber(legDist, 1)} km (${legMin} min)`
                                : ''}
                            </span>
                          </div>
                        </div>

                        {onEditStoreLocation && (
                          <button
                            type="button"
                            className="btn-today-edit-pin"
                            onClick={() => onEditStoreLocation(stop.storeName)}
                            title={`Ajustar dirección o coordenadas de ${stop.storeName}`}
                            aria-label={`Ajustar dirección o coordenadas de ${stop.storeName}`}
                          >
                            <MapPin size={13} aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      <ul className="today-stop-items">
                        {allStopItems.map((it) => {
                          const sku = it.skuCode || formatSkuCode(it.seqNumber || 1);
                          const lineTotal =
                            (Number(it.unitPrice) || 0) * (Number(it.quantity) || 1);
                          const itemDateShort = formatShortDayMonth(it.plannedDate);
                          return (
                            <li
                              key={it.id}
                              className={`today-stop-item-row ${it.completed ? 'completed' : ''}`}
                            >
                              <label className="today-item-check-label">
                                <input
                                  type="checkbox"
                                  checked={it.completed}
                                  onChange={() => onToggleCompleted(it.id)}
                                />
                                <span className="today-item-sku tabular-nums">{sku}</span>
                                <span className="today-item-name" title={it.name}>
                                  {it.name}
                                </span>
                                {itemDateShort && (
                                  <span className="today-item-date-pill tabular-nums">
                                    {itemDateShort}
                                  </span>
                                )}
                              </label>
                              <div className="today-item-meta tabular-nums">
                                <span className="today-item-qty">
                                  {formatNumber(it.quantity)} un.
                                </span>
                                {lineTotal > 0 && (
                                  <span className="today-stop-subtotal upcoming-stop-subtotal">
                                    {formatMoney(lineTotal)}
                                  </span>
                                )}
                                {onMoveToToday && (
                                  <button
                                    type="button"
                                    className="btn-move-route-day to-today"
                                    title={`Adelantar "${it.name}" al viaje de HOY`}
                                    aria-label={`Adelantar ${it.name} al viaje de HOY`}
                                    onClick={() => onMoveToToday(it.id)}
                                  >
                                    <ArrowRightLeft size={11} aria-hidden="true" />
                                    <span>HOY</span>
                                  </button>
                                )}
                                {onMoveToTomorrow && (
                                  <button
                                    type="button"
                                    className="btn-move-route-day to-tomorrow"
                                    title={`Pasar "${it.name}" al viaje de Mañana (${tomorrowDM})`}
                                    aria-label={`Pasar ${it.name} al viaje de Mañana`}
                                    onClick={() => onMoveToTomorrow(it.id)}
                                  >
                                    <span>Mañana</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn-today-unschedule"
                                  title="Quitar fecha programada"
                                  aria-label={`Quitar fecha programada de ${it.name}`}
                                  onClick={() => onClearTodayDate(it.id)}
                                >
                                  <X size={13} aria-hidden="true" />
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="upcoming-stops-divider-block upcoming-preview-block">
              <div className="upcoming-stops-banner upcoming-preview-banner">
                <span>Próximos Viajes de la Semana ({upcomingWeekRange})</span>
                <span className="tabular-nums">
                  {upcomingWeekPreview.totalStores}{' '}
                  {upcomingWeekPreview.totalStores === 1 ? 'local' : 'locales'} ·{' '}
                  {upcomingWeekPreview.totalItems} prod.
                  {totalUpcomingAmount > 0 ? ` · ${formatMoney(totalUpcomingAmount)}` : ''}
                </span>
              </div>

              {upcomingWeekPreview.totalItems === 0 ? (
                <div className="tomorrow-empty-box">
                  Sin viajes programados para los próximos días ({upcomingWeekRange}).
                </div>
              ) : (
                <div className="upcoming-preview-card">
                  <ul className="upcoming-preview-date-list">
                    {upcomingWeekPreview.byDate.map((dateGroup) => (
                      <li key={dateGroup.dateLabel} className="upcoming-preview-date-row">
                        <span className="today-item-date-pill tabular-nums">
                          {dateGroup.dateLabel}
                        </span>
                        <div className="upcoming-preview-stores">
                          {dateGroup.stores.map((st) => (
                            <span
                              key={`${dateGroup.dateLabel}_${st.storeName}`}
                              className="upcoming-preview-store-chip tabular-nums"
                            >
                              {st.storeName} ({st.count})
                            </span>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className="upcoming-preview-footer">
                    <span className="upcoming-preview-hint">
                      Sin marcar en el mapa todavía
                    </span>
                    <button
                      type="button"
                      className="btn-upcoming-preview-show"
                      onClick={() => setIncludeUpcomingWeek(true)}
                    >
                      Mostrar en mapa y ver detalle
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
