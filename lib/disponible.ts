/**
 * Cuánta plata hay que guardar de una prótesis que el paciente todavía no termina de pagar.
 *
 * - Laboratorio: se paga los primeros días del mes siguiente, aunque el paciente no haya
 *   terminado. Por eso se guarda COMPLETO desde el primer abono, hasta que se le paga.
 * - Doctor: se le paga cuando el paciente termina. Normalmente sale de lo que falta por
 *   cobrar; solo se guarda la parte que ese saldo no alcanza a cubrir.
 */
export function reservaProtesis(p: {
  amount: number;
  paid: number;
  lab: number;
  labPaid: boolean;
  dentistPay: number;
}): { lab: number; dentist: number; total: number } {
  const lab = p.labPaid ? 0 : p.lab;
  const dentist = Math.max(0, p.dentistPay - Math.max(0, p.amount - p.paid));
  return { lab, dentist, total: lab + dentist };
}
