"use server";

import { getClinicId } from "@/lib/supabase/clinic";
import { cardFee } from "@/lib/card-fee";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { PATIENT_INCOME_CATEGORY } from "@/lib/caja";
import { leerPlan, type Cuota } from "@/lib/cuotas";
import {
  computeDentistPay,
  computeClinicProfit,
  effectivePayMode,
  completingPaymentId,
  dentistShareOfPayment,
  type PayMode,
  type DentistPayDefaults,
} from "@/lib/dentist-pay";

// ─── Tipos ───────────────────────────────────────────────────────────────────

export type PaymentStatus = "pending" | "partial" | "paid";

export type TreatmentCategory =
  | "general"
  | "prosthesis"
  | "implant"
  | "orthodontics"
  | "endodontics"
  | "aesthetics";

/** Categorías que usan el selector de tratamientos (botones rápidos, letras, varios por visita). */
export type PickerCategory = Exclude<TreatmentCategory, "prosthesis" | "implant">;

export type AppointmentPayment = {
  id: string;
  date: string;
  amount: number;
  payment_method: string;
  description: string;
  /** Parte de este pago que le toca a la doctora (se liquida en el mes del pago) */
  dentist_share: number;
  /** Comisión de la máquina de este pago (débito/crédito) */
  card_fee: number;
};

/** Fecha de hoy en Chile (YYYY-MM-DD), no en UTC. */
function todayCL() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
}

export type TreatmentItem = {
  id: string;
  name: string;
  default_price: number;
  active: boolean;
  category: TreatmentCategory;
  material: string | null;
  extension: string | null;
  lab_cost: number;
};

export type Appointment = {
  id: string;
  date: string;
  patient_id: string;
  patient_name?: string;
  dentist_id: string;
  dentist_name?: string;
  treatment_id: string | null;
  treatment_name?: string;
  description: string;
  amount: number;
  paid_amount: number;
  payment_status: PaymentStatus;
  voided_at: string | null;
  created_at: string;
  category: TreatmentCategory;
  lab_cost: number;
  supplies_cost: number;
  dentist_pay_mode: PayMode | null;
  dentist_pct: number | null;
  dentist_fixed: number | null;
  crown_qty: number | null;
  lab_order_id: string | null;
  patient_phone?: string | null;
  /** Cuotas acordadas (prótesis); null si no se han armado */
  payment_plan: Cuota[] | null;
  /** Abonos registrados en caja (con fecha) */
  payments: AppointmentPayment[];
  /** Calculados */
  effective_pay_mode: PayMode;
  dentist_pay: number;
  clinic_profit: number;
  /** % y base de comisión que se aplican (de la atención o, si no tiene, del dentista) */
  pct_effective: number;
  commission_base: "gross" | "net";
  /** Reparto sobre lo que el paciente YA pagó (igual que en Liquidaciones) */
  paid_dentist_pay: number;
  /** Lo que deja la atención completa a la clínica: valor - doctora - lab - insumos - máquina (hasta ahora) */
  clinic_total: number;
  /** Comisión de la máquina por los abonos con débito/crédito (ya descontada de paid_clinic_share) */
  card_fee: number;
  paid_clinic_share: number;
};

// ─── Validaciones ────────────────────────────────────────────────────────────

const appointmentSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
  patient_id: z.string().uuid("Paciente obligatorio"),
  dentist_id: z.string().uuid("Dentista obligatorio"),
  treatment_id: z.string().uuid().optional().or(z.literal("")),
  description: z.string().min(1, "Descripción obligatoria").max(250),
  amount: z.coerce.number().int().min(0, "Monto inválido"),
  paid_amount: z.coerce.number().int().min(0, "Monto pagado inválido"),
  payment_method: z.enum(["cash", "transfer", "debit", "credit", "other"]).optional().or(z.literal("")),
  category: z.enum(["general", "prosthesis", "implant", "orthodontics", "endodontics", "aesthetics"]).default("general"),
  crown_qty: z.coerce.number().int().min(0).optional(),
  /** Laboratorio elegido (vacío = el habitual) y trabajo de su lista de precios */
  lab_id: z.string().uuid("Laboratorio inválido").optional().or(z.literal("")),
  lab_work: z.string().max(200).optional(),
  lab_cost: z.coerce.number().int().min(0, "Costo laboratorio inválido").default(0),
  supplies_cost: z.coerce.number().int().min(0, "Costo insumos inválido").default(0),
  dentist_pay_mode: z.enum(["commission", "fixed"]).optional().or(z.literal("")),
  dentist_pct: z.coerce.number().min(0, "Mínimo 0%").max(100, "Máximo 100%").optional(),
  dentist_fixed: z.coerce.number().int().min(0, "Pago fijo inválido").optional(),
  /** Cuotas (JSON), solo prótesis */
  payment_plan: z.string().max(2000).optional(),
});

