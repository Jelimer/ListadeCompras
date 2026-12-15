import { ShoppingItem, RouteOrigin, RouteStop, RouteCalculationResult, StoredStoreCoordinate } from '../types';
import {
  DEFAULT_ORIGIN,
  loadStoredCoordinates,
  saveStoreCoordinate,
  loadStoredOrigin,
  saveStoredOrigin,
  normalizeStoreKey,
} from './storage';
import { isPendingLocationName } from './locations';

const CIRCUITY_FACTOR = 1.25;
const AVERAGE_SPEED_KMH = 30;
const EARTH_RADIUS_KM = 6371;
const MAX_GOOGLE_MAPS_WAYPOINTS = 9;
const MAX_OSRM_CACHE_SIZE = 50;
const OSRM_TIMEOUT_MS = 8000;
const GEOCODE_TIMEOUT_MS = 6000;

// ============================================================================
// SOPORTE NATIVO PARA PLUS CODES (OPEN LOCATION CODE) Y COORDENADAS DE MAPS
// ============================================================================

const OLC_ALPHABET = '23456789CFGHJMPQRVWX';
const OLC_ENCODING_BASE = 20;
const OLC_PAIR_CODE_LENGTH = 10;
const OLC_SEPARATOR = '+';
const OLC_SEPARATOR_POSITION = 8;
const OLC_PADDING_CHAR = '0';
const OLC_GRID_COLUMNS = 4;
const OLC_GRID_ROWS = 5;
const OLC_MAX_DIGIT_COUNT = 15;

export interface ParsedDirectLocation {
  kind: 'coords' | 'full-plus-code' | 'short-plus-code';
  lat?: number;
  lng?: number;
  code?: string;
  locality?: string;
  displayLabel: string;
}

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function isValidPlusCodeToken(token: string): boolean {
  const upper = token.toUpperCase();
  const sepIdx = upper.indexOf(OLC_SEPARATOR);
  if (sepIdx === -1 || upper.indexOf(OLC_SEPARATOR, sepIdx + 1) !== -1) return false;
  if (sepIdx > OLC_SEPARATOR_POSITION || sepIdx % 2 === 1) return false;
  if (upper.length === 1) return false;

  const beforeSep = upper.slice(0, sepIdx);
  const afterSep = upper.slice(sepIdx + 1);

  // Short codes require at least 2 chars before '+' and at least 2 chars after '+'
  if (sepIdx < OLC_SEPARATOR_POSITION) {
    if (sepIdx < 2 || afterSep.length < 2 || afterSep.length > 7) return false;
    if (beforeSep.includes(OLC_PADDING_CHAR) || afterSep.includes(OLC_PADDING_CHAR)) return false;
  } else {
    // Full code: optional '0' padding only in even blocks immediately before '+'
    const padIdx = beforeSep.indexOf(OLC_PADDING_CHAR);
    if (padIdx !== -1) {
      if (padIdx === 0 || padIdx % 2 === 1) return false;
      if (afterSep.length > 0) return false;
      for (let i = padIdx; i < beforeSep.length; i++) {
        if (beforeSep[i] !== OLC_PADDING_CHAR) return false;
      }
    } else if (afterSep.length === 1 || afterSep.length > 7) {
      return false;
    }
  }

  for (const ch of beforeSep) {
    if (ch !== OLC_PADDING_CHAR && !OLC_ALPHABET.includes(ch)) return false;
  }
  for (const ch of afterSep) {
    if (!OLC_ALPHABET.includes(ch)) return false;
  }

  // Full codes have restricted first two characters (lat < 180°, lng < 360°)
  if (sepIdx === OLC_SEPARATOR_POSITION) {
    const firstLat = OLC_ALPHABET.indexOf(beforeSep[0]);
    const firstLng = OLC_ALPHABET.indexOf(beforeSep[1]);
    if (firstLat < 0 || firstLat * 20 >= 180) return false;
    if (firstLng < 0 || firstLng * 20 >= 360) return false;
  }

  return true;
}

