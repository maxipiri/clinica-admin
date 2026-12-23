import Link from "next/link";
import { AlertTriangle } from "lucide-react";

/** Aviso en Inicio: trabajos que pasaron su fecha de entrega o llevan más de 6 semanas. */
export function LabAtrasado({
  items,
}: {
  items: { id: string; patient: string; work: string; lab: string; days: number }[];
}) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-900 px-5 py-4 text-sm text-rose-950 dark:text-rose-100">
      <p className="font-display font-bold text-[15px] flex items-center gap-1.5">
        <AlertTriangle className="w-4 h-4" aria-hidden />
        {items.length === 1 ? "Un trabajo atrasado en el laboratorio" : `${items.length} trabajos atrasados en el laboratorio`}
      </p>
      <ul className="mt-1.5 space-y-1 text-[13px]">
        {items.map((i) => (
          <li key={i.id}>
            <b>{i.patient}</b>: {i.work}, {i.lab}. Lleva {i.days} días.
          </li>
        ))}
      </ul>
      <Link href="/laboratorio" className="inline-block mt-2 text-[13px] font-semibold underline">
        Ver en Laboratorio
      </Link>
    </div>
  );
}
