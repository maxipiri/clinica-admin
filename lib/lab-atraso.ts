/** Un trabajo se considera atrasado si pasó su fecha de entrega o lleva más de 6 semanas. */
export const LAB_MAX_DAYS = 42;

export function diasEntre(desde: string, hasta: string): number {
  return Math.max(0, Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86400000));
}

export function atrasoLab(
  o: { status: string; sent_date: string; due_date: string | null },
  events: { direction: string | null; event_date: string | null }[],
  today: string
): { days_total: number; days_in_lab: number | null; is_overdue: boolean } {
  const days_total = diasEntre(o.sent_date, today);
  // Solo cuenta si está allá ahora: el último movimiento es un envío
  const last = [...events].reverse().find((e) => e.direction);
  const alla = o.status === "sent";
  const days_in_lab = alla ? diasEntre((last?.direction === "sent" && last.event_date) || o.sent_date, today) : null;
  const abierta = !["installed", "cancelled"].includes(o.status);
  const vencida = abierta && o.status !== "received" && !!o.due_date && o.due_date < today;
  return { days_total, days_in_lab, is_overdue: vencida || (alla && days_total > LAB_MAX_DAYS) };
}