export function decodePlusCode(fullCode: string): { lat: number; lng: number } | null {
  const clean = fullCode.trim().toUpperCase();
  if (!isValidPlusCodeToken(clean) || clean.indexOf(OLC_SEPARATOR) !== OLC_SEPARATOR_POSITION) {
    return null;
  }

  const stripped = clean.replace(/\+/g, '').replace(/0+$/g, '');
  if (stripped.length < 2 || stripped.length % 2 === 1 && stripped.length < OLC_PAIR_CODE_LENGTH) {
    return null;
  }

  let latLo = -90;
  let lngLo = -180;
  let latRes = 20;
  let lngRes = 20;

  const pairLen = Math.min(stripped.length, OLC_PAIR_CODE_LENGTH);
  let latPlace = 20;
  let lngPlace = 20;
  for (let i = 0; i < pairLen; i += 2) {
    const latDigit = OLC_ALPHABET.indexOf(stripped[i]);
    const lngDigit = OLC_ALPHABET.indexOf(stripped[i + 1]);
    if (latDigit < 0 || lngDigit < 0) return null;
    latLo += latDigit * latPlace;
    lngLo += lngDigit * lngPlace;
    latRes = latPlace;
    lngRes = lngPlace;
    latPlace /= OLC_ENCODING_BASE;
    lngPlace /= OLC_ENCODING_BASE;
  }

  const maxLen = Math.min(stripped.length, OLC_MAX_DIGIT_COUNT);
  for (let i = OLC_PAIR_CODE_LENGTH; i < maxLen; i++) {
    const digit = OLC_ALPHABET.indexOf(stripped[i]);
    if (digit < 0) return null;
    latRes /= OLC_GRID_ROWS;
    lngRes /= OLC_GRID_COLUMNS;
    const row = Math.floor(digit / OLC_GRID_COLUMNS);
    const col = digit % OLC_GRID_COLUMNS;
    latLo += row * latRes;
    lngLo += col * lngRes;
  }

  const latCenter = Math.min(90, Math.max(-90, latLo + latRes / 2));
  const lngCenter = Math.min(180, Math.max(-180, lngLo + lngRes / 2));

  return {
    lat: Math.round(latCenter * 1e6) / 1e6,
    lng: Math.round(lngCenter * 1e6) / 1e6,
  };
}

function encodePlusCodePrefix(lat: number, lng: number, length: number): string {
  let adjLat = Math.min(90, Math.max(-90, lat)) + 90;
  if (adjLat >= 180) adjLat = 180 - 1e-7;
  let adjLng = ((lng % 360) + 540) % 360;

  let code = '';
  let place = 20;
  for (let i = 0; i < length; i += 2) {
    const latDigit = Math.min(OLC_ENCODING_BASE - 1, Math.floor(adjLat / place));
    const lngDigit = Math.min(OLC_ENCODING_BASE - 1, Math.floor(adjLng / place));
    adjLat -= latDigit * place;
    adjLng -= lngDigit * place;
    code += OLC_ALPHABET[latDigit] + OLC_ALPHABET[lngDigit];
    place /= OLC_ENCODING_BASE;
  }
  return code;
}

export function recoverNearestPlusCode(
  shortCode: string,
  refLat: number,
  refLng: number
): string | null {
  const clean = shortCode.trim().toUpperCase();
  if (!isValidPlusCodeToken(clean)) return null;
  const sepIdx = clean.indexOf(OLC_SEPARATOR);
  if (sepIdx === OLC_SEPARATOR_POSITION) return clean;

  const paddingLength = OLC_SEPARATOR_POSITION - sepIdx;
  const resolution = Math.pow(OLC_ENCODING_BASE, 2 - paddingLength / 2);
  const halfResolution = resolution / 2;

  const clippedLat = Math.min(90, Math.max(-90, refLat));
  const normLng = ((((refLng + 180) % 360) + 360) % 360) - 180;

  const prefix = encodePlusCodePrefix(clippedLat, normLng, paddingLength);
  const candidate = prefix + clean;
  const decoded = decodePlusCode(candidate);
  if (!decoded) return null;

  let lat = decoded.lat;
  let lng = decoded.lng;

  if (clippedLat + halfResolution < lat && lat - resolution >= -90) {
    lat -= resolution;
  } else if (clippedLat - halfResolution > lat && lat + resolution <= 90) {
    lat += resolution;
  }

  if (normLng + halfResolution < lng) {
    lng -= resolution;
  } else if (normLng - halfResolution > lng) {
    lng += resolution;
  }

  return encodePlusCodePrefix(lat, lng, paddingLength) + clean;
}

