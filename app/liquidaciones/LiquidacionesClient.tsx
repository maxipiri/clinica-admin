"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Receipt,
  Calculator,
  CreditCard,
  CheckCircle2,
  Clock,
  FileText,
  Undo2,
} from "lucide-react";
import { formatCLP } from "@/lib/utils";
import {
  calculateSettlementPreview,
  paySettlement,
  payDentistItems,
  voidPayout,
} from "@/app/actions/liquidaciones";
import type { Settlement, SettlementPreview, Payout } from "@/app/actions/liquidaciones";

const METHOD: Record<string, string> = {
  cash: "Efectivo",
  debit: "Débito",
  credit: "Crédito",
  transfer: "Transferencia",
  other: "Otro",
};
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
import type { Dentist } from "@/app/actions/dentistas";

export function LiquidacionesClient({
  settlements = [],
  payouts = [],
  dentists = [],
  currentMonth,
}: {
  settlements?: Settlement[];
  payouts?: Payout[];
  dentists?: Dentist[];
  currentMonth: string; // YYYY-MM
}) {
  const router = useRouter();
  const safeSettlements = settlements ?? [];
  const safeDentists = dentists ?? [];
  const safePayouts = payouts ?? [];

  const [month, setMonth] = useState(currentMonth);
  const [selectedDentist, setSelectedDentist] = useState<string>(
    safeDentists[0]?.id ?? ""
  );

  const [preview, setPreview] = useState<SettlementPreview | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [payOpen, setPayOpen] = useState(false);
  const [discount, setDiscount] = useState("");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });

  // Una fila por pago del paciente
  const lines = (preview?.appointments ?? [])
    .flatMap((a) =>
      a.payments.map((p) => ({
        ...p,
        patient_name: a.patient_name,
        description: a.description,
        appt_amount: a.amount,
        lab_cost: a.lab_cost,
        rule: a.rule,
      }))
    )
    .sort((x, y) => x.date.localeCompare(y.date));
  const payable = lines.filter((l) => !l.paid_on && l.share > 0);
  const selectedTotal = lines.filter((l) => selected.has(l.id)).reduce((t, l) => t + l.share, 0);

  const discountValue = Math.max(0, Math.round(Number(discount) || 0));

  function toggleLine(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Recalcula y deja marcado por defecto lo pendiente que ya llegó a la cuenta. */
  async function loadPreview() {
    const res = await calculateSettlementPreview(selectedDentist, month);
    if (res.error) {
      setError(res.error);
      setPreview(null);
      return;
    }
    setPreview(res.data);
    const pre = new Set<string>();
    for (const a of res.data?.appointments ?? [])
      for (const p of a.payments) if (!p.paid_on && p.share > 0 && !p.arrives) pre.add(p.id);
    setSelected(pre);
  }

  function handlePayMarked(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!preview) return;
    const fd = new FormData(e.currentTarget);
    const method = fd.get("payment_method") as string;
    setError(null);
    startTransition(async () => {
      const res = await payDentistItems({
        dentist_id: preview.dentist_id,
        monthStr: month,
        income_ids: [...selected],
        payment_method: method,
        date: fd.get("date") as string,
        discount: discountValue,
        discount_note: (fd.get("discount_note") as string) ?? "",
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      setPayOpen(false);
      await loadPreview();
      router.refresh();
    });
  }

  function handleVoidPayout(p: Payout) {
    if (!confirm(`¿Anular el pago de ${formatCLP(p.amount)} a ${p.dentist_name}? Esos tratamientos vuelven a quedar pendientes.`)) return;
    setError(null);
    startTransition(async () => {
      const res = await voidPayout(p.id);
      if (res.error) setError(res.error);
      else {
        if (preview) await loadPreview();
        router.refresh();
      }
    });
  }
  const [payTarget, setPayTarget] = useState<Settlement | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Calcular previsualización
  function handleCalculate() {
    if (!selectedDentist) return;
    setError(null);

    startTransition(async () => {
      await loadPreview();
    });
  }

  // Pagar liquidación
  function handlePay(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!payTarget) return;
    const fd = new FormData(e.currentTarget);
    const method = fd.get("payment_method") as string;
    setError(null);

    startTransition(async () => {
      const res = await paySettlement({
        settlement_id: payTarget.id,
        payment_method: method,
      });
      if (res.error) {
        setError(res.error);
      } else {
        setPayTarget(null);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      {/* Calculadora / Generador de Liquidación */}
      <div className="p-5 bg-card border border-border rounded-xl space-y-4">
        <div className="flex items-center gap-2">
          <Calculator className="w-5 h-5 text-primary" />
          <h3 className="font-bold text-foreground text-base">Generar Liquidación Mensual</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-foreground mb-1">
              Mes de liquidación
            </label>
            <input
              type="month"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setPreview(null);
              }}
              className="w-full px-3 py-2 bg-background border border-border rounded-lg text-sm outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground mb-1">
              Dentista
            </label>
            <select
              value={selectedDentist}
              onChange={(e) => {
                setSelectedDentist(e.target.value);
                setPreview(null);
              }}
              className="w-full px-3 py-2 bg-background border border-border rounded-lg text-sm outline-none focus:border-primary"
            >
              <option value="">Seleccionar dentista...</option>
              {safeDentists.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name} ({d.commission_pct}% - {d.commission_base === "net" ? "Neto" : "Bruto"})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              onClick={handleCalculate}
              disabled={isPending || !selectedDentist}
              className="w-full py-2 px-4 bg-primary text-primary-foreground font-semibold text-sm rounded-lg hover:opacity-95 transition-opacity disabled:opacity-50"
            >
              {isPending ? "Calculando..." : "Calcular Liquidación"}
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400 text-xs font-medium border border-rose-200">
            {error}
          </div>
        )}

        {/* Desglose de cálculo (preview) */}
        {preview && (
          <div className="mt-4 p-4 rounded-xl bg-muted/40 border border-border space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h4 className="font-bold text-foreground text-sm">Liquidación: {preview.dentist_name}</h4>
                <p className="text-xs text-muted-foreground">
                  Período: {preview.month.substring(0, 7)} · Base:{" "}
                  {preview.commission_base === "net" ? "Neta (descuenta laboratorio)" : "Bruta"} ·{" "}
                  {preview.pay_mode === "fixed"
                    ? `Pago fijo: ${formatCLP(preview.fixed_fee ?? 0)} por atención`
                    : `Comisión: ${preview.commission_pct}%`}
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs text-muted-foreground block">Falta pagarle</span>
                <span className="text-xl font-extrabold text-primary">
                  {formatCLP(preview.ready_total + preview.waiting_total)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-2.5 rounded-lg bg-card border border-border">
                <span className="text-muted-foreground block">Le toca este mes</span>
                <span className="font-bold text-foreground text-sm">{formatCLP(preview.amount_due)}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-card border border-emerald-200">
                <span className="text-muted-foreground block">Ya pagado</span>
                <span className="font-bold text-emerald-700 text-sm">{formatCLP(preview.paid_total)}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-card border border-primary/30">
                <span className="text-muted-foreground block">Para pagar ahora</span>
                <span className="font-bold text-primary text-sm">{formatCLP(preview.ready_total)}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-card border border-sky-200">
                <span className="text-muted-foreground block">Tarjeta por llegar</span>
                <span className="font-bold text-sky-700 text-sm">{formatCLP(preview.waiting_total)}</span>
              </div>
            </div>

            {!preview.payouts_ready && (
              <p className="text-xs text-amber-600">
                Falta activar en la base de datos el registro de pagos por partes (tablas dentist_payouts).
              </p>
            )}

            {/* Desglose por pago: marcar lo que se le paga ahora */}
            {lines.length > 0 && (
              <div className="border border-border rounded-lg bg-card overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/60 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 w-8">
                        <input
                          type="checkbox"
                          aria-label="Marcar todo lo pendiente"
                          checked={payable.length > 0 && payable.every((l) => selected.has(l.id))}
                          onChange={(e) =>
                            setSelected(e.target.checked ? new Set(payable.map((l) => l.id)) : new Set())
                          }
                          disabled={payable.length === 0}
                        />
                      </th>
                      <th className="text-left font-semibold px-3 py-2">Pagó</th>
                      <th className="text-left font-semibold px-3 py-2">Paciente / tratamiento</th>
                      <th className="text-right font-semibold px-3 py-2">Monto pagado</th>
                      <th className="text-left font-semibold px-3 py-2">Regla</th>
                      <th className="text-right font-semibold px-3 py-2">Parte doctor</th>
                      <th className="text-left font-semibold px-3 py-2">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {lines.map((l) => {
                      const isPaid = !!l.paid_on;
                      const canPay = !isPaid && l.share > 0;
                      return (
                        <tr
                          key={l.id}
                          className={isPaid ? "bg-emerald-50/50 text-muted-foreground" : selected.has(l.id) ? "bg-primary/5" : ""}
                        >
                          <td className="px-3 py-2">
                            {isPaid ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            ) : canPay ? (
                              <input
                                type="checkbox"
                                aria-label={`Pagar ${l.patient_name}`}
                                checked={selected.has(l.id)}
                                onChange={() => toggleLine(l.id)}
                              />
                            ) : null}
                          </td>
                          <td className={`px-3 py-2 whitespace-nowrap ${isPaid ? "line-through" : "text-muted-foreground"}`}>
                            {ddmm(l.date)}
                            <span className="block text-[10px]">{METHOD[l.method] ?? l.method}</span>
                          </td>
                          <td className={`px-3 py-2 ${isPaid ? "line-through" : ""}`}>
                            <span className={`font-semibold block ${isPaid ? "" : "text-foreground"}`}>{l.patient_name}</span>
                            <span className="text-muted-foreground">
                              {l.description} · valor {formatCLP(l.appt_amount)}
                              {l.lab_cost > 0 ? ` · lab ${formatCLP(l.lab_cost)}` : ""}
                            </span>
                          </td>
                          <td className={`px-3 py-2 text-right font-mono ${isPaid ? "line-through" : ""}`}>
                            {formatCLP(l.amount)}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{l.rule}</td>
                          <td
                            className={`px-3 py-2 text-right font-mono font-bold ${
                              isPaid ? "line-through" : l.share > 0 ? "text-primary" : "text-muted-foreground"
                            }`}
                          >
                            {formatCLP(l.share)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {isPaid ? (
                              <span className="text-emerald-700 font-semibold">Pagado {ddmm(l.paid_on!)}</span>
                            ) : l.share === 0 ? (
                              <span className="text-muted-foreground">Abono: se paga al terminar</span>
                            ) : l.arrives ? (
                              <span className="text-sky-700 font-semibold">Tarjeta llega {ddmm(l.arrives)}</span>
                            ) : (
                              <span className="text-amber-700 font-semibold">Pendiente</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="px-3 py-2 text-[11px] text-muted-foreground border-t border-border">
                  Marca lo que le pagas ahora y aprieta &quot;Pagar marcados&quot;: queda tachado y no se vuelve a sumar.
                  Lo pagado con tarjeta que todavía no llega a la cuenta queda sin marcar. Prótesis: la parte completa de
                  al doctor se le paga cuando el paciente termina de pagar (los abonos no se liquidan).
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <span className="text-xs text-muted-foreground">
                Marcado: <strong className="text-foreground">{formatCLP(selectedTotal)}</strong>
              </span>
              <button
                onClick={() => {
                  setError(null);
                  setDiscount("");
                  setPayOpen(true);
                }}
                disabled={isPending || selected.size === 0 || !preview.payouts_ready}
                className="px-4 py-2 bg-primary text-primary-foreground text-xs font-bold rounded-lg hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <CreditCard className="w-3.5 h-3.5" />
                Pagar marcados ({formatCLP(selectedTotal)})
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Pagos hechos a doctores */}
      <div>
        <h3 className="font-bold text-foreground text-base mb-3 flex items-center gap-2">
          <Receipt className="w-5 h-5 text-primary" />
          Pagos hechos a doctores
        </h3>
        {safePayouts.length === 0 ? (
          <div className="py-6 px-4 text-center bg-card border border-border rounded-xl text-xs text-muted-foreground">
            Todavía no hay pagos registrados. Calcula la liquidación, marca lo que pagas y aprieta &quot;Pagar marcados&quot;.
          </div>
        ) : (
          <div className="bg-card border border-border rounded-xl divide-y divide-border overflow-hidden">
            {safePayouts.map((p) => (
              <div key={p.id} className={`p-3 flex items-center justify-between gap-3 ${p.voided ? "opacity-50" : ""}`}>
                <div>
                  <p className={`font-semibold text-sm text-foreground ${p.voided ? "line-through" : ""}`}>{p.dentist_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {ddmm(p.date)} · {p.method_label} · {p.items} {p.items === 1 ? "tratamiento" : "tratamientos"}
                    {p.voided ? " · Anulado" : ""}
                  </p>
                  {p.discount > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Le tocaban {formatCLP(p.amount + p.discount)}, menos {formatCLP(p.discount)} ({p.discount_note})
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span className={`font-mono font-bold ${p.voided ? "line-through" : "text-foreground"}`}>
                    {formatCLP(p.amount)}
                  </span>
                  {!p.voided && (
                    <button
                      onClick={() => handleVoidPayout(p)}
                      disabled={isPending}
                      className="p-1.5 text-muted-foreground hover:text-rose-600"
                      title="Anular este pago"
                      aria-label="Anular este pago"
                    >
                      <Undo2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Historial de Liquidaciones (sistema anterior) */}
      {safeSettlements.length > 0 && (
      <div>
        <h3 className="font-bold text-foreground text-base mb-3 flex items-center gap-2">
          <Receipt className="w-5 h-5 text-primary" />
          Liquidaciones anteriores
        </h3>

        {safeSettlements.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 px-4 text-center bg-card border border-border rounded-xl">
            <FileText className="w-10 h-10 text-muted-foreground mb-2" />
            <h4 className="font-semibold text-foreground text-sm">Sin liquidaciones generadas</h4>
            <p className="text-muted-foreground text-xs max-w-sm mt-1">
              Usa la calculadora superior para generar las liquidaciones de honorarios de cada dentista.
            </p>
          </div>
        ) : (
          <div className="bg-card border border-border rounded-xl divide-y divide-border overflow-hidden">
            {safeSettlements.map((s) => {
              const isPaid = s.status === "paid";

              return (
                <div
                  key={s.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/20 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-foreground text-sm">
                        {s.dentist_name}
                      </h4>
                      <span className="text-xs px-2 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                        {s.month.substring(0, 7)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium ${
                          isPaid
                            ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"
                            : "bg-amber-500/10 text-amber-600 border border-amber-500/20"
                        }`}
                      >
                        {isPaid ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                        {isPaid ? "Pagada" : "Borrador"}
                      </span>
                    </div>

                    <p className="text-xs text-muted-foreground">
                      Base atenciones: {formatCLP(s.gross_total)} · Comisión pactada: {s.commission_pct}%
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4">
                    <div className="text-right">
                      <span className="text-xs text-muted-foreground block">Total a pagar</span>
                      <span className="text-base font-extrabold text-foreground">
                        {formatCLP(s.amount_due)}
                      </span>
                    </div>

                    {!isPaid ? (
                      <button
                        onClick={() => {
                          setError(null);
                          setPayTarget(s);
                        }}
                        className="px-3 py-1.5 bg-primary text-primary-foreground text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 hover:opacity-90"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        Pagar
                      </button>
                    ) : (
                      <span className="text-xs text-muted-foreground italic">
                        Liquidado en caja
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* Modal pagar marcados */}
      {payOpen && preview && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-card w-full max-w-sm rounded-2xl border border-border shadow-xl p-6">
            <h3 className="text-base font-bold text-foreground mb-1">Pagar a {preview.dentist_name}</h3>
            <p className="text-xs text-muted-foreground mb-4">
              {selected.size} {selected.size === 1 ? "tratamiento" : "tratamientos"} · Total:{" "}
              <strong className="text-foreground">{formatCLP(selectedTotal)}</strong>
            </p>
            <form onSubmit={handlePayMarked} className="space-y-4 text-sm">
              {error && (
                <div className="p-2.5 rounded-lg bg-rose-50 text-rose-700 text-xs border border-rose-200">{error}</div>
              )}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">¿Cómo le pagas?</label>
                <select
                  name="payment_method"
                  defaultValue="transfer"
                  className="w-full px-3 py-2 bg-background border border-border rounded-lg outline-none focus:border-primary text-xs"
                >
                  <option value="transfer">Transferencia</option>
                  <option value="cash">Efectivo</option>
                  <option value="other">Otro</option>
                </select>
              </div>
              <div>
                <label htmlFor="pay-date" className="block text-xs font-semibold text-foreground mb-1">Fecha del pago</label>
                <input
                  id="pay-date"
                  name="date"
                  type="date"
                  required
                  max={today}
                  defaultValue={today}
                  className="w-full px-3 py-2 bg-background border border-border rounded-lg outline-none focus:border-primary text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="pay-discount" className="block text-xs font-semibold text-foreground mb-1">Descuento (opcional)</label>
                  <input
                    id="pay-discount"
                    type="number"
                    min="0"
                    max={Math.max(0, selectedTotal - 1)}
                    step="1"
                    placeholder="0"
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                    className="w-full px-3 py-2 bg-background border border-border rounded-lg outline-none focus:border-primary text-xs font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="pay-discount-note" className="block text-xs font-semibold text-foreground mb-1">
                    Motivo{discountValue > 0 ? " *" : ""}
                  </label>
                  <input
                    id="pay-discount-note"
                    name="discount_note"
                    placeholder="Ej: almuerzo"
                    maxLength={200}
                    required={discountValue > 0}
                    className="w-full px-3 py-2 bg-background border border-border rounded-lg outline-none focus:border-primary text-xs"
                  />
                </div>
              </div>
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <div className="flex justify-between font-bold">
                  <span>Le pagas</span>
                  <span className="font-mono">{formatCLP(Math.max(0, selectedTotal - discountValue))}</span>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Sale ese monto de Caja y los tratamientos quedan pagados completos.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayOpen(false)}
                  className="px-4 py-2 border border-border rounded-lg text-foreground hover:bg-accent text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-4 py-2 bg-primary text-primary-foreground font-semibold rounded-lg text-xs hover:opacity-95 disabled:opacity-50"
                >
                  {isPending ? "Guardando..." : "Confirmar pago"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Confirmar Pago */}
      {payTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-card w-full max-w-sm rounded-2xl border border-border shadow-xl p-6">
            <h3 className="text-base font-bold text-foreground mb-1">Pagar Liquidación</h3>
            <p className="text-xs text-muted-foreground mb-4">
              {payTarget.dentist_name} — Mes: {payTarget.month.substring(0, 7)} · Total:{" "}
              <strong className="text-foreground">{formatCLP(payTarget.amount_due)}</strong>
            </p>

            <form onSubmit={handlePay} className="space-y-4 text-sm">
              {error && (
                <div className="p-2.5 rounded-lg bg-rose-50 text-rose-700 dark:bg-rose-950/30 text-xs border border-rose-200">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Medio de egreso (Caja) *
                </label>
                <select
                  name="payment_method"
                  required
                  defaultValue="transfer"
                  className="w-full px-3 py-2 bg-background border border-border rounded-lg outline-none focus:border-primary text-xs"
                >
                  <option value="transfer">Transferencia bancaria</option>
                  <option value="cash">Efectivo</option>
                  <option value="other">Otro</option>
                </select>
                <p className="text-xs text-muted-foreground mt-1.5">
                  Se registrará automáticamente un <strong>egreso en Caja</strong> bajo la categoría "Remuneraciones / comisiones".
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayTarget(null)}
                  className="px-4 py-2 border border-border rounded-lg text-foreground hover:bg-accent text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-4 py-2 bg-primary text-primary-foreground font-semibold rounded-lg text-xs hover:opacity-95 disabled:opacity-50"
                >
                  {isPending ? "Procesando..." : "Confirmar pago"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
