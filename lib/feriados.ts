/**
 * Días sin banco en Chile: feriados nacionales + feriado bancario del 31 de diciembre.
 * Se calculan por regla, así no hay que cargar una lista cada año.
 * No incluye feriados regionales ni los de elecciones.
 */

const cache = new Map<number, Set<string>>();

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const plus = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

/** Domingo de Pascua (algoritmo gregoriano). */
function easter(y: number): Date {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(y, month, day);
}

/** San Pedro y Encuentro de Dos Mundos: ma/mi/ju → lunes de esa semana; viernes → lunes siguiente. */
function toMonday(d: Date): Date {
  const dow = d.getUTCDay();
  if (dow >= 2 && dow <= 4) return plus(d, 1 - dow);
  if (dow === 5) return plus(d, 3);
  return d;
}

/** Iglesias Evangélicas (31/10): martes → viernes anterior; miércoles → viernes siguiente. */
function evangelicas(y: number): Date {
  const d = utc(y, 10, 31);
  if (d.getUTCDay() === 2) return plus(d, -4);
  if (d.getUTCDay() === 3) return plus(d, 2);
  return d;
}

function holidaysOf(y: number): Set<string> {
  const hit = cache.get(y);
  if (hit) return hit;
  const pascua = easter(y);
  const list: Date[] = [
    utc(y, 1, 1),
    plus(pascua, -2),
    plus(pascua, -1),
    utc(y, 5, 1),
    utc(y, 5, 21),
    // Pueblos Indígenas: día del solsticio (20 en años bisiestos y el siguiente, 21 en los otros)
    utc(y, 6, y % 4 === 0 || y % 4 === 1 ? 20 : 21),
    toMonday(utc(y, 6, 29)),
    utc(y, 7, 16),
    utc(y, 8, 15),
    utc(y, 9, 18),
    utc(y, 9, 19),
    toMonday(utc(y, 10, 12)),
    evangelicas(y),
    utc(y, 11, 1),
    utc(y, 12, 8),
    utc(y, 12, 25),
    utc(y, 12, 31), // feriado bancario (Ley 21.791)
  ];
  if (utc(y, 1, 2).getUTCDay() === 1) list.push(utc(y, 1, 2));
  if ([1, 5].includes(utc(y, 9, 17).getUTCDay())) list.push(utc(y, 9, 17));
  if (utc(y, 9, 20).getUTCDay() === 5) list.push(utc(y, 9, 20));
  const set = new Set(list.map(iso));
  cache.set(y, set);
  return set;
}

/** ¿Ese día abren los bancos? Recibe "YYYY-MM-DD". */
export function isBankDay(date: string): boolean {
  const [y, m, d] = date.split("-").map(Number);
  const dow = utc(y, m, d).getUTCDay();
  return dow !== 0 && dow !== 6 && !holidaysOf(y).has(date);
}

/** Siguiente día hábil bancario después de la fecha. */
export function nextBankDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  let dt = plus(utc(y, m, d), 1);
  while (!isBankDay(iso(dt))) dt = plus(dt, 1);
  return iso(dt);
}
