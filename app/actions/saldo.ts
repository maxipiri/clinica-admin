"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getClinicId } from "@/lib/supabase/clinic";
import { cardFees, isCardPayment, cardArrivalDate } from "@/lib/card-fee";

/**
 * Saldo en cuenta: parte del saldo real del banco que anota el usuario y desde
 * ese momento suma/resta lo que pasa por la cuenta (débito, crédito,
 * transferencia). El efectivo se lleva aparte hasta que se deposita.
 */

export type BankEntry = {
  id: string;
  kind: "balance" | "cash" | "deposit" | "withdraw" | "reserve";
  date: string;
  amount: number;
  expected: number | null;
  note: string | null;
  created_at: string;
};

export type BankLine = {
  id: string;
  when: string; // created_at
  date: string;
  label: string;
  amount: number; // con signo
  where: "bank" | "cash";
  method: string;
  entryId?: string; // depósitos / retiros: se pueden borrar
};

export type BankStatus = {
  ready: boolean; // false si falta la tabla en Supabase
  base: BankEntry | null; // último saldo real anotado
  cashBase: BankEntry | null; // último efectivo contado (opcional)
  expected: number; // lo que debería haber en la cuenta ahora
  cash: number; // efectivo por depositar
  card_in: number;
  card_fees: number;
  transfer_in: number;
  bank_out: number;
  deposits: number;
  withdrawals: number;
  cash_in: number;
  cash_out: number;
  lines: BankLine[];
  /** Primer mes en que se anotó el saldo del banco ("YYYY-MM-01"): desde ahí se llevan las cuentas */
  tracking_from: string | null;
  checks: BankEntry[]; // últimos saldos anotados (para ver diferencias)
  /** Pagos con tarjeta que todavía no llegan a la cuenta (llegan al día hábil siguiente). */
  card_pending: { arrives: string; gross: number; fee: number }[];
  /** Plata que está en la cuenta pero no se puede usar (se descuenta del disponible) */
  reserves: BankEntry[];
};

const EMPTY: Omit<BankStatus, "ready"> = {
  base: null,
  cashBase: null,
  expected: 0,
  cash: 0,
  card_in: 0,
  card_fees: 0,
  transfer_in: 0,
  bank_out: 0,
  deposits: 0,
  withdrawals: 0,
  cash_in: 0,
  cash_out: 0,
  lines: [],
  tracking_from: null,
  checks: [],
  card_pending: [],
  reserves: [],
};

const METHOD_LABEL: Record<string, string> = {
  cash: "Efectivo",
  debit: "Débito",
  credit: "Crédito",
  transfer: "Transferencia",
  other: "Otro",
};