/** Cuotas que vienen del formulario, cuadradas con el valor (null si no hay o no es prótesis). */
function planFromForm(d: { category: string; payment_plan?: string; lab_cost: number }, amount: number): Cuota[] | null {
  if (d.category !== "prosthesis" || !d.payment_plan) return null;
  try {
    return leerPlan(JSON.parse(d.payment_plan), amount, d.lab_cost);
  } catch {
    return null;
  }
}

// ─── Helper ───────────────────────────────────────────────────────────────────


// ─── Consultas ───────────────────────────────────────────────────────────────

export async function getTreatmentsCatalog(): Promise<TreatmentItem[]> {
  try {
    const { supabase } = await getClinicId();
    const { data, error } = await supabase
      .from("treatments_catalog")
      .select("id, name, default_price, active, category, material, extension, lab_cost")
      .eq("active", true)
      .order("name");

    if (error) {
      console.warn("getTreatmentsCatalog warning:", error.message);
      throw new Error(error.message);
    }
    return (data ?? []).map((t: any) => ({
      ...t,
      category: t.category ?? "general",
      lab_cost: t.lab_cost ?? 0,
    }));
  } catch (err) {
    console.warn("getTreatmentsCatalog error:", err);
    throw err;
  }
}

export async function getAppointments(filters?: {
  date?: string;
  dentist_id?: string;
  patient_id?: string;
  payment_status?: string;
  /** Rango de fechas: desde (incluida) y hasta (excluida), YYYY-MM-DD */
  from?: string;
  to?: string;
}): Promise<Appointment[]> {
  try {
    const { supabase } = await getClinicId();
    let q = supabase
      .from("appointments_work")
      .select(
        `id, date, patient_id, dentist_id, treatment_id, description,
         amount, paid_amount, payment_status, voided_at, created_at,
         category, lab_cost, supplies_cost, dentist_pay_mode, dentist_pct, dentist_fixed, crown_qty, lab_order_id, payment_plan,
         cash_movements(id, date, amount, payment_method, description, voided_at, type),
         patients(full_name, phone),
         dentists(full_name, pay_mode, fixed_fee, commission_pct, commission_base),
         treatments_catalog(name)`
      )
      .is("voided_at", null)
      .order("date", { ascending: false })
      .order("created_at", { ascending: false });

    if (filters?.date) q = q.eq("date", filters.date);
    if (filters?.dentist_id) q = q.eq("dentist_id", filters.dentist_id);
    if (filters?.patient_id) q = q.eq("patient_id", filters.patient_id);
    if (filters?.payment_status) q = q.eq("payment_status", filters.payment_status);
    if (filters?.from) q = q.gte("date", filters.from);
    if (filters?.to) q = q.lt("date", filters.to);

    const { data, error } = await q;
    if (error) {
      console.warn("getAppointments warning:", error.message);
      throw new Error(error.message);
    }

    return (data ?? []).map((a: any) => {
      const d = {
        pay_mode: a.dentists?.pay_mode ?? "commission",
        fixed_fee: a.dentists?.fixed_fee ?? null,
        commission_pct: Number(a.dentists?.commission_pct ?? 0),
        commission_base: a.dentists?.commission_base ?? "gross",
      };
      const costs = {
        base: a.amount,
        lab_cost: a.lab_cost ?? 0,
        supplies_cost: a.supplies_cost ?? 0,
        dentist_pay_mode: a.dentist_pay_mode,
        dentist_pct: a.dentist_pct != null ? Number(a.dentist_pct) : null,
        dentist_fixed: a.dentist_fixed,
      };
      const dentist_pay = computeDentistPay(costs, d);
      // Cada pago le da a la doctora su parte proporcional (igual que en Liquidaciones)
      const incomes = ((a.cash_movements ?? []) as any[]).filter((m) => !m.voided_at && m.type === "income");
      const completingId = completingPaymentId(incomes, a.amount);
      const payments = incomes
        .map((m) => ({
          id: m.id,
          date: m.date,
          amount: m.amount,
          payment_method: m.payment_method,
          description: m.description,
          // Prótesis: la doctora recibe todo con el pago que la termina de pagar; lo demás, proporcional
          dentist_share: dentistShareOfPayment({
            category: a.category ?? "general",
            paymentId: m.id,
            payment: m.amount,
            appointmentAmount: a.amount,
            dentistTotal: dentist_pay,
            completingId,
          }),
          card_fee: cardFee(m.amount, m.payment_method),
        }))
        .sort((x, y) => x.date.localeCompare(y.date));
      const paid_dentist_pay = payments.reduce((s, p) => s + p.dentist_share, 0);
      const card_fee = payments.reduce((s, p) => s + p.card_fee, 0);
      return {
      ...a,
      category: a.category ?? "general",
      lab_cost: a.lab_cost ?? 0,
      supplies_cost: a.supplies_cost ?? 0,
      dentist_pct: costs.dentist_pct,
      payment_plan: leerPlan(a.payment_plan, a.amount, a.lab_cost ?? 0),
      payments,
      cash_movements: undefined,
      effective_pay_mode: effectivePayMode(costs, d),
      dentist_pay,
      clinic_profit: computeClinicProfit(a.amount, costs.lab_cost, costs.supplies_cost, dentist_pay),
      pct_effective: Number(costs.dentist_pct ?? d.commission_pct ?? 0),
      commission_base: d.commission_base === "net" ? "net" : "gross",
      paid_dentist_pay,
      card_fee,
      clinic_total: computeClinicProfit(a.amount, costs.lab_cost, costs.supplies_cost, dentist_pay) - card_fee,
      paid_clinic_share:
        computeClinicProfit(a.paid_amount, costs.lab_cost, costs.supplies_cost, paid_dentist_pay) - card_fee,
      patient_name: a.patients?.full_name ?? "Paciente",
      patient_phone: a.patients?.phone ?? null,
      dentist_name: a.dentists?.full_name ?? "Dentista",
      treatment_name: a.treatments_catalog?.name ?? null,
      patients: undefined,
      dentists: undefined,
      treatments_catalog: undefined,
      };
    });
  } catch (err) {
    console.warn("getAppointments error:", err);
    throw err;
  }
}

