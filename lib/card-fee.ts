/**
 * Comisión que cobra la máquina de tarjetas (Transbank / POS) por cada pago
 * con débito o crédito. Se descuenta de lo que le queda a la clínica.
 * Para cambiar el porcentaje, editar solo este valor.
 */
export const CARD_FEE_PCT = 2.48;

export function isCardPayment(method: string | null | undefined): boolean {
  return method === "debit" || method === "credit";
}

/** Comisión en pesos de un pago (0 si no es débito ni crédito). */
export function cardFee(amount: number, method: string | null | undefined): number {
  return isCardPayment(method) ? Math.round((amount * CARD_FEE_PCT) / 100) : 0;
}

/** "2,48%" para mostrar en pantalla. */
export const CARD_FEE_LABEL = `${String(CARD_FEE_PCT).replace(".", ",")}%`;

/**
 * La máquina cobra por DÍA: el 2,48% del total vendido con tarjeta ese día.
 * Recibe los pagos (fecha, monto, medio) y suma la comisión de cada día.
 */
export function cardFeesByDay(payments: { date: string; amount: number; payment_method: string | null }[]): number {
  const perDay = new Map<string, number>();
  for (const p of payments) {
    if (!isCardPayment(p.payment_method)) continue;
    perDay.set(p.date, (perDay.get(p.date) ?? 0) + p.amount);
  }
  let total = 0;
  for (const dayTotal of perDay.values()) total += Math.round((dayTotal * CARD_FEE_PCT) / 100);
  return total;
}

/**
 * Lo pagado con la máquina llega a la cuenta al día hábil siguiente
 * (viernes → lunes, sábado → lunes). No considera feriados.
 * Recibe y devuelve fechas "YYYY-MM-DD".
 */
export function cardArrivalDate(paymentDate: string): string {
  const [y, m, d] = paymentDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  const dow = dt.getUTCDay(); // 0 domingo, 6 sábado
  if (dow === 6) dt.setUTCDate(dt.getUTCDate() + 2);
  if (dow === 0) dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}