export async function getBankStatus(): Promise<BankStatus> {
  try {
    const { supabase } = await getClinicId();

    const [{ data: entriesData, error: entErr }, { data: reserveData, error: resErr }] = await Promise.all([
      supabase
        .from("bank_ledger")
        .select("id, kind, date, amount, expected, note, created_at")
        .neq("kind", "reserve")
        .is("voided_at", null)
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("bank_ledger")
        .select("id, kind, date, amount, expected, note, created_at")
        .eq("kind", "reserve")
        .is("voided_at", null)
        .order("created_at", { ascending: true }),
    ]);
    if (entErr) {
      // Solo si falta la tabla se muestra como "sin activar"; otro error se avisa (no mostrar $0)
      if (entErr.code === "42P01" || entErr.code === "PGRST205") return { ready: false, ...EMPTY };
      throw new Error(entErr.message);
    }

    if (resErr) throw new Error(resErr.message);
    const reserves = (reserveData ?? []) as BankEntry[];
    const entries = (entriesData ?? []) as BankEntry[];
    const balances = entries.filter((e) => e.kind === "balance");
    const base = balances[0] ?? null;
    if (!base) return { ready: true, ...EMPTY, reserves };
    const cashBase = entries.find((e) => e.kind === "cash") ?? null;

    // El efectivo parte desde su propio conteo (si existe) o desde el saldo del banco
    const cashStartAt = cashBase?.created_at ?? base.created_at;
    const since = Date.parse(cashStartAt) < Date.parse(base.created_at) ? cashStartAt : base.created_at;

    // Tarjetas: se traen también las de unos días antes del saldo anotado,
    // porque llegan a la cuenta al día hábil siguiente.
    const [by, bm, bd] = base.date.split("-").map(Number);
    const cardFrom = new Date(Date.UTC(by, bm - 1, bd - 5)).toISOString().slice(0, 10);
    const { data: movData, error: movErr } = await supabase
      .from("cash_movements")
      .select("id, date, type, amount, payment_method, description, created_at, recurring_expense_id")
      .is("voided_at", null)
      .or(`created_at.gt.${since},and(type.eq.income,payment_method.in.(debit,credit),date.gte.${cardFrom})`)
      .order("created_at", { ascending: false })
      .limit(1000);
    if (movErr) throw new Error(movErr.message);
    const movs = (movData ?? []) as {
      id: string;
      date: string;
      type: "income" | "expense";
      amount: number;
      payment_method: string;
      description: string;
      created_at: string;
      recurring_expense_id: string | null;
    }[];

    const ms = (t: string) => Date.parse(t);
    const afterBank = (t: string) => ms(t) > ms(base.created_at);
    const afterCash = (t: string) => ms(t) > ms(cashStartAt);

    let card_in = 0,
      transfer_in = 0,
      bank_out = 0,
      cash_in = 0,
      cash_out = 0,
      deposits = 0,
      withdrawals = 0,
      depositsCash = 0,
      withdrawalsCash = 0;
    const cardPays: { date: string; amount: number; payment_method: string }[] = [];
    const lines: BankLine[] = [];

    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
    const pendingPays: { date: string; amount: number; payment_method: string }[] = [];

    for (const m of movs) {
      const isCash = m.payment_method === "cash";
      const isCardIncome = m.type === "income" && isCardPayment(m.payment_method);
      if (isCardIncome) {
        // La máquina deposita al día hábil siguiente al pago
        const arrives = cardArrivalDate(m.date);
        if (arrives > today) {
          pendingPays.push(m);
          lines.push({
            id: m.id,
            when: m.created_at,
            date: m.date,
            label: `${m.description} (llega el ${arrives.split("-").reverse().slice(0, 2).join("/")})`,
            amount: m.amount,
            where: "bank",
            method: `${METHOD_LABEL[m.payment_method] ?? m.payment_method} · por llegar`,
          });
          continue;
        }
        // Ya llegó: cuenta solo si llegó después del día en que se anotó el saldo.
        // Lo que llegó antes ya venía dentro de ese saldo, aunque se registre tarde.
        if (arrives <= base.date) continue;
      } else {
        const counts = isCash ? afterCash(m.created_at) : afterBank(m.created_at);
        if (!counts) continue;
        // Pasó por la cuenta antes del saldo, pero se anotó después: ya venía en ese saldo.
        // (Los gastos fijos se cargan con fecha 1 aunque se paguen otro día, así que esos sí cuentan.)
        // Con el efectivo es igual: lo de antes del conteo ya estaba contado (o ya se había depositado).
        const desde = isCash ? cashBase?.date ?? base.date : base.date;
        if (!m.recurring_expense_id && m.date < desde) continue;
      }
      const sign = m.type === "income" ? 1 : -1;
      if (isCash) {
        if (m.type === "income") cash_in += m.amount;
        else cash_out += m.amount;
      } else if (m.type === "income") {
        if (isCardPayment(m.payment_method)) {
          card_in += m.amount;
          cardPays.push(m);
        } else transfer_in += m.amount;
      } else bank_out += m.amount;
      lines.push({
        id: m.id,
        when: m.created_at,
        date: m.date,
        label: m.description,
        amount: sign * m.amount,
        where: isCash ? "cash" : "bank",
        method: METHOD_LABEL[m.payment_method] ?? m.payment_method,
      });
    }

    for (const e of entries) {
      if (e.kind !== "deposit" && e.kind !== "withdraw") continue;
      const inBank = afterBank(e.created_at);
      const inCash = afterCash(e.created_at);
      if (e.kind === "deposit") {
        if (inBank) deposits += e.amount;
        if (inCash) depositsCash += e.amount;
      } else {
        if (inBank) withdrawals += e.amount;
        if (inCash) withdrawalsCash += e.amount;
      }
      if (inBank || inCash) {
        lines.push({
          id: e.id,
          entryId: e.id,
          when: e.created_at,
          date: e.date,
          label: e.kind === "deposit" ? "Depósito de efectivo en la cuenta" : "Retiro de la cuenta a efectivo",
          amount: e.kind === "deposit" ? e.amount : -e.amount,
          where: "bank",
          method: e.kind === "deposit" ? "Depósito" : "Retiro",
        });
      }
    }

    const card_fees = cardFees(cardPays);
    const pendingByArrival = new Map<string, { date: string; amount: number; payment_method: string }[]>();
    for (const p of pendingPays) {
      const a = cardArrivalDate(p.date);
      pendingByArrival.set(a, [...(pendingByArrival.get(a) ?? []), p]);
    }
    const card_pending = Array.from(pendingByArrival.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([arrives, pays]) => ({
        arrives,
        gross: pays.reduce((t, p) => t + p.amount, 0),
        fee: cardFees(pays),
      }));
    const expected = base.amount + card_in - card_fees + transfer_in - bank_out + deposits - withdrawals;
    const cash = (cashBase?.amount ?? 0) + cash_in - cash_out - depositsCash + withdrawalsCash;

    lines.sort((a, b) => ms(b.when) - ms(a.when));

    return {
      ready: true,
      base,
      cashBase,
      expected,
      cash,
      card_in,
      card_fees,
      transfer_in,
      bank_out,
      deposits,
      withdrawals,
      cash_in,
      cash_out,
      lines: lines.slice(0, 40),
      tracking_from: await getTrackingStart(),
      checks: balances.slice(0, 5),
      card_pending,
      reserves,
    };
  } catch (err) {
    console.warn("getBankStatus error:", err);
    throw err;
  }
}

