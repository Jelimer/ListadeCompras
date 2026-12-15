import { ShoppingItem } from '../types';

function toLocalMidnight(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function getTodayFullDate(referenceDate: Date = new Date()): string {
  const d = String(referenceDate.getDate()).padStart(2, '0');
  const m = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const y = referenceDate.getFullYear();
  return `${d}/${m}/${y}`;
}

export function getTodayDayMonth(referenceDate: Date = new Date()): string {
  const d = String(referenceDate.getDate()).padStart(2, '0');
  const m = String(referenceDate.getMonth() + 1).padStart(2, '0');
  return `${d}/${m}`;
}

export function getTomorrowFullDate(referenceDate: Date = new Date()): string {
  const tom = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + 1
  );
  const d = String(tom.getDate()).padStart(2, '0');
  const m = String(tom.getMonth() + 1).padStart(2, '0');
  const y = tom.getFullYear();
  return `${d}/${m}/${y}`;
}

export function getTomorrowDayMonth(referenceDate: Date = new Date()): string {
  const tom = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + 1
  );
  const d = String(tom.getDate()).padStart(2, '0');
  const m = String(tom.getMonth() + 1).padStart(2, '0');
  return `${d}/${m}`;
}

export function getUpcomingWeekDateRangeLabel(referenceDate: Date = new Date()): string {
  const start = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + 2
  );
  const end = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + 8
  );
  const fmt = (dt: Date) =>
    `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
  return `${fmt(start)} – ${fmt(end)}`;
}

export function parsePlannedDate(
  dateStr?: string,
  referenceDate: Date = new Date()
): Date | null {
  const raw = (dateStr || '').trim();
  if (!raw) return null;

  const base = toLocalMidnight(referenceDate);
  const upper = raw
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (upper === 'HOY') return base;
  if (upper === 'MANANA') {
    return new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1);
  }

  // ISO YYYY-MM-DD
  const isoMatch = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const dt = new Date(year, month - 1, day);
    if (dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day) {
      return dt;
    }
    return null;
  }

  // DD/MM/YYYY or DD/MM
  const esMatch = raw.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (esMatch) {
    const day = Number(esMatch[1]);
    const month = Number(esMatch[2]);
    let year = esMatch[3] ? Number(esMatch[3]) : base.getFullYear();
    if (year < 100) year += 2000;

    let dt = new Date(year, month - 1, day);
    if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
      return null;
    }

    // Si venía solo DD/MM en diciembre apuntando a enero, avanzar al año siguiente
    if (!esMatch[3]) {
      const diffDays = Math.round((dt.getTime() - base.getTime()) / 86400000);
      if (diffDays < -180) {
        dt = new Date(year + 1, month - 1, day);
      }
    }
    return dt;
  }

  return null;
}

export function getPlannedDateOffsetDays(
  item: ShoppingItem,
  referenceDate: Date = new Date()
): number | null {
  const parsed = parsePlannedDate(item.plannedDate, referenceDate);
  if (!parsed) return null;
  const base = toLocalMidnight(referenceDate);
  return Math.round((parsed.getTime() - base.getTime()) / 86400000);
}

export function isItemScheduledForToday(
  item: ShoppingItem,
  referenceDate: Date = new Date()
): boolean {
  const raw = (item.plannedDate || '').trim();
  if (!raw) return false;
  const upper = raw.toUpperCase();
  const todayDM = getTodayDayMonth(referenceDate);
  const todayFull = getTodayFullDate(referenceDate);
  return (
    upper === 'HOY' ||
    raw === todayDM ||
    raw === todayFull ||
    raw.startsWith(`${todayDM}/`)
  );
}

export function isItemScheduledForTomorrow(
  item: ShoppingItem,
  referenceDate: Date = new Date()
): boolean {
  const raw = (item.plannedDate || '').trim();
  if (!raw) return false;
  const upper = raw
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const tomorrowDM = getTomorrowDayMonth(referenceDate);
  const tomorrowFull = getTomorrowFullDate(referenceDate);
  return (
    upper === 'MANANA' ||
    raw === tomorrowDM ||
    raw === tomorrowFull ||
    raw.startsWith(`${tomorrowDM}/`)
  );
}

export function isItemScheduledForNextWeek(
  item: ShoppingItem,
  referenceDate: Date = new Date()
): boolean {
  const offset = getPlannedDateOffsetDays(item, referenceDate);
  return offset !== null && offset >= 2 && offset <= 8;
}

export function formatShortDayMonth(
  dateStr?: string,
  referenceDate: Date = new Date()
): string {
  if (!dateStr || !dateStr.trim()) return '';
  const clean = dateStr.trim();
  const todayDM = getTodayDayMonth(referenceDate);
  const todayFull = getTodayFullDate(referenceDate);
  if (
    clean.toUpperCase() === 'HOY' ||
    clean === todayDM ||
    clean === todayFull ||
    clean.startsWith(`${todayDM}/`)
  ) {
    return 'HOY';
  }
  const parts = clean.split('/');
  if (parts.length >= 2) {
    return `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}`;
  }
  return clean;
}
