"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Banknote, ReceiptText, HandCoins, FlaskConical, type LucideIcon } from "lucide-react";
import { Monto, OjoMonto, useMontos } from "@/components/MontosPrivados";
import { cn, formatCLP } from "@/lib/utils";
import type { OldDebt } from "@/app/actions/liquidaciones";
import { DeudaAntigua } from "./DeudaAntigua";

export type VistaSimpleData = {
  ready: boolean; // hay saldo del banco anotado
  bank: number; // lo que debería haber en la cuenta
  cash: number; // efectivo por depositar
  owedDentists: { name: string; amount: number }[]; // se les debe (de plata que ya llegó)
  reserveProtesis: number; // prótesis en curso: lo del doctor que no cubre el saldo por cobrar
  reserves: { id: string; note: string; amount: number }[]; // plata apartada a mano
  owedLabs: { name: string; amount: number }[]; // se le debe al laboratorio (cuentas por pagar)
  pendingCardNet: number; // lo que llega de la máquina (ya sin comisión)
  pendingCardArrives: string | null;
  pendingOwed: number; // de eso, lo que será de los doctores
  oldDebts: OldDebt[]; // de antes de anotar el saldo del banco (no descontado)
};

export type MovimientoHoy = {
  id: string;
  hora: string; // HH:MM
  texto: string;
  medio: string;
  monto: number; // con signo
};

const VERDE = "#0f9f6e";
const MARINO = ["var(--seg-doc)", "#4f74ab", "#8aa3c8"];
const AMBAR = "#f2a600";
const CELESTE = "#0e9bd4";

const ACCIONES: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/atenciones", label: "Registrar pago", icon: Banknote },
  { href: "/caja", label: "Anotar gasto", icon: ReceiptText },
  { href: "/liquidaciones", label: "Pago a doctores", icon: HandCoins },
  { href: "/laboratorio", label: "Pedido laboratorio", icon: FlaskConical },
];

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
  const s = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric" }).format(new Date(y, m - 1, d, 12));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Hoy: saludo, accesos rápidos, lo que pasó en el día y la plata disponible.
 */
