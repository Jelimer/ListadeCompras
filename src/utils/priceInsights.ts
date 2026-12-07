import {
  ShoppingItem,
  PriceTrendInfo,
  ReplenishmentSuggestion,
} from '../types';

export function computePriceTrend(item: ShoppingItem): PriceTrendInfo {
  const rawPrice = Number(item?.unitPrice);
  const currentPrice = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 0;
  const history = Array.isArray(item?.purchaseHistory) ? item.purchaseHistory : [];
  const entriesCount = history.length;

  let lowestPrice: number | null = null;
  let bestStore: string | null = null;

  for (const entry of history) {
    if (!entry) continue;
    const entryPrice = Number(entry.unitPrice);
    if (Number.isFinite(entryPrice) && entryPrice > 0) {
      if (lowestPrice === null || entryPrice < lowestPrice) {
        lowestPrice = entryPrice;
        bestStore = (entry.storeName && entry.storeName.trim()) || 'General';
      }
    }
  }

  if (currentPrice > 0 && (lowestPrice === null || currentPrice < lowestPrice)) {
    lowestPrice = currentPrice;
    bestStore = (item?.location && item.location.trim()) || 'General';
  }

  if (entriesCount === 0) {
    return {
      hasHistory: false,
      previousPrice: null,
      currentPrice,
      deltaAmount: 0,
      deltaPercent: null,
      direction: 'none',
      lowestPrice,
      bestStore,
      entriesCount: 0,
    };
  }

  let previousPrice: number | null = null;
  if (item.completed) {
    if (entriesCount >= 2) {
      const rawPrev = Number(history[1]?.unitPrice);
      previousPrice = Number.isFinite(rawPrev) ? rawPrev : null;
    }
  } else {
    const rawPrev = Number(history[0]?.unitPrice);
    previousPrice = Number.isFinite(rawPrev) ? rawPrev : null;
  }

  if (currentPrice <= 0) {
    return {
      hasHistory: true,
      previousPrice,
      currentPrice,
      deltaAmount: 0,
      deltaPercent: null,
      direction: 'none',
      lowestPrice,
      bestStore,
      entriesCount,
    };
  }

  if (previousPrice === null) {
    return {
      hasHistory: true,
      previousPrice: null,
      currentPrice,
      deltaAmount: 0,
      deltaPercent: null,
      direction: 'none',
      lowestPrice,
      bestStore,
      entriesCount,
    };
  }

  if (previousPrice <= 0) {
    const deltaAmount = Math.round((currentPrice - previousPrice) * 100) / 100;
    return {
      hasHistory: true,
      previousPrice,
      currentPrice,
      deltaAmount,
      deltaPercent: null,
      direction: currentPrice > 0 ? 'up' : 'none',
      lowestPrice,
      bestStore,
      entriesCount,
    };
  }

  const deltaAmount = Math.round((currentPrice - previousPrice) * 100) / 100;
  if (Math.abs(deltaAmount) < 0.005) {
    return {
      hasHistory: true,
      previousPrice,
      currentPrice,
      deltaAmount: 0,
      deltaPercent: 0,
      direction: 'same',
      lowestPrice,
      bestStore,
      entriesCount,
    };
  }

  const deltaPercent = Math.round(((currentPrice - previousPrice) / previousPrice) * 1000) / 10;
  const direction: PriceTrendInfo['direction'] = deltaAmount > 0 ? 'up' : 'down';

  return {
    hasHistory: true,
    previousPrice,
    currentPrice,
    deltaAmount,
    deltaPercent,
    direction,
    lowestPrice,
    bestStore,
    entriesCount,
  };
}

export function parseSpanishDate(dateStr?: string): number | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  let year: number;
  let month: number;
  let day: number;

  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2}|\d{4})$/);
    if (!dmyMatch) return null;
    day = Number(dmyMatch[1]);
    month = Number(dmyMatch[2]);
    year = dmyMatch[3].length === 2 ? 2000 + Number(dmyMatch[3]) : Number(dmyMatch[3]);
  }

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  const ms = Date.UTC(year, month - 1, day);
  const d = new Date(ms);
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }

  return ms;
}

export function getReplenishmentSuggestions(
  items: ShoppingItem[],
  referenceDate?: Date
): ReplenishmentSuggestion[] {
  if (!Array.isArray(items) || items.length === 0) return [];

  const ref =
    referenceDate instanceof Date && !isNaN(referenceDate.getTime())
      ? referenceDate
      : new Date();
  const refUtc = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate());

  const suggestions: ReplenishmentSuggestion[] = [];

  for (const item of items) {
    if (!item || item.completed !== true) continue;

    const historyLen = Array.isArray(item.purchaseHistory) ? item.purchaseHistory.length : 0;
    const rawDate =
      (item.lastPurchasedDate && item.lastPurchasedDate.trim()) ||
      (Array.isArray(item.purchaseHistory) && item.purchaseHistory[0]?.date?.trim()) ||
      null;

    const purchaseCount = Math.max(1, historyLen || (rawDate ? 1 : 0));
    const parsedUtc = parseSpanishDate(rawDate ?? undefined);
    const daysSinceLastPurchase =
      parsedUtc !== null ? Math.max(0, Math.floor((refUtc - parsedUtc) / 86400000)) : null;

    const priorityScore = Math.round((purchaseCount * 10 + (daysSinceLastPurchase ?? 0)) * 100) / 100;

    suggestions.push({
      item,
      purchaseCount,
      daysSinceLastPurchase,
      lastPurchasedDate: rawDate,
      priorityScore,
    });
  }

  suggestions.sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    if (b.purchaseCount !== a.purchaseCount) return b.purchaseCount - a.purchaseCount;
    const ageA = a.daysSinceLastPurchase ?? -1;
    const ageB = b.daysSinceLastPurchase ?? -1;
    if (ageB !== ageA) return ageB - ageA;
    const seqA = Number(a.item.seqNumber) || Number.MAX_SAFE_INTEGER;
    const seqB = Number(b.item.seqNumber) || Number.MAX_SAFE_INTEGER;
    return seqA - seqB;
  });

  return suggestions;
}
