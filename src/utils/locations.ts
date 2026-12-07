export const PENDING_LOCATION_NAMES = [
  'por averiguar',
  'por definir',
  'sin asignar',
  'sin lugar',
  'a averiguar',
  'averiguar',
  'pendiente',
  'sin tienda',
  'indefinido',
] as const;

export function isPendingLocationName(name?: string | null): boolean {
  if (!name) return true;
  const clean = String(name).trim().toLowerCase();
  if (!clean) return true;
  return (PENDING_LOCATION_NAMES as readonly string[]).includes(clean);
}

export function normalizeLocKey(loc?: string): string {
  const clean = String(loc ?? '').trim() || 'General';
  return clean
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
