/**
 * Cálculo del pago al dentista y la ganancia de la clínica por atención.
 * Se usa en Atenciones (vista previa y listado) y en Liquidaciones,
 * para que todas las pantallas calculen exactamente igual.
 */

export type PayMode = "commission" | "fixed";
export type CommissionBase = "gross" | "net";

export type DentistPayDefaults = {
  pay_mode?: PayMode | null;
  fixed_fee?: number | null;
  commission_pct: number;
  commission_base: CommissionBase;
};

export type AppointmentCosts = {
  /** Monto sobre el que se calcula la comisión (total o lo cobrado). */
  base: number;
  lab_cost?: number | null;
  supplies_cost?: number | null;
  /** Valores propios de la atención; si vienen null se usan los del dentista. */
  dentist_pay_mode?: PayMode | null;
  dentist_pct?: number | null;
  dentist_fixed?: number | null;
};

export function effectivePayMode(a: AppointmentCosts, d: DentistPayDefaults): PayMode {
  return a.dentist_pay_mode ?? d.pay_mode ?? "commission";
}

export function computeDentistPay(a: AppointmentCosts, d: DentistPayDefaults): number {
  const mode = effectivePayMode(a, d);
  if (mode === "fixed") {
    return Math.max(0, Math.round(a.dentist_fixed ?? d.fixed_fee ?? 0));
  }
  const costs = (a.lab_cost ?? 0) + (a.supplies_cost ?? 0);
  const base = d.commission_base === "net" ? Math.max(0, a.base - costs) : a.base;
  const pct = Number(a.dentist_pct ?? d.commission_pct ?? 0);
  return Math.max(0, Math.round((base * pct) / 100));
}

/** Ganancia de la clínica = valor - laboratorio - insumos - pago dentista. */
export function computeClinicProfit(
  amount: number,
  lab_cost: number,
  supplies_cost: number,
  dentist_pay: number
): number {
  return amount - lab_cost - supplies_cost - dentist_pay;
}

/**
 * Parte de un pago que le corresponde a la doctora: proporcional a lo que se pagó.
 * Ej: atención $270.000 donde a la doctora le tocan $68.000 en total;
 * el paciente abona $100.000 → a la doctora le tocan $25.185 de ese abono.
 * Así cada pago se liquida en el mes en que entra la plata, y al terminar de
 * pagar la suma da exactamente su total.
 */
export function shareOfPayment(payment: number, appointmentAmount: number, dentistTotal: number): number {
  if (appointmentAmount <= 0) return 0;
  return Math.round((payment * dentistTotal) / appointmentAmount);
}

/**
 * Prótesis: a la doctora NO se le paga por abono. Se le paga su parte COMPLETA
 * con el pago que termina de pagar la prótesis (normalmente en la entrega).
 * Devuelve el id del pago que completa el total, o null si aún no se completa.
 */
export function completingPaymentId(
  payments: { id: string; date: string; amount: number }[],
  appointmentAmount: number
): string | null {
  const sorted = [...payments].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  let acc = 0;
  for (const p of sorted) {
    acc += p.amount;
    if (acc >= appointmentAmount) return p.id;
  }
  return null;
}

/** Parte de la doctora en un pago, según el tipo de tratamiento. */
export function dentistShareOfPayment(opts: {
  category: string;
  paymentId: string;
  payment: number;
  appointmentAmount: number;
  dentistTotal: number;
  completingId: string | null;
}): number {
  if (opts.category === "prosthesis") {
    return opts.completingId === opts.paymentId ? opts.dentistTotal : 0;
  }
  return shareOfPayment(opts.payment, opts.appointmentAmount, opts.dentistTotal);
}
