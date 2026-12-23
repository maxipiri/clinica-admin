/**
 * Ventas de la máquina TUU (API de reportes de Haulmer) y su cruce con los pagos
 * con tarjeta anotados en la plataforma. Aquí no se guarda nada.
 * Documentación: https://developers.tuu.cl/docs/generaci%C3%B3n-de-reportes
 */

export type TuuSale = {
  id: string;
  date: string; // YYYY-MM-DD (hora de Chile)
  time: string; // HH:MM
  amount: number;
  /** Comisión real con IVA (null si la TUU todavía no la informa) */
  fee: number | null;
  type: "debit" | "credit";
};

export type CardPayment = { id: string; date: string; amount: number; label: string };

const URL_REPORTE = "https://integrations.payment.haulmer.com/Report/get-report";
const PAGE_SIZE = 20; // máximo que acepta la API
const MAX_PAGES = 25;

/** "2026-12-22T16:58:00" o con zona horaria → fecha y hora de Chile. */
export function horaChile(v: unknown): { date: string; time: string } | null {
  const s = String(v ?? "").trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  if (!m) return null;
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) return { date: m[1], time: m[2] };
  const d = new Date(s.replace(" ", "T"));
  if (isNaN(+d)) return null;
  const [date, time] = d.toLocaleString("sv-SE", { timeZone: "America/Santiago" }).split(" ");
  return { date, time: time.slice(0, 5) };
}

const entero = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
};

/** Traduce una venta del reporte. Devuelve null si está anulada, es efectivo o viene incompleta. */
export function leerVenta(r: any): TuuSale | null {
  const status = String(r?.status ?? "").toLowerCase();
  if (/revers|anul|cancel|refund|reject|rechaz|fail|error|pend/.test(status)) return null;
  const tipo = String(r?.typeTransaction ?? "").toUpperCase();
  if (tipo.includes("CASH")) return null;
  const cuando = horaChile(r?.paymentDataTime ?? r?.paymentDateTime);
  const amount = entero(r?.amount);
  if (!cuando || !amount || amount <= 0) return null;
  const com = entero(r?.extraData?.amountCommission);
  const neto = entero(r?.extraData?.amountWithoutCommission);
  const fee = com && com > 0 ? com : neto && neto > 0 && neto < amount ? amount - neto : null;
  return {
    // saleId y sequenceNumber pueden venir vacíos o repetidos en ventas distintas: por sí solos no identifican
    id: [r?.saleId, r?.sequenceNumber, r?.paymentDataTime ?? r?.paymentDateTime, amount].map((x) => String(x ?? "")).join("|"),
    ...cuando,
    amount,
    fee: fee !== null && fee < amount ? fee : null,
    type: tipo.includes("CREDIT") ? "credit" : "debit",
  };
}

/** Trae las ventas de un período (máximo un mes por consulta) y cuántas quedaron fuera (anuladas o rechazadas). */
export async function traerVentas(
  apiKey: string,
  from: string,
  to: string
): Promise<{ sales: TuuSale[]; skipped: number }> {
  const ventas = new Map<string, TuuSale>();
  let skipped = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    let res: Response;
    try {
      res = await fetch(URL_REPORTE, {
        method: "POST",
        headers: { "X-API-Key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ Filters: { StartDate: from, EndDate: to }, page, pageSize: PAGE_SIZE }),
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      throw new Error("La TUU no respondió. Prueba de nuevo en un rato.");
    }
    if (res.status === 404) break; // sin ventas en el período
    if (res.status === 401 || res.status === 403) throw new Error("La TUU no aceptó la clave. Revísala en Vercel (TUU_API_KEY).");
    if (!res.ok) throw new Error(`La TUU respondió con un error (${res.status}). Prueba de nuevo en un rato.`);
    const body: any = await res.json().catch(() => null);
    const reports: any[] | undefined = body?.content?.reports;
    if (!Array.isArray(reports)) throw new Error("La TUU respondió algo que no reconozco.");
    for (const r of reports) {
      const v = leerVenta(r);
      if (v) ventas.set(v.id, v);
      else skipped++;
    }
    const totalPages = Number(body?.content?.totalPages) || 0;
    if (reports.length === 0 || page >= totalPages) break;
    if (page === MAX_PAGES) throw new Error("Hay demasiadas ventas en el período para revisarlas de una vez.");
  }
  const sales = [...ventas.values()].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
  return { sales, skipped };
}

export type Cruce = {
  matched: { sales: TuuSale[]; payments: CardPayment[] }[];
  onlyTuu: TuuSale[]; // pasó por la máquina y no está anotado
  onlyApp: CardPayment[]; // anotado con tarjeta y no pasó por la máquina
};

const dias = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;

/**
 * Cruza ventas con pagos: mismo monto el mismo día; después, un cobro que cubrió dos
 * o tres pagos (o un pago hecho en dos tarjetas); y al final, mismo monto con un día de diferencia.
 */
export function cruzar(sales: TuuSale[], payments: CardPayment[]): Cruce {
  const S = new Set(sales);
  const P = new Set(payments);
  const matched: Cruce["matched"] = [];
  const unir = (s: TuuSale[], p: CardPayment[]) => {
    s.forEach((x) => S.delete(x));
    p.forEach((x) => P.delete(x));
    matched.push({ sales: s, payments: p });
  };
  const unoAUno = (maxDias: number) => {
    for (const s of [...S]) {
      const p = [...P].find((x) => x.amount === s.amount && dias(x.date, s.date) <= maxDias);
      if (p) unir([s], [p]);
    }
  };
  /** Dos o tres elementos que suman justo el total */
  function suma<T extends { amount: number }>(list: T[], total: number): T[] | null {
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const dos = list[i].amount + list[j].amount;
        if (dos === total) return [list[i], list[j]];
        for (let k = j + 1; k < list.length; k++) if (dos + list[k].amount === total) return [list[i], list[j], list[k]];
      }
    return null;
  }

  unoAUno(0);
  for (const s of [...S]) {
    const ps = suma([...P].filter((p) => p.date === s.date), s.amount);
    if (ps) unir([s], ps);
  }
  for (const p of [...P]) {
    const ss = suma([...S].filter((s) => s.date === p.date), p.amount);
    if (ss) unir(ss, [p]);
  }
  unoAUno(1);
  return { matched, onlyTuu: [...S], onlyApp: [...P] };
}