function parseDmsCoordinates(text: string): { lat: number; lng: number } | null {
  const dmsRegex =
    /(\d{1,2})\s*[°º]\s*(\d{1,2})\s*['’′]\s*(\d{1,2}(?:[.,]\d+)?)\s*["”″]?\s*([NSns])\s*[,;\s]+\s*(\d{1,3})\s*[°º]\s*(\d{1,2})\s*['’′]\s*(\d{1,2}(?:[.,]\d+)?)\s*["”″]?\s*([EWOewo])/;
  const m = text.match(dmsRegex);
  if (!m) return null;

  const latDeg = parseFloat(m[1]);
  const latMin = parseFloat(m[2]);
  const latSec = parseFloat(m[3].replace(',', '.'));
  const latHem = m[4].toUpperCase();

  const lngDeg = parseFloat(m[5]);
  const lngMin = parseFloat(m[6]);
  const lngSec = parseFloat(m[7].replace(',', '.'));
  const lngHem = m[8].toUpperCase();

  if (latMin >= 60 || latSec >= 60 || lngMin >= 60 || lngSec >= 60) return null;

  let lat = latDeg + latMin / 60 + latSec / 3600;
  let lng = lngDeg + lngMin / 60 + lngSec / 3600;

  if (latHem === 'S') lat = -lat;
  if (lngHem === 'W' || lngHem === 'O') lng = -lng;

  if (!isValidLatLng(lat, lng)) return null;
  return {
    lat: Math.round(lat * 1e6) / 1e6,
    lng: Math.round(lng * 1e6) / 1e6,
  };
}

export function parseDirectLocationInput(rawQuery: string): ParsedDirectLocation | null {
  const trimmed = (rawQuery || '').trim();
  if (!trimmed) return null;

  // 1. URLs de Google Maps (priorizar pin exacto !3d...!4d... sobre centro de vista @lat,lng)
  if (/https?:\/\/|google\.[^/\s]+\/maps|maps\.google/i.test(trimmed)) {
    const pinMatch = trimmed.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    if (pinMatch) {
      const lat = parseFloat(pinMatch[1]);
      const lng = parseFloat(pinMatch[2]);
      if (isValidLatLng(lat, lng)) {
        const rLat = Math.round(lat * 1e6) / 1e6;
        const rLng = Math.round(lng * 1e6) / 1e6;
        return { kind: 'coords', lat: rLat, lng: rLng, displayLabel: `${rLat.toFixed(5)}, ${rLng.toFixed(5)}` };
      }
    }

    const qMatch = trimmed.match(/[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?)(?:%2C|,|\s+)(-?\d+(?:\.\d+)?)/i);
    if (qMatch) {
      const lat = parseFloat(qMatch[1]);
      const lng = parseFloat(qMatch[2]);
      if (isValidLatLng(lat, lng)) {
        const rLat = Math.round(lat * 1e6) / 1e6;
        const rLng = Math.round(lng * 1e6) / 1e6;
        return { kind: 'coords', lat: rLat, lng: rLng, displayLabel: `${rLat.toFixed(5)}, ${rLng.toFixed(5)}` };
      }
    }

    const atMatch = trimmed.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    if (atMatch) {
      const lat = parseFloat(atMatch[1]);
      const lng = parseFloat(atMatch[2]);
      if (isValidLatLng(lat, lng)) {
        const rLat = Math.round(lat * 1e6) / 1e6;
        const rLng = Math.round(lng * 1e6) / 1e6;
        return { kind: 'coords', lat: rLat, lng: rLng, displayLabel: `${rLat.toFixed(5)}, ${rLng.toFixed(5)}` };
      }
    }
  }

  // 2. Coordenadas en grados/minutos/segundos (DMS) ej: 27°28'09.2"S 58°49'50.3"W
  const dms = parseDmsCoordinates(trimmed);
  if (dms) {
    return {
      kind: 'coords',
      lat: dms.lat,
      lng: dms.lng,
      displayLabel: `${dms.lat.toFixed(5)}, ${dms.lng.toFixed(5)}`,
    };
  }

  // 3. Coordenadas decimales con hemisferio opcional ej: -27.469213, -58.830635 o 27.4692° S, 58.8306° W
  const decHemMatch = trimmed.match(
    /^\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NSns])?\s*(?:[,;]\s*|\s+)\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EWOewo])?\s*\)?$/
  );
  if (decHemMatch) {
    const rawLatStr = decHemMatch[1];
    const rawLngStr = decHemMatch[3];
    // Exigir al menos un punto decimal o signo negativo o hemisferio para no confundir calles numéricas
    const looksLikeCoords =
      rawLatStr.includes('.') ||
      rawLngStr.includes('.') ||
      rawLatStr.startsWith('-') ||
      rawLngStr.startsWith('-') ||
      Boolean(decHemMatch[2]) ||
      Boolean(decHemMatch[4]);

    if (looksLikeCoords) {
      let lat = parseFloat(rawLatStr);
      let lng = parseFloat(rawLngStr);
      if (decHemMatch[2]?.toUpperCase() === 'S') lat = -Math.abs(lat);
      if (decHemMatch[2]?.toUpperCase() === 'N') lat = Math.abs(lat);
      if (decHemMatch[4]?.toUpperCase() === 'W' || decHemMatch[4]?.toUpperCase() === 'O') {
        lng = -Math.abs(lng);
      }
      if (decHemMatch[4]?.toUpperCase() === 'E') lng = Math.abs(lng);

      if (isValidLatLng(lat, lng)) {
        const rLat = Math.round(lat * 1e6) / 1e6;
        const rLng = Math.round(lng * 1e6) / 1e6;
        return {
          kind: 'coords',
          lat: rLat,
          lng: rLng,
          displayLabel: `${rLat.toFixed(5)}, ${rLng.toFixed(5)}`,
        };
      }
    }
  }

  // 4. Google Plus Code completo o local (ej: 5843G5J9+8P o G5J9+8P Corrientes, Argentina)
  const plusMatch = trimmed.match(
    /(?:^|[\s(,])([23456789CFGHJMPQRVWX0]{2,8}\+[23456789CFGHJMPQRVWX]{0,7})(?=$|[\s),;])/i
  );
  if (plusMatch) {
    const token = plusMatch[1].toUpperCase();
    if (isValidPlusCodeToken(token)) {
      const sepIdx = token.indexOf(OLC_SEPARATOR);
      const afterToken = trimmed
        .slice((plusMatch.index || 0) + plusMatch[0].length)
        .replace(/^[\s,;)\-]+/, '')
        .trim();

      if (sepIdx === OLC_SEPARATOR_POSITION) {
        const decoded = decodePlusCode(token);
        if (decoded) {
          return {
            kind: 'full-plus-code',
            lat: decoded.lat,
            lng: decoded.lng,
            code: token,
            locality: afterToken || undefined,
            displayLabel: afterToken ? `${token} ${afterToken}` : token,
          };
        }
      } else {
        return {
          kind: 'short-plus-code',
          code: token,
          locality: afterToken || undefined,
          displayLabel: afterToken ? `${token} ${afterToken}` : token,
        };
      }
    }
  }

  return null;
}

