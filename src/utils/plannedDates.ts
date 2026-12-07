import { ShoppingItem } from '../types';

export function getTodayFullDate(): string {
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = now.getFullYear();
  return `${d}/${m}/${y}`;
}

export function getTodayDayMonth(): string {
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${d}/${m}`;
}

export function getTomorrowFullDate(): string {
  const tom = new Date();
  tom.setDate(tom.getDate() + 1);
  const d = String(tom.getDate()).padStart(2, '0');
  const m = String(tom.getMonth() + 1).padStart(2, '0');
  const y = tom.getFullYear();
  return `${d}/${m}/${y}`;
}

export function getTomorrowDayMonth(): string {
  const tom = new Date();
  tom.setDate(tom.getDate() + 1);
  const d = String(tom.getDate()).padStart(2, '0');
  const m = String(tom.getMonth() + 1).padStart(2, '0');
  return `${d}/${m}`;
}

export function isItemScheduledForToday(item: ShoppingItem): boolean {
  const raw = (item.plannedDate || '').trim();
  if (!raw) return false;
  const upper = raw.toUpperCase();
  const todayDM = getTodayDayMonth();
  const todayFull = getTodayFullDate();
  return (
    upper === 'HOY' ||
    raw === todayDM ||
    raw === todayFull ||
    raw.startsWith(`${todayDM}/`)
  );
}

export function isItemScheduledForTomorrow(item: ShoppingItem): boolean {
  const raw = (item.plannedDate || '').trim();
  if (!raw) return false;
  const upper = raw
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const tomorrowDM = getTomorrowDayMonth();
  const tomorrowFull = getTomorrowFullDate();
  return (
    upper === 'MANANA' ||
    raw === tomorrowDM ||
    raw === tomorrowFull ||
    raw.startsWith(`${tomorrowDM}/`)
  );
}

export function formatShortDayMonth(dateStr?: string): string {
  if (!dateStr || !dateStr.trim()) return '';
  const clean = dateStr.trim();
  const todayDM = getTodayDayMonth();
  const todayFull = getTodayFullDate();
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