// ─── Mutaciones ──────────────────────────────────────────────────────────────

const cartItemSchema = z.object({
  treatment_id: z.string().uuid().nullable().optional(),
  description: z.string().trim().min(1, "Cada tratamiento necesita una descripción").max(250),
  amount: z.coerce.number().int().min(0, "Monto inválido"),
});

function statusFor(amount: number, paid: number): PaymentStatus {
  if (paid >= amount && amount > 0) return "paid";
  if (paid > 0) return "partial";
  return "pending";
}

type Supa = Awaited<ReturnType<typeof getClinicId>>["supabase"];

/** Categoría de Caja para los pagos de pacientes (se crea sola la primera vez). */
async function patientIncomeCategoryId(supabase: Supa, clinic_id: string): Promise<string | null> {
  const { data } = await supabase
    .from("cash_categories")
    .select("id")
    .eq("clinic_id", clinic_id)
    .eq("type", "income")
    .ilike("name", PATIENT_INCOME_CATEGORY)
    .limit(1)
    .maybeSingle();
  if (data) return data.id;
  const { data: created } = await supabase
    .from("cash_categories")
    .insert({ clinic_id, name: PATIENT_INCOME_CATEGORY, type: "income" })
    .select("id")
    .single();
  return created?.id ?? null;
}

/**
 * ¿Al doctor ya se le pagó su parte por estos abonos? Devuelve el aviso, o null si se puede anular.
 * Anularlos dejaría al doctor con plata de un pago que ya no existe.
 */
async function alreadyPaidToDentist(supabase: Supa, filter: { movement?: string; appointment?: string }) {
  let q = supabase
    .from("dentist_payout_items")
    .select("id, dentist_payouts!inner(date, voided_at, dentists(full_name))")
    .is("dentist_payouts.voided_at", null)
    .limit(1);
  q = filter.movement ? q.eq("income_movement_id", filter.movement) : q.eq("appointment_id", filter.appointment!);
  const { data, error } = await q;
  if (error) return error.message;
  const hit = (data ?? [])[0] as any;
  if (!hit) return null;
  const p = hit.dentist_payouts;
  const [, m, d] = String(p?.date ?? "").split("-");
  return `A ${p?.dentists?.full_name ?? "el doctor"} ya se le pagó su parte de esto el ${d}/${m}. Primero anula ese pago en Pago a doctores.`;
}

/**
 * Prótesis e implantes con costo de laboratorio: crea (o actualiza) la orden
 * de laboratorio vinculada, para no tener que anotarla dos veces.
 * Si la orden ya fue pagada al laboratorio, no se toca.
 */