export interface OSRMRouteData {
  coordinates: [number, number][]; // [lat, lng] pairs for Leaflet
  totalDistanceKm: number;
  totalDurationMinutes: number;
  legs: Array<{
    distanceKm: number;
    durationMinutes: number;
  }>;
}

const osrmCache = new Map<string, OSRMRouteData>();

function setOsrmCache(key: string, value: OSRMRouteData): void {
  if (osrmCache.has(key)) {
    osrmCache.delete(key);
  } else if (osrmCache.size >= MAX_OSRM_CACHE_SIZE) {
    const oldestKey = osrmCache.keys().next().value;
    if (oldestKey !== undefined) {
      osrmCache.delete(oldestKey);
    }
  }
  osrmCache.set(key, value);
}

function createTimeoutSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  let onExternalAbort: (() => void) | null = null;

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      onExternalAbort = () => controller.abort(externalSignal.reason);
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    controller.abort(new Error(`Timeout after ${timeoutMs}ms`));
  }, timeoutMs);

  const cleanup = () => {
    clearTimeout(timer);
    if (externalSignal && onExternalAbort) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  };

  return { signal: controller.signal, cleanup };
}

export async function fetchOSRMRoute(
  origin: RouteOrigin,
  stops: RouteStop[],
  signal?: AbortSignal
): Promise<OSRMRouteData | null> {
  if (!stops || stops.length === 0) return null;
  if (signal?.aborted) return null;

  const points = [
    { lat: origin.lat, lng: origin.lng },
    ...stops.map((s) => ({ lat: s.lat, lng: s.lng })),
  ];

  // If all points are identical, skip OSRM call
  const hasDistinctCoords = points.some(
    (pt) => Math.abs(pt.lat - origin.lat) > 1e-6 || Math.abs(pt.lng - origin.lng) > 1e-6
  );
  if (!hasDistinctCoords) return null;

  const coordString = points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  if (osrmCache.has(coordString)) {
    const cached = osrmCache.get(coordString)!;
    osrmCache.delete(coordString);
    osrmCache.set(coordString, cached);
    return cached;
  }

  const { signal: fetchSignal, cleanup } = createTimeoutSignal(OSRM_TIMEOUT_MS, signal);
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${coordString}?overview=full&geometries=geojson&steps=false`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: fetchSignal,
    });

    if (!res.ok || fetchSignal.aborted) return null;
    const data = await res.json();
    if (!data || data.code !== 'Ok' || !Array.isArray(data.routes) || data.routes.length === 0) {
      return null;
    }

    const primaryRoute = data.routes[0];
    const rawCoords: [number, number][] = primaryRoute.geometry?.coordinates || [];
    const leafletCoords: [number, number][] = rawCoords.map(([lng, lat]) => [lat, lng]);

    const totalDistanceKm = Math.round((Number(primaryRoute.distance || 0) / 1000) * 100) / 100;
    const totalDurationMinutes = Math.max(1, Math.ceil(Number(primaryRoute.duration || 0) / 60));

    const legs = Array.isArray(primaryRoute.legs)
      ? primaryRoute.legs.map((leg: { distance?: number; duration?: number }) => ({
          distanceKm: Math.round((Number(leg.distance || 0) / 1000) * 100) / 100,
          durationMinutes: Math.max(1, Math.ceil(Number(leg.duration || 0) / 60)),
        }))
      : [];

    const result: OSRMRouteData = {
      coordinates: leafletCoords,
      totalDistanceKm,
      totalDurationMinutes,
      legs,
    };

    if (!fetchSignal.aborted) {
      setOsrmCache(coordString, result);
    }
    return result;
  } catch {
    return null;
  } finally {
    cleanup();
  }
}

export function haversineDistance(
  coord1: { lat: number; lng: number },
  coord2: { lat: number; lng: number }
): number {
  if (!coord1 || !coord2) return 0;
  const lat1 = Number(coord1.lat);
  const lng1 = Number(coord1.lng);
  const lat2 = Number(coord2.lat);
  const lng2 = Number(coord2.lng);

  if (isNaN(lat1) || isNaN(lng1) || isNaN(lat2) || isNaN(lng2)) return 0;
  if (lat1 === lat2 && lng1 === lng2) return 0;

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const rLat1 = toRad(lat1);
  const rLat2 = toRad(lat2);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

  const clampedA = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));

  return EARTH_RADIUS_KM * c;
}

export function calculateUrbanDistance(haversineKm: number, factor = CIRCUITY_FACTOR): number {
  const d = Number(haversineKm);
  if (isNaN(d) || d <= 0) return 0;
  return d * factor;
}

export function calculateEstimatedMinutes(urbanDistanceKm: number, speedKmH = AVERAGE_SPEED_KMH): number {
  const d = Number(urbanDistanceKm);
  if (isNaN(d) || d <= 0) return 0;
  const minutes = Math.ceil((d / speedKmH) * 60);
  return Math.max(1, minutes);
}

export async function geocodeAddress(
  query: string,
  signal?: AbortSignal
): Promise<StoredStoreCoordinate | null> {
  if (!query || typeof query !== 'string') return null;
  if (signal?.aborted) return null;
  const trimmed = query.trim();
  if (trimmed.length < 2) return null;

  // 0. Resolver directamente coordenadas decimales, DMS, enlaces de Google Maps y Plus Codes
  const direct = parseDirectLocationInput(trimmed);
  if (direct) {
    if (
      (direct.kind === 'coords' || direct.kind === 'full-plus-code') &&
      direct.lat !== undefined &&
      direct.lng !== undefined
    ) {
      return {
        lat: direct.lat,
        lng: direct.lng,
        displayName: direct.displayLabel,
        address: direct.displayLabel,
        source: 'manual',
      };
    }

    if (direct.kind === 'short-plus-code' && direct.code) {
      const storedOrigin = loadStoredOrigin();
      let refLat = storedOrigin?.lat ?? DEFAULT_ORIGIN.lat;
      let refLng = storedOrigin?.lng ?? DEFAULT_ORIGIN.lng;

      // Si el usuario indicó otra localidad explícita (distinta de Corrientes), geocodificarla como referencia
      if (direct.locality) {
        const normLoc = normalizeStoreKey(direct.locality);
        const mentionsCorrientes =
          normLoc.includes('corrientes') || normLoc.includes('departamento capital');
        if (!mentionsCorrientes && normLoc.length >= 3) {
          const localityCoord = await geocodeAddress(direct.locality, signal);
          if (localityCoord && isValidLatLng(localityCoord.lat, localityCoord.lng)) {
            refLat = localityCoord.lat;
            refLng = localityCoord.lng;
          }
        }
      }

      const fullCode = recoverNearestPlusCode(direct.code, refLat, refLng);
      const decoded = fullCode ? decodePlusCode(fullCode) : null;
      if (decoded) {
        return {
          lat: decoded.lat,
          lng: decoded.lng,
          displayName: direct.displayLabel,
          address: direct.displayLabel,
          source: 'manual',
        };
      }
    }
  }

  const normalizedKey = normalizeStoreKey(trimmed);
  const cachedStores = loadStoredCoordinates();
  if (cachedStores[normalizedKey] && cachedStores[normalizedKey].lat && cachedStores[normalizedKey].lng) {
    return cachedStores[normalizedKey];
  }

  // Bias search toward Corrientes, Argentina if query doesn't already mention a city/country
  const lower = trimmed.toLowerCase();
  const hasExplicitRegion =
    lower.includes('corrientes') ||
    lower.includes('argentina') ||
    lower.includes('resistencia') ||
    lower.includes('buenos aires') ||
    lower.includes(',');

  const candidateQueries = hasExplicitRegion
    ? [trimmed]
    : [`${trimmed}, Corrientes, Argentina`, trimmed];

  for (const q of candidateQueries) {
    if (signal?.aborted) return null;
    const { signal: fetchSignal, cleanup } = createTimeoutSignal(GEOCODE_TIMEOUT_MS, signal);
    try {
      const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
        q
      )}&limit=1&addressdetails=1`;
      const res = await fetch(nominatimUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'ListaDeCompraPRO-React/2.0',
        },
        signal: fetchSignal,
      });
      if (res.ok && !fetchSignal.aborted) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0 && data[0].lat && data[0].lon) {
          const lat = parseFloat(data[0].lat);
          const lng = parseFloat(data[0].lon);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            const resolved: StoredStoreCoordinate = {
              lat,
              lng,
              displayName: data[0].display_name || trimmed,
              address: data[0].display_name || trimmed,
              source: 'nominatim',
            };
            saveStoreCoordinate(trimmed, resolved);
            return resolved;
          }
        }
      }
    } catch (e) {
      console.warn('[Geocode] Nominatim lookup error:', e);
    } finally {
      cleanup();
    }
  }

  if (signal?.aborted) return null;
  const { signal: photonSignal, cleanup: photonCleanup } = createTimeoutSignal(
    GEOCODE_TIMEOUT_MS,
    signal
  );
  try {
    const photonQuery = hasExplicitRegion ? trimmed : `${trimmed} Corrientes`;
    const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(photonQuery)}&lat=${DEFAULT_ORIGIN.lat}&lon=${DEFAULT_ORIGIN.lng}&limit=1`;
    const res = await fetch(photonUrl, {
      headers: { Accept: 'application/json' },
      signal: photonSignal,
    });
    if (res.ok && !photonSignal.aborted) {
      const data = await res.json();
      if (data && data.features && data.features.length > 0) {
        const feat = data.features[0];
        const coords = feat.geometry && feat.geometry.coordinates;
        if (Array.isArray(coords) && coords.length >= 2) {
          const lat = parseFloat(coords[1]);
          const lng = parseFloat(coords[0]);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            const props = feat.properties || {};
            const addrParts = [props.name, props.street, props.city, props.country].filter(Boolean);
            const resolved: StoredStoreCoordinate = {
              lat,
              lng,
              displayName: props.name || trimmed,
              address: addrParts.join(', ') || trimmed,
              source: 'photon',
            };
            saveStoreCoordinate(trimmed, resolved);
            return resolved;
          }
        }
      }
    }
  } catch (e) {
    console.warn('[Geocode] Photon fallback lookup error:', e);
  } finally {
    photonCleanup();
  }

  return null;
}

export function getCurrentGpsLocation(): Promise<RouteOrigin> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return resolve(loadStoredOrigin());
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!position || !position.coords) {
          return resolve(loadStoredOrigin());
        }
        const origin: RouteOrigin = {
          type: 'gps',
          lat: Math.round(position.coords.latitude * 1e6) / 1e6,
          lng: Math.round(position.coords.longitude * 1e6) / 1e6,
          accuracy: position.coords.accuracy || null,
          address: 'Mi Ubicación actual (GPS)',
          updatedAt: Date.now(),
        };
        saveStoredOrigin(origin);
        resolve(origin);
      },
      () => {
        resolve(loadStoredOrigin());
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
      }
    );
  });
}

export function generateGoogleMapsUrl(origin: RouteOrigin, stops: RouteStop[]): string {
  if (!stops || stops.length === 0) return '';

  const formatPoint = (pt: { lat: number; lng: number; address?: string }) => {
    if (typeof pt.lat === 'number' && typeof pt.lng === 'number' && isFinite(pt.lat) && isFinite(pt.lng)) {
      return `${pt.lat},${pt.lng}`;
    }
    return pt.address || '';
  };

  const originStr = formatPoint(origin);
  if (!originStr) return '';

  if (stops.length === 1) {
    const destStr = formatPoint(stops[0]);
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(originStr)}&destination=${encodeURIComponent(destStr)}&travelmode=driving`;
  }

  const destinationStop = stops[stops.length - 1];
  const destStr = formatPoint(destinationStop);
  const intermediateStops = stops.slice(0, stops.length - 1);
  const cappedWaypoints = intermediateStops.slice(0, MAX_GOOGLE_MAPS_WAYPOINTS);
  const waypointsStr = cappedWaypoints.map(formatPoint).filter(Boolean).join('|');

  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(originStr)}&destination=${encodeURIComponent(destStr)}&waypoints=${encodeURIComponent(waypointsStr)}&travelmode=driving`;
}

export function calculateOptimalRoute(
  items: ShoppingItem[],
  customOrigin?: RouteOrigin | null,
  options: {
    includedStores?: string[] | null;
    customStopOrder?: string[] | null;
  } = {}
): RouteCalculationResult {
  const origin = customOrigin || loadStoredOrigin() || { ...DEFAULT_ORIGIN };

  // Include ALL stores from items (both pending and completed items), skipping unassigned "Por averiguar"
  const validItems = (items || []).filter(
    (it) => it && (!isPendingLocationName(it.location) || it.completed)
  );

  if (validItems.length === 0) {
    return {
      origin,
      orderedStops: [],
      allStops: [],
      totalDistanceKm: 0,
      totalUrbanDistanceKm: 0,
      estimatedDurationMinutes: 0,
      googleMapsUrl: '',
      isCustomOrder: false,
    };
  }

  const groupsByStore = new Map<string, ShoppingItem[]>();
  const storedCoords = loadStoredCoordinates();

  for (const item of validItems) {
    const rawStore = (item.location && item.location.trim()) || 'General';
    if (isPendingLocationName(rawStore)) continue;
    if (!groupsByStore.has(rawStore)) {
      groupsByStore.set(rawStore, []);
    }
    groupsByStore.get(rawStore)!.push(item);
  }

  const candidateStops: RouteStop[] = [];

  for (const [storeName, storeItems] of groupsByStore.entries()) {
    const key = normalizeStoreKey(storeName);
    const coordData = storedCoords[key];

    let lat: number | null = null;
    let lng: number | null = null;
    let address = `${storeName}, Corrientes`;

    if (coordData && typeof coordData.lat === 'number' && typeof coordData.lng === 'number') {
      lat = coordData.lat;
      lng = coordData.lng;
      address = coordData.address || coordData.displayName || storeName;
    } else {
      const itemWithCoords = storeItems.find(
        (it) => it.storeCoords && typeof it.storeCoords.lat === 'number' && typeof it.storeCoords.lng === 'number'
      );
      if (itemWithCoords && itemWithCoords.storeCoords) {
        lat = itemWithCoords.storeCoords.lat;
        lng = itemWithCoords.storeCoords.lng;
      } else {
        // Spread stores in realistic urban radius within Corrientes Capital around the origin
        const hash = Math.abs(
          Array.from(storeName).reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) | 0, 0)
        );
        const offsetLat = ((hash % 100) - 50) * 0.00028;
        const offsetLng = (((hash >> 4) % 100) - 40) * 0.00032;
        lat = origin.lat + offsetLat;
        lng = origin.lng + offsetLng;
      }
    }

    const pendingItems = storeItems.filter((it) => !it.completed);
    const completedItems = storeItems.filter((it) => it.completed);
    const hasPending = pendingItems.length > 0;

    let itemCount = 0;
    let totalCents = 0;

    for (const item of pendingItems) {
      const qty = Number(item.quantity) || 1;
      const price = Number(item.unitPrice) || 0;
      itemCount += qty;
      totalCents += Math.round(qty * Math.round(price * 100));
    }

    candidateStops.push({
      storeName,
      lat: Math.round(lat * 1e6) / 1e6,
      lng: Math.round(lng * 1e6) / 1e6,
      address,
      pendingItems,
      completedItems,
      hasPending,
      itemCount: Math.round(itemCount * 1000) / 1000,
      estimatedTotal: Math.round(totalCents) / 100,
    });
  }

  // Sort candidateStops so stores with pending items appear before 0-pending stores
  candidateStops.sort((a, b) => {
    if (Boolean(a.hasPending) !== Boolean(b.hasPending)) {
      return a.hasPending ? -1 : 1;
    }
    return a.storeName.localeCompare(b.storeName, 'es');
  });

  let includedSet: Set<string> | null = null;
  if (options && Array.isArray(options.includedStores)) {
    includedSet = new Set(options.includedStores);
  }

  for (const stop of candidateStops) {
    // Include all stores by default (or use explicit trip selection), so both pending and 0-pending stores appear
    stop.isIncluded = includedSet !== null ? includedSet.has(stop.storeName) : true;
  }

  const activeStops = candidateStops.filter((s) => s.isIncluded);
  if (activeStops.length === 0) {
    return {
      origin,
      orderedStops: [],
      allStops: candidateStops,
      totalDistanceKm: 0,
      totalUrbanDistanceKm: 0,
      estimatedDurationMinutes: 0,
      googleMapsUrl: '',
      isCustomOrder: false,
    };
  }

  const manualOrder = options.customStopOrder;
  const orderedStops: RouteStop[] = [];
  let accumulatedHaversineKm = 0;
  let accumulatedUrbanKm = 0;
  let isCustomOrder = false;

  if (Array.isArray(manualOrder) && manualOrder.length > 0) {
    isCustomOrder = true;
    const stopsMap = new Map<string, RouteStop>();
    activeStops.forEach((s) => stopsMap.set(s.storeName, s));

    const sequencedStops: RouteStop[] = [];
    for (const name of manualOrder) {
      if (stopsMap.has(name)) {
        sequencedStops.push(stopsMap.get(name)!);
        stopsMap.delete(name);
      }
    }
    for (const remaining of stopsMap.values()) {
      sequencedStops.push(remaining);
    }

    let currentPoint = { lat: origin.lat, lng: origin.lng };
    for (let i = 0; i < sequencedStops.length; i++) {
      const stop = sequencedStops[i];
      const legHaversine = haversineDistance(currentPoint, stop);
      const legUrban = calculateUrbanDistance(legHaversine);
      const legMinutes = calculateEstimatedMinutes(legUrban);

      stop.stepIndex = i + 1;
      stop.stepDistanceKm = Math.round(legHaversine * 100) / 100;
      stop.stepUrbanDistanceKm = Math.round(legUrban * 100) / 100;
      stop.stepMinutes = legMinutes;

      accumulatedHaversineKm += legHaversine;
      accumulatedUrbanKm += legUrban;

      orderedStops.push(stop);
      currentPoint = { lat: stop.lat, lng: stop.lng };
    }
  } else {
    // Visit stores with pending items first via TSP, then stores with 0 pending items via TSP
    const unvisitedPending = activeStops.filter((s) => s.hasPending);
    const unvisitedZeroPending = activeStops.filter((s) => !s.hasPending);
    let currentPoint = { lat: origin.lat, lng: origin.lng };

    const visitPool = (pool: RouteStop[]) => {
      while (pool.length > 0) {
        let nearestIndex = 0;
        let minDistance = haversineDistance(currentPoint, pool[0]);

        for (let i = 1; i < pool.length; i++) {
          const candidate = pool[i];
          const dist = haversineDistance(currentPoint, candidate);

          if (dist < minDistance - 1e-9) {
            minDistance = dist;
            nearestIndex = i;
          } else if (Math.abs(dist - minDistance) <= 1e-9) {
            if (candidate.storeName.localeCompare(pool[nearestIndex].storeName) < 0) {
              minDistance = dist;
              nearestIndex = i;
            }
          }
        }

        const selectedStop = pool.splice(nearestIndex, 1)[0];
        const legHaversine = haversineDistance(currentPoint, selectedStop);
        const legUrban = calculateUrbanDistance(legHaversine);
        const legMinutes = calculateEstimatedMinutes(legUrban);

        selectedStop.stepIndex = orderedStops.length + 1;
        selectedStop.stepDistanceKm = Math.round(legHaversine * 100) / 100;
        selectedStop.stepUrbanDistanceKm = Math.round(legUrban * 100) / 100;
        selectedStop.stepMinutes = legMinutes;

        accumulatedHaversineKm += legHaversine;
        accumulatedUrbanKm += legUrban;

        orderedStops.push(selectedStop);
        currentPoint = { lat: selectedStop.lat, lng: selectedStop.lng };
      }
    };

    visitPool(unvisitedPending);
    visitPool(unvisitedZeroPending);
  }

  const totalDistanceKm = Math.round(accumulatedHaversineKm * 100) / 100;
  const totalUrbanDistanceKm = Math.round(accumulatedUrbanKm * 100) / 100;
  const estimatedDurationMinutes = calculateEstimatedMinutes(totalUrbanDistanceKm);
  const googleMapsUrl = generateGoogleMapsUrl(origin, orderedStops);

  return {
    origin,
    orderedStops,
    allStops: candidateStops,
    totalDistanceKm,
    totalUrbanDistanceKm,
    estimatedDurationMinutes,
    googleMapsUrl,
    isCustomOrder,
  };
}
