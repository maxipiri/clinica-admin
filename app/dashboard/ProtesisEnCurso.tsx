"use client";

import Link from "next/link";
import { Smile } from "lucide-react";
import { Monto, OjoMonto } from "@/components/MontosPrivados";
import { usePlegado, BotonPlegar } from "@/components/Plegable";
import { cn } from "@/lib/utils";

export type ProtesisItem = {
  id: string;
  date: string;
  patient: string;
  description: string;
  amount: number;
  paid: number;
  lab: number;
};

function fecha(iso: string) {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

/**
 * Seguimiento aparte de las prótesis que se pagan en partes (abono → entrega).
 * No es una cuenta separada: lo que pagan ya está sumado en "Pagaron los pacientes"
 * del mes en que pagaron. Aquí solo se ve cuánto falta de cada una.
 */
export function ProtesisEnCurso({ items }: { items: ProtesisItem[] }) {
  const { collapsed, toggle } = usePlegado("dash-protesis");
  const falta = items.reduce((s, i) => s + (i.amount - i.paid), 0);
  const abonado = items.reduce((s, i) => s + i.paid, 0);

  return (
    <div className="bg-card border border-pink-200 rounded-xl">
      <div className={cn("px-4 py-2.5 flex items-center justify-between gap-2", !collapsed && "border-b border-pink-100")}>
        <h2 className="font-bold text-foreground flex items-center gap-1">
          <BotonPlegar collapsed={collapsed} onClick={toggle} className="-ml-2" />
          <Smile className="w-4 h-4 text-pink-600" />
          <button type="button" onClick={toggle} className="hover:underline">
            Prótesis por terminar de pagar
          </button>
          <OjoMonto k="protesis" />
        </h2>
        <span className="text-xs text-muted-foreground">{items.length}</span>
      </div>

      {!collapsed && (
        <div className="text-sm">
          {items.length === 0 ? (
            <p className="px-4 py-4 text-xs text-muted-foreground">No hay prótesis con saldo pendiente.</p>
          ) : (
            <>
              <div className="divide-y divide-border">
                {items.map((i) => (
                  <div key={i.id} className="px-4 py-2.5">
                    <div className="flex justify-between gap-2">
                      <span className="font-bold text-foreground truncate">{i.patient}</span>
                      <span className="font-mono font-semibold text-rose-600 shrink-0">
                        falta <Monto k="protesis" value={i.amount - i.paid} />
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {fecha(i.date)} · {i.description}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Abonó <Monto k="protesis" value={i.paid} /> de <Monto k="protesis" value={i.amount} />
                      {i.lab > 0 && (
                        <>
                          {" "}· Lab <Monto k="protesis" value={i.lab} />
                        </>
                      )}
                    </p>
                  </div>
                ))}
              </div>
              <div className="px-4 py-2.5 border-t border-border space-y-0.5">
                <div className="flex justify-between font-bold">
                  <span>Falta que paguen</span>
                  <span className="font-mono text-rose-600">
                    <Monto k="protesis" value={falta} />
                  </span>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Ya abonado (está sumado en el mes en que pagaron)</span>
                  <span className="font-mono">
                    <Monto k="protesis" value={abonado} />
                  </span>
                </div>
                <Link href="/cobranza" className="text-xs text-primary font-semibold hover:underline">
                  Ver cobranza →
                </Link>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
