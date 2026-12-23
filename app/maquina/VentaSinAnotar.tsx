"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatCLP } from "@/lib/utils";
import { registerAppointmentPayment } from "@/app/actions/atenciones";
import type { TuuSale } from "@/lib/tuu";

/** Una venta de la máquina que no está anotada: se le asigna a una atención con saldo. */
export function VentaSinAnotar({
  sale,
  appointments,
}: {
  sale: TuuSale;
  appointments: { id: string; patient: string; description: string; balance: number }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      const res = await registerAppointmentPayment({
        appointment_id: target,
        amount: sale.amount,
        payment_method: sale.type,
        date: sale.date,
      });
      if (res.error) setError(res.error);
      else router.refresh();
    });
  }

  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span>
          <span className="block font-semibold tabular-nums text-foreground">{formatCLP(sale.amount)}</span>
          <span className="text-xs text-muted-foreground">
            {sale.date.slice(8, 10)}/{sale.date.slice(5, 7)} a las {sale.time}, {sale.type === "credit" ? "crédito" : "débito"}
          </span>
        </span>
        {!open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="shrink-0 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold"
          >
            Anotar pago
          </button>
        )}
      </div>
      {open && (
        <div className="mt-3 space-y-2">
          {appointments.length > 0 && (
            <>
              <label className="block text-xs font-semibold text-foreground" htmlFor={`venta-${sale.id}`}>
                ¿De qué atención es?
              </label>
              <select
                id={`venta-${sale.id}`}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className="w-full px-3 py-2 bg-background border border-border rounded-lg outline-none focus:border-primary"
              >
                <option value="">Seleccionar...</option>
                {appointments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.patient}: {a.description} (debe {formatCLP(a.balance)})
                  </option>
                ))}
              </select>
            </>
          )}
          {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {appointments.length > 0 && (
              <button
                type="button"
                disabled={isPending || !target}
                onClick={save}
                className="px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50"
              >
                {isPending ? "Guardando..." : "Guardar pago"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-3 py-2 rounded-lg border border-border text-xs font-semibold hover:bg-accent"
            >
              Cancelar
            </button>
            <Link href="/atenciones" className="text-xs font-semibold text-primary hover:underline">
              Es una atención nueva
            </Link>
          </div>
        </div>
      )}
    </li>
  );
}
