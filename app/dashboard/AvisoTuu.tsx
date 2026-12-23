import Link from "next/link";
import { CreditCard } from "lucide-react";
import { getTuuStatus } from "@/app/actions/tuu";

/** Aviso en Inicio: ventas de la máquina que no están anotadas. No aparece si no hay nada que hacer. */
export async function AvisoTuu({ month }: { month: string }) {
  const s = await getTuuStatus(month).catch(() => null);
  if (!s?.connected || s.error || s.missing.length === 0) return null;
  const n = s.missing.length;
  return (
    <Link
      href="/maquina"
      className="flex items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-sm text-amber-900"
    >
      <span className="flex items-center gap-2">
        <CreditCard className="w-4 h-4 shrink-0" aria-hidden />
        {n === 1 ? "Hay una venta de la máquina sin anotar" : `Hay ${n} ventas de la máquina sin anotar`}
      </span>
      <span className="font-semibold underline shrink-0">Revisar</span>
    </Link>
  );
}
