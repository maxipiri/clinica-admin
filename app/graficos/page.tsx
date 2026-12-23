import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, ChevronLeft, ChevronRight } from "lucide-react";
import { getMonthSummary } from "@/app/actions/resumen";
import { CATEGORIES } from "@/app/atenciones/categories";
import { formatCLP } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Gráficos",
};

const AZUL = "#0e9bd4";
const NARANJO = "#f47230";
const VERDE = "#00a37a";

function currentMonthCL() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" }).slice(0, 7);
}
function shiftMonth(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function monthShort(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const s = new Intl.DateTimeFormat("es-CL", { month: "short" }).format(new Date(y, m - 1, 15)).replace(".", "");
  return `${s.charAt(0).toUpperCase() + s.slice(1)} ${String(y).slice(2)}`;
}
function monthLong(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const s = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 15));
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const miles = (v: number) => (Math.abs(v) >= 1_000_000 ? `$${(v / 1_000_000).toFixed(1)}M` : `$${Math.round(v / 1000)}k`);

/** Barras horizontales: etiqueta, barra y monto. */
function BarrasHorizontales({ items, color }: { items: { label: string; value: number }[]; color: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (items.length === 0) return <p className="text-sm text-muted-foreground">Sin datos este mes.</p>;
  return (
    <div className="space-y-2">
      {items.map((i) => (
        <div key={i.label} className="grid grid-cols-[92px_minmax(0,1fr)_auto] sm:grid-cols-[110px_minmax(0,1fr)_auto] items-center gap-2 text-sm" title={formatCLP(i.value)}>
          <span className="text-muted-foreground truncate">{i.label}</span>
          <div className="h-5 rounded bg-muted overflow-hidden">
            <div className="h-full rounded" style={{ width: `${(i.value / max) * 100}%`, background: color }} />
          </div>
          <span className="font-mono text-xs w-20 text-right">{formatCLP(i.value)}</span>
        </div>
      ))}
    </div>
  );
}

export default async function GraficosPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  const month = mes && /^\d{4}-\d{2}$/.test(mes) ? mes : currentMonthCL();
  // Últimos 6 meses (hasta el mes elegido)
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 5));
  const sums = await Promise.all(months.map((m) => getMonthSummary(m)));
  const sel = sums[sums.length - 1];

  const serie = months
    .map((m, i) => {
      const s = sums[i];
      const entradas = s.paid + s.other_income;
      const salidas = s.card_fees + s.dentists - s.dentist_discounts + s.lab + s.supplies + s.expenses;
      return { m, entradas, salidas, ganancia: s.clinic_keeps };
    })
    // Se omiten los meses del principio sin datos (antes de usar la plataforma)
    .filter((_, i, arr) => arr.slice(0, i + 1).some((x) => x.entradas > 0 || x.salidas > 0));
  const maxMes = Math.max(1, ...serie.map((s) => Math.max(s.entradas, s.salidas)));

  const dias = sel.income_days;
  const maxDia = Math.max(1, ...dias.map((d) => d.amount));

  const salidasDetalle = [
    { label: "Doctores", value: sel.dentists },
    { label: "Máquina", value: sel.card_fees },
    { label: "Laboratorio", value: sel.lab },
    { label: "Insumos", value: sel.supplies },
    ...sel.expenses_by_category.map((e) => ({ label: e.name, value: e.amount })),
  ]
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);

  const porTratamiento = sel.by_category
    .filter((c) => c.paid > 0)
    .map((c) => ({ label: CATEGORIES.find((x) => x.key === c.category)?.plural ?? c.category, value: c.paid }))
    .sort((a, b) => b.value - a.value);

  const entradasMes = sel.paid + sel.other_income;
  const salidasMes = sel.card_fees + sel.dentists - sel.dentist_discounts + sel.lab + sel.supplies + sel.expenses;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-primary" />
            Gráficos
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">Cómo entra y sale la plata, mes a mes.</p>
        </div>
        <div className="inline-flex items-center bg-card border border-border rounded-lg overflow-hidden self-start">
          <Link href={`/graficos?mes=${shiftMonth(month, -1)}`} className="p-2 hover:bg-accent" aria-label="Mes anterior">
            <ChevronLeft className="w-4 h-4" />
          </Link>
          <span className="px-3 text-sm font-semibold min-w-36 text-center">{monthLong(month)}</span>
          <Link href={`/graficos?mes=${shiftMonth(month, 1)}`} className="p-2 hover:bg-accent" aria-label="Mes siguiente">
            <ChevronRight className="w-4 h-4" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl bg-card border border-border">
          <p className="text-xs text-muted-foreground">Entró</p>
          <p className="text-2xl font-bold" style={{ color: AZUL }}>{formatCLP(entradasMes)}</p>
        </div>
        <div className="p-4 rounded-xl bg-card border border-border">
          <p className="text-xs text-muted-foreground">Salió (máquina, doctores, laboratorio y gastos)</p>
          <p className="text-2xl font-bold" style={{ color: NARANJO }}>{formatCLP(salidasMes)}</p>
        </div>
        <div className="p-4 rounded-xl bg-card border border-border">
          <p className="text-xs text-muted-foreground">Le quedó a la clínica</p>
          <p className="text-2xl font-bold" style={{ color: sel.clinic_keeps >= 0 ? VERDE : "#e11d48" }}>
            {formatCLP(sel.clinic_keeps)}
          </p>
        </div>
      </div>

      {/* Entradas vs salidas por mes */}
      <div className="p-4 rounded-xl bg-card border border-border">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="font-bold text-foreground">Entradas y salidas por mes</h2>
          <div className="flex gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: AZUL }} />Entró</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: NARANJO }} />Salió</span>
          </div>
        </div>
        <div className="flex items-end gap-2 sm:gap-4 h-48 border-b border-border px-1">
          {serie.map((s) => (
            <div key={s.m} className="flex-1 min-w-0 flex items-end justify-center gap-1 h-full">
              <div
                className="w-full max-w-7 rounded-t"
                style={{ height: `${(s.entradas / maxMes) * 100}%`, background: AZUL }}
                title={`Entró ${formatCLP(s.entradas)}`}
              />
              <div
                className="w-full max-w-7 rounded-t"
                style={{ height: `${(s.salidas / maxMes) * 100}%`, background: NARANJO }}
                title={`Salió ${formatCLP(s.salidas)}`}
              />
            </div>
          ))}
        </div>
        <div className="flex gap-2 sm:gap-4 px-1 mt-1">
          {serie.map((s) => (
            <div key={s.m} className="flex-1 min-w-0 text-center">
              <p className="text-[11px] sm:text-xs font-semibold text-foreground">{monthShort(s.m)}</p>
              <p className="text-[11px]" style={{ color: s.ganancia >= 0 ? VERDE : "#e11d48" }}>
                {s.ganancia >= 0 ? "+" : "−"}
                {miles(Math.abs(s.ganancia))}
              </p>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground mt-2">
          Debajo de cada mes: lo que le quedó a la clínica. Mientras más meses uses la plataforma, más útil se vuelve este
          gráfico.
        </p>
      </div>

      {/* Entradas por día */}
      <div className="p-4 rounded-xl bg-card border border-border">
        <h2 className="font-bold text-foreground mb-3">Lo que entró cada día</h2>
        {dias.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin entradas este mes.</p>
        ) : (
          <div className="overflow-x-auto pb-1">
            <div className="w-fit min-w-full">
            <div className="flex items-end gap-1.5 h-40 border-b border-border px-1">
              {dias.map((d) => (
                <div
                  key={d.date}
                  className="flex-1 min-w-8 max-w-10 rounded-t"
                  style={{ height: `${(d.amount / maxDia) * 100}%`, background: AZUL }}
                  title={`${d.date.slice(8, 10)}/${d.date.slice(5, 7)}: ${formatCLP(d.amount)}`}
                />
              ))}
            </div>
            <div className="flex gap-1.5 px-1 mt-1">
              {dias.map((d) => (
                <div key={d.date} className="flex-1 min-w-8 max-w-10 text-center">
                  <p className="text-[11px] text-muted-foreground">{d.date.slice(8, 10)}/{d.date.slice(5, 7)}</p>
                  <p className="text-[10px] font-mono">{miles(d.amount)}</p>
                </div>
              ))}
            </div>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-card border border-border">
          <h2 className="font-bold text-foreground mb-3">En qué se fue la plata</h2>
          <BarrasHorizontales items={salidasDetalle} color={NARANJO} />
        </div>
        <div className="p-4 rounded-xl bg-card border border-border">
          <h2 className="font-bold text-foreground mb-3">Lo que entró por tratamiento</h2>
          <BarrasHorizontales items={porTratamiento} color={AZUL} />
        </div>
      </div>
    </div>
  );
}
