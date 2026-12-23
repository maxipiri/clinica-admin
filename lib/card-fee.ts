import { nextBankDay } from "./feriados";

/**
 * Comisión que cobra la máquina TUU por cada venta con débito o crédito:
 * 1,49% + $99, más IVA. Comprobado con las ventas y los depósitos reales de diciembre de 2026.
 * Si la TUU cambia la tarifa, editar solo estos valores.
 */
const FEE_PCT = 1.49;
const FEE_FIXED = 99;
const IVA = 0.19;

export function isCardPayment(method: string | null | undefined): boolean {
  return method === "debit" || method === "credit";
}

/** Comisión en pesos de un pago (0 si no es débito ni crédito). */
export function cardFee(amount: number, method: string | null | undefined): number {
  if (!isCardPayment(method) || amount <= 0) return 0;
  const neto = Math.round((amount * FEE_PCT) / 100 + FEE_FIXED);
  return Math.min(amount, Math.round(neto * (1 + IVA)));
}

/** Para mostrar en pantalla. */
export const CARD_FEE_LABEL = "1,49% + $99 por venta, más IVA";

/** Suma la comisión de cada pago con tarjeta. */
export function cardFees(payments: { amount: number; payment_method: string | null }[]): number {
  return payments.reduce((t, p) => t + cardFee(p.amount, p.payment_method), 0);
}

/**
 * Lo pagado con la máquina llega a la cuenta al día hábil bancario siguiente
 * (salta fines de semana, feriados y el 31 de diciembre).
 * Recibe y devuelve fechas "YYYY-MM-DD".
 */
export function cardArrivalDate(paymentDate: string): string {
  return nextBankDay(paymentDate);
}