async function syncLabOrder(
  supabase: Supa,
  ctx: { clinic_id: string; user_id: string },
  appt: {
    id: string;
    lab_order_id: string | null;
    category: string;
    lab_cost: number;
    amount: number;
    description: string;
    date: string;
    patient_id: string;
    dentist_id: string;
    treatment_id: string | null;
    lab_id?: string | null;
    lab_work?: string | null;
  }
) {
  try {
    const needsOrder = (appt.category === "prosthesis" || appt.category === "implant") && appt.lab_cost > 0;

    if (appt.lab_order_id) {
      const { data: order } = await supabase
        .from("lab_orders")
        .select("id, lab_paid, voided_at")
        .eq("id", appt.lab_order_id)
        .maybeSingle();
      if (!order || order.lab_paid) return;
      // Orden anulada: ya no sirve; si el trabajo sigue teniendo costo, se crea una nueva
      if (order.voided_at) return syncLabOrder(supabase, ctx, { ...appt, lab_order_id: null });
      if (!needsOrder) {
        await supabase
          .from("lab_orders")
          .update({ voided_at: new Date().toISOString(), void_reason: "Atención sin costo de laboratorio" })
          .eq("id", order.id);
        await supabase.from("appointments_work").update({ lab_order_id: null }).eq("id", appt.id);
        return;
      }
    } else if (!needsOrder) {
      return;
    }

    const [{ data: patient }, { data: dentist }] = await Promise.all([
      supabase.from("patients").select("full_name").eq("id", appt.patient_id).maybeSingle(),
      supabase.from("dentists").select("full_name").eq("id", appt.dentist_id).maybeSingle(),
    ]);
    const fields = {
      patient_name: patient?.full_name ?? "Paciente",
      dentist_name: dentist?.full_name ?? "Dentista",
      work_type: appt.description,
      lab_cost: appt.lab_cost,
      charged_to_patient: appt.amount,
      billing_month: `${appt.date.slice(0, 7)}-01`,
      ...(appt.lab_work ? { description: appt.lab_work } : {}),
    };

    if (appt.lab_order_id) {
      await supabase
        .from("lab_orders")
        .update(appt.lab_id ? { ...fields, lab_id: appt.lab_id } : fields)
        .eq("id", appt.lab_order_id);
      return;
    }

    // Laboratorio: el elegido; si no, el del catálogo; si no, Ovident (implantes) o Loreto (prótesis)
    let lab_id: string | null = appt.lab_id || null;
    if (!lab_id && appt.treatment_id) {
      const { data: t } = await supabase
        .from("treatments_catalog")
        .select("lab_id")
        .eq("id", appt.treatment_id)
        .maybeSingle();
      lab_id = t?.lab_id ?? null;
    }
    if (!lab_id) {
      const { data: labs } = await supabase
        .from("labs")
        .select("id, name")
        .eq("active", true)
        .order("created_at");
      // Coronas de implantes: Ovident. Prótesis: Loreto González.
      const preferred = appt.category === "implant" ? /ovident/i : /loret/i;
      lab_id = labs?.find((l: any) => preferred.test(l.name))?.id ?? labs?.[0]?.id ?? null;
    }
    if (!lab_id) return;

    const { data: created } = await supabase
      .from("lab_orders")
      .insert({
        clinic_id: ctx.clinic_id,
        created_by: ctx.user_id,
        lab_id,
        ...fields,
        sent_date: appt.date,
        status: "draft",
      })
      .select("id")
      .single();
    if (created) {
      await supabase.from("appointments_work").update({ lab_order_id: created.id }).eq("id", appt.id);
    }
  } catch (err) {
    // La atención ya quedó guardada; la orden se puede crear a mano en Laboratorio.
    console.warn("syncLabOrder error:", err);
  }
}

/**
 * Junta los tratamientos de una visita en una sola descripción.
 * Iguales se agrupan: "Exodoncia s.c" ×2 → "2 × Exodoncia s.c".
 * Distintos se unen con "+": "Limpieza + Destartraje".
 */
function describeVisit(items: { description: string }[]): string {
  const counts = new Map<string, number>();
  for (const i of items) {
    const name = i.description.trim();
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name)).join(" + ");
}

/**
 * Registra una atención. En General y Ortodoncia se pueden enviar varios
 * tratamientos de la misma visita (campo "items", JSON): se guardan como UNA
 * sola atención, con el total de la visita y los tratamientos en la descripción.
 */
