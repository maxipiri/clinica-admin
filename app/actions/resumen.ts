"use server";

import { getClinicId } from "@/lib/supabase/clinic";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { PERSONAL_CATEGORY, isPersonalCategory } from "@/lib/caja";
import { getAppointments, type TreatmentCategory } from "@/app/actions/atenciones";
import { cardFeesByDay } from "@/lib/card-fee";
import { computeDentistPay, completingPaymentId, dentistShareOfPayment } from "@/lib/dentist-pay";

// ─── Tipos ───────────────────────────────────────────────────────────────────

export type MonthSummary = {
  month: string; // YYYY-MM
  appointments_count: number; // atenciones hechas en el mes
  production: number; // valor de las atenciones hechas en el mes
  // ── Todo lo de abajo se cuenta por la FECHA EN QUE ENTRA LA PLATA ──
  paid: number; // pagaron los pacientes en el mes (abonos y saldos, de cualquier atención)
  paid_from_month: number; // de eso, de atenciones hechas este mes
  paid_from_before: number; // de eso, saldos de atenciones de meses anteriores
  other_income: number; // otros ingresos de caja (no de atenciones)
  card_fees: number; // comisión de la máquina de los pagos del mes
  dentists: number; // parte de las doctoras de los pagos del mes (igual que la liquidación)
  dentists_paid: number; // de eso, lo que ya se les pagó (Liquidaciones → Pagar marcados)
  card_fee_days: { date: string; total: number; fee: number }[]; // comisión de la máquina por día
  income_days: { date: string; amount: number }[]; // todo lo que entró, por día
  lab: number; // laboratorio que se factura este mes (Cuentas por pagar)
  supplies: number; // insumos de las atenciones del mes
  dentist_discounts: number; // descuentos hechos al pagarles a los doctores en el mes
  expenses: number; // gastos de la clínica (fijos y otros), sin laboratorio, liquidaciones ni retiros
  withdrawals: number; // retiros personales del dueño (no son gasto de la clínica)
  clinic_keeps: number; // lo que le queda a la clínica
  collected: number; // todo lo que entró a caja en el mes
  pending_from_month: number; // saldo pendiente de las atenciones de este mes
  pending_all: number; // saldo pendiente de todas las atenciones
  by_category: { category: TreatmentCategory; count: number; paid: number }[];
  expenses_by_category: { name: string; amount: number }[];
};

export type RecurringExpense = {
  id: string;
  name: string;
  amount: number;
  active: boolean;
  loaded: boolean; // ya cargado como egreso en el mes consultado
  personal: boolean; // es un retiro personal, no un gasto de la clínica
};

// ─── Helpers ─────────────────────────────────────────────────────────────────


function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { start: `${month}-01`, end: `${next}-01` };
}

const monthSchema = z.string().regex(/^\d{4}-\d{2}$/, "Mes inválido");

// ─── Resumen del mes ─────────────────────────────────────────────────────────

