import {
  ShoppingItem,
  JsonBackupExtras,
  PurchaseReceipt,
  StoredStoreCoordinate,
  TripsData,
  RouteOrigin,
} from '../types';
import {
  ensureSequentialSkus,
  formatSkuCode,
  sanitizeShoppingItem,
  sanitizeStoreCoordinates,
} from './storage';
import { parseLocaleNumber } from './formatters';

export function exportJSON(
  items: ShoppingItem[] = [],
  budget: number = 0,
  extras?: JsonBackupExtras
): string {
  const normalized = ensureSequentialSkus(items || []);
  const payload: Record<string, unknown> = {
    version: '1.0',
    exportedAt: new Date().toISOString(),
    budget: Number(budget) || 0,
    items: normalized.map((it, idx) => ({
      id: String(it.id || ''),
      seqNumber: Number(it.seqNumber) || idx + 1,
      skuCode: String(it.skuCode || formatSkuCode(idx + 1)),
      name: String(it.name || ''),
      quantity: Number(it.quantity) || 1,
      unitPrice: Number(it.unitPrice) || 0,
      category: String(it.category || 'General'),
      location: String(it.location || 'General'),
      completed: Boolean(it.completed),
      timestamp: Number(it.timestamp || Date.now()),
      ...(it.updatedAt ? { updatedAt: Number(it.updatedAt) } : {}),
      ...(it.plannedDate ? { plannedDate: it.plannedDate } : {}),
      ...(it.lastPurchasedDate ? { lastPurchasedDate: it.lastPurchasedDate } : {}),
      ...(it.receiptId ? { receiptId: it.receiptId } : {}),
      ...(Array.isArray(it.purchaseHistory) && it.purchaseHistory.length > 0
        ? { purchaseHistory: it.purchaseHistory }
        : {}),
      ...(it.storeCoords &&
      Number.isFinite(it.storeCoords.lat) &&
      Number.isFinite(it.storeCoords.lng)
        ? { storeCoords: it.storeCoords }
        : {}),
    })),
  };

  if (extras?.receipts !== undefined) {
    payload.receipts = extras.receipts;
  }
  if (extras?.storeCoordinates !== undefined) {
    payload.storeCoordinates = sanitizeStoreCoordinates(extras.storeCoordinates);
  }
  if (extras?.locationOrder !== undefined) {
    payload.locationOrder = extras.locationOrder;
  }
  if (extras?.tripsData !== undefined) {
    payload.tripsData = extras.tripsData;
  }
  if (extras?.origin !== undefined) {
    payload.origin = extras.origin;
  }

  return JSON.stringify(payload, null, 2);
}

