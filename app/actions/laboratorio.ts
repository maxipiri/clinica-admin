"use server";

import { getClinicId } from "@/lib/supabase/clinic";
import type { TreatmentCategory } from "@/app/actions/atenciones";
import { leerPlan, proximaCuota } from "@/lib/cuotas";
import { atrasoLab } from "@/lib/lab-atraso";
import { revalidatePath } from "next/cache";
import { z } from "zod";

// ─── Tipos ───────────────────────────────────────────────────────────────────

export type LabStatus =
  | "draft"
  | "sent"
  | "received"
  | "installed"
  | "cancelled";

export type Lab = {
  id: string;
  name: string;
  contact: string | null;
  phone: string | null;
  email: string | null;
  active: boolean;
};

/** Un trabajo de la lista de precios de un laboratorio. */
export type LabPrice = {
  id: string;
  lab_id: string;
  group_name: string;
  name: string;
  price: number;
  /** "desde": el laboratorio puede cobrar más */
  price_from: boolean;
  active: boolean;
};

export type LabOrder = {
  id: string;
  lab_id: string;
  lab_name?: string;
  patient_name: string;
  dentist_name: string;
  work_type: string;
  description: string | null;
  sent_date: string;
  due_date: string | null;
  received_date: string | null;
  installed_date: string | null;
  status: LabStatus;
  lab_cost: number;
  charged_to_patient: number;
  billing_month: string | null;
  lab_paid: boolean;
  lab_paid_at: string | null;
  voided_at: string | null;
  created_at: string;
  is_overdue: boolean;
  /** Días desde el primer envío y, si está allá ahora, días desde el último envío */
  days_total: number;
  days_in_lab: number | null;
  /** Lo que el paciente debe de esta prótesis (null si está pagada o no hay atención) */
  cobro: { saldo: number; cuota: string | null; falta: number; ahora: boolean } | null;
  /** Tipo de tratamiento (define el color de la tarjeta) */
  category: TreatmentCategory;
  /** Historial de cambios de estado (más antiguo primero) */
  events: LabOrderEvent[];
};

export type LabOrderEvent = {
  id: string;
  from_status: LabStatus | null;
  to_status: LabStatus;
  changed_by_name: string | null;
  note: string | null;
  created_at: string;
  /** Etapa del trabajo (modelo, rodete, enfilado, terminación...) */
  stage: string | null;
  direction: "sent" | "received" | "installed" | "other" | null;
  /** Fecha real del movimiento (puede ser anterior al registro) */
  event_date: string | null;
};

export type LabBillingSummary = {
  lab_id: string;
  lab_name: string;
  month: string;          // "YYYY-MM-01"
  total: number;
  orders: LabOrder[];
  already_paid: boolean;
};

// ─── Schemas ─────────────────────────────────────────────────────────────────

const labSchema = z.object({
  name: z.string().min(1, "El nombre es obligatorio").max(120),
  contact: z.string().max(120).optional(),
  phone: z.string().max(30).optional(),
  email: z.string().email("Email inválido").optional().or(z.literal("")),
});

const orderSchema = z.object({
  lab_id: z.string().uuid("Laboratorio inválido"),
  patient_name: z.string().min(1, "Nombre del paciente obligatorio").max(120),
  dentist_name: z.string().min(1, "Nombre del dentista obligatorio").max(120),
  work_type: z.string().min(1, "Tipo de trabajo obligatorio").max(120),
  description: z.string().max(500).optional(),
  sent_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  lab_cost: z.coerce.number().int().min(0),
  charged_to_patient: z.coerce.number().int().min(0),
  billing_month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "Mes inválido (YYYY-MM)")
    .optional()
    .or(z.literal("")),
});

const statusSchema = z.object({
  status: z.enum(["draft", "sent", "received", "installed", "cancelled"]),
  received_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal("")),
  installed_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal("")),
});

// ─── Helper ───────────────────────────────────────────────────────────────────


/** Hoy en Chile (en UTC, después de las 21:00 ya sería mañana) */
function todayCL(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
}

