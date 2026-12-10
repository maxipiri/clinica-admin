"use server";

import { getClinicId } from "@/lib/supabase/clinic";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAppointments, type TreatmentCategory } from "@/app/actions/atenciones";

// ─── Tipos ───────────────────────────────────────────────────────────────────

export type MonthSummary = {
  month: string; // YYYY-MM
  appointments_count: number;
  production: number; // valor de las atenciones realizadas en el mes
  dentists: number; // pago a dentistas por esas atenciones
  lab: number; // laboratorio
  supplies: number; // insumos
  expenses: number; // gastos del mes (caja), sin laboratorio ni liquidaciones
  profit: number; // ganancia real = producción - dentistas - lab - insumos - gastos
  collected: number; // ingresos que entraron a caja en el mes
  card_fees: number; // comisión de la máquina por pagos con débito/crédito del mes
  pending_from_month: number; // saldo por cobrar de las atenciones del mes
  // ── Vista simple: SOLO lo que de verdad pagaron los pacientes ──
  paid: number; // lo que pagaron (de las atenciones del mes)
  paid_full: number; // de eso, atenciones pagadas completas
  paid_dentists: number; // parte de las doctoras sobre lo pagado (igual que la liquidación)
  clinic_keeps: number; // lo que le queda a la clínica = pagado - máquina - doctoras - lab - insumos - gastos
  by_category: {
    category: TreatmentCategory;
    production: number;
    profit: number;
    count: number;
    paid: number; // lo pagado en esa categoría
    keeps: number; // lo que le queda a la clínica de lo pagado (ya con máquina, doctora, lab)
  }[];
  expenses_by_category: { name: string; amount: number }[];
};

export type RecurringExpense = {
  id: string;
  name: string;
  amount: number;
  active: boolean;
  loaded: boolean; // ya cargado como egreso en el mes consultado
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
  const empty: MonthSummary = {
    month,
    appointments_count: 0,
    production: 0,
    dentists: 0,
    lab: 0,
    supplies: 0,
    expenses: 0,
    profit: 0,
    collected: 0,
    card_fees: 0,
    pending_from_month: 0,
    paid: 0,
    paid_full: 0,
    paid_dentists: 0,
    clinic_keeps: 0,
    by_category: [],
    expenses_by_category: [],
  };
  try {
    monthSchema.parse(month);
    const { supabase } = await getClinicId();
    const { start, end } = monthRange(month);

    // Todo en paralelo (antes era una consulta tras otra)
    const [appts, { data: movs }, { data: labPays }, { data: settlements }] = await Promise.all([
      getAppointments({ from: start, to: end }),
      supabase
        .from("cash_movements")
        .select("id, type, amount, payment_method, cash_categories(name)")
        .gte("date", start)
        .lt("date", end)
        .is("voided_at", null),
      // Los egresos por pagos a laboratorio y liquidaciones de dentistas ya se cuentan
      // en "laboratorio" y "dentistas" (por atención), así que no se suman dos veces.
      supabase.from("lab_payments").select("cash_movement_id").not("cash_movement_id", "is", null),
      supabase.from("dentist_settlements").select("cash_movement_id").not("cash_movement_id", "is", null),
    ]);
    const excluded = new Set([
      ...(labPays ?? []).map((r: any) => r.cash_movement_id),
      ...(settlements ?? []).map((r: any) => r.cash_movement_id),
    ]);

    let collected = 0;
    let expenses = 0;
    const byExpense = new Map<string, number>();
    for (const m of (movs ?? []) as any[]) {
      if (m.type === "income") {
        collected += m.amount;
      }
      else if (!excluded.has(m.id)) {
        expenses += m.amount;
        const name = m.cash_categories?.name ?? "Sin categoría";
        byExpense.set(name, (byExpense.get(name) ?? 0) + m.amount);
      }
    }

    const sum = (f: (a: (typeof appts)[number]) => number) => appts.reduce((s, a) => s + f(a), 0);
    const production = sum((a) => a.amount);
    const dentists = sum((a) => a.dentist_pay);
    const lab = sum((a) => a.lab_cost);
    const supplies = sum((a) => a.supplies_cost);
    // Comisión de la máquina: la de los pagos de estas atenciones (igual que en Atenciones)
    const card_fees = sum((a) => a.card_fee);
    const paid = sum((a) => a.paid_amount);
    const paid_full = sum((a) => (a.paid_amount >= a.amount ? a.amount : 0));
    const paid_dentists = sum((a) => a.paid_dentist_pay);

    const cats: TreatmentCategory[] = ["prosthesis", "implant", "endodontics", "orthodontics", "aesthetics", "general"];
    const by_category = cats.map((category) => {
      const list = appts.filter((a) => a.category === category);
      return {
        category,
        count: list.length,
        production: list.reduce((s, a) => s + a.amount, 0),
        profit: list.reduce((s, a) => s + a.clinic_profit, 0),
        paid: list.reduce((s, a) => s + a.paid_amount, 0),
        keeps: list.reduce((s, a) => s + a.paid_clinic_share, 0),
      };
    });

    return {
      month,
      appointments_count: appts.length,
      production,
      dentists,
      lab,
      supplies,
      expenses,
      profit: production - dentists - lab - supplies - expenses - card_fees,
      card_fees,
      collected,
      pending_from_month: sum((a) => Math.max(0, a.amount - a.paid_amount)),
      paid,
      paid_full,
      paid_dentists,
      clinic_keeps: paid - card_fees - paid_dentists - lab - supplies - expenses,
      by_category,
      expenses_by_category: [...byExpense.entries()]
        .map(([name, amount]) => ({ name, amount }))
        .sort((a, b) => b.amount - a.amount),
    };
  } catch (err) {
    console.warn("getMonthSummary error:", err);
    return empty;
  }
}

// ─── Gastos fijos ────────────────────────────────────────────────────────────

export async function getRecurringExpenses(month: string): Promise<RecurringExpense[]> {
  try {
    monthSchema.parse(month);
    const { supabase } = await getClinicId();
    const { start, end } = monthRange(month);
    const [{ data: list, error }, { data: loaded }] = await Promise.all([
      supabase.from("recurring_expenses").select("id, name, amount, active").order("name"),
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
      return [];
    }
    const loadedIds = new Set((loaded ?? []).map((r: any) => r.recurring_expense_id));
    return (list ?? []).map((r: any) => ({ ...r, loaded: loadedIds.has(r.id) }));
  } catch (err) {
    console.warn("getRecurringExpenses error:", err);
    return [];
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
      (c) => !/laboratorio|remuneraciones|comisiones/i.test(c.name)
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
    const [{ data: movs }, { data: labPays }, { data: settlements }] = await Promise.all([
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
    ]);
    const excluded = new Set([
      ...(labPays ?? []).map((r: any) => r.cash_movement_id),
      ...(settlements ?? []).map((r: any) => r.cash_movement_id),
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
    return [];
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
