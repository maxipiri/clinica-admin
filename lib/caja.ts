/** Categoría con que se muestran en Caja y Excel los pagos de pacientes. */
export const PATIENT_INCOME_CATEGORY = "Pagos de pacientes";

/** Plata que saca el dueño para sus cosas: sale de la cuenta, pero no es un gasto de la clínica. */
export const PERSONAL_CATEGORY = "Retiros personales";
export const isPersonalCategory = (name?: string | null) =>
  (name ?? "").trim().toLowerCase() === PERSONAL_CATEGORY.toLowerCase();