/** Convierte "YYYY-MM" a "YYYY-MM-01" para guardar como date en Postgres */
function monthToDate(month: string): string {
  return `${month}-01`;
}

// ─── LABORATORIOS ─────────────────────────────────────────────────────────────

export async function getLabs(onlyActive = true): Promise<Lab[]> {
  try {
    const { supabase } = await getClinicId();
    let q = supabase
      .from("labs")
      .select("id, name, contact, phone, email, active")
      .order("name");
    if (onlyActive) q = q.eq("active", true);
    const { data, error } = await q;
    if (error) {
      console.warn("getLabs warning:", error.message);
      throw new Error(error.message);
    }
    return data ?? [];
  } catch (err) {
    console.warn("getLabs error:", err);
    throw err;
  }
}

export async function createLab(
  formData: FormData
): Promise<{ error: string | null }> {
  try {
    const raw = Object.fromEntries(formData.entries());
    const parsed = labSchema.safeParse(raw);
    if (!parsed.success) return { error: parsed.error.errors[0].message };

    const { supabase, clinic_id } = await getClinicId();
    const { error } = await supabase.from("labs").insert({
      clinic_id,
      name: parsed.data.name.trim(),
      contact: parsed.data.contact?.trim() || null,
      phone: parsed.data.phone?.trim() || null,
      email: parsed.data.email?.trim() || null,
    });
    if (error) return { error: error.message };
    revalidatePath("/laboratorio");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function updateLab(
  id: string,
  formData: FormData
): Promise<{ error: string | null }> {
  try {
    const raw = Object.fromEntries(formData.entries());
    const parsed = labSchema.safeParse(raw);
    if (!parsed.success) return { error: parsed.error.errors[0].message };

    const { supabase } = await getClinicId();
    const { error } = await supabase
      .from("labs")
      .update({
        name: parsed.data.name.trim(),
        contact: parsed.data.contact?.trim() || null,
        phone: parsed.data.phone?.trim() || null,
        email: parsed.data.email?.trim() || null,
      })
      .eq("id", id);
    if (error) return { error: error.message };
    revalidatePath("/laboratorio");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function toggleLabActive(
  id: string,
  active: boolean
): Promise<{ error: string | null }> {
  try {
    const { supabase } = await getClinicId();
    const { error } = await supabase
      .from("labs")
      .update({ active })
      .eq("id", id);
    if (error) return { error: error.message };
    revalidatePath("/laboratorio");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ─── LISTA DE PRECIOS ─────────────────────────────────────────────────────────

const labPriceSchema = z.object({
  lab_id: z.string().uuid("Laboratorio inválido"),
  group_name: z.string().trim().min(1, "El grupo es obligatorio").max(80),
  name: z.string().trim().min(1, "El nombre es obligatorio").max(160),
  price: z.coerce.number().int("Precio inválido").min(0, "Precio inválido"),
});

export async function getLabPrices(onlyActive = true): Promise<LabPrice[]> {
  try {
    const { supabase } = await getClinicId();
    let q = supabase
      .from("lab_prices")
      .select("id, lab_id, group_name, name, price, price_from, active")
      .order("sort")
      .order("created_at");
    if (onlyActive) q = q.eq("active", true);
    const { data, error } = await q;
    if (error) {
      console.warn("getLabPrices warning:", error.message);
      return [];
    }
    return data ?? [];
  } catch (err) {
    console.warn("getLabPrices error:", err);
    return [];
  }
}

export async function createLabPrice(data: {
  lab_id: string;
  group_name: string;
  name: string;
  price: number;
}): Promise<{ error: string | null }> {
  try {
    const parsed = labPriceSchema.safeParse(data);
    if (!parsed.success) return { error: parsed.error.errors[0].message };
    const { supabase, clinic_id } = await getClinicId();
    const { error } = await supabase
      .from("lab_prices")
      .insert({ clinic_id, ...parsed.data, sort: 900 });
    if (error) {
      return { error: error.code === "23505" ? "Ese trabajo ya está en la lista" : error.message };
    }
    revalidatePath("/laboratorio");
    revalidatePath("/atenciones");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Laboratorio y trabajo de cada orden (para editar la atención con sus datos reales). */
export type LabOrderRef = { id: string; lab_id: string; description: string | null; lab_paid: boolean; stages: string[] };
export async function getLabOrderRefs(): Promise<LabOrderRef[]> {
  try {
    const { supabase } = await getClinicId();
    const { data, error } = await supabase
      .from("lab_orders")
      .select("id, lab_id, description, lab_paid, lab_order_events(stage)")
      .is("voided_at", null)
      .order("created_at", { ascending: false });
    if (error) {
      console.warn("getLabOrderRefs warning:", error.message);
      return [];
    }
    return ((data ?? []) as any[]).map((o) => ({
      id: o.id,
      lab_id: o.lab_id,
      description: o.description,
      lab_paid: o.lab_paid,
      stages: ((o.lab_order_events ?? []) as any[]).map((e) => e.stage).filter(Boolean),
    }));
  } catch (err) {
    console.warn("getLabOrderRefs error:", err);
    return [];
  }
}

/** Cambia el precio u oculta un trabajo. No toca las órdenes ya creadas. */
export async function updateLabPrice(
  id: string,
  data: { price?: number; active?: boolean }
): Promise<{ error: string | null }> {
  try {
    const parsed = z
      .object({ price: z.number().int().min(0).optional(), active: z.boolean().optional() })
      .safeParse(data);
    if (!parsed.success) return { error: "Precio inválido" };
    const { supabase } = await getClinicId();
    const { error } = await supabase.from("lab_prices").update(parsed.data).eq("id", id);
    if (error) return { error: error.message };
    revalidatePath("/laboratorio");
    revalidatePath("/atenciones");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ─── ÓRDENES ─────────────────────────────────────────────────────────────────

/** Todas las órdenes activas (sin anuladas). */
export async function getLabOrders(filters?: {
  status?: LabStatus;
  lab_id?: string;
  onlyUnpaid?: boolean;
}): Promise<LabOrder[]> {
  try {
    const { supabase } = await getClinicId();

    let q = supabase
      .from("lab_orders")
      .select(
        `id, lab_id, patient_name, dentist_name, work_type, description,
         sent_date, due_date, received_date, installed_date,
         status, lab_cost, charged_to_patient, billing_month,
         lab_paid, lab_paid_at, voided_at, created_at,
         labs(name),
         lab_order_events(id, from_status, to_status, changed_by_name, note, created_at, stage, direction, event_date)`
      )
      .is("voided_at", null)
      .order("created_at", { ascending: false });

    if (filters?.status) q = q.eq("status", filters.status);
    if (filters?.lab_id) q = q.eq("lab_id", filters.lab_id);
    if (filters?.onlyUnpaid) q = q.eq("lab_paid", false);

    const { data, error } = await q;
    if (error) {
      console.warn("getLabOrders warning:", error.message);
      throw new Error(error.message);
    }

    // Categoría de cada orden: la de la atención que la creó (si existe)
    const ids = (data ?? []).map((o: any) => o.id);
    const catByOrder = new Map<string, TreatmentCategory>();
    const apptByOrder = new Map<string, any>();
    if (ids.length > 0) {
      const { data: appts, error: apptsErr } = await supabase
        .from("appointments_work")
        .select("lab_order_id, category, amount, paid_amount, lab_cost, payment_plan, voided_at")
        .in("lab_order_id", ids);
      if (apptsErr) throw new Error(apptsErr.message);
      for (const a of (appts ?? []) as any[]) {
        if (a.lab_order_id && a.category) catByOrder.set(a.lab_order_id, a.category);
        if (!a.voided_at) apptByOrder.set(a.lab_order_id, a);
      }
    }

    const today = todayCL();
    return (data ?? []).map((o: any) => {
      const events = ((o.lab_order_events ?? []) as LabOrderEvent[]).sort(
        (a, b) =>
          (a.event_date ?? a.created_at.slice(0, 10)).localeCompare(b.event_date ?? b.created_at.slice(0, 10)) ||
          a.created_at.localeCompare(b.created_at)
      );
      const appt = apptByOrder.get(o.id);
      const saldo = appt ? appt.amount - appt.paid_amount : 0;
      const cuota = appt
        ? proximaCuota(
            leerPlan(appt.payment_plan, appt.amount, appt.lab_cost ?? 0),
            appt.paid_amount,
            events.map((e) => e.stage ?? "")
          )
        : null;
      return {
      ...o,
      category: catByOrder.get(o.id) ?? guessCategory(o.work_type),
      lab_name: o.labs?.name ?? null,
      labs: undefined,
      events,
      lab_order_events: undefined,
      ...atrasoLab(o, events, today),
      cobro:
        saldo > 0
          ? { saldo, cuota: cuota?.label ?? null, falta: cuota?.falta ?? saldo, ahora: cuota?.ahora ?? false }
          : null,
      };
    });
  } catch (err) {
    console.warn("getLabOrders error:", err);
    throw err;
  }
}

export async function createLabOrder(
  formData: FormData
): Promise<{ error: string | null }> {
  try {
    const raw = Object.fromEntries(formData.entries());
    const parsed = orderSchema.safeParse(raw);
    if (!parsed.success) return { error: parsed.error.errors[0].message };

    const { supabase, clinic_id, user_id } = await getClinicId();
    const { error } = await supabase.from("lab_orders").insert({
      clinic_id,
      created_by: user_id,
      lab_id: parsed.data.lab_id,
      patient_name: parsed.data.patient_name.trim(),
      dentist_name: parsed.data.dentist_name.trim(),
      work_type: parsed.data.work_type.trim(),
      description: parsed.data.description?.trim() || null,
      sent_date: parsed.data.sent_date,
      due_date: parsed.data.due_date || null,
      lab_cost: parsed.data.lab_cost,
      charged_to_patient: parsed.data.charged_to_patient,
      billing_month: parsed.data.billing_month
        ? monthToDate(parsed.data.billing_month)
        : null,
      status: "sent",
    });
    if (error) return { error: error.message };
    revalidatePath("/laboratorio");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function updateOrderStatus(
  id: string,
  formData: FormData
): Promise<{ error: string | null }> {
  try {
    const raw = Object.fromEntries(formData.entries());
    const parsed = statusSchema.safeParse(raw);
    if (!parsed.success) return { error: parsed.error.errors[0].message };

    const { supabase } = await getClinicId();
    const { error } = await supabase
      .from("lab_orders")
      .update({
        status: parsed.data.status,
        received_date: parsed.data.received_date || null,
        installed_date: parsed.data.installed_date || null,
      })
      .eq("id", id);
    if (error) return { error: error.message };
    revalidatePath("/laboratorio");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function voidLabOrder(
  id: string,
  reason: string
): Promise<{ error: string | null }> {
  try {
    if (!reason.trim()) return { error: "El motivo es obligatorio" };
    const { supabase } = await getClinicId();

    const [{ data: order, error: findErr }, { data: appt, error: apptErr }] = await Promise.all([
      supabase.from("lab_orders").select("id, lab_paid, voided_at").eq("id", id).single(),
      supabase
        .from("appointments_work")
        .select("id, lab_cost")
        .eq("lab_order_id", id)
        .is("voided_at", null)
        .gt("lab_cost", 0)
        .limit(1)
        .maybeSingle(),
    ]);
    if (findErr || !order) return { error: "Orden no encontrada" };
    if (apptErr) return { error: apptErr.message };
    if (order.voided_at) return { error: "Esta orden ya estaba anulada" };
    if (order.lab_paid) return { error: "Esta orden ya se le pagó al laboratorio. Primero anula ese pago." };
    if (appt) {
      return {
        error:
          "Esta orden viene de una atención. Para quitarla, entra a Atenciones, toca el lápiz y deja el costo de laboratorio en 0.",
      };
    }

    const { error } = await supabase
      .from("lab_orders")
      .update({ voided_at: new Date().toISOString(), void_reason: reason.trim() })
      .eq("id", id);
    if (error) return { error: error.message };
    revalidatePath("/laboratorio");
    revalidatePath("/dashboard");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ─── CUENTAS POR PAGAR ───────────────────────────────────────────────────────

/** Resumen de deuda agrupado por lab + mes de facturación. */
export async function getLabBillingSummary(): Promise<LabBillingSummary[]> {
  try {
    const orders = await getLabOrders({ onlyUnpaid: true });

    const map = new Map<string, LabBillingSummary>();

    for (const order of (orders ?? [])) {
      if (!order.billing_month || order.status === "cancelled") continue;
      const key = `${order.lab_id}__${order.billing_month}`;
      if (!map.has(key)) {
        map.set(key, {
          lab_id: order.lab_id,
          lab_name: order.lab_name ?? "Sin nombre",
          month: order.billing_month,
          total: 0,
          orders: [],
          already_paid: false,
        });
      }
      const summary = map.get(key)!;
      summary.total += order.lab_cost;
      summary.orders.push(order);
    }

    return Array.from(map.values()).sort((a, b) =>
      a.month < b.month ? -1 : 1
    );
  } catch (err) {
    console.warn("getLabBillingSummary error:", err);
    throw err;
  }
}

/**
 * Paga a un laboratorio las órdenes pendientes de un mes: crea el egreso en caja y
 * las marca como pagadas. Se puede pagar más de una vez el mismo mes (si después se
 * agregan órdenes): cada pago queda aparte y cubre solo lo que faltaba.
 */
export async function payLabMonth(data: {
  lab_id: string;
  month: string;      // "YYYY-MM-01"
  total: number;
  method: string;
  notes?: string;
}): Promise<{ error: string | null }> {
  try {
    const { supabase, clinic_id, user_id } = await getClinicId();

    const { data: due, error: dueErr } = await supabase
      .from("lab_orders")
      .select("id, lab_cost, labs(name)")
      .eq("lab_id", data.lab_id)
      .eq("billing_month", data.month)
      .eq("lab_paid", false)
      .is("voided_at", null)
      .neq("status", "cancelled");
    if (dueErr) return { error: dueErr.message };
    const orders = (due ?? []) as any[];
    const total = orders.reduce((t, o) => t + o.lab_cost, 0);
    if (orders.length === 0 || total <= 0) return { error: "No hay órdenes por pagar en ese mes" };
    if (total !== data.total) return { error: "Las órdenes cambiaron. Recarga la página y revisa el total." };

    // 1. Egreso en caja
    const { data: movement, error: movErr } = await supabase
      .from("cash_movements")
      .insert({
        clinic_id,
        created_by: user_id,
        date: todayCL(),
        type: "expense",
        amount: total,
        payment_method: data.method,
        description: `Pago laboratorio ${orders[0].labs?.name ?? ""} — ${data.month.substring(0, 7)}`.replace("  ", " "),
      })
      .select("id")
      .single();
    if (movErr) return { error: movErr.message };

    const undoCash = () =>
      supabase
        .from("cash_movements")
        .update({ voided_at: new Date().toISOString(), void_reason: "No se pudo completar el pago al laboratorio" })
        .eq("id", movement.id);

    // 2. Registrar el pago
    const { data: payment, error: payErr } = await supabase
      .from("lab_payments")
      .insert({
        clinic_id,
        lab_id: data.lab_id,
        month: data.month,
        total,
        method: data.method,
        notes: data.notes ?? null,
        cash_movement_id: movement.id,
        paid_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (payErr) {
      await undoCash();
      return { error: payErr.message };
    }

    // 3. Marcar esas órdenes como pagadas con este pago
    const { error: ordErr } = await supabase
      .from("lab_orders")
      .update({ lab_paid: true, lab_paid_at: new Date().toISOString(), lab_payment_id: payment.id })
      .in("id", orders.map((o) => o.id));
    if (ordErr) {
      await supabase.from("lab_payments").update({ voided_at: new Date().toISOString() }).eq("id", payment.id);
      await undoCash();
      return { error: ordErr.message };
    }

    revalidatePath("/laboratorio");
    revalidatePath("/caja");
    revalidatePath("/dashboard");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Anula un pago a laboratorio: se anula el egreso y sus órdenes vuelven a quedar por pagar. */
export async function voidLabPayment(id: string, reason: string): Promise<{ error: string | null }> {
  try {
    if (!reason.trim()) return { error: "El motivo es obligatorio" };
    const { supabase } = await getClinicId();
    const { data: p, error } = await supabase
      .from("lab_payments")
      .select("id, lab_id, month, cash_movement_id, voided_at")
      .eq("id", id)
      .single();
    if (error || !p) return { error: "Pago no encontrado" };
    if (p.voided_at) return { error: "Este pago ya estaba anulado" };

    // Órdenes de este pago. Los pagos antiguos no guardaban el vínculo: se usan las del mes sin vínculo.
    const { data: linked, error: linkErr } = await supabase.from("lab_orders").select("id").eq("lab_payment_id", id);
    if (linkErr) return { error: linkErr.message };
    const back = { lab_paid: false, lab_paid_at: null, lab_payment_id: null };
    const { error: ordErr } = linked && linked.length > 0
      ? await supabase.from("lab_orders").update(back).eq("lab_payment_id", id)
      : await supabase
          .from("lab_orders")
          .update(back)
          .eq("lab_id", p.lab_id)
          .eq("billing_month", p.month)
          .eq("lab_paid", true)
          .is("lab_payment_id", null);
    if (ordErr) return { error: ordErr.message };

    const now = new Date().toISOString();
    const { error: payErr } = await supabase.from("lab_payments").update({ voided_at: now }).eq("id", id);
    if (payErr) return { error: payErr.message };
    if (p.cash_movement_id) {
      const { error: movErr } = await supabase
        .from("cash_movements")
        .update({ voided_at: now, void_reason: reason.trim() })
        .eq("id", p.cash_movement_id);
      if (movErr) return { error: movErr.message };
    }
    revalidatePath("/laboratorio");
    revalidatePath("/caja");
    revalidatePath("/dashboard");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Registra una ida o vuelta del trabajo (envío al laboratorio, recepción,
 * instalación) con su etapa y la fecha real. Actualiza el estado de la orden.
 */
export async function registerLabStep(data: {
  order_id: string;
  stage: string;
  direction: "sent" | "received" | "installed" | "other";
  event_date: string;
  note?: string;
}): Promise<{ error: string | null }> {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.event_date)) return { error: "Fecha inválida" };
    if (!data.stage.trim()) return { error: "Elige el movimiento" };
    const { supabase } = await getClinicId();
    const { error } = await supabase.rpc("register_lab_step", {
      p_order_id: data.order_id,
      p_stage: data.stage.trim(),
      p_direction: data.direction,
      p_event_date: data.event_date,
      p_note: data.note?.trim() || null,
    });
    if (error) return { error: error.message };
    revalidatePath("/laboratorio");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Para órdenes creadas a mano (sin atención): deduce el tratamiento por el nombre. */
function guessCategory(workType: string | null): TreatmentCategory {
  const t = (workType ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/implant|corona sobre|pilar/.test(t)) return "implant";
  if (/protesis|protsis|placa|valplast|flexible|acrilic|metalic|rodete|enfilado/.test(t)) return "prosthesis";
  if (/endodon|retratamiento/.test(t)) return "endodontics";
  if (/ortodon|bracket|contencion|retenedor|alineador/.test(t)) return "orthodontics";
  if (/carilla|blanqueamiento|estetic/.test(t)) return "aesthetics";
  return "general";
}
