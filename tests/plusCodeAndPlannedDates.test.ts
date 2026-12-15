import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodePlusCode,
  recoverNearestPlusCode,
  parseDirectLocationInput,
  geocodeAddress,
} from '../src/utils/mapRoute';
import {
  parsePlannedDate,
  getPlannedDateOffsetDays,
  isItemScheduledForToday,
  isItemScheduledForTomorrow,
  isItemScheduledForNextWeek,
  getUpcomingWeekDateRangeLabel,
} from '../src/utils/plannedDates';
import type { ShoppingItem } from '../src/types';

function makeItem(plannedDate?: string): ShoppingItem {
  return {
    id: 'test-1',
    name: 'Leche',
    quantity: 1,
    unitPrice: 1500,
    location: 'Carrefour',
    category: 'Lácteos',
    completed: false,
    timestamp: Date.now(),
    updatedAt: Date.now(),
    ...(plannedDate ? { plannedDate } : {}),
  };
}

describe('Plus Codes (Open Location Code) y Coordenadas en mapRoute', () => {
  it('decodifica Plus Codes completos de 10 y 11 caracteres con precisión de metros', () => {
    // Googleplex: 849VCWC8+R9 (~37.42206, -122.08406)
    const gplex = decodePlusCode('849VCWC8+R9');
    assert.ok(gplex);
    assert.ok(Math.abs(gplex.lat - 37.42206) < 0.001, `lat inesperada: ${gplex.lat}`);
    assert.ok(Math.abs(gplex.lng - -122.08406) < 0.001, `lng inesperada: ${gplex.lng}`);

    // Refinamiento de grilla de 11 caracteres
    const gplex11 = decodePlusCode('849VCWC8+R9G');
    assert.ok(gplex11);
    assert.ok(Math.abs(gplex11.lat - 37.42206) < 0.001);
    assert.ok(Math.abs(gplex11.lng - -122.08406) < 0.001);

    // Corrientes Capital: 5843G5J9+8P (~-27.469, -58.831)
    const ctes = decodePlusCode('5843G5J9+8P');
    assert.ok(ctes);
    assert.ok(ctes.lat < -27 && ctes.lat > -28, `lat fuera de Corrientes: ${ctes.lat}`);
    assert.ok(ctes.lng < -58 && ctes.lng > -59, `lng fuera de Corrientes: ${ctes.lng}`);
  });

  it('recupera Plus Codes cortos locales respecto a un punto de referencia', () => {
    const recovered = recoverNearestPlusCode('G5J9+8P', -27.469213, -58.830635);
    assert.equal(recovered, '5843G5J9+8P');

    const decoded = decodePlusCode(recovered!);
    assert.ok(decoded);
    assert.ok(decoded.lat < -27 && decoded.lat > -28);
    assert.ok(decoded.lng < -58 && decoded.lng > -59);
  });

  it('detecta coordenadas decimales, DMS, enlaces de Google Maps y Plus Codes sin confundir direcciones comunes', () => {
    // Decimales
    const dec = parseDirectLocationInput('-27.469213, -58.830635');
    assert.equal(dec?.kind, 'coords');
    assert.equal(dec?.lat, -27.469213);
    assert.equal(dec?.lng, -58.830635);

    // Decimales con hemisferio S/O (español)
    const hem = parseDirectLocationInput('27.4692° S, 58.8306° O');
    assert.equal(hem?.kind, 'coords');
    assert.ok(Math.abs((hem?.lat ?? 0) - -27.4692) < 1e-5);
    assert.ok(Math.abs((hem?.lng ?? 0) - -58.8306) < 1e-5);

    // DMS de Google Maps
    const dms = parseDirectLocationInput(`27°28'09.2"S 58°49'50.3"W`);
    assert.equal(dms?.kind, 'coords');
    assert.ok(Math.abs((dms?.lat ?? 0) - -27.469222) < 0.0005);
    assert.ok(Math.abs((dms?.lng ?? 0) - -58.830639) < 0.0005);

    // Enlace de Google Maps con pin exacto !3d...!4d...
    const url = parseDirectLocationInput(
      'https://www.google.com/maps/place/Carrefour/@-27.47000,-58.82000,16z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d-27.46698!4d-58.82652'
    );
    assert.equal(url?.kind, 'coords');
    assert.equal(url?.lat, -27.46698);
    assert.equal(url?.lng, -58.82652);

    // Plus Code corto con localidad
    const shortPc = parseDirectLocationInput('G5J9+8P Corrientes, Argentina');
    assert.equal(shortPc?.kind, 'short-plus-code');
    assert.equal(shortPc?.code, 'G5J9+8P');
    assert.equal(shortPc?.locality, 'Corrientes, Argentina');

    // Dirección normal de calle NO debe parsearse como coordenada directa
    assert.equal(parseDirectLocationInput('Av. 3 de Abril 1200, Corrientes'), null);
    assert.equal(parseDirectLocationInput('Av. Pedro Ferré 2985'), null);
  });

  it('geocodeAddress resuelve coordenadas y Plus Codes locales de Corrientes instantáneamente sin red', async () => {
    const resCoords = await geocodeAddress('-27.46698, -58.82652');
    assert.ok(resCoords);
    assert.equal(resCoords.lat, -27.46698);
    assert.equal(resCoords.lng, -58.82652);

    const resShortPc = await geocodeAddress('G5J9+8P Corrientes');
    assert.ok(resShortPc);
    assert.ok(resShortPc.lat < -27 && resShortPc.lat > -28);
    assert.ok(resShortPc.lng < -58 && resShortPc.lng > -59);
  });
});

describe('Planificación de fechas: HOY, Mañana y Próxima Semana', () => {
  const ref = new Date(2026, 11, 15); // 15/12/2026

  it('clasifica correctamente HOY, Mañana y Próxima Semana (días +2 a +8)', () => {
    assert.equal(isItemScheduledForToday(makeItem('HOY'), ref), true);
    assert.equal(isItemScheduledForToday(makeItem('15/12/2026'), ref), true);
    assert.equal(isItemScheduledForTomorrow(makeItem('16/12/2026'), ref), true);

    assert.equal(isItemScheduledForNextWeek(makeItem('15/12/2026'), ref), false);
    assert.equal(isItemScheduledForNextWeek(makeItem('16/12/2026'), ref), false);
    assert.equal(isItemScheduledForNextWeek(makeItem('17/12/2026'), ref), true);
    assert.equal(isItemScheduledForNextWeek(makeItem('20/12/2026'), ref), true);
    assert.equal(isItemScheduledForNextWeek(makeItem('23/12/2026'), ref), true);
    assert.equal(isItemScheduledForNextWeek(makeItem('24/12/2026'), ref), false);
  });

  it('calcula rango de semana siguiente y cambio de año en DD/MM sin año explícito', () => {
    assert.equal(getUpcomingWeekDateRangeLabel(ref), '17/12 – 23/12');

    const dec29 = new Date(2026, 11, 29);
    const jan2 = parsePlannedDate('02/01', dec29);
    assert.ok(jan2);
    assert.equal(jan2.getFullYear(), 2027);
    assert.equal(getPlannedDateOffsetDays(makeItem('02/01'), dec29), 4);
    assert.equal(isItemScheduledForNextWeek(makeItem('02/01'), dec29), true);
  });
});
