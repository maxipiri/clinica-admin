/** Cuotas de una prótesis: cuánto paga el paciente en cada etapa del trabajo. */
export type CuotaEtapa = "inicio" | "enfilado" | "instalar";
export type Cuota = { etapa: CuotaEtapa; amount: number };

export const CUOTA_LABEL: Record<CuotaEtapa, string> = {
  inicio: "Al partir",
  enfilado: "En la prueba de dientes",
  instalar: "Antes de instalar",
};

/** Desde qué movimientos del laboratorio (Laboratorio → Registrar movimiento) toca cobrar cada cuota. */
const ETAPA_ALCANZADA: Record<CuotaEtapa, string[] | null> = {
  inicio: null, // siempre
  enfilado: ["prueba_enfilado", "terminacion", "terminada", "instalada"],
  instalar: ["terminada", "instalada"],
};

const arriba = (n: number, paso: number) => Math.ceil(n / paso) * paso;

/**
 * Cuotas sugeridas: la mitad al partir (nunca menos que el laboratorio) y el resto
 * repartido entre la prueba de dientes y la entrega. Si ya abonó, eso es la primera.
 */
export function planSugerido(amount: number, lab: number, abonado = 0): Cuota[] {
  if (amount <= 0) return [];
  const primera = Math.min(amount, abonado > 0 ? abonado : Math.max(arriba(amount / 2, 10000), arriba(lab, 5000)));
  const plan: Cuota[] = [{ etapa: "inicio", amount: primera }];
  const resto = amount - primera;
  if (resto <= 0) return plan;
  if (resto <= 30000) return [...plan, { etapa: "instalar", amount: resto }];
  const segunda = arriba(resto / 2, 5000);
  return [...plan, { etapa: "enfilado", amount: segunda }, { etapa: "instalar", amount: resto - segunda }];
}

/** Lee las cuotas guardadas y las cuadra con el valor de la atención (por si cambió después). */
export function leerPlan(raw: unknown, amount: number, lab: number): Cuota[] | null {
  if (!Array.isArray(raw)) return null;
  const plan = raw.filter(
    (c): c is Cuota => !!c && c.etapa in CUOTA_LABEL && Number.isInteger(c.amount) && c.amount > 0
  );
  if (plan.length === 0 || amount <= 0) return null;
  const suma = plan.reduce((t, c) => t + c.amount, 0);
  if (suma === amount) return plan;
  const previas = plan.slice(0, -1);
  const ultima = amount - previas.reduce((t, c) => t + c.amount, 0);
  if (ultima <= 0) return planSugerido(amount, lab);
  return [...previas, { ...plan[plan.length - 1], amount: ultima }];
}

/** Reparte lo ya pagado en las cuotas, en orden. */
export function estadoCuotas(plan: Cuota[], paid: number): (Cuota & { falta: number })[] {
  let queda = paid;
  return plan.map((c) => {
    const cubre = Math.min(queda, c.amount);
    queda -= cubre;
    return { ...c, falta: c.amount - cubre };
  });
}

/** La cuota que sigue. `ahora` = el trabajo ya llegó a esa etapa, así que toca cobrarla. */
export function proximaCuota(
  plan: Cuota[] | null,
  paid: number,
  stages: string[] = []
): { etapa: CuotaEtapa; label: string; falta: number; ahora: boolean } | null {
  const c = plan ? estadoCuotas(plan, paid).find((x) => x.falta > 0) : undefined;
  if (!c) return null;
  const req = ETAPA_ALCANZADA[c.etapa];
  return {
    etapa: c.etapa,
    label: CUOTA_LABEL[c.etapa],
    falta: c.falta,
    ahora: req === null || stages.some((s) => req.includes(s)),
  };
}