function escapeCSVCell(val: unknown): string {
  let str = String(val ?? '');
  str = str.replace(/&quot;/g, '"');
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCSV(items: ShoppingItem[] = []): string {
  const BOM = '\uFEFF';
  const normalized = ensureSequentialSkus(items || []);
  const headers = ['id', 'skuCode', 'name', 'quantity', 'unitPrice', 'category', 'location', 'completed', 'timestamp'];
  const rows = [headers.join(',')];

  for (let i = 0; i < normalized.length; i++) {
    const it = normalized[i];
    const row = [
      escapeCSVCell(it.id),
      escapeCSVCell(it.skuCode || formatSkuCode(i + 1)),
      escapeCSVCell(it.name),
      it.quantity,
      it.unitPrice,
      escapeCSVCell(it.category || 'General'),
      escapeCSVCell(it.location || 'General'),
      it.completed ? 'true' : 'false',
      it.timestamp || Date.now(),
    ];
    rows.push(row.join(','));
  }

  return BOM + rows.join('\r\n');
}

function sanitizeImportedReceipts(rawReceipts: unknown): PurchaseReceipt[] | undefined {
  if (!Array.isArray(rawReceipts)) return undefined;
  const clean: PurchaseReceipt[] = [];

  for (const raw of rawReceipts) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const r = raw as Record<string, unknown>;
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : '';
    if (!id || !Array.isArray(r.items)) continue;

    const cleanItems: PurchaseReceipt['items'] = [];
    for (const rawItem of r.items) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
      const it = rawItem as Record<string, unknown>;
      const name = typeof it.name === 'string' ? it.name.trim() : '';
      if (!name) continue;
      const qtyNum = Number(it.quantity);
      const quantity = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1;
      const priceNum = Number(it.unitPrice);
      const unitPrice = Number.isFinite(priceNum) && priceNum >= 0 ? priceNum : 0;
      const lineTotalNum = Number(it.lineTotal);
      const lineTotal =
        Number.isFinite(lineTotalNum) && lineTotalNum >= 0
          ? lineTotalNum
          : Math.round(quantity * unitPrice * 100) / 100;
      const category =
        typeof it.category === 'string' && it.category.trim() ? it.category.trim() : 'General';

      cleanItems.push({
        name,
        quantity,
        unitPrice,
        lineTotal,
        category,
        ...(typeof it.rawTicketName === 'string' && it.rawTicketName.trim()
          ? { rawTicketName: it.rawTicketName.trim() }
          : {}),
        ...(typeof it.skuCode === 'string' && it.skuCode.trim()
          ? { skuCode: it.skuCode.trim() }
          : {}),
        ...(typeof it.matchedItemId === 'string' && it.matchedItemId.trim()
          ? { matchedItemId: it.matchedItemId.trim() }
          : {}),
      });
    }

    const storeName =
      typeof r.storeName === 'string' && r.storeName.trim()
        ? r.storeName.trim()
        : 'Comercio en Ticket';
    const date = typeof r.date === 'string' && r.date.trim() ? r.date.trim() : '';
    const totalNum = Number(r.total);
    const total =
      Number.isFinite(totalNum) && totalNum >= 0
        ? totalNum
        : Math.round(cleanItems.reduce((acc, item) => acc + item.lineTotal, 0) * 100) / 100;
    const createdAtNum = Number(r.createdAt);
    const createdAt = Number.isFinite(createdAtNum) && createdAtNum > 0 ? createdAtNum : Date.now();

    clean.push({
      id,
      storeName,
      ...(typeof r.storeAddress === 'string' && r.storeAddress.trim()
        ? { storeAddress: r.storeAddress.trim() }
        : {}),
      date,
      ...(typeof r.receiptNumber === 'string' && r.receiptNumber.trim()
        ? { receiptNumber: r.receiptNumber.trim() }
        : {}),
      items: cleanItems,
      total,
      ...(typeof r.imagePreview === 'string' && r.imagePreview.startsWith('data:image/')
        ? { imagePreview: r.imagePreview }
        : {}),
      createdAt,
    });
  }

  return clean;
}

function sanitizeImportedLocationOrder(rawOrder: unknown): string[] | undefined {
  if (!Array.isArray(rawOrder)) return undefined;
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const entry of rawOrder) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    clean.push(trimmed);
  }
  return clean;
}

function sanitizeImportedTripsData(raw: unknown): TripsData | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.trips) || obj.trips.length === 0) return undefined;
  const cleanTrips = obj.trips
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object' && !Array.isArray(t)))
    .map((t, idx) => ({
      id: String(t.id || `trip_${idx + 1}`),
      name: String(t.name || `Viaje ${idx + 1}`),
      includedStores: Array.isArray(t.includedStores)
        ? t.includedStores.map((s) => String(s))
        : null,
      customOrder: Array.isArray(t.customOrder) ? t.customOrder.map((s) => String(s)) : null,
    }));
  if (cleanTrips.length === 0) return undefined;
  const activeTripId =
    typeof obj.activeTripId === 'string' && cleanTrips.some((t) => t.id === obj.activeTripId)
      ? obj.activeTripId
      : cleanTrips[0].id;
  return { activeTripId, trips: cleanTrips };
}