export async function getMonthSummary(month: string): Promise<MonthSummary> {
  try {
    monthSchema.parse(month);
    const { supabase } = await getClinicId();
    const { start, end } = monthRange(month);

    const [appts, movsRes, labPaysRes, settlementsRes, payoutsRes, paysRes, labOrdersRes, openRes, discRes] =
      await Promise.all([
        // Atenciones hechas en el mes (cuántas, valor e insumos)
        getAppointments({ from: start, to: end }),
        // Caja del mes: gastos y otros ingresos
        supabase
          .from("cash_movements")
          .select("id, date, type, amount, payment_method, appointment_id, cash_categories(name)")
          .gte("date", start)
          .lt("date", end)
          .is("voided_at", null),
        // Pagos a laboratorio y liquidaciones ya se cuentan aparte (no sumarlos dos veces)
        supabase.from("lab_payments").select("cash_movement_id").not("cash_movement_id", "is", null),
        supabase.from("dentist_settlements").select("cash_movement_id").not("cash_movement_id", "is", null),
        supabase.from("dentist_payouts").select("cash_movement_id").not("cash_movement_id", "is", null),
        // Pagos de pacientes que ENTRARON en el mes, con los datos de su atención
        supabase
          .from("cash_movements")
          .select(
            `id, amount, payment_method,
             appointments_work!inner(id, date, amount, category, lab_cost, supplies_cost,
               dentist_pay_mode, dentist_pct, dentist_fixed, voided_at,
               dentists(pay_mode, fixed_fee, commission_pct, commission_base),
               cash_movements(id, date, amount, type, voided_at))`
          )
          .eq("type", "income")
          .is("voided_at", null)
          .not("appointment_id", "is", null)
          .is("appointments_work.voided_at", null)
          .gte("date", start)
          .lt("date", end),
        // Laboratorio que se factura este mes
        supabase.from("lab_orders").select("id, lab_cost").eq("billing_month", start).is("voided_at", null),
        // Saldos pendientes de todas las atenciones
        supabase.from("appointments_work").select("amount, paid_amount, category, lab_order_id").is("voided_at", null),
        // Descuentos hechos al pagarles a los doctores este mes
        supabase.from("dentist_payouts").select("discount").is("voided_at", null).gt("discount", 0).gte("date", start).lt("date", end),
      ]);

    // Si una consulta falla se avisa: un resultado a medias es peor que ninguno
    for (const r of [movsRes, labPaysRes, settlementsRes, payoutsRes, paysRes, labOrdersRes, openRes, discRes])
      if (r.error) throw new Error(r.error.message);
    const { data: movs } = movsRes;
    const { data: labPays } = labPaysRes;
    const { data: settlements } = settlementsRes;
    const { data: payouts } = payoutsRes;
    const { data: pays } = paysRes;
    const { data: labOrders } = labOrdersRes;
    const { data: open } = openRes;

    const excluded = new Set([
      ...(labPays ?? []).map((r: any) => r.cash_movement_id),
      ...(settlements ?? []).map((r: any) => r.cash_movement_id),
      ...(payouts ?? []).map((r: any) => r.cash_movement_id),
    ]);

    let collected = 0;
    let other_income = 0;
    let card_fees = 0;
    let expenses = 0;
    let withdrawals = 0;
    const dentist_discounts = ((discRes.data ?? []) as any[]).reduce((t, d) => t + d.discount, 0);
    const byExpense = new Map<string, number>();
    for (const m of (movs ?? []) as any[]) {
      if (m.type === "income") {
        collected += m.amount;
        if (!m.appointment_id) other_income += m.amount;
      } else if (!excluded.has(m.id)) {
        if (isPersonalCategory(m.cash_categories?.name)) {
          withdrawals += m.amount;
          continue;
        }
        expenses += m.amount;
        const name = m.cash_categories?.name ?? "Sin categoría";
        byExpense.set(name, (byExpense.get(name) ?? 0) + m.amount);
      }
    }

    let paid = 0;
    let paid_from_month = 0;
    let dentists = 0;
    let lab = 0;
    const paidByCat = new Map<string, number>();
    for (const p of (pays ?? []) as any[]) {
      const a = p.appointments_work;
      if (!a) continue;
      paid += p.amount;
      if (a.date >= start && a.date < end) paid_from_month += p.amount;
      const d = {
        pay_mode: a.dentists?.pay_mode ?? "commission",
        fixed_fee: a.dentists?.fixed_fee ?? null,
        commission_pct: Number(a.dentists?.commission_pct ?? 0),
        commission_base: a.dentists?.commission_base ?? "gross",
      };
      const total = computeDentistPay(
        {
          base: a.amount,
          lab_cost: a.lab_cost ?? 0,
          supplies_cost: a.supplies_cost ?? 0,
          dentist_pay_mode: a.dentist_pay_mode,
          dentist_pct: a.dentist_pct != null ? Number(a.dentist_pct) : null,
          dentist_fixed: a.dentist_fixed,
        },
        d
      );
      const allIncomes = ((a.cash_movements ?? []) as any[]).filter((m) => !m.voided_at && m.type === "income");
      const completingId = completingPaymentId(allIncomes, a.amount);
      dentists += dentistShareOfPayment({
        category: a.category ?? "general",
        paymentId: p.id,
        payment: p.amount,
        appointmentAmount: a.amount,
        dentistTotal: total,
        completingId,
      });
      // Prótesis: el laboratorio se paga cuando se termina (con el pago final)
      if (a.category === "prosthesis" && completingId === p.id) lab += a.lab_cost ?? 0;
      const cat = a.category ?? "general";
      paidByCat.set(cat, (paidByCat.get(cat) ?? 0) + p.amount);
    }

    // La máquina cobra por día sobre el total vendido con tarjeta ese día
    const incomeMovs = ((movs ?? []) as any[]).filter((m) => m.type === "income");
    const incByDay = new Map<string, number>();
    for (const m of incomeMovs) incByDay.set(m.date, (incByDay.get(m.date) ?? 0) + m.amount);
    const income_days = [...incByDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, amount]) => ({ date, amount }));
    card_fees = cardFeesByDay(incomeMovs);
    // Detalle por día: la máquina cobra el 2,48% del total del día con tarjeta
    const byDay = new Map<string, { date: string; amount: number; payment_method: string }[]>();
    for (const m of incomeMovs)
      if (m.payment_method === "debit" || m.payment_method === "credit")
        byDay.set(m.date, [...(byDay.get(m.date) ?? []), m]);
    const card_fee_days = [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, list]) => ({
        date,
        total: list.reduce((t, x) => t + x.amount, 0),
        fee: cardFeesByDay(list),
      }));

    // Lo que ya se les pagó a las doctoras de los pagos de este mes
    let dentists_paid = 0;
    const payIds = ((pays ?? []) as any[]).map((p) => p.id);
    if (payIds.length > 0) {
      const { data: done } = await supabase
        .from("dentist_payout_items")
        .select("amount, dentist_payouts!inner(voided_at)")
        .in("income_movement_id", payIds)
        .is("dentist_payouts.voided_at", null);
      dentists_paid = ((done ?? []) as any[]).reduce((t, d) => t + (d.amount ?? 0), 0);
    }

    // Laboratorio del resto (coronas, etc.): el que se factura este mes. Las prótesis ya se sumaron arriba.
    const prosthesisLabOrders = new Set(
      ((open ?? []) as any[]).filter((a) => a.category === "prosthesis" && a.lab_order_id).map((a) => a.lab_order_id)
    );
    lab += ((labOrders ?? []) as any[])
      .filter((o) => !prosthesisLabOrders.has(o.id))
      .reduce((s, o) => s + (o.lab_cost ?? 0), 0);
    const supplies = appts.reduce((s, a) => s + a.supplies_cost, 0);

    const cats: TreatmentCategory[] = ["prosthesis", "implant", "endodontics", "orthodontics", "aesthetics", "general"];
    const by_category = cats.map((category) => ({
      category,
      count: appts.filter((a) => a.category === category).length,
      paid: paidByCat.get(category) ?? 0,
    }));

    return {
      month,
      appointments_count: appts.length,
      production: appts.reduce((s, a) => s + a.amount, 0),
      paid,
      paid_from_month,
      paid_from_before: paid - paid_from_month,
      other_income,
      card_fees,
      card_fee_days,
      income_days,
      dentists_paid,
      dentists,
      lab,
      supplies,
      dentist_discounts,
      expenses,
      withdrawals,
      clinic_keeps: paid + other_income - card_fees - dentists + dentist_discounts - lab - supplies - expenses,
      collected,
      pending_from_month: appts.reduce((s, a) => s + Math.max(0, a.amount - a.paid_amount), 0),
      pending_all: ((open ?? []) as any[]).reduce((s, a) => s + Math.max(0, a.amount - a.paid_amount), 0),
      by_category,
      expenses_by_category: [...byExpense.entries()]
        .map(([name, amount]) => ({ name, amount }))
        .sort((a, b) => b.amount - a.amount),
    };
  } catch (err) {
    console.warn("getMonthSummary error:", err);
    throw err;
  }
}