export async function createAppointment(
  formData: FormData
): Promise<{ error: string | null }> {
  try {
    const raw = Object.fromEntries(formData.entries());
    const parsed = appointmentSchema.safeParse(raw);
    if (!parsed.success) return { error: parsed.error.errors[0].message };
    const d = parsed.data;

    // Tratamientos de la visita (1 o varios)
    let items: z.infer<typeof cartItemSchema>[] = [
      { treatment_id: d.treatment_id || null, description: d.description, amount: d.amount },
    ];
    if (typeof raw.items === "string" && raw.items.trim()) {
      const list = z.array(cartItemSchema).min(1, "Agrega al menos un tratamiento").safeParse(JSON.parse(raw.items));
      if (!list.success) return { error: list.error.errors[0].message };
      items = list.data;
      // Una visita = una atención (aunque tenga varios tratamientos)
      if (items.length > 1) {
        const ids = [...new Set(items.map((i) => i.treatment_id || null))];
        items = [
          {
            treatment_id: ids.length === 1 ? ids[0] : null,
            description: describeVisit(items),
            amount: items.reduce((sum, i) => sum + i.amount, 0),
          },
        ];
      }
    }

    const total = items.reduce((sum, i) => sum + i.amount, 0);
    let remainingPaid = Math.min(d.paid_amount, total);
    if (remainingPaid > 0 && !d.payment_method) {
      return { error: "Indica el medio de pago del abono inicial" };
    }

    const { supabase, clinic_id, user_id } = await getClinicId();

    const category_id = await patientIncomeCategoryId(supabase, clinic_id);

    for (const [index, item] of items.entries()) {
      const paid_amount = Math.min(remainingPaid, item.amount);
      remainingPaid -= paid_amount;
      // Laboratorio e insumos se asignan al primer tratamiento de la visita
      const lab_cost = index === 0 ? d.lab_cost : 0;
      const supplies_cost = index === 0 ? d.supplies_cost : 0;

      const { data: appt, error: apptError } = await supabase
        .from("appointments_work")
        .insert({
          clinic_id,
          created_by: user_id,
          date: d.date,
          patient_id: d.patient_id,
          dentist_id: d.dentist_id,
          treatment_id: item.treatment_id || null,
          description: item.description.trim(),
          amount: item.amount,
          paid_amount,
          payment_status: statusFor(item.amount, paid_amount),
          category: d.category,
          lab_cost,
          supplies_cost,
          dentist_pay_mode: d.dentist_pay_mode || null,
          dentist_pct: d.dentist_pay_mode === "commission" ? d.dentist_pct ?? null : null,
          dentist_fixed: d.dentist_pay_mode === "fixed" ? d.dentist_fixed ?? null : null,
          crown_qty: d.category === "implant" || d.category === "prosthesis" ? d.crown_qty ?? null : null,
          payment_plan: planFromForm(d, item.amount),
        })
        .select("id")
        .single();

      if (apptError) {
        return {
          error:
            index === 0
              ? apptError.message
              : `Se guardaron ${index} de ${items.length} tratamientos. Error en "${item.description}": ${apptError.message}`,
        };
      }

      if (paid_amount > 0 && d.payment_method) {
        const { error: payErr } = await supabase.from("cash_movements").insert({
          clinic_id,
          created_by: user_id,
          date: d.date,
          type: "income",
          category_id,
          amount: paid_amount,
          payment_method: d.payment_method,
          description: `Abono inicial — ${item.description.trim()}`,
          appointment_id: appt.id,
        });
        if (payErr) {
          // Nunca dejar una atención "Pagada" sin la plata en Caja
          await supabase
            .from("appointments_work")
            .update({ paid_amount: 0, payment_status: statusFor(item.amount, 0) })
            .eq("id", appt.id);
          revalidatePath("/atenciones");
          return {
            error: `La atención quedó guardada, pero SIN el pago (${payErr.message}). Cierra esta ventana y regístralo con "Abonar"; no la crees de nuevo.`,
          };
        }
      }

      await syncLabOrder(supabase, { clinic_id, user_id }, {
        id: appt.id,
        lab_order_id: null,
        category: d.category,
        lab_cost,
        amount: item.amount,
        description: item.description.trim(),
        date: d.date,
        patient_id: d.patient_id,
        dentist_id: d.dentist_id,
        treatment_id: item.treatment_id || null,
        lab_id: d.lab_id || null,
        lab_work: d.lab_work?.trim() || null,
      });
    }

    revalidatePath("/atenciones");
    revalidatePath("/caja");
    revalidatePath("/laboratorio");
    revalidatePath("/pacientes");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function registerAppointmentPayment(data: {
  appointment_id: string;
  amount: number;
  payment_method: string;
  date?: string;
}): Promise<{ error: string | null }> {
  try {
    if (data.amount <= 0) return { error: "El monto debe ser mayor a 0" };
    const payDate = data.date && /^\d{4}-\d{2}-\d{2}$/.test(data.date) ? data.date : todayCL();

    const { supabase, clinic_id, user_id } = await getClinicId();

    const { data: appt, error: findError } = await supabase
      .from("appointments_work")
      .select("id, amount, paid_amount, description, date")
      .eq("id", data.appointment_id)
      .single();

    if (findError || !appt) return { error: "Atención no encontrada" };

    const pending = appt.amount - appt.paid_amount;
    if (data.amount > pending) {
      return { error: `El abono supera el saldo pendiente (${pending.toLocaleString("es-CL")})` };
    }
    const newPaid = appt.paid_amount + data.amount;
    let payment_status: PaymentStatus = "partial";
    if (newPaid >= appt.amount) payment_status = "paid";

    // Primero la caja: si falla, la atención no cambia
    const category_id = await patientIncomeCategoryId(supabase, clinic_id);
    const { data: mov, error: movError } = await supabase
      .from("cash_movements")
      .insert({
        clinic_id,
        created_by: user_id,
        date: payDate,
        type: "income",
        category_id,
        amount: data.amount,
        payment_method: data.payment_method,
        description: `Abono atención — ${appt.description}`,
        appointment_id: appt.id,
      })
      .select("id")
      .single();
    if (movError || !mov) return { error: movError?.message ?? "No se pudo registrar en la caja" };

    const { error: updError } = await supabase
      .from("appointments_work")
      .update({ paid_amount: newPaid, payment_status })
      .eq("id", appt.id);
    if (updError) {
      await supabase
        .from("cash_movements")
        .update({ voided_at: new Date().toISOString(), void_reason: "No se pudo actualizar la atención" })
        .eq("id", mov.id);
      return { error: updError.message };
    }

    revalidatePath("/atenciones");
    revalidatePath("/caja");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

const appointmentUpdateSchema = appointmentSchema.omit({ paid_amount: true, payment_method: true });

/**
 * Lo que ya se pagó no puede cambiar en silencio: si al laboratorio o al doctor ya se le
 * pagó y la edición cambia ese monto, se avisa y primero hay que anular ese pago.
 */
async function lockedByPayments(
  supabase: Supa,
  old: any,
  next: z.infer<typeof appointmentUpdateSchema>
): Promise<string | null> {
  const usesLab = (c: string) => c === "prosthesis" || c === "implant";

  if (old.lab_order_id && (next.lab_cost !== (old.lab_cost ?? 0) || (usesLab(old.category) && !usesLab(next.category)))) {
    const { data: order, error } = await supabase
      .from("lab_orders")
      .select("lab_paid, voided_at")
      .eq("id", old.lab_order_id)
      .maybeSingle();
    if (error) return error.message;
    if (order?.lab_paid && !order.voided_at) {
      return "Este trabajo ya se le pagó al laboratorio, por eso no se puede cambiar su costo. Primero anula ese pago en Laboratorio.";
    }
  }

  const sameDentist = next.dentist_id === old.dentist_id;
  const { data: dentists, error } = await supabase
    .from("dentists")
    .select("id, commission_pct, commission_base, pay_mode, fixed_fee")
    .in("id", [old.dentist_id, next.dentist_id]);
  if (error) return error.message;
  const defaults = (id: string): DentistPayDefaults => {
    const d = (dentists ?? []).find((x: any) => x.id === id) as any;
    return {
      pay_mode: d?.pay_mode ?? "commission",
      fixed_fee: d?.fixed_fee ?? null,
      commission_pct: Number(d?.commission_pct ?? 0),
      commission_base: d?.commission_base ?? "gross",
    };
  };
  const before = computeDentistPay(
    {
      base: old.amount,
      lab_cost: old.lab_cost ?? 0,
      supplies_cost: old.supplies_cost ?? 0,
      dentist_pay_mode: old.dentist_pay_mode,
      dentist_pct: old.dentist_pct != null ? Number(old.dentist_pct) : null,
      dentist_fixed: old.dentist_fixed,
    },
    defaults(old.dentist_id)
  );
  const mode = next.dentist_pay_mode || null;
  const after = computeDentistPay(
    {
      base: next.amount,
      lab_cost: next.lab_cost,
      supplies_cost: next.supplies_cost,
      dentist_pay_mode: mode,
      dentist_pct: mode === "commission" ? next.dentist_pct ?? null : null,
      dentist_fixed: mode === "fixed" ? next.dentist_fixed ?? null : null,
    },
    defaults(next.dentist_id)
  );
  const samePay =
    sameDentist &&
    before === after &&
    next.amount === old.amount &&
    (next.category === "prosthesis") === (old.category === "prosthesis");
  return samePay ? null : alreadyPaidToDentist(supabase, { appointment: old.id });
}

/**
 * Edita una atención ya registrada (datos, valor, costos y pago al dentista).
 * Los abonos NO se tocan aquí: se registran con "Abonar".
 */
export async function updateAppointment(
  id: string,
  formData: FormData
): Promise<{ error: string | null }> {
  try {
    const raw = Object.fromEntries(formData.entries());
    const parsed = appointmentUpdateSchema.safeParse(raw);
    if (!parsed.success) return { error: parsed.error.errors[0].message };

    const { supabase, clinic_id, user_id } = await getClinicId();

    const { data: appt, error: findError } = await supabase
      .from("appointments_work")
      .select(
        `id, paid_amount, lab_order_id, amount, dentist_id, category, lab_cost, supplies_cost,
         dentist_pay_mode, dentist_pct, dentist_fixed`
      )
      .eq("id", id)
      .single();
    if (findError || !appt) return { error: "Atención no encontrada" };

    const locked = await lockedByPayments(supabase, appt, parsed.data);
    if (locked) return { error: locked };

    const amount = parsed.data.amount;
    if (amount < appt.paid_amount) {
      return {
        error: `El valor no puede ser menor a lo ya cobrado (${appt.paid_amount.toLocaleString("es-CL")})`,
      };
    }
    let payment_status: PaymentStatus = "pending";
    if (appt.paid_amount >= amount && amount > 0) payment_status = "paid";
    else if (appt.paid_amount > 0) payment_status = "partial";

    const { error } = await supabase
      .from("appointments_work")
      .update({
        date: parsed.data.date,
        patient_id: parsed.data.patient_id,
        dentist_id: parsed.data.dentist_id,
        treatment_id: parsed.data.treatment_id || null,
        description: parsed.data.description.trim(),
        amount,
        payment_status,
        category: parsed.data.category,
        lab_cost: parsed.data.lab_cost,
        supplies_cost: parsed.data.supplies_cost,
        dentist_pay_mode: parsed.data.dentist_pay_mode || null,
        dentist_pct:
          parsed.data.dentist_pay_mode === "commission" ? parsed.data.dentist_pct ?? null : null,
        dentist_fixed:
          parsed.data.dentist_pay_mode === "fixed" ? parsed.data.dentist_fixed ?? null : null,
        crown_qty:
          parsed.data.category === "implant" || parsed.data.category === "prosthesis"
            ? parsed.data.crown_qty ?? null
            : null,
        payment_plan: planFromForm(parsed.data, amount),
      })
      .eq("id", id);

    if (error) return { error: error.message };

    await syncLabOrder(supabase, { clinic_id, user_id }, {
      id,
      lab_order_id: appt.lab_order_id ?? null,
      category: parsed.data.category,
      lab_cost: parsed.data.lab_cost,
      amount,
      description: parsed.data.description.trim(),
      date: parsed.data.date,
      patient_id: parsed.data.patient_id,
      dentist_id: parsed.data.dentist_id,
      treatment_id: parsed.data.treatment_id || null,
      lab_id: parsed.data.lab_id || null,
      lab_work: parsed.data.lab_work?.trim() || null,
    });

    revalidatePath("/atenciones");
    revalidatePath("/liquidaciones");
    revalidatePath("/laboratorio");
    revalidatePath("/pacientes");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function voidAppointment(
  id: string,
  reason: string
): Promise<{ error: string | null }> {
  try {
    if (!reason.trim()) return { error: "El motivo de anulación es obligatorio" };

    const { supabase } = await getClinicId();
    const now = new Date().toISOString();

    const paidOut = await alreadyPaidToDentist(supabase, { appointment: id });
    if (paidOut) return { error: paidOut };

    const { error } = await supabase
      .from("appointments_work")
      .update({
        voided_at: now,
        void_reason: reason.trim(),
      })
      .eq("id", id);

    if (error) return { error: error.message };

    // Anular movimientos asociados en caja
    const { error: movsErr } = await supabase
      .from("cash_movements")
      .update({
        voided_at: now,
        void_reason: `Anulación de atención asociada: ${reason.trim()}`,
      })
      .eq("appointment_id", id)
      .is("voided_at", null);
    if (movsErr) return { error: `La atención se anuló, pero sus pagos siguen en Caja: ${movsErr.message}` };

    // Anular la orden de laboratorio vinculada si aún no se le pagó al laboratorio
    const { data: appt } = await supabase
      .from("appointments_work")
      .select("lab_order_id")
      .eq("id", id)
      .maybeSingle();
    if (appt?.lab_order_id) {
      await supabase
        .from("lab_orders")
        .update({ voided_at: now, void_reason: `Atención anulada: ${reason.trim()}` })
        .eq("id", appt.lab_order_id)
        .eq("lab_paid", false)
        .is("voided_at", null);
    }

    revalidatePath("/atenciones");
    revalidatePath("/caja");
    revalidatePath("/laboratorio");
    revalidatePath("/pacientes");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Anula un abono mal registrado: el movimiento de caja queda anulado (con motivo)
 * y se descuenta de lo cobrado en la atención. Luego se puede registrar el abono correcto.
 */
export async function voidAppointmentPayment(
  movement_id: string,
  reason: string
): Promise<{ error: string | null }> {
  try {
    if (!reason.trim()) return { error: "El motivo es obligatorio" };
    const { supabase } = await getClinicId();

    const { data: mov, error: movError } = await supabase
      .from("cash_movements")
      .select("id, amount, appointment_id, voided_at, type")
      .eq("id", movement_id)
      .single();
    if (movError || !mov) return { error: "Abono no encontrado" };
    if (mov.voided_at) return { error: "Este abono ya estaba anulado" };
    if (!mov.appointment_id || mov.type !== "income") return { error: "El movimiento no es un abono de atención" };

    const { data: appt } = await supabase
      .from("appointments_work")
      .select("id, amount, paid_amount, category")
      .eq("id", mov.appointment_id)
      .single();
    if (!appt) return { error: "Atención no encontrada" };

    // En prótesis el doctor cobra todo junto, así que cualquier abono cuenta
    const paidOut = await alreadyPaidToDentist(
      supabase,
      appt.category === "prosthesis" ? { appointment: appt.id } : { movement: mov.id }
    );
    if (paidOut) return { error: paidOut };

    const { error: voidError } = await supabase
      .from("cash_movements")
      .update({ voided_at: new Date().toISOString(), void_reason: `Abono anulado: ${reason.trim()}` })
      .eq("id", mov.id);
    if (voidError) return { error: voidError.message };

    const newPaid = Math.max(0, appt.paid_amount - mov.amount);
    const { error } = await supabase
      .from("appointments_work")
      .update({ paid_amount: newPaid, payment_status: statusFor(appt.amount, newPaid) })
      .eq("id", appt.id);
    if (error) return { error: error.message };

    revalidatePath("/atenciones");
    revalidatePath("/caja");
    revalidatePath("/pacientes");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Corrige una atención que dice estar pagada pero cuya plata no está en Caja
 * (pagos anulados desde Caja antes del arreglo): deja lo cobrado igual a lo que hay en Caja.
 */
export async function removeUnregisteredPayment(
  appointment_id: string
): Promise<{ error: string | null }> {
  try {
    const { supabase } = await getClinicId();
    const { data: appt, error } = await supabase
      .from("appointments_work")
      .select("id, amount, paid_amount, cash_movements(amount, type, voided_at)")
      .eq("id", appointment_id)
      .single();
    if (error || !appt) return { error: "Atención no encontrada" };
    const inCash = ((appt.cash_movements ?? []) as any[])
      .filter((m) => m.type === "income" && !m.voided_at)
      .reduce((t, m) => t + m.amount, 0);
    if (inCash >= appt.paid_amount) return { error: null };
    const { error: updErr } = await supabase
      .from("appointments_work")
      .update({ paid_amount: inCash, payment_status: statusFor(appt.amount, inCash) })
      .eq("id", appt.id);
    if (updErr) return { error: updErr.message };
    revalidatePath("/atenciones");
    revalidatePath("/pacientes");
    revalidatePath("/dashboard");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Guarda las cuotas de una prótesis ya registrada. */
export async function savePaymentPlan(
  appointment_id: string,
  plan: Cuota[]
): Promise<{ error: string | null }> {
  try {
    const { supabase } = await getClinicId();
    const { data: appt, error } = await supabase
      .from("appointments_work")
      .select("id, amount, lab_cost, category")
      .eq("id", appointment_id)
      .single();
    if (error || !appt) return { error: "Atención no encontrada" };
    if (appt.category !== "prosthesis") return { error: "Las cuotas son solo para prótesis" };
    const clean = leerPlan(plan, appt.amount, appt.lab_cost ?? 0);
    if (!clean) return { error: "Cuotas inválidas" };
    const { error: updErr } = await supabase
      .from("appointments_work")
      .update({ payment_plan: clean })
      .eq("id", appointment_id);
    if (updErr) return { error: updErr.message };
    revalidatePath("/atenciones");
    revalidatePath("/dashboard");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
