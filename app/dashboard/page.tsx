import type { Metadata } from "next";
import Link from "next/link";
import {
  LayoutDashboard,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Users,
  Wallet,
  FlaskConical,
  Receipt,
  Tags,
  HandCoins,
  UserRound,
  FileSpreadsheet,
} from "lucide-react";
import { cn, formatCLP } from "@/lib/utils";
import {
  getMonthSummary,
  getRecurringExpenses,
  getVariableExpenses,
  getExpenseCategories,
} from "@/app/actions/resumen";
import { CATEGORIES } from "@/app/atenciones/categories";
import { GastosFijosClient } from "./GastosFijosClient";
import { GastosClient } from "./GastosClient";
import { SugerenciaSueldo } from "./SugerenciaSueldo";
import { ProtesisEnCurso, type ProtesisItem } from "./ProtesisEnCurso";
import { getAppointments } from "@/app/actions/atenciones";
import { getBankStatus, getPaidIncomeIds, getMyFirstName } from "@/app/actions/saldo";
import { VistaSimple, type VistaSimpleData, type MovimientoHoy } from "./VistaSimple";
import { getMovementsByDate } from "@/app/actions/caja";
import { CierreMes } from "./CierreMes";
import { getLabOrders } from "@/app/actions/laboratorio";
import { getOldDentistDebts } from "@/app/actions/liquidaciones";
import { reservaProtesis } from "@/lib/disponible";
import { proximaCuota } from "@/lib/cuotas";
import { isPersonalCategory } from "@/lib/caja";
import { LabAtrasado } from "./LabAtrasado";
import { AvisoTuu } from "./AvisoTuu";
import { AvisoRespaldo } from "./AvisoRespaldo";
import { Suspense } from "react";
import { DetalleCompleto } from "@/components/DetalleCompleto";
import { isCardPayment, cardArrivalDate } from "@/lib/card-fee";
import { SaldoCuenta } from "./SaldoCuenta";
import { PanelPlegable } from "@/components/Plegable";
import { CARD_FEE_LABEL } from "@/lib/card-fee";
import { MontosProvider, Monto, OjoMonto, OjoTodos, SiVisible } from "@/components/MontosPrivados";

export const metadata: Metadata = {
  title: "Dashboard",
};

const accesos = [
  { href: "/atenciones", label: "Atenciones", icon: ClipboardList },
  { href: "/pacientes", label: "Pacientes", icon: Users },
  { href: "/cobranza", label: "Cobranza", icon: HandCoins },
  { href: "/caja", label: "Caja", icon: Wallet },
  { href: "/laboratorio", label: "Laboratorio", icon: FlaskConical },
  { href: "/liquidaciones", label: "Liquidaciones", icon: Receipt },
  { href: "/prestaciones", label: "Prestaciones", icon: Tags },
  { href: "/dentistas", label: "Dentistas", icon: UserRound },
];

