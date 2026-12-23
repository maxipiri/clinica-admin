"use server";

import { getClinicId } from "@/lib/supabase/clinic";
import { getAppointments } from "@/app/actions/atenciones";
import { getPaidIncomeIds, getTrackingStart } from "@/app/actions/saldo";
import { revalidatePath } from "next/cache";
import { computeDentistPay, effectivePayMode, completingPaymentId, dentistShareOfPayment } from "@/lib/dentist-pay";
import { cardArrivalDate, isCardPayment } from "@/lib/card-fee";

function todaySantiago() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
}

// ─── Tipos ───────────────────────────────────────────────────────────────────

export type SettlementStatus = "draft" | "approved" | "paid";

export type Settlement = {
  id: string;
  dentist_id: string;
  dentist_name?: string;
  month: string; // YYYY-MM-01
  gross_total: number;
  lab_discounts: number;
  commission_pct: number;
  amount_due: number;
  status: SettlementStatus;
  paid_at: string | null;
  created_at: string;
  items_count?: number;
};

/** Un pago del paciente y la parte que le toca a la doctora por ese pago. */
export type PayoutLine = {
  id: string; // id del pago del paciente (cash_movement)
  date: string;
  amount: number;
  method: string;
  share: number; // parte de la doctora por este pago
  paid_on: string | null; // fecha en que ya se le pagó a la doctora
  arrives: string | null; // tarjeta que todavía no llega a la cuenta: fecha en que llega
};

export type SettlementPreview = {
  dentist_id: string;
  dentist_name: string;
  commission_pct: number;
  commission_base: "gross" | "net";
  pay_mode: "commission" | "fixed";
  fixed_fee: number | null;
  month: string;
  gross_total: number;
  lab_discounts: number;
  net_base: number;
  amount_due: number;
  /** Ya pagado a la doctora (de lo de este mes) */
  paid_total: number;
  /** Falta pagarle y la plata ya está en la cuenta / caja */
  ready_total: number;
  /** Falta pagarle, pero es tarjeta que aún no llega */
  waiting_total: number;
  /** false si falta crear las tablas de pagos en Supabase */
  payouts_ready: boolean;
  appointments: {
    id: string;
    date: string;
    patient_name: string;
    description: string;
    amount: number;
    paid_amount: number;
    /** Pago al dentista por esta atención (fijo o %) */
    commission_amount: number;
    pay_mode: "commission" | "fixed";
    /** Lo que le toca a la doctora por la atención completa */
    dentist_total: number;
    lab_cost: number;
    /** Regla aplicada, para mostrar: "40% después de lab" o "Fijo $250.000" */
    rule: string;
    /** Cada pago del paciente en el mes, con lo que le toca a la doctora */
    payments: PayoutLine[];
  }[];
};

// ─── Helper ───────────────────────────────────────────────────────────────────


// ─── Consultas ───────────────────────────────────────────────────────────────

export async function getSettlements(month?: string): Promise<Settlement[]> {
  try {
    const { supabase } = await getClinicId();
    let q = supabase
      .from("dentist_settlements")
      .select(
        `id, dentist_id, month, gross_total, lab_discounts, commission_pct,
         amount_due, status, paid_at, created_at,
         dentists(full_name)`
      )
      .order("month", { ascending: false })
      .order("created_at", { ascending: false });

    if (month) q = q.eq("month", `${month}-01`);

    const { data, error } = await q;
    if (error) {
      console.warn("getSettlements warning:", error.message);
      throw new Error(error.message);
    }

    return (data ?? []).map((s: any) => ({
      ...s,
      dentist_name: s.dentists?.full_name ?? "Dentista",
      commission_pct: Number(s.commission_pct),
      dentists: undefined,
    }));
  } catch (err) {
    console.warn("getSettlements error:", err);
    throw err;
  }
}

