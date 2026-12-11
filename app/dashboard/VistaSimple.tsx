"use client";

import { useEffect, useState } from "react";
import { Monto, OjoMonto, useMontos } from "@/components/MontosPrivados";
import { cn, formatCLP } from "@/lib/utils";

export type VistaSimpleData = {
  ready: boolean; // hay saldo del banco anotado
  bank: number; // lo que debería haber en la cuenta
  cash: number; // efectivo por depositar
  owedDentists: { name: string; amount: number }[]; // se les debe (de plata que ya llegó)
  reserveProtesis: number; // guardar para entregar prótesis
  owedLabs: { name: string; amount: number }[]; // se le debe al laboratorio (cuentas por pagar)
  pendingCardNet: number; // lo que llega de la máquina (ya sin comisión)
  pendingCardArrives: string | null;
  pendingOwed: number; // de eso, lo que será de las doctoras
};

const VERDE = "#0f9f6e";
const MARINO = ["#12305a", "#3d5f91", "#7590b8"];
const AMBAR = "#f2a600";
const CELESTE = "#0e9bd4";

function fechaLarga(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const s = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long" }).format(
    new Date(y, m - 1, d, 12)
  );
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function saludo() {
  const h = Number(
    new Intl.DateTimeFormat("es-CL", { hour: "numeric", hour12: false, timeZone: "America/Santiago" }).format(new Date())
  );
  return h < 12 ? "Buenos días" : h < 20 ? "Buenas tardes" : "Buenas noches";
}
function diaLlegada(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric" }).format(new Date(y, m - 1, d, 12));
}

/**
 * Inicio: cuánto puedes usar, y una barra que muestra cómo se reparte la plata
 * que hay entre lo disponible y lo que no es tuyo.
 */
export function VistaSimple({ data, nombre, hoy }: { data: VistaSimpleData; nombre: string; hoy: string }) {
  const { isHidden } = useMontos();
  const oculto = isHidden("simple");
  const [hola, setHola] = useState("Hola");
  const [listo, setListo] = useState(false);
  useEffect(() => {
    setHola(saludo());
    const t = requestAnimationFrame(() => setListo(true));
    return () => cancelAnimationFrame(t);
  }, []);

  const plata = data.bank + data.cash;
  const owedLab = data.owedLabs.reduce((t, l) => t + l.amount, 0);
  const owed = data.owedDentists.reduce((t, d) => t + d.amount, 0);
  const noEsTuya = owed + data.reserveProtesis + owedLab;
  const disponible = plata - noEsTuya;

  // Partes de la barra (de izquierda a derecha)
  const partes = [
    { key: "disp", label: "Disponible", value: Math.max(0, disponible), color: VERDE },
    ...data.owedDentists.map((d, i) => ({
      key: `doc-${d.name}`,
      label: d.name,
      value: d.amount,
      color: MARINO[i % MARINO.length],
    })),
    ...data.owedLabs.map((l) => ({ key: `lab-${l.name}`, label: `Lab. ${l.name}`, value: l.amount, color: CELESTE })),
    ...(data.reserveProtesis > 0
      ? [{ key: "pro", label: "Guardar prótesis", value: data.reserveProtesis, color: AMBAR }]
      : []),
  ].filter((p) => p.value > 0);
  const total = Math.max(1, partes.reduce((t, p) => t + p.value, 0));

  return (
    <section aria-labelledby="hola" className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{fechaLarga(hoy)}</p>
          <h1 id="hola" className="font-display text-[28px] leading-tight font-bold tracking-tight text-[#12305a]">
            {hola}
            {nombre ? `, ${nombre}` : ""}
          </h1>
        </div>
        <OjoMonto k="simple" />
      </div>

      <div className="rounded-2xl bg-card border border-[#e3eaf2] px-5 py-5 sm:px-7 sm:py-6">
        <p className="text-sm text-muted-foreground">Disponible para usar</p>
        <p
          className={cn(
            "font-display font-bold tracking-tight leading-none mt-1 text-[44px] sm:text-[56px]",
            disponible >= 0 ? "text-[#0f9f6e]" : "text-rose-600"
          )}
        >
          <Monto k="simple" value={disponible} />
        </p>
        {disponible < 0 && !oculto && (
          <p className="text-sm text-rose-700 mt-2">Lo que debes es más de lo que hay en la cuenta.</p>
        )}

        {/* La barra: cómo se reparte la plata que hay */}
        <div
          className="flex h-3 rounded-full overflow-hidden bg-muted mt-5"
          role="img"
          aria-label={
            oculto
              ? "Reparto de la plata (montos ocultos)"
              : `De ${formatCLP(plata)}: ${partes.map((p) => `${p.label} ${formatCLP(p.value)}`).join(", ")}`
          }
        >
          {!oculto &&
            partes.map((p, i) => (
              <span
                key={p.key}
                className={cn("h-full motion-safe:transition-[width] motion-safe:duration-700 ease-out", i > 0 && "border-l-2 border-card")}
                style={{ width: listo ? `${(p.value / total) * 100}%` : "0%", background: p.color }}
              />
            ))}
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3 mt-4">
          {partes.map((p) => (
            <div key={p.key}>
              <dt className="text-[13px] text-muted-foreground flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-[3px] shrink-0" style={{ background: p.color }} aria-hidden />
                {p.key.startsWith("doc-") ? `Se le debe a ${p.label}` : p.label}
              </dt>
              <dd className="font-semibold text-[15px] text-[#12305a] tabular-nums">
                <Monto k="simple" value={p.value} />
              </dd>
            </div>
          ))}
          <div className="sm:border-l sm:pl-6 border-[#e3eaf2]">
            <dt className="text-[13px] text-muted-foreground">En la cuenta{data.cash > 0 ? " y en efectivo" : ""}</dt>
            <dd className="font-semibold text-[15px] text-[#12305a] tabular-nums">
              <Monto k="simple" value={plata} />
            </dd>
          </div>
        </dl>
      </div>

      {data.pendingCardNet > 0 && (
        <p className="text-sm text-muted-foreground px-1">
          {data.pendingCardArrives ? `El ${diaLlegada(data.pendingCardArrives)}` : "Pronto"} llegan{" "}
          <span className="font-semibold text-[#12305a]">
            <Monto k="simple" value={data.pendingCardNet} />
          </span>{" "}
          de la máquina
          {data.pendingOwed > 0 && (
            <>
              ; de eso, <Monto k="simple" value={data.pendingOwed} /> es de las doctoras
            </>
          )}
          .
        </p>
      )}
    </section>
  );
}