export function VistaSimple({
  data,
  nombre,
  hoy,
  movimientos,
}: {
  data: VistaSimpleData;
  nombre: string;
  hoy: string;
  movimientos: MovimientoHoy[];
}) {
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
  const apartado = data.reserves.reduce((t, r) => t + r.amount, 0);
  const noEsTuya = owed + data.reserveProtesis + owedLab + apartado;
  const disponible = plata - noEsTuya;

  const partes = [
    { key: "disp", label: "Disponible", value: Math.max(0, disponible), color: VERDE },
    ...data.owedDentists.map((d, i) => ({
      key: `doc-${d.name}`,
      label: `Se le debe a ${d.name}`,
      value: d.amount,
      color: MARINO[i % MARINO.length],
    })),
    ...data.owedLabs.map((l) => ({ key: `lab-${l.name}`, label: `Se le debe a laboratorio ${l.name}`, value: l.amount, color: CELESTE })),
    ...(data.reserveProtesis > 0
      ? [{ key: "pro", label: "Guardar para prótesis", value: data.reserveProtesis, color: AMBAR }]
      : []),
    ...data.reserves.map((r) => ({ key: `ap-${r.id}`, label: `Apartado: ${r.note}`, value: r.amount, color: "#8b5e9f" })),
  ].filter((p) => p.value > 0);
  const total = Math.max(1, partes.reduce((t, p) => t + p.value, 0));

  return (
    <section aria-labelledby="hola" className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{fechaLarga(hoy)}</p>
          <h1 id="hola" className="font-display text-[28px] leading-tight font-bold tracking-tight text-[var(--ink)]">
            {hola}
            {nombre ? `, ${nombre}` : ""}
          </h1>
        </div>
        <OjoMonto k="simple" />
      </div>

      {/* Accesos rápidos a lo que más se hace */}
      <nav aria-label="Accesos rápidos" className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {ACCIONES.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="flex items-center gap-2.5 rounded-xl bg-card border border-[var(--line)] px-4 py-3 text-sm font-semibold text-[var(--ink)] hover:border-[#0e9bd4] focus-visible:outline-2 focus-visible:outline-[#0e9bd4] transition-colors"
          >
            <Icon className="w-5 h-5 text-[#0e9bd4] shrink-0" aria-hidden />
            {label}
          </Link>
        ))}
      </nav>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-4 items-start">
        {/* Lo que pasó hoy */}
        <div className="rounded-2xl bg-card border border-[var(--line)] px-5 py-4">
          <h2 className="font-display font-bold text-[17px] text-[var(--ink)] mb-1">Lo que pasó hoy</h2>
          {movimientos.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-muted-foreground">Todavía no hay movimientos hoy.</p>
              <Link href="/atenciones" className="inline-block mt-3 text-sm font-semibold text-[#0e9bd4] hover:underline">
                Registrar el primer pago
              </Link>
            </div>
          ) : (
            <ul>
              {movimientos.map((m) => (
                <li
                  key={m.id}
                  className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 py-2.5 border-t border-[var(--line-soft)] first:border-t-0 text-sm"
                >
                  <span className="text-xs text-muted-foreground tabular-nums">{m.hora}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-foreground">{m.texto}</span>
                    <span className="text-[11px] text-muted-foreground">{m.medio}</span>
                  </span>
                  <span
                    className={cn(
                      "font-semibold tabular-nums",
                      m.monto >= 0 ? "text-[#0f9f6e]" : "text-[#c2410c]"
                    )}
                  >
                    <Monto k="simple" value={m.monto} negative={m.monto < 0} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-4">
          {/* Disponible */}
          <div className="rounded-2xl bg-card border border-[var(--line)] px-5 py-5">
            <p className="text-sm text-muted-foreground">Disponible para usar</p>
            <p
              className={cn(
                "font-display font-bold tracking-tight leading-none mt-1 text-[42px]",
                disponible >= 0 ? "text-[#0f9f6e]" : "text-rose-600"
              )}
            >
              <Monto k="simple" value={disponible} />
            </p>
            {disponible < 0 && !oculto && (
              <p className="text-sm text-rose-700 mt-2">Lo que debes es más de lo que hay en la cuenta.</p>
            )}
            <div
              className="flex h-2.5 rounded-full overflow-hidden bg-muted mt-4"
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
                    className={cn(
                      "h-full motion-safe:transition-[width] motion-safe:duration-700 ease-out",
                      i > 0 && "border-l-2 border-card"
                    )}
                    style={{ width: listo ? `${(p.value / total) * 100}%` : "0%", background: p.color }}
                  />
                ))}
            </div>
            <dl className="mt-3 text-sm divide-y divide-[var(--line-soft)]">
              <div className="flex justify-between py-1.5">
                <dt className="text-muted-foreground">En la cuenta{data.cash > 0 ? " y en efectivo" : ""}</dt>
                <dd className="font-semibold text-[var(--ink)] tabular-nums">
                  <Monto k="simple" value={plata} />
                </dd>
              </div>
              {partes
                .filter((p) => p.key !== "disp")
                .map((p) => (
                  <div key={p.key} className="flex justify-between gap-3 py-1.5">
                    <dt className="text-muted-foreground flex items-center gap-1.5 min-w-0">
                      <span className="w-2 h-2 rounded-[3px] shrink-0" style={{ background: p.color }} aria-hidden />
                      <span className="truncate">{p.label}</span>
                    </dt>
                    <dd className="font-semibold text-[var(--ink)] tabular-nums">
                      <Monto k="simple" value={p.value} />
                    </dd>
                  </div>
                ))}
            </dl>
          </div>

          <DeudaAntigua debts={data.oldDebts} disponible={disponible} />

          {/* Lo que llega de la máquina */}
          {data.pendingCardNet > 0 && (
            <div className="rounded-2xl bg-[var(--info-bg)] border border-[var(--info-line)] px-5 py-4 text-[var(--info-ink)]">
              <p className="font-display font-bold text-[15px]">
                {data.pendingCardArrives ? `${diaLlegada(data.pendingCardArrives)} llega de la máquina` : "Por llegar de la máquina"}
              </p>
              <p className="font-display font-bold text-[26px] leading-tight mt-0.5">
                <Monto k="simple" value={data.pendingCardNet} />
              </p>
              {data.pendingOwed > 0 && (
                <p className="text-[13px] mt-1">
                  De eso, <Monto k="simple" value={data.pendingOwed} /> es de los doctores.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
