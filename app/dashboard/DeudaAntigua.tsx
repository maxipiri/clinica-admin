"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Monto } from "@/components/MontosPrivados";
import { markOldDebtPaid } from "@/app/actions/liquidaciones";
import type { OldDebt } from "@/app/actions/liquidaciones";

function mes(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("es-CL", { month: "long" }).format(new Date(y, m - 1, 15));
}

/**
 * Lo que figura sin pagar a doctores de antes de anotar el saldo del banco.
 * No se descuenta solo, porque pudo haberse pagado por fuera: se pregunta.
 */
export function DeudaAntigua({ debts, disponible }: { debts: OldDebt[]; disponible: number }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (debts.length === 0) return null;
  const total = debts.reduce((t, d) => t + d.amount, 0);

  return (
    <div className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-5 py-4 text-sm text-amber-950 dark:text-amber-100">
      <p className="font-display font-bold text-[15px]">
        ¿Ya les pagaste esto? <Monto k="simple" value={total} />
      </p>
      <p className="text-[13px] mt-1">
        Figura sin pagar a doctores y <b>no está descontado</b> del disponible. Si todavía lo debes, te quedarían{" "}
        <b>
          <Monto k="simple" value={disponible - total} negative={disponible - total < 0} />
        </b>
        .
      </p>
      <ul className="mt-2 divide-y divide-amber-200 dark:divide-amber-800">
        {debts.map((d) => (
          <li key={d.dentist_id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="block truncate font-semibold">{d.name}</span>
              <span className="text-xs opacity-80">
                {d.months.map(mes).join(", ")} · <Monto k="simple" value={d.amount} />
              </span>
            </span>
            <button
              type="button"
              disabled={isPending}
              onClick={() => {
                setError(null);
                startTransition(async () => {
                  const res = await markOldDebtPaid(d.dentist_id);
                  if (res.error) setError(res.error);
                  else router.refresh();
                });
              }}
              className="shrink-0 rounded-lg border border-amber-400 bg-white/70 dark:bg-transparent px-3 py-1.5 text-xs font-semibold hover:bg-white dark:hover:bg-amber-900/40 disabled:opacity-50"
            >
              Ya se lo pagué
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="mt-1 text-xs font-semibold text-rose-700">{error}</p>}
      <p className="text-xs opacity-80 mt-1">
        Marcarlo no saca plata de la caja. Si te equivocas, se deshace en Pago a doctores.
      </p>
    </div>
  );
}