/** Primer día del mes en que se anotó por primera vez el saldo del banco (null si nunca). */
export async function getTrackingStart(): Promise<string | null> {
  const { supabase } = await getClinicId();
  const { data, error } = await supabase
    .from("bank_ledger")
    .select("date")
    .eq("kind", "balance")
    .is("voided_at", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.date ? `${String(data.date).slice(0, 7)}-01` : null;
}

const entrySchema = z.object({
  kind: z.enum(["balance", "cash", "deposit", "withdraw", "reserve"]),
  amount: z.coerce.number().int().min(0, "El monto no puede ser negativo"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
  note: z.string().max(200).optional(),
});

/** Anota el saldo real del banco, el efectivo contado, un depósito o un retiro. */
export async function addBankEntry(data: {
  kind: "balance" | "cash" | "deposit" | "withdraw" | "reserve";
  amount: number;
  date: string;
  note?: string;
}): Promise<{ error: string | null; expected?: number | null }> {
  try {
    const parsed = entrySchema.safeParse(data);
    if (!parsed.success) return { error: parsed.error.errors[0].message };
    if (parsed.data.kind === "reserve" && !parsed.data.note?.trim()) return { error: "Escribe para qué es esa plata" };
    if (["deposit", "withdraw", "reserve"].includes(parsed.data.kind) && parsed.data.amount <= 0) {
      return { error: "Escribe un monto mayor a 0" };
    }
    const { supabase, clinic_id, user_id } = await getClinicId();

    // Al anotar un saldo real, se guarda lo que la app esperaba para mostrar la diferencia
    let expected: number | null = null;
    let carryCash: number | null = null;
    if (parsed.data.kind === "balance" || parsed.data.kind === "cash") {
      const st = await getBankStatus();
      if (parsed.data.kind === "balance" && st.base) {
        expected = st.expected;
        // El efectivo se cuenta desde el último saldo si nunca se ha contado aparte:
        // hay que arrastrarlo, o al anotar el saldo quedaría en $0
        if (!st.cashBase && st.cash > 0) carryCash = st.cash;
      }
      if (parsed.data.kind === "cash" && (st.base || st.cashBase)) expected = st.cash;
    }

    const { error } = await supabase.from("bank_ledger").insert({
      clinic_id,
      created_by: user_id,
      kind: parsed.data.kind,
      amount: parsed.data.amount,
      date: parsed.data.date,
      note: parsed.data.note || null,
      expected,
    });
    if (error?.code === "23514" && parsed.data.kind === "reserve") {
      return { error: "Falta activar la plata apartada en la base de datos (migración 019)." };
    }
    if (error) return { error: error.message };
    if (carryCash !== null) {
      const { error: cashErr } = await supabase.from("bank_ledger").insert({
        clinic_id,
        created_by: user_id,
        kind: "cash",
        amount: carryCash,
        date: parsed.data.date,
        note: "Efectivo que ya había al anotar el saldo del banco",
        expected: null,
      });
      if (cashErr)
        return { error: `El saldo quedó anotado, pero falta el efectivo: anota ${carryCash.toLocaleString("es-CL")} en "Contar efectivo".` };
    }
    revalidatePath("/dashboard");
    revalidatePath("/caja");
    return { error: null, expected };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Borra (anula) un depósito o retiro anotado por error, o suelta plata que estaba apartada. */
export async function voidBankEntry(id: string): Promise<{ error: string | null }> {
  try {
    const { supabase } = await getClinicId();
    const { error } = await supabase
      .from("bank_ledger")
      .update({ voided_at: new Date().toISOString() })
      .eq("id", id)
      .in("kind", ["deposit", "withdraw", "reserve"]);
    if (error) return { error: error.message };
    revalidatePath("/dashboard");
    revalidatePath("/caja");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Pagos de pacientes cuya parte ya se les pagó a los doctores (Liquidaciones → Pagar marcados). */
export async function getPaidIncomeIds(): Promise<string[]> {
  try {
    const { supabase } = await getClinicId();
    const { data, error } = await supabase
      .from("dentist_payout_items")
      .select("income_movement_id, dentist_payouts!inner(voided_at)")
      .is("dentist_payouts.voided_at", null)
      .limit(5000);
    if (error) throw new Error(error.message);
    return ((data ?? []) as any[]).map((d) => d.income_movement_id);
  } catch (err) {
    console.warn("getPaidIncomeIds error:", err);
    throw err;
  }
}

/** Primer nombre del usuario para el saludo (vacío si no tiene nombre guardado). */
export async function getMyFirstName(): Promise<string> {
  try {
    const { supabase, user_id } = await getClinicId();
    const { data } = await supabase.from("profiles").select("full_name").eq("id", user_id).maybeSingle();
    let name = String(data?.full_name ?? "").trim();
    if (!name) {
      const { data: u } = await supabase.auth.getUser();
      const meta = (u.user?.user_metadata ?? {}) as Record<string, unknown>;
      name = String(meta.full_name ?? meta.name ?? "").trim();
    }
    return name.split(/\s+/)[0] ?? "";
  } catch {
    return "";
  }
}
