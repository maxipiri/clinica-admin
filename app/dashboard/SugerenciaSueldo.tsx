"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { HandCoins, Pencil, PlusCircle } from "lucide-react";
import { Monto, OjoMonto } from "@/components/MontosPrivados";
import { usePlegado, BotonPlegar } from "@/components/Plegable";
import { cn } from "@/lib/utils";
import { PAYMENT_METHOD_LABEL } from "@/app/atenciones/categories";
import { PERSONAL_CATEGORY } from "@/lib/caja";
import { addVariableExpense, setExpenseDetail, setExpensePersonal, type VariableExpense } from "@/app/actions/resumen";

const PCT_KEY = "clinica-admin:sueldo-maxi-pct";
const inputCls =
  "w-full px-2.5 py-1.5 bg-background border border-border rounded-lg outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm";
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/**
 * Lo que retira el dueño para sus cosas. Sale de la cuenta, pero no es gasto de la clínica:
 * se compara con un sueldo sugerido (un % de lo que pagaron los pacientes).
 */
export function SugerenciaSueldo({
  production,
  profit,
  withdrawals,
  items,
  month,
}: {
  production: number;
  profit: number;
  /** Todos los retiros del mes (incluye gastos fijos marcados como personales) */
  withdrawals: number;
  items: VariableExpense[];
  month: string;
}) {
  const router = useRouter();
  const { collapsed, toggle } = usePlegado("dash-sueldo-maxi");
  const [pct, setPct] = useState(10);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
  const fechaInicial = today.startsWith(month) ? today : `${month}-01`;
  const [form, setForm] = useState({ amount: "", description: "", date: fechaInicial, payment_method: "transfer" });

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(PCT_KEY));
      if (saved > 0 && saved <= 100) setPct(saved);
    } catch {
      /* sin almacenamiento: 10% */
    }
  }, []);

  function changePct(v: string) {
    const n = Math.min(100, Math.max(0, Number(v) || 0));
    setPct(n);
    try {
      localStorage.setItem(PCT_KEY, String(n));
    } catch {
      /* ignorar */
    }
  }

  function run(fn: () => Promise<{ error: string | null }>, ok?: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if (res.error) setError(res.error);
      else {
        ok?.();
        router.refresh();
      }
    });
  }

  const sueldo = Math.round((production * pct) / 100);
  const porRetirar = sueldo - withdrawals;
  const queda = profit - withdrawals;
  const fijos = withdrawals - items.reduce((t, i) => t + i.amount, 0);

  return (
    <div className="bg-card border border-emerald-200 dark:border-emerald-900 rounded-xl">
      <div className={cn("px-4 py-2.5 flex items-center justify-between gap-2", !collapsed && "border-b border-emerald-100 dark:border-emerald-900")}>
        <h2 className="font-bold text-foreground flex items-center gap-1">
          <BotonPlegar collapsed={collapsed} onClick={toggle} className="-ml-2" />
          <HandCoins className="w-4 h-4 text-emerald-600" />
          <button type="button" onClick={toggle} className="hover:underline">
            Tus retiros
          </button>
          <OjoMonto k="maxi" />
        </h2>
        {collapsed ? (
          <span className="text-sm font-mono font-semibold">
            <Monto k="maxi" value={withdrawals} />
          </span>
        ) : (
          <button
            type="button"
            onClick={() => {
              setAdding((v) => !v);
              setForm((f) => ({ ...f, date: fechaInicial }));
            }}
            className="text-xs font-semibold text-primary inline-flex items-center gap-1 hover:underline"
          >
            <PlusCircle className="w-3.5 h-3.5" /> Anotar retiro
          </button>
        )}
      </div>

      {!collapsed && (
        <>
          {error && <p className="px-4 pt-3 text-xs text-rose-600">{error}</p>}
          {adding && (
            <div className="p-3 space-y-2 border-b border-border bg-muted/40">
              <input
                className={inputCls}
                placeholder="En qué se gastó (ej: almuerzo con Mile)"
                maxLength={255}
                aria-label="Detalle del retiro"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  className={cn(inputCls, "font-mono")}
                  type="number"
                  min="1"
                  placeholder="Monto"
                  aria-label="Monto"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
                <input
                  className={inputCls}
                  type="date"
                  max={today}
                  aria-label="Fecha"
                  value={form.date}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                />
                <select
                  className={inputCls}
                  aria-label="Medio de pago"
                  value={form.payment_method}
                  onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                >
                  {Object.entries(PAYMENT_METHOD_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isPending || !form.amount || !form.description.trim()}
                  onClick={() =>
                    run(
                      () => addVariableExpense({ ...form, amount: Number(form.amount), category: PERSONAL_CATEGORY }),
                      () => {
                        setAdding(false);
                        setForm((f) => ({ ...f, amount: "", description: "" }));
                      }
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50"
                >
                  Guardar retiro
                </button>
              </div>
            </div>
          )}

          {(items.length > 0 || fijos > 0) && (
            <div className="divide-y divide-border border-b border-border">
              {items.map((i) => editing?.id === i.id ? (
                <form
                  key={i.id}
                  className="px-4 py-2 space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(() => setExpenseDetail(i.id, editing.text), () => setEditing(null));
                  }}
                >
                  <label htmlFor={`detalle-${i.id}`} className="block text-xs font-semibold text-foreground">
                    ¿En qué se gastaron estos <Monto k="maxi" value={i.amount} />?
                  </label>
                  <input
                    id={`detalle-${i.id}`}
                    autoFocus
                    maxLength={255}
                    className={inputCls}
                    value={editing.text}
                    onChange={(e) => setEditing({ id: i.id, text: e.target.value })}
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEditing(null)} className="px-3 py-1.5 rounded-lg border border-border text-xs font-semibold hover:bg-accent">
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={isPending || !editing.text.trim()}
                      className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50"
                    >
                      Guardar detalle
                    </button>
                  </div>
                </form>
              ) : (
                <div key={i.id} className="px-4 py-2 flex items-start justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <p className="break-words text-foreground">{i.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {ddmm(i.date)} · {PAYMENT_METHOD_LABEL[i.payment_method] ?? i.payment_method} ·{" "}
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => setEditing({ id: i.id, text: i.description })}
                        className="text-primary hover:underline disabled:opacity-50 inline-flex items-center gap-0.5"
                      >
                        <Pencil className="w-3 h-3" aria-hidden /> Detalle
                      </button>{" "}
                      ·{" "}
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => run(() => setExpensePersonal(i.id, false))}
                        className="text-primary hover:underline disabled:opacity-50"
                      >
                        Es de la clínica
                      </button>
                    </p>
                  </div>
                  <span className="font-mono font-semibold shrink-0">
                    <Monto k="maxi" value={i.amount} />
                  </span>
                </div>
              ))}
              {fijos > 0 && (
                <div className="px-4 py-2 flex justify-between text-sm">
                  <span className="text-muted-foreground">Gastos fijos personales</span>
                  <span className="font-mono font-semibold">
                    <Monto k="maxi" value={fijos} />
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="p-4 space-y-2 text-sm">
            <div className="flex justify-between items-center gap-2">
              <span className="text-muted-foreground flex items-center gap-1">
                Sueldo sugerido
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={pct}
                  onChange={(e) => changePct(e.target.value)}
                  className="w-14 px-1.5 py-0.5 bg-background border border-border rounded text-xs text-center font-mono"
                  aria-label="Porcentaje sugerido"
                />
                %
              </span>
              <span className="font-mono"><Monto k="maxi" value={sueldo} /></span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Ya retiraste</span>
              <span className="font-mono"><Monto k="maxi" value={withdrawals} /></span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>{porRetirar >= 0 ? "Te falta retirar" : "Te pasaste por"}</span>
              <span className={cn("font-mono", porRetirar < 0 ? "text-rose-600" : "text-emerald-700 dark:text-emerald-500")}>
                <Monto k="maxi" value={Math.abs(porRetirar)} />
              </span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 font-semibold">
              <span>Queda en la clínica</span>
              <span className={cn("font-mono", queda < 0 && "text-rose-600")}>
                <Monto k="maxi" value={queda} negative={queda < 0} />
              </span>
            </div>
            <p className="text-xs text-muted-foreground pt-1">
              El sueldo es el {pct}% de lo que pagaron los pacientes. Antes de retirar, mira que alcance en
              &quot;Disponible para usar&quot;.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
