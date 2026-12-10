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