// ─── Gastos fijos ────────────────────────────────────────────────────────────

export async function getRecurringExpenses(month: string): Promise<RecurringExpense[]> {
  try {
    monthSchema.parse(month);
    const { supabase } = await getClinicId();
    const { start, end } = monthRange(month);
    const [{ data: list, error }, { data: loaded }] = await Promise.all([
      supabase.from("recurring_expenses").select("id, name, amount, active, cash_categories(name)").order("name"),
      supabase
        .from("cash_movements")
        .select("recurring_expense_id")
        .not("recurring_expense_id", "is", null)
        .gte("date", start)
        .lt("date", end)
        .is("voided_at", null),
    ]);
    if (error) {
      console.warn("getRecurringExpenses warning:", error.message);
      throw new Error(error.message);
    }
    const loadedIds = new Set((loaded ?? []).map((r: any) => r.recurring_expense_id));
    return (list ?? []).map((r: any) => ({
      id: r.id,
      name: r.name,
      amount: r.amount,
      active: r.active,
      loaded: loadedIds.has(r.id),
      personal: isPersonalCategory(r.cash_categories?.name),
    }));
  } catch (err) {
    console.warn("getRecurringExpenses error:", err);
    throw err;
  }
}

/** Carga como egreso en caja los gastos fijos activos que aún no se cargan en el mes. */
export async function loadRecurringExpenses(month: string): Promise<{ error: string | null; loaded?: number }> {
  try {
    monthSchema.parse(month);
    const { supabase, clinic_id, user_id } = await getClinicId();
    const list = (await getRecurringExpenses(month)).filter((r) => r.active && !r.loaded);
    if (list.length === 0) return { error: null, loaded: 0 };

    const { data: full } = await supabase
      .from("recurring_expenses")
      .select("id, category_id, payment_method")
      .in("id", list.map((r) => r.id));
    const { data: fallbackCat } = await supabase
      .from("cash_categories")
      .select("id")
      .eq("type", "expense")
      .ilike("name", "otros%")
      .limit(1)
      .maybeSingle();

    const rows = list.map((r) => {
      const f = (full ?? []).find((x: any) => x.id === r.id) as any;
      return {
        clinic_id,
        created_by: user_id,
        date: `${month}-01`,
        type: "expense",
        category_id: f?.category_id ?? fallbackCat?.id ?? null,
        amount: r.amount,
        payment_method: f?.payment_method ?? "transfer",
        description: `Gasto fijo — ${r.name}`,
        recurring_expense_id: r.id,
      };
    });
    const { error } = await supabase.from("cash_movements").insert(rows);
    if (error) return { error: error.message };
    revalidatePath("/dashboard");
    revalidatePath("/caja");
    return { error: null, loaded: rows.length };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

const recurringSchema = z.object({
  name: z.string().trim().min(1, "El nombre es obligatorio").max(120),
  amount: z.coerce.number().int().positive("El monto debe ser mayor a 0"),
});

export async function saveRecurringExpense(
  data: { id?: string; name: string; amount: number }
): Promise<{ error: string | null }> {
  try {
    const parsed = recurringSchema.safeParse(data);
    if (!parsed.success) return { error: parsed.error.errors[0].message };
    const { supabase, clinic_id } = await getClinicId();
    const { error } = data.id
      ? await supabase.from("recurring_expenses").update(parsed.data).eq("id", data.id)
      : await supabase.from("recurring_expenses").insert({ clinic_id, ...parsed.data });
    if (error) return { error: error.message };
    revalidatePath("/dashboard");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function toggleRecurringExpense(id: string, active: boolean): Promise<{ error: string | null }> {
  try {
    const { supabase } = await getClinicId();
    const { error } = await supabase.from("recurring_expenses").update({ active }).eq("id", id);
    if (error) return { error: error.message };
    revalidatePath("/dashboard");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ─── Gastos variables (no fijos): marketing, insumos, mantención... ──────────

export type VariableExpense = {
  id: string;
  date: string;
  amount: number;
  description: string;
  payment_method: string;
  category_id: string | null;
  category_name: string | null;
};

export type ExpenseCategory = { id: string; name: string };

export async function getExpenseCategories(): Promise<ExpenseCategory[]> {
  try {
    const { supabase } = await getClinicId();
    const { data } = await supabase
      .from("cash_categories")
      .select("id, name")
      .eq("type", "expense")
      .eq("active", true)
      .order("name");
    // Laboratorio y comisiones se registran solos desde sus secciones
    return ((data ?? []) as ExpenseCategory[]).filter(
      (c) => !/laboratorio|remuneraciones|comisiones/i.test(c.name) && !isPersonalCategory(c.name)
    );
  } catch {
    return [];
  }
}

/** Gastos del mes que NO son fijos, ni pagos a laboratorio, ni liquidaciones. */
export async function getVariableExpenses(month: string): Promise<VariableExpense[]> {
  try {
    monthSchema.parse(month);
    const { supabase } = await getClinicId();
    const { start, end } = monthRange(month);
    const [{ data: movs, error: movsErr }, { data: labPays }, { data: settlements }, { data: payouts }] = await Promise.all([
      supabase
        .from("cash_movements")
        .select("id, date, amount, description, payment_method, category_id, cash_categories(name)")
        .eq("type", "expense")
        .is("voided_at", null)
        .is("recurring_expense_id", null)
        .gte("date", start)
        .lt("date", end)
        .order("date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase.from("lab_payments").select("cash_movement_id").not("cash_movement_id", "is", null),
      supabase.from("dentist_settlements").select("cash_movement_id").not("cash_movement_id", "is", null),
      supabase.from("dentist_payouts").select("cash_movement_id").not("cash_movement_id", "is", null),
    ]);
    if (movsErr) throw new Error(movsErr.message);
    const excluded = new Set([
      ...(labPays ?? []).map((r: any) => r.cash_movement_id),
      ...(settlements ?? []).map((r: any) => r.cash_movement_id),
      ...(payouts ?? []).map((r: any) => r.cash_movement_id),
    ]);
    return ((movs ?? []) as any[])
      .filter((m) => !excluded.has(m.id))
      .map((m) => ({
        id: m.id,
        date: m.date,
        amount: m.amount,
        description: m.description,
        payment_method: m.payment_method,
        category_id: m.category_id,
        category_name: m.cash_categories?.name ?? null,
      }));
  } catch (err) {
    console.warn("getVariableExpenses error:", err);
    throw err;
  }
}

const expenseSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
  category: z.string().trim().min(1, "Elige una categoría").max(80),
  description: z.string().trim().max(255).optional(),
  amount: z.coerce.number().int().positive("El monto debe ser mayor a 0"),
  payment_method: z.enum(["cash", "transfer", "debit", "credit", "other"]),
});

/**
 * Anota un gasto variable en la caja. `category` es el nombre de la categoría:
 * si no existe (ej: "Marketing") se crea sola.
 */
export async function addVariableExpense(data: {
  date: string;
  category: string;
  description?: string;
  amount: number;
  payment_method: string;
}): Promise<{ error: string | null }> {
  try {
    const parsed = expenseSchema.safeParse(data);
    if (!parsed.success) return { error: parsed.error.errors[0].message };
    const { supabase, clinic_id, user_id } = await getClinicId();
    const { category, description, ...rest } = parsed.data;

    const { data: existing } = await supabase
      .from("cash_categories")
      .select("id")
      .eq("type", "expense")
      .ilike("name", category.replace(/[%_\\]/g, "\\$&"))
      .limit(1)
      .maybeSingle();
    let category_id = (existing as any)?.id as string | undefined;
    if (!category_id) {
      const { data: created, error: catErr } = await supabase
        .from("cash_categories")
        .insert({ clinic_id, name: category, type: "expense" })
        .select("id")
        .single();
      if (catErr) return { error: catErr.message };
      category_id = (created as any).id;
    }

    const { error } = await supabase.from("cash_movements").insert({
      clinic_id,
      created_by: user_id,
      type: "expense",
      category_id,
      description: description || category,
      ...rest,
    });
    if (error) return { error: error.message };
    revalidatePath("/dashboard");
    revalidatePath("/caja");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Anula un gasto variable (no se borra: queda anulado en la caja). */
export async function voidVariableExpense(id: string): Promise<{ error: string | null }> {
  try {
    const { supabase } = await getClinicId();
    const { error } = await supabase
      .from("cash_movements")
      .update({ voided_at: new Date().toISOString(), void_reason: "Anulado desde Resultado del mes" })
      .eq("id", id)
      .eq("type", "expense");
    if (error) return { error: error.message };
    revalidatePath("/dashboard");
    revalidatePath("/caja");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ─── Retiros personales ──────────────────────────────────────────────────────

type Supa = Awaited<ReturnType<typeof getClinicId>>["supabase"];

async function expenseCategoryId(supabase: Supa, clinic_id: string, name: string): Promise<string> {
  const { data, error } = await supabase
    .from("cash_categories")
    .select("id")
    .eq("type", "expense")
    .ilike("name", name)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data) return data.id;
  const { data: created, error: e2 } = await supabase
    .from("cash_categories")
    .insert({ clinic_id, name, type: "expense" })
    .select("id")
    .single();
  if (e2) throw new Error(e2.message);
  return created.id;
}

/** Pasa un gasto a retiro personal, o lo devuelve a gasto de la clínica. El monto y la caja no cambian. */
export async function setExpensePersonal(id: string, personal: boolean): Promise<{ error: string | null }> {
  try {
    const { supabase, clinic_id } = await getClinicId();
    const category_id = await expenseCategoryId(supabase, clinic_id, personal ? PERSONAL_CATEGORY : "Otros egresos");
    const { error } = await supabase
      .from("cash_movements")
      .update({ category_id })
      .eq("id", id)
      .eq("type", "expense")
      .is("voided_at", null);
    if (error) return { error: error.message };
    revalidatePath("/dashboard");
    revalidatePath("/caja");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Cambia el detalle de un gasto (en qué se gastó). El monto y la caja no cambian. */
export async function setExpenseDetail(id: string, detail: string): Promise<{ error: string | null }> {
  try {
    const description = detail.trim();
    if (!description) return { error: "Escribe en qué se gastó" };
    if (description.length > 255) return { error: "El detalle es muy largo (máximo 255 letras)" };
    const { supabase } = await getClinicId();
    const { data, error } = await supabase
      .from("cash_movements")
      .update({ description })
      .eq("id", id)
      .eq("type", "expense")
      .is("voided_at", null)
      .select("id");
    if (error) return { error: error.message };
    if (!data?.length) return { error: "Gasto no encontrado. Recarga la página." };
    revalidatePath("/dashboard");
    revalidatePath("/caja");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Lo mismo para un gasto fijo: cambia el gasto y lo ya cargado en el mes que se está mirando. */
export async function setRecurringPersonal(
  id: string,
  personal: boolean,
  month: string
): Promise<{ error: string | null }> {
  try {
    monthSchema.parse(month);
    const { supabase, clinic_id } = await getClinicId();
    const category_id = await expenseCategoryId(supabase, clinic_id, personal ? PERSONAL_CATEGORY : "Otros egresos");
    const { error } = await supabase.from("recurring_expenses").update({ category_id }).eq("id", id);
    if (error) return { error: error.message };
    const { start, end } = monthRange(month);
    const { error: e2 } = await supabase
      .from("cash_movements")
      .update({ category_id })
      .eq("recurring_expense_id", id)
      .is("voided_at", null)
      .gte("date", start)
      .lt("date", end);
    if (e2) return { error: e2.message };
    revalidatePath("/dashboard");
    revalidatePath("/caja");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
