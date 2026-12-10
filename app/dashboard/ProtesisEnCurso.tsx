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
  dentist: string;
  dentistPay: number;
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
  // Al terminar cada prótesis entra el saldo y salen laboratorio + doctora.
  // Si el saldo no alcanza, la diferencia hay que sacarla del abono: esa plata conviene guardarla.
  const guardar = (i: ProtesisItem) => Math.max(0, Math.min(i.paid, i.lab + i.dentistPay - (i.amount - i.paid)));
  const totalGuardar = items.reduce((s, i) => s + guardar(i), 0);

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
                    <p className="text-xs text-muted-foreground">
                      Al terminarla: entran <Monto k="protesis" value={i.amount - i.paid} /> y salen lab{" "}
                      <Monto k="protesis" value={i.lab} /> + {i.dentist} <Monto k="protesis" value={i.dentistPay} />
                    </p>
                    {guardar(i) > 0 && (
                      <p className="text-xs font-semibold text-amber-700">
                        Guarda <Monto k="protesis" value={guardar(i)} /> del abono para ese día
                      </p>
                    )}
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
                {totalGuardar > 0 && (
                  <div className="flex justify-between text-xs font-semibold text-amber-700">
                    <span>Guarda de los abonos (para lab y doctora al terminar)</span>
                    <span className="font-mono">
                      <Monto k="protesis" value={totalGuardar} />
                    </span>
                  </div>
                )}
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