function sanitizeImportedOrigin(raw: unknown): RouteOrigin | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const lat = Number(obj.lat);
  const lng = Number(obj.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return undefined;
  }
  return {
    lat,
    lng,
    address: typeof obj.address === 'string' && obj.address.trim() ? obj.address.trim() : 'Punto de partida',
    type: obj.type === 'gps' || obj.type === 'manual' || obj.type === 'default' ? obj.type : 'manual',
    accuracy: typeof obj.accuracy === 'number' && Number.isFinite(obj.accuracy) ? obj.accuracy : null,
    updatedAt: Number(obj.updatedAt) || Date.now(),
  };
}

export function importJSON(jsonString: string): {
  success: boolean;
  budget: number;
  items: ShoppingItem[];
  error?: string;
  receipts?: PurchaseReceipt[];
  storeCoordinates?: Record<string, StoredStoreCoordinate>;
  locationOrder?: string[];
  tripsData?: TripsData;
  origin?: RouteOrigin;
} {
  try {
    const data = JSON.parse(jsonString);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('Estructura JSON raíz inválida.');
    }
    if (data.version && data.version !== '1.0') {
      throw new Error(`Versión de esquema no soportada: ${data.version}. Se requiere versión 1.0.`);
    }
    if (!Array.isArray(data.items)) {
      throw new Error('El campo "items" debe ser una lista.');
    }

    const validItems: ShoppingItem[] = [];
    data.items.forEach((raw: unknown, idx: number) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      const rawObj = raw as Record<string, unknown>;
      const prepared = {
        ...rawObj,
        ...(typeof rawObj.quantity === 'string'
          ? { quantity: parseLocaleNumber(rawObj.quantity) }
          : {}),
        ...(typeof rawObj.unitPrice === 'string'
          ? { unitPrice: parseLocaleNumber(rawObj.unitPrice) }
          : {}),
      };
      const sanitized = sanitizeShoppingItem(prepared, idx);
      if (!sanitized) return;
      sanitized.unitPrice = Math.round(sanitized.unitPrice * 100) / 100;
      validItems.push(sanitized);
    });

    const receipts =
      Object.prototype.hasOwnProperty.call(data, 'receipts') && data.receipts !== undefined
        ? sanitizeImportedReceipts(data.receipts)
        : undefined;

    const storeCoordinates =
      Object.prototype.hasOwnProperty.call(data, 'storeCoordinates') &&
      data.storeCoordinates !== undefined &&
      data.storeCoordinates &&
      typeof data.storeCoordinates === 'object' &&
      !Array.isArray(data.storeCoordinates)
        ? sanitizeStoreCoordinates(data.storeCoordinates)
        : undefined;

    const locationOrder =
      Object.prototype.hasOwnProperty.call(data, 'locationOrder') &&
      data.locationOrder !== undefined
        ? sanitizeImportedLocationOrder(data.locationOrder)
        : undefined;

    const tripsData =
      Object.prototype.hasOwnProperty.call(data, 'tripsData') && data.tripsData !== undefined
        ? sanitizeImportedTripsData(data.tripsData)
        : undefined;

    const origin =
      Object.prototype.hasOwnProperty.call(data, 'origin') && data.origin !== undefined
        ? sanitizeImportedOrigin(data.origin)
        : undefined;

    const rawBudget = Number(data.budget);
    const budget = Number.isFinite(rawBudget) && rawBudget > 0 ? rawBudget : 0;

    return {
      success: true,
      budget,
      items: ensureSequentialSkus(validItems),
      ...(receipts !== undefined ? { receipts } : {}),
      ...(storeCoordinates !== undefined ? { storeCoordinates } : {}),
      ...(locationOrder !== undefined ? { locationOrder } : {}),
      ...(tripsData !== undefined ? { tripsData } : {}),
      ...(origin !== undefined ? { origin } : {}),
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: message, items: [], budget: 0 };
  }
}