function currentMonthCL() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" }).slice(0, 7);
}
function shiftMonth(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function monthName(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const s = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 15));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const { mes } = await searchParams;
  const month = mes && /^\d{4}-\d{2}$/.test(mes) ? mes : currentMonthCL();
  const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
  const [summary, recurring, variables, expenseCats, allAppts, bank, paidIncomeIds, labOrders, nombre, movsHoy, oldDebts] = await Promise.all([
    getMonthSummary(month),
    getRecurringExpenses(month),
    getVariableExpenses(month),
    getExpenseCategories(),
    getAppointments(),
    getBankStatus(),
    getPaidIncomeIds(),
    getLabOrders(),
    getMyFirstName(),
    getMovementsByDate(todayStr),
    getOldDentistDebts(),
  ]);
  const labPorPagar = labOrders.filter((o) => !o.lab_paid && o.status !== "cancelled");
  const labById = new Map(labOrders.map((o) => [o.id, o]));
  const labAtrasados = labOrders.filter((o) => o.is_overdue);
  // Prótesis que todavía no terminan de pagarse (de cualquier mes)
  const protesis: ProtesisItem[] = allAppts
    .filter((a) => a.category === "prosthesis" && a.paid_amount < a.amount)
    .map((a) => ({
      id: a.id,
      date: a.date,
      patient: a.patient_name ?? "Paciente",
      description: a.description || a.treatment_name || "Prótesis",
      amount: a.amount,
      paid: a.paid_amount,
      lab: a.lab_cost,
      dentist: a.dentist_name ?? "Doctor",
      dentistPay: a.dentist_pay,
      labPaid: !!(a.lab_order_id && labById.get(a.lab_order_id)?.lab_paid),
      cuota: proximaCuota(
        a.payment_plan,
        a.paid_amount,
        (labById.get(a.lab_order_id ?? "")?.events ?? []).map((e) => e.stage ?? "")
      ),
      hasOrder: !!a.lab_order_id,
    }))
    .sort((x, y) => x.date.localeCompare(y.date));
  const name = monthName(month);

  // ── Vista simple: plata que hay, la que no es tuya y la disponible ──
  const todayCL = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
  // Lo que se les debe a los doctores desde el mes en que se anotó por primera vez el saldo del banco.
  // Lo anterior va aparte (DeudaAntigua), porque pudo pagarse por fuera de la plataforma.
  const trackingFrom = bank.tracking_from ?? `${todayCL.slice(0, 7)}-01`;
  const paidSet = new Set(paidIncomeIds);
  const owedMap = new Map<string, number>();
  let pendingOwed = 0;
  for (const a of allAppts) {
    if (a.voided_at) continue;
    for (const p of a.payments) {
      if (p.date < trackingFrom || paidSet.has(p.id) || p.dentist_share <= 0) continue;
      const arrives = isCardPayment(p.payment_method) ? cardArrivalDate(p.date) : p.date;
      if (arrives > todayCL) {
        pendingOwed += p.dentist_share;
        continue;
      }
      const who = a.dentist_name ?? "Doctor";
      owedMap.set(who, (owedMap.get(who) ?? 0) + p.dentist_share);
    }
  }
  // Laboratorio: se debe completo desde que se pide el trabajo, aunque el paciente no termine de pagar.
  const labMap = new Map<string, number>();
  for (const o of labPorPagar) {
    const lab = o.lab_name ?? "sin nombre";
    labMap.set(lab, (labMap.get(lab) ?? 0) + o.lab_cost);
  }
  // Prótesis en curso: lo que el saldo por cobrar no alcanza a cubrir del doctor
  // (y el laboratorio, si esa prótesis no tiene orden creada).
  const guardarProtesis = protesis.reduce((t, i) => {
    const r = reservaProtesis(i);
    return t + r.dentist + (i.hasOrder ? 0 : r.lab);
  }, 0);
  const MEDIO: Record<string, string> = {
    cash: "Efectivo",
    debit: "Débito",
    credit: "Crédito",
    transfer: "Transferencia",
    other: "Otro",
  };
  const movimientos: MovimientoHoy[] = movsHoy.map((m) => ({
    id: m.id,
    hora: new Date(m.created_at).toLocaleTimeString("es-CL", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "America/Santiago",
    }),
    texto: (m.description || "Movimiento").replace(/^Abono inicial — /, "").replace(/^Abono atención — /, "Abono · "),
    medio: MEDIO[m.payment_method] ?? m.payment_method,
    monto: m.type === "income" ? m.amount : -m.amount,
  }));
  const simple: VistaSimpleData = {
    ready: !!bank.base,
    bank: bank.expected,
    cash: bank.cash,
    owedDentists: [...owedMap.entries()]
      .filter(([, v]) => v > 0)
      .sort((x, y) => y[1] - x[1])
      .map(([name, amount]) => ({ name, amount })),
    reserveProtesis: guardarProtesis,
    reserves: bank.reserves.map((r) => ({ id: r.id, note: r.note ?? "Plata apartada", amount: r.amount })),
    owedLabs: [...labMap.entries()].filter(([, v]) => v > 0).map(([name, amount]) => ({ name, amount })),
    pendingCardNet: bank.card_pending.reduce((t, p) => t + p.gross - p.fee, 0),
    pendingCardArrives: bank.card_pending[0]?.arrives ?? null,
    pendingOwed,
    oldDebts,
  };

  // Vista simple: la plata que ENTRÓ este mes y lo que salió (por fecha de pago)
  const lines = [
    { label: "Pagaron los pacientes este mes", value: summary.paid, show: true },
    { label: "Otros ingresos", value: summary.other_income, show: summary.other_income !== 0 },
    {
      label: `Comisión de la máquina (${CARD_FEE_LABEL} del total del día con tarjeta)`,
      value: -summary.card_fees || 0,
      show: true,
      note: summary.card_fee_days
        .map((d) => `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}: ${formatCLP(d.total)} → ${formatCLP(d.fee)}`)
        .join(" · "),
    },
    {
      label: "Doctores (lo que les toca de lo que pagaron los pacientes)",
      value: -summary.dentists || 0,
      show: true,
      note:
        summary.dentists === 0
          ? ""
          : summary.dentists_paid === 0
          ? "Aún no se les paga: es lo que se les debe. Esa plata sigue en la cuenta hasta que les pagues."
          : summary.dentists_paid >= summary.dentists
          ? `Ya pagado completo (${formatCLP(summary.dentists_paid)}).`
          : `Ya pagado ${formatCLP(summary.dentists_paid)} · falta pagarles ${formatCLP(summary.dentists - summary.dentists_paid)}.`,
    },
    { label: "Descuentos hechos a doctores", value: summary.dentist_discounts, show: summary.dentist_discounts > 0 },
    { label: "Laboratorio (prótesis terminadas y lo facturado este mes)", value: -summary.lab || 0, show: true },
    { label: "Insumos", value: -summary.supplies || 0, show: summary.supplies !== 0 },
    { label: "Gastos (fijos y otros)", value: -summary.expenses || 0, show: true },
  ].filter((l) => l.show);
  const pendingRecurring = recurring.filter((r) => r.active && !r.loaded);
  const montoKeys = [
    "ganancia",
    "caja",
    "cobrar",
    "detalle",
    ...CATEGORIES.map((c) => `cat-${c.key}`),
    "gastos",
    "variables",
    "fijos",
    "maxi",
    "protesis",
    "saldo",
    "simple",
  ];

  return (
    <MontosProvider storageKey="clinica-admin:resultado-ocultos" keys={montoKeys}>
    <div className="space-y-5">
      <CierreMes
        day={Number(todayCL.slice(8, 10))}
        prevMonth={shiftMonth(todayCL.slice(0, 7), -1)}
        prevName={monthName(shiftMonth(todayCL.slice(0, 7), -1)).toLowerCase()}
      />
      {simple.ready ? (
        <VistaSimple data={simple} nombre={nombre} hoy={todayCL} movimientos={movimientos} />
      ) : (
        <p className="p-4 rounded-xl border border-sky-200 bg-sky-50 text-sm text-sky-900">
          Anota el saldo de tu cuenta del banco en el panel de abajo para ver cuánta plata tienes disponible.
        </p>
      )}
      <Suspense fallback={null}>
        <AvisoTuu month={todayCL.slice(0, 7)} />
      </Suspense>
      <Suspense fallback={null}>
        <AvisoRespaldo />
      </Suspense>
      <LabAtrasado items={labAtrasados.map((o) => ({ id: o.id, patient: o.patient_name, work: o.work_type, lab: o.lab_name ?? "laboratorio", days: o.days_total }))} />
      <SaldoCuenta status={bank} />

      <DetalleCompleto>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <LayoutDashboard className="w-6 h-6 text-primary" />
            Resultado del mes
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Lo que pagaron los pacientes y lo que le queda a la clínica después de pagar todo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
        <a
          href={`/dashboard/exportar?mes=${month}`}
          download
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-card text-sm font-semibold text-emerald-700 hover:bg-accent"
          title={`Descargar ${name} en Excel`}
        >
          <FileSpreadsheet className="w-4 h-4" /> Exportar Excel
        </a>
        <OjoTodos />
        <div className="inline-flex items-center bg-card border border-border rounded-lg overflow-hidden">
          <Link href={`/dashboard?mes=${shiftMonth(month, -1)}`} className="p-2 hover:bg-accent" aria-label="Mes anterior">
            <ChevronLeft className="w-4 h-4" />
          </Link>
          <span className="px-3 text-sm font-semibold min-w-36 text-center">{name}</span>
          <Link href={`/dashboard?mes=${shiftMonth(month, 1)}`} className="p-2 hover:bg-accent" aria-label="Mes siguiente">
            <ChevronRight className="w-4 h-4" />
          </Link>
        </div>
        </div>
      </div>

      {/* Lo pagado, lo que queda y lo que falta */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-5 rounded-xl border border-border bg-card">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">1 · Pagaron los pacientes</p>
            <OjoMonto k="caja" className="-mt-1.5 -mr-1.5" />
          </div>
          <p className="text-2xl font-bold text-foreground mt-1"><Monto k="caja" value={summary.paid} /></p>
          <p className="text-xs text-muted-foreground mt-1">
            <Monto k="caja" value={summary.paid_from_month} /> de atenciones de este mes
            {summary.paid_from_before > 0 && (
              <>
                {" "}+ <Monto k="caja" value={summary.paid_from_before} /> de saldos de meses anteriores
              </>
            )}
          </p>
        </div>
        <div className="p-5 rounded-xl border-2 border-emerald-200 bg-card">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">2 · Le queda a la clínica</p>
            <OjoMonto k="ganancia" className="-mt-1.5 -mr-1.5" />
          </div>
          <p className={cn("text-3xl font-extrabold mt-1", summary.clinic_keeps >= 0 ? "text-emerald-600" : "text-rose-600")}>
            <Monto k="ganancia" value={summary.clinic_keeps} />
          </p>
          <p className="text-xs text-muted-foreground mt-1">Ya descontado: máquina, doctores, laboratorio y gastos</p>
          {pendingRecurring.length > 0 && (
            <p className="text-xs text-amber-600 mt-1">
              Faltan cargar {pendingRecurring.length} gasto(s) fijo(s): quedará menos.
            </p>
          )}
        </div>
        <Link href="/cobranza" className="p-5 rounded-xl border border-border bg-card hover:shadow-md transition-shadow">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">3 · Falta que paguen (todas)</p>
            <OjoMonto k="cobrar" className="-mt-1.5 -mr-1.5" />
          </div>
          <p className={cn("text-2xl font-bold mt-1", summary.pending_all > 0 ? "text-rose-600" : "text-foreground")}>
            <Monto k="cobrar" value={summary.pending_all} />
          </p>
          <p className="text-xs text-primary mt-1 font-semibold">Ver quién debe →</p>
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-4 items-start">
        <div className="space-y-4">
          {/* Estado de resultado */}
          <div className="bg-card border border-border rounded-xl">
            <h2 className="px-4 py-2 font-bold text-foreground border-b border-border flex items-center justify-between">
              Cómo se llega a lo que le queda <OjoMonto k="detalle" className="-mr-1.5" />
            </h2>
            <div className="px-4 py-3 space-y-1.5 text-sm">
              {lines.map((l) => (
                <div key={l.label}>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">{l.label}</span>
                    <span className={cn("font-mono", l.value < 0 ? "text-rose-600" : "text-foreground font-semibold")}>
                      <Monto k="detalle" value={l.value} negative={l.value < 0} />
                    </span>
                  </div>
                  {"note" in l && l.note && (
                    <SiVisible k="detalle">
                      <p className="text-[11px] text-muted-foreground/80 -mt-0.5">{l.note}</p>
                    </SiVisible>
                  )}
                </div>
              ))}
              <div className="flex justify-between border-t border-border pt-2 mt-2 text-base font-bold">
                <span>Le queda a la clínica</span>
                <span className={cn("font-mono", summary.clinic_keeps >= 0 ? "text-emerald-600" : "text-rose-600")}>
                  <Monto k="detalle" value={summary.clinic_keeps} />
                </span>
              </div>
              {summary.withdrawals > 0 && (
                <>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Tus retiros personales</span>
                    <span className="font-mono text-rose-600">
                      <Monto k="detalle" value={-summary.withdrawals} negative />
                    </span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>Queda después de tus retiros</span>
                    <span className="font-mono">
                      <Monto
                        k="detalle"
                        value={summary.clinic_keeps - summary.withdrawals}
                        negative={summary.clinic_keeps < summary.withdrawals}
                      />
                    </span>
                  </div>
                </>
              )}
              <p className="text-xs text-muted-foreground pt-2">
                Todo se cuenta en el mes en que entra o sale la plata. Prótesis: el abono entra el mes en que se abona; al
                terminarla entra el saldo y salen el laboratorio y la parte completa del doctor.
              </p>
            </div>
          </div>

          {/* Por categoría */}
          <div className="grid grid-cols-2 xl:grid-cols-3 gap-3">
            {summary.by_category.map((c) => {
              const meta = CATEGORIES.find((x) => x.key === c.category)!;
              return (
                <div key={c.category} className="p-4 bg-card border border-border rounded-xl">
                  <p className="flex items-center gap-1.5 text-sm font-bold text-foreground">
                    <meta.icon className="w-4 h-4 text-primary" /> {meta.plural}
                    <span className="ml-auto text-xs font-normal text-muted-foreground">{c.count}</span>
                    <OjoMonto k={`cat-${c.category}`} className="-my-1 -mr-2" />
                  </p>
                  <p className="text-xs text-muted-foreground mt-2">Pagaron este mes</p>
                  <p className="font-mono font-semibold"><Monto k={`cat-${c.category}`} value={c.paid} /></p>
                </div>
              );
            })}
          </div>

          {/* Gastos por categoría */}
          <PanelPlegable
            id="dash-gastos-categoria"
            title="Gastos por categoría"
            right={
              <span className="flex items-center gap-1 font-bold">
                <span className="font-mono"><Monto k="gastos" value={summary.expenses} /></span>
                <OjoMonto k="gastos" className="-mr-1.5" />
              </span>
            }
          >
            {summary.expenses_by_category.length === 0 ? (
              <p className="px-4 py-4 text-sm text-muted-foreground">
                Sin gastos registrados en {name.toLowerCase()}. Anótalos en el panel <b>Gastos</b> (marketing, insumos…)
                o carga los <b>gastos fijos</b>.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {summary.expenses_by_category.map((e) => (
                  <div key={e.name} className="px-4 py-2 flex justify-between text-sm">
                    <span>{e.name}</span>
                    <span className="font-mono"><Monto k="gastos" value={e.amount} /></span>
                  </div>
                ))}
              </div>
            )}
          </PanelPlegable>
        </div>

        <div className="space-y-4">
          <SugerenciaSueldo
            production={summary.paid}
            profit={summary.clinic_keeps}
            withdrawals={summary.withdrawals}
            items={variables.filter((v) => isPersonalCategory(v.category_name))}
            month={month}
          />
          <ProtesisEnCurso items={protesis} />
          <GastosClient month={month} monthName={name} items={variables.filter((v) => !isPersonalCategory(v.category_name))} categories={expenseCats} />
          <GastosFijosClient month={month} monthName={name} items={recurring} />

          <div className="grid grid-cols-2 gap-2">
            {accesos.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-border bg-card text-sm font-medium hover:border-primary hover:text-primary transition-colors"
              >
                <Icon className="w-4 h-4" /> {label}
              </Link>
            ))}
          </div>
        </div>
      </div>
      </DetalleCompleto>
    </div>
    </MontosProvider>
  );
}