/** Previsualiza el cálculo de liquidación para un dentista en un mes determinado (YYYY-MM). */
export async function calculateSettlementPreview(
  dentist_id: string,
  monthStr: string // Formato: "YYYY-MM"
): Promise<{ data: SettlementPreview | null; error: string | null }> {
  try {
    const { supabase, clinic_id } = await getClinicId();

    // 1. Obtener datos del dentista
    const { data: dentist, error: dentError } = await supabase
      .from("dentists")
      .select("id, full_name, commission_pct, commission_base, pay_mode, fixed_fee")
      .eq("id", dentist_id)
      .single();

    if (dentError || !dentist) return { data: null, error: "Dentista no encontrado" };

    // 2. Obtener atenciones del mes
    const startDate = `${monthStr}-01`;
    // Último día del mes aproximado o siguiente mes
    const [year, month] = monthStr.split("-").map(Number);
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    const endDate = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`;

    // Se liquida por PAGOS que entraron en el mes (no por la fecha de la atención):
    // si una prótesis se abonó en noviembre y se terminó de pagar en diciembre,
    // cada parte se liquida en su mes.
    const { data: pays, error: apptsError } = await supabase
      .from("cash_movements")
      .select(
        `id, amount, date, payment_method, appointment_id,
         appointments_work!inner(id, date, description, amount, paid_amount, lab_cost, supplies_cost, category,
           dentist_pay_mode, dentist_pct, dentist_fixed, dentist_id, voided_at, patients(full_name),
           cash_movements(id, date, amount, type, voided_at))`
      )
      .eq("clinic_id", clinic_id)
      .eq("type", "income")
      .is("voided_at", null)
      .not("appointment_id", "is", null)
      .eq("appointments_work.dentist_id", dentist_id)
      .is("appointments_work.voided_at", null)
      .gte("date", startDate)
      .lt("date", endDate);

    if (apptsError) return { data: null, error: apptsError.message };

    const defaults = {
      pay_mode: (dentist.pay_mode ?? "commission") as "commission" | "fixed",
      fixed_fee: dentist.fixed_fee ?? null,
      commission_pct: Number(dentist.commission_pct),
      commission_base: dentist.commission_base as "gross" | "net",
    };

    // Agrupar los pagos del mes por atención
    const byAppt = new Map<string, { a: any; paid: number; payIds: string[] }>();
    const payInfo = new Map<string, { date: string; amount: number; method: string }>();
    for (const p of (pays ?? []) as any[]) {
      const a = p.appointments_work;
      if (!a) continue;
      const cur = byAppt.get(a.id) ?? { a, paid: 0, payIds: [] };
      cur.paid += p.amount;
      cur.payIds.push(p.id);
      byAppt.set(a.id, cur);
      payInfo.set(p.id, { date: p.date, amount: p.amount, method: p.payment_method });
    }

    // ¿Qué pagos ya se le pagaron a la doctora?
    const paidOn = new Map<string, string>();
    let payouts_ready = true;
    const incomeIds = [...payInfo.keys()];
    if (incomeIds.length > 0) {
      const { data: done, error: doneErr } = await supabase
        .from("dentist_payout_items")
        .select("income_movement_id, dentist_payouts!inner(date, voided_at)")
        .in("income_movement_id", incomeIds)
        .is("dentist_payouts.voided_at", null);
      if (doneErr) payouts_ready = false;
      for (const d of (done ?? []) as any[]) paidOn.set(d.income_movement_id, d.dentist_payouts?.date ?? "");
    }
    // Liquidaciones antiguas marcadas como pagadas: todo ese mes cuenta como pagado
    const { data: oldPaid } = await supabase
      .from("dentist_settlements")
      .select("paid_at")
      .eq("dentist_id", dentist_id)
      .eq("month", startDate)
      .eq("status", "paid")
      .maybeSingle();
    const oldPaidOn = oldPaid?.paid_at ? String(oldPaid.paid_at).slice(0, 10) : null;
    const today = todaySantiago();

    // A la doctora le toca, de cada pago, su parte proporcional del total de la atención
    // (fijo o %, menos lab e insumos si la base es neta).
    let lab_discounts = 0;
    const appointments = [...byAppt.values()]
      .map(({ a, paid, payIds }) => {
        const costs = {
          base: a.amount,
          lab_cost: a.lab_cost ?? 0,
          supplies_cost: a.supplies_cost ?? 0,
          dentist_pay_mode: a.dentist_pay_mode,
          dentist_pct: a.dentist_pct != null ? Number(a.dentist_pct) : null,
          dentist_fixed: a.dentist_fixed,
        };
        const pay_mode = effectivePayMode(costs, defaults);
        if (pay_mode === "commission" && defaults.commission_base === "net" && a.amount > 0) {
          lab_discounts += Math.round((paid * (costs.lab_cost + costs.supplies_cost)) / a.amount);
        }
        const total = computeDentistPay(costs, defaults);
        const allIncomes = ((a.cash_movements ?? []) as any[]).filter((m) => !m.voided_at && m.type === "income");
        const completingId = completingPaymentId(allIncomes, a.amount);
        const share = payIds.reduce(
          (s: number, id: string) =>
            s +
            dentistShareOfPayment({
              category: a.category ?? "general",
              paymentId: id,
              payment: allIncomes.find((m) => m.id === id)?.amount ?? 0,
              appointmentAmount: a.amount,
              dentistTotal: total,
              completingId,
            }),
          0
        );
        const payments: PayoutLine[] = payIds
          .map((pid: string) => {
            const info = payInfo.get(pid)!;
            const lineShare = dentistShareOfPayment({
              category: a.category ?? "general",
              paymentId: pid,
              payment: allIncomes.find((m) => m.id === pid)?.amount ?? info.amount,
              appointmentAmount: a.amount,
              dentistTotal: total,
              completingId,
            });
            const arrival = isCardPayment(info.method) ? cardArrivalDate(info.date) : null;
            return {
              id: pid,
              date: info.date,
              amount: info.amount,
              method: info.method,
              share: lineShare,
              paid_on: paidOn.get(pid) ?? oldPaidOn,
              arrives: arrival && arrival > today ? arrival : null,
            };
          })
          .sort((x: PayoutLine, y: PayoutLine) => x.date.localeCompare(y.date));
        return {
          id: a.id,
          date: a.date,
          patient_name: a.patients?.full_name ?? "Paciente",
          description: a.description,
          amount: a.amount,
          paid_amount: paid, // lo pagado EN ESTE MES por esta atención
          commission_amount: share,
          pay_mode,
          dentist_total: total,
          lab_cost: costs.lab_cost,
          rule:
            a.category === "prosthesis"
              ? share > 0
                ? "Prótesis: completa al terminar de pagar"
                : "Prótesis: abono (se paga al terminar)"
              : pay_mode === "fixed"
              ? `Fijo ${new Intl.NumberFormat("es-CL").format(total)}`
              : `${costs.dentist_pct ?? defaults.commission_pct}%${defaults.commission_base === "net" ? " después de lab" : ""}`,
          payments,
        };
      })
      .sort((x, y) => x.date.localeCompare(y.date));

    // Se calcula sobre lo pagado en el mes
    const gross_total = appointments.reduce((sum, a) => sum + a.paid_amount, 0);
    const net_base = Math.max(0, gross_total - lab_discounts);
    const commission_pct = defaults.commission_pct;
    const amount_due = appointments.reduce((sum, a) => sum + a.commission_amount, 0);
    let paid_total = 0,
      ready_total = 0,
      waiting_total = 0;
    for (const ap of appointments)
      for (const l of ap.payments) {
        if (l.paid_on) paid_total += l.share;
        else if (l.arrives) waiting_total += l.share;
        else ready_total += l.share;
      }

    return {
      data: {
        dentist_id: dentist.id,
        dentist_name: dentist.full_name,
        commission_pct,
        commission_base: dentist.commission_base,
        pay_mode: defaults.pay_mode,
        fixed_fee: defaults.fixed_fee,
        month: startDate,
        gross_total,
        lab_discounts,
        net_base,
        amount_due,
        paid_total,
        ready_total,
        waiting_total,
        payouts_ready,
        appointments,
      },
      error: null,
    };
  } catch (e) {
    return { data: null, error: (e as Error).message };
  }
}

// ─── Mutaciones ──────────────────────────────────────────────────────────────

export async function saveSettlementDraft(data: {
  dentist_id: string;
  monthStr: string; // YYYY-MM
}): Promise<{ error: string | null }> {
  try {
    const previewRes = await calculateSettlementPreview(data.dentist_id, data.monthStr);
    if (previewRes.error || !previewRes.data) return { error: previewRes.error || "Error al calcular" };

    const p = previewRes.data;
    const { supabase, clinic_id, user_id } = await getClinicId();

    // Guardar o actualizar liquidación
    const { data: settlement, error: setErr } = await supabase
      .from("dentist_settlements")
      .upsert(
        {
          clinic_id,
          created_by: user_id,
          dentist_id: p.dentist_id,
          month: p.month,
          gross_total: p.gross_total,
          lab_discounts: p.lab_discounts,
          commission_pct: p.commission_pct,
          amount_due: p.amount_due,
          status: "draft",
        },
        { onConflict: "clinic_id,dentist_id,month" }
      )
      .select("id")
      .single();

    if (setErr) return { error: setErr.message };

    // Limpiar ítems anteriores y reinsertar
    await supabase.from("dentist_settlement_items").delete().eq("settlement_id", settlement.id);

    if (p.appointments.length > 0) {
      const items = p.appointments.map((a) => ({
        clinic_id,
        settlement_id: settlement.id,
        appointment_id: a.id,
        base_amount: a.paid_amount,
        commission_amount: a.commission_amount,
      }));
      await supabase.from("dentist_settlement_items").insert(items);
    }

    revalidatePath("/liquidaciones");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function paySettlement(data: {
  settlement_id: string;
  payment_method: string;
}): Promise<{ error: string | null }> {
  try {
    const { supabase, clinic_id, user_id } = await getClinicId();

    const { data: s, error: findErr } = await supabase
      .from("dentist_settlements")
      .select("id, amount_due, month, dentists(full_name)")
      .eq("id", data.settlement_id)
      .single();

    if (findErr || !s) return { error: "Liquidación no encontrada" };

    const dentistName = (s as any).dentists?.full_name ?? "Dentista";
    const today = todaySantiago();

    // 1. Crear egreso en caja
    const { data: movement, error: movErr } = await supabase
      .from("cash_movements")
      .insert({
        clinic_id,
        created_by: user_id,
        date: today,
        type: "expense",
        amount: s.amount_due,
        payment_method: data.payment_method,
        description: `Liquidación honorarios — ${dentistName} (${s.month.substring(0, 7)})`,
      })
      .select("id")
      .single();

    if (movErr) return { error: movErr.message };

    // 2. Marcar liquidación como pagada
    const { error: updErr } = await supabase
      .from("dentist_settlements")
      .update({
        status: "paid",
        paid_at: new Date().toISOString(),
        cash_movement_id: movement.id,
      })
      .eq("id", s.id);

    if (updErr) return { error: updErr.message };

    revalidatePath("/liquidaciones");
    revalidatePath("/caja");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ─── Pagos a doctores por partes ───────────────────────────────────────────────

const METHOD_LABEL: Record<string, string> = {
  cash: "Efectivo",
  debit: "Débito",
  credit: "Crédito",
  transfer: "Transferencia",
  other: "Otro",
};

export type Payout = {
  id: string;
  dentist_id: string;
  dentist_name: string;
  date: string;
  amount: number;
  payment_method: string;
  method_label: string;
  /** Descuento hecho en ese pago (amount ya viene descontado) */
  discount: number;
  discount_note: string | null;
  items: number;
  voided: boolean;
};

/** Pagos hechos a doctores (más recientes primero). */
export async function getPayouts(): Promise<Payout[]> {
  try {
    const { supabase } = await getClinicId();
    const { data, error } = await supabase
      .from("dentist_payouts")
      .select("id, dentist_id, date, amount, payment_method, cash_movement_id, discount, discount_note, voided_at, dentists(full_name), dentist_payout_items(id)")
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(60);
    if (error) throw new Error(error.message);
    return ((data ?? []) as any[]).map((p) => ({
      id: p.id,
      dentist_id: p.dentist_id,
      dentist_name: p.dentists?.full_name ?? "Doctor",
      date: p.date,
      amount: p.amount,
      payment_method: p.payment_method,
      method_label: p.cash_movement_id
        ? METHOD_LABEL[p.payment_method] ?? p.payment_method
        : "Pagado antes de usar la plataforma",
      discount: p.discount ?? 0,
      discount_note: p.discount_note ?? null,
      items: (p.dentist_payout_items ?? []).length,
      voided: !!p.voided_at,
    }));
  } catch (err) {
    throw err;
  }
}

/**
 * Paga a la doctora solo los pagos de pacientes elegidos: registra el egreso en caja
 * y los marca como pagados para que no se vuelvan a pagar.
 */
export async function payDentistItems(data: {
  dentist_id: string;
  monthStr: string; // YYYY-MM
  income_ids: string[];
  payment_method: string;
  /** Fecha en que se le pagó (hoy si no viene) */
  date?: string;
  /** Descuento (ej: almuerzo): se le paga menos, pero los tratamientos quedan pagados completos */
  discount?: number;
  discount_note?: string;
}): Promise<{ error: string | null; amount?: number }> {
  try {
    if (!data.income_ids?.length) return { error: "Marca al menos un tratamiento para pagar" };
    if (!["transfer", "cash", "other", "debit", "credit"].includes(data.payment_method)) {
      return { error: "Medio de pago inválido" };
    }
    const prev = await calculateSettlementPreview(data.dentist_id, data.monthStr);
    if (prev.error || !prev.data) return { error: prev.error || "Error al calcular" };
    const p = prev.data;
    if (!p.payouts_ready) return { error: "Falta activar los pagos por partes en la base de datos" };

    const lines = new Map<string, { share: number; appointment_id: string; paid_on: string | null }>();
    for (const ap of p.appointments)
      for (const l of ap.payments) lines.set(l.id, { share: l.share, appointment_id: ap.id, paid_on: l.paid_on });

    const chosen = data.income_ids.map((id) => ({ id, line: lines.get(id) }));
    if (chosen.some((c) => !c.line)) return { error: "Hay un tratamiento que no es de este doctor o de este mes" };
    if (chosen.some((c) => c.line!.paid_on)) return { error: "Hay un tratamiento que ya estaba pagado. Recarga la página." };
    const total = chosen.reduce((t, c) => t + c.line!.share, 0);
    if (total <= 0) return { error: "Lo marcado no tiene monto para el doctor" };
    const discount = Math.round(data.discount ?? 0);
    const discount_note = data.discount_note?.trim().slice(0, 200) || null;
    if (!Number.isFinite(discount) || discount < 0) return { error: "Descuento inválido" };
    if (discount >= total) return { error: "El descuento tiene que ser menor que lo que se le paga" };
    if (discount > 0 && !discount_note) return { error: "Escribe el motivo del descuento" };
    const amount = total - discount;

    const { supabase, clinic_id, user_id } = await getClinicId();
    const today = todaySantiago();
    const payDate = data.date && /^\d{4}-\d{2}-\d{2}$/.test(data.date) ? data.date : today;
    if (payDate > today) return { error: "La fecha del pago no puede ser futura" };

    const { data: mov, error: movErr } = await supabase
      .from("cash_movements")
      .insert({
        clinic_id,
        created_by: user_id,
        date: payDate,
        type: "expense",
        amount,
        payment_method: data.payment_method,
        description: `Pago honorarios — ${p.dentist_name} (${data.monthStr})${discount > 0 ? " · con descuento" : ""}`,
      })
      .select("id")
      .single();
    if (movErr) return { error: movErr.message };

    const { data: payout, error: payErr } = await supabase
      .from("dentist_payouts")
      .insert({
        clinic_id,
        created_by: user_id,
        dentist_id: data.dentist_id,
        date: payDate,
        amount,
        discount,
        discount_note: discount > 0 ? discount_note : null,
        payment_method: data.payment_method,
        cash_movement_id: mov.id,
      })
      .select("id")
      .single();
    if (payErr) {
      await supabase.from("cash_movements").update({ voided_at: new Date().toISOString() }).eq("id", mov.id);
      return { error: payErr.message };
    }

    const { error: itemsErr } = await supabase.from("dentist_payout_items").insert(
      chosen.map((c) => ({
        clinic_id,
        payout_id: payout.id,
        income_movement_id: c.id,
        appointment_id: c.line!.appointment_id,
        amount: c.line!.share,
      }))
    );
    if (itemsErr) {
      // Deshacer: alguien ya lo había pagado (o falló la red)
      await supabase.from("dentist_payouts").update({ voided_at: new Date().toISOString() }).eq("id", payout.id);
      await supabase.from("cash_movements").update({ voided_at: new Date().toISOString() }).eq("id", mov.id);
      return {
        error: itemsErr.message.includes("duplicate")
          ? "Algún tratamiento ya estaba pagado. Recarga la página."
          : itemsErr.message,
      };
    }

    revalidatePath("/liquidaciones");
    revalidatePath("/caja");
    revalidatePath("/dashboard");
    return { error: null, amount };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Anula un pago a doctor: se borra el egreso y lo que cubría vuelve a quedar pendiente. */
export async function voidPayout(id: string, reason?: string): Promise<{ error: string | null }> {
  try {
    const { supabase } = await getClinicId();
    const { data: p, error } = await supabase
      .from("dentist_payouts")
      .select("id, cash_movement_id")
      .eq("id", id)
      .single();
    if (error || !p) return { error: "Pago no encontrado" };
    const now = new Date().toISOString();
    const { error: e1 } = await supabase.from("dentist_payouts").update({ voided_at: now }).eq("id", id);
    if (e1) return { error: e1.message };
    const { error: e2 } = await supabase.from("dentist_payout_items").delete().eq("payout_id", id);
    if (e2) return { error: e2.message };
    if (p.cash_movement_id) {
      const { error: e3 } = await supabase
        .from("cash_movements")
        .update({ voided_at: now, void_reason: reason?.trim() || "Pago a doctor anulado" })
        .eq("id", p.cash_movement_id);
      if (e3) return { error: e3.message };
    }
    revalidatePath("/liquidaciones");
    revalidatePath("/caja");
    revalidatePath("/dashboard");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ─── Deudas de antes de empezar a llevar la cuenta del banco ─────────────────

export type OldDebt = { dentist_id: string; name: string; amount: number; months: string[] };

/** Pagos de pacientes anteriores al primer saldo anotado cuya parte del doctor sigue sin pagar. */
async function unpaidBefore(tracking: string) {
  const [appts, paidIds, settlements] = await Promise.all([getAppointments(), getPaidIncomeIds(), getSettlements()]);
  const paid = new Set(paidIds);
  // Liquidaciones del sistema anterior marcadas como pagadas: ese mes completo está al día
  const closed = new Set(settlements.filter((s) => s.status === "paid").map((s) => `${s.dentist_id}|${s.month.slice(0, 7)}`));
  return appts.flatMap((a) =>
    a.payments
      .filter(
        (p) =>
          p.date < tracking &&
          p.dentist_share > 0 &&
          !paid.has(p.id) &&
          !closed.has(`${a.dentist_id}|${p.date.slice(0, 7)}`)
      )
      .map((p) => ({ appt: a, pay: p }))
  );
}

export async function getOldDentistDebts(): Promise<OldDebt[]> {
  const tracking = await getTrackingStart();
  if (!tracking) return [];
  const map = new Map<string, OldDebt>();
  for (const { appt, pay } of await unpaidBefore(tracking)) {
    const cur = map.get(appt.dentist_id) ?? {
      dentist_id: appt.dentist_id,
      name: appt.dentist_name ?? "Doctor",
      amount: 0,
      months: [],
    };
    cur.amount += pay.dentist_share;
    const month = pay.date.slice(0, 7);
    if (!cur.months.includes(month)) cur.months.push(month);
    map.set(appt.dentist_id, cur);
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount);
}

/**
 * Marca como pagado lo antiguo de un doctor que ya se le pagó por fuera.
 * NO crea egreso en caja: esa plata ya había salido antes de anotar el saldo del banco.
 * Se puede deshacer en Pago a doctores → Anular este pago.
 */
export async function markOldDebtPaid(dentist_id: string): Promise<{ error: string | null }> {
  try {
    const { supabase, clinic_id, user_id } = await getClinicId();
    const tracking = await getTrackingStart();
    if (!tracking) return { error: "Primero anota el saldo del banco" };
    const items = (await unpaidBefore(tracking)).filter((x) => x.appt.dentist_id === dentist_id);
    if (items.length === 0) return { error: "No queda nada pendiente. Recarga la página." };

    const { data: payout, error } = await supabase
      .from("dentist_payouts")
      .insert({
        clinic_id,
        created_by: user_id,
        dentist_id,
        date: todaySantiago(),
        amount: items.reduce((t, x) => t + x.pay.dentist_share, 0),
        payment_method: "other",
        note: "Pagado por fuera, antes de anotar el saldo del banco",
      })
      .select("id")
      .single();
    if (error) return { error: error.message };

    const { error: itemsErr } = await supabase.from("dentist_payout_items").insert(
      items.map((x) => ({
        clinic_id,
        payout_id: payout.id,
        income_movement_id: x.pay.id,
        appointment_id: x.appt.id,
        amount: x.pay.dentist_share,
      }))
    );
    if (itemsErr) {
      await supabase.from("dentist_payouts").update({ voided_at: new Date().toISOString() }).eq("id", payout.id);
      return { error: itemsErr.message };
    }
    revalidatePath("/liquidaciones");
    revalidatePath("/dashboard");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