function parseCSVLines(text: string): string[][] {
  const lines: string[][] = [];
  let currentLine: string[] = [];
  let currentCell = '';
  let insideQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (insideQuotes) {
      if (char === '"' && nextChar === '"') {
        currentCell += '"';
        i++;
      } else if (char === '"') {
        insideQuotes = false;
      } else {
        currentCell += char;
      }
    } else {
      if (char === '"') {
        insideQuotes = true;
      } else if (char === ',') {
        currentLine.push(currentCell.trim());
        currentCell = '';
      } else if (char === '\r' && nextChar === '\n') {
        currentLine.push(currentCell.trim());
        lines.push(currentLine);
        currentLine = [];
        currentCell = '';
        i++;
      } else if (char === '\n' || char === '\r') {
        currentLine.push(currentCell.trim());
        lines.push(currentLine);
        currentLine = [];
        currentCell = '';
      } else {
        currentCell += char;
      }
    }
  }

  if (currentCell.length > 0 || currentLine.length > 0) {
    currentLine.push(currentCell.trim());
    lines.push(currentLine);
  }

  return lines;
}

export function importCSV(csvString: string): {
  success: boolean;
  items: ShoppingItem[];
  error?: string;
} {
  try {
    let cleanText = csvString;
    if (cleanText.charCodeAt(0) === 0xfeff) {
      cleanText = cleanText.substring(1);
    }

    const lines = parseCSVLines(cleanText).filter((row) => row.length > 0 && row.some((c) => c.length > 0));

    if (lines.length < 2) {
      throw new Error('El archivo CSV debe tener al menos una cabecera y una fila de datos.');
    }

    const rawHeaders = lines[0].map((h) => h.toLowerCase().trim().replace(/^["']|["']$/g, ''));
    const expectedHeaders = ['id', 'name', 'quantity', 'unitprice', 'category', 'location', 'completed', 'timestamp'];
    const hasValidHeaders = expectedHeaders.every((eh) => rawHeaders.includes(eh));

    if (!hasValidHeaders) {
      throw new Error('Cabeceras CSV incompatibles. Deben incluir: id, name, quantity, unitPrice, category, location, completed, timestamp.');
    }

    const idxMap: Record<string, number> = {};
    expectedHeaders.forEach((eh) => {
      idxMap[eh] = rawHeaders.indexOf(eh);
    });
    const skuIdx = rawHeaders.indexOf('skucode');

    const validItems: ShoppingItem[] = [];

    for (let r = 1; r < lines.length; r++) {
      const row = lines[r];
      if (row.length <= idxMap.name) continue;

      const rawName = row[idxMap.name];
      if (!rawName || !rawName.trim()) continue;

      const rawQty = row[idxMap.quantity];
      const parsedQty = parseLocaleNumber(rawQty);
      const rawPrice = row[idxMap.unitprice];
      const parsedPrice = parseLocaleNumber(rawPrice);
      const rawCompleted = (row[idxMap.completed] || '').toLowerCase();
      const completed = rawCompleted === 'true' || rawCompleted === '1' || rawCompleted === 'yes';

      validItems.push({
        id: row[idxMap.id] || `item_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        skuCode: skuIdx !== -1 && row[skuIdx] ? row[skuIdx].trim() : undefined,
        name: rawName.trim(),
        quantity: !isNaN(parsedQty) && parsedQty > 0 ? parsedQty : 1,
        unitPrice: !isNaN(parsedPrice) && parsedPrice >= 0 ? Math.round(parsedPrice * 100) / 100 : 0,
        category: (row[idxMap.category] || 'General').trim() || 'General',
        location: (row[idxMap.location] || 'General').trim() || 'General',
        completed,
        timestamp: Number(row[idxMap.timestamp]) || Date.now(),
        updatedAt: Date.now(),
      });
    }

    return {
      success: true,
      items: ensureSequentialSkus(validItems),
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: message, items: [] };
  }
}
