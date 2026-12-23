"use server";

import { getClinicId } from "@/lib/supabase/clinic";
import { cardFeesByDay } from "@/lib/card-fee";
import { cruzar, traerVentas, type CardPayment, type TuuSale } from "@/lib/tuu";

export type TuuStatus = {
  connected: boolean;
  error: string | null;
  from: string;
  to: string;
  sales: number; // ventas que pasaron por la máquina
  total: number;
  /** Comisión real informada por la TUU y la que calcula la plataforma para esas mismas ventas */
  fee_real: number | null;
  fee_estimated: number;
  matched: number;
  missing: TuuSale[]; // en la máquina, sin anotar
  extra: CardPayment[]; // anotados con tarjeta, no están en la máquina
  skipped: number; // la TUU las informó, pero no son ventas válidas (anuladas, rechazadas o en efectivo)
};

function finDeMes(month: string) {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

/** Compara las ventas de la máquina con los pagos con tarjeta anotados en un mes. Solo lee. */
export async function getTuuStatus(month: string): Promise<TuuStatus> {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
  const safe = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : today.slice(0, 7);
  const from = `${safe}-01`;
  const end = finDeMes(safe);
  const to = end > today ? today : end;
  const base: TuuStatus = {
    connected: false,
    error: null,
    from,
    to,
    sales: 0,
    total: 0,
    fee_real: null,
    fee_estimated: 0,
    matched: 0,
    missing: [],
    extra: [],
    skipped: 0,
  };
  const { supabase, clinic_id } = await getClinicId();
  // La clave es de UNA clínica: ninguna otra cuenta puede ver estas ventas
  const key = process.env.TUU_API_KEY?.trim();
  if (!key || process.env.TUU_CLINIC_ID?.trim() !== clinic_id) return base;
  if (from > today) return { ...base, connected: true };

  try {
    const [{ sales, skipped }, paysRes] = await Promise.all([
      traerVentas(key, from, to),
      supabase
        .from("cash_movements")
        .select("id, date, amount, description, appointments_work(description, patients(full_name))")
        .eq("type", "income")
        .in("payment_method", ["debit", "credit"])
        .is("voided_at", null)
        .gte("date", from)
        .lte("date", to)
        .order("date"),
    ]);
    if (paysRes.error) throw new Error(paysRes.error.message);
    const payments: CardPayment[] = ((paysRes.data ?? []) as any[]).map((p) => ({
      id: p.id,
      date: p.date,
      amount: p.amount,
      label: p.appointments_work
        ? `${p.appointments_work.patients?.full_name ?? "Paciente"}: ${p.appointments_work.description}`
        : p.description ?? "",
    }));
    const c = cruzar(sales, payments);
    const conComision = sales.filter((s) => s.fee !== null);
    return {
      ...base,
      connected: true,
      sales: sales.length,
      total: sales.reduce((t, s) => t + s.amount, 0),
      fee_real: conComision.length > 0 ? conComision.reduce((t, s) => t + (s.fee ?? 0), 0) : null,
      fee_estimated: cardFeesByDay(
        conComision.map((s) => ({ date: s.date, amount: s.amount, payment_method: s.type }))
      ),
      matched: c.matched.reduce((t, m) => t + m.sales.length, 0),
      missing: c.onlyTuu,
      extra: c.onlyApp,
      skipped,
    };
  } catch (e) {
    return { ...base, connected: true, error: (e as Error).message };
  }
}
