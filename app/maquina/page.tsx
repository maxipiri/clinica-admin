import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, ChevronLeft, ChevronRight, CreditCard } from "lucide-react";
import { getTuuStatus } from "@/app/actions/tuu";
import { getAppointments } from "@/app/actions/atenciones";
import { formatCLP } from "@/lib/utils";
import { VentaSinAnotar } from "./VentaSinAnotar";

export const metadata: Metadata = {
  title: "Máquina TUU",
};

function shiftMonth(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function monthLong(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const s = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 15));
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export default async function MaquinaPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  const actual = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" }).slice(0, 7);
  const month = mes && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes) && mes <= actual ? mes : actual;
  const s = await getTuuStatus(month);
  // Atenciones con saldo: para anotar ahí mismo una venta que faltaba
  const conSaldo =
    s.missing.length > 0
      ? (await getAppointments())
          .filter((a) => a.amount > a.paid_amount)
          .map((a) => ({ id: a.id, patient: a.patient_name ?? "Paciente", description: a.description, balance: a.amount - a.paid_amount }))
      : [];
  const alDia = s.connected && !s.error && s.missing.length === 0 && s.extra.length === 0;

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <CreditCard className="w-6 h-6 text-primary" />
            Máquina TUU
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">Lo que pasó por la máquina contra lo que está anotado.</p>
        </div>
        <div className="inline-flex items-center bg-card border border-border rounded-lg overflow-hidden self-start">
          <Link href={`/maquina?mes=${shiftMonth(month, -1)}`} className="p-2 hover:bg-accent" aria-label="Mes anterior">
            <ChevronLeft className="w-4 h-4" />
          </Link>
          <span className="px-3 text-sm font-semibold min-w-36 text-center">{monthLong(month)}</span>
          {month < actual ? (
            <Link href={`/maquina?mes=${shiftMonth(month, 1)}`} className="p-2 hover:bg-accent" aria-label="Mes siguiente">
              <ChevronRight className="w-4 h-4" />
            </Link>
          ) : (
            <span className="p-2 opacity-30" aria-hidden>
              <ChevronRight className="w-4 h-4" />
            </span>
          )}
        </div>
      </div>

      {!s.connected ? (
        <div className="p-5 rounded-xl bg-card border border-border">
          <p className="font-bold text-foreground">Todavía no está conectada</p>
          <p className="text-sm text-muted-foreground mt-1">
            Falta poner la clave de la TUU en Vercel. Desde ese momento las ventas aparecen aquí solas, con su comisión
            real, y te avisa si alguna no está anotada.
          </p>
        </div>
      ) : s.error ? (
        <p role="alert" className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-sm text-amber-900">{s.error}</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3">
            <div className="p-4 rounded-xl bg-card border border-border">
              <dt className="text-xs text-muted-foreground">Pasó por la máquina ({s.sales} {s.sales === 1 ? "venta" : "ventas"})</dt>
              <dd className="text-xl font-bold text-foreground tabular-nums">{formatCLP(s.total)}</dd>
            </div>
            <div className="p-4 rounded-xl bg-card border border-border">
              <dt className="text-xs text-muted-foreground">Comisión que cobró la TUU</dt>
              <dd className="text-xl font-bold text-foreground tabular-nums">{s.fee_real === null ? "Sin dato" : formatCLP(s.fee_real)}</dd>
              {s.fee_real !== null && (
                <dd className="text-xs text-muted-foreground mt-0.5">La plataforma calculó {formatCLP(s.fee_estimated)}</dd>
              )}
            </div>
          </dl>
          {s.skipped > 0 && (
            <p className="text-xs text-muted-foreground">
              No se {s.skipped === 1 ? "cuenta 1 operación" : `cuentan ${s.skipped} operaciones`} de la máquina, porque{" "}
              {s.skipped === 1 ? "fue anulada, rechazada o en efectivo" : "fueron anuladas, rechazadas o en efectivo"}.
            </p>
          )}

          {alDia && (
            <p className="flex items-center gap-2 p-4 rounded-xl border border-emerald-300 bg-emerald-50 text-sm font-semibold text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {s.sales === 0 ? "No hay ventas con tarjeta en este mes." : "Todo lo que pasó por la máquina está anotado."}
            </p>
          )}

          {s.missing.length > 0 && (
            <section className="rounded-xl bg-card border border-border">
              <div className="px-4 py-3 border-b border-border">
                <h2 className="font-bold text-foreground">Falta anotar</h2>
                <p className="text-xs text-muted-foreground">Se cobró con la máquina, pero no está en la plataforma.</p>
              </div>
              <ul className="divide-y divide-border">
                {s.missing.map((v) => (
                  <VentaSinAnotar key={v.id} sale={v} appointments={conSaldo.filter((a) => a.balance >= v.amount)} />
                ))}
              </ul>
            </section>
          )}

          {s.extra.length > 0 && (
            <section className="rounded-xl bg-card border border-border">
              <div className="px-4 py-3 border-b border-border">
                <h2 className="font-bold text-foreground">Revisa estos pagos</h2>
                <p className="text-xs text-muted-foreground">
                  Están anotados con tarjeta, pero no pasaron por la máquina. Puede que hayan sido en efectivo o
                  transferencia, o que el monto esté mal.
                </p>
              </div>
              <ul className="divide-y divide-border">
                {s.extra.map((p) => (
                  <li key={p.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0">
                      <span className="block text-foreground">{p.label}</span>
                      <Link href={`/caja?fecha=${p.date}`} className="text-xs font-semibold text-primary hover:underline">
                        Ver la caja del {ddmm(p.date)}
                      </Link>
                    </span>
                    <span className="font-semibold tabular-nums shrink-0">{formatCLP(p.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
