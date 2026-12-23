"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, X, PlusCircle, Trash2 } from "lucide-react";
import { Monto, OjoMonto } from "@/components/MontosPrivados";
import { usePlegado, BotonPlegar } from "@/components/Plegable";
import { cn } from "@/lib/utils";
import { PAYMENT_METHOD_LABEL } from "@/app/atenciones/categories";
import {
  addVariableExpense,
  voidVariableExpense,
  setExpensePersonal,
  type ExpenseCategory,
  type VariableExpense,
} from "@/app/actions/resumen";

const inputCls =
  "w-full px-2.5 py-1.5 bg-background border border-border rounded-lg outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm";

/** Categorías que se ofrecen siempre (si no existen, se crean al guardar). */
const SUGERIDAS = ["Marketing", "Insumos / materiales", "Mantención equipos", "Servicios básicos", "Otros egresos"];

function todayCL() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
}
function shortDate(iso: string) {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

/**
 * Gastos que NO son fijos (marketing, insumos, mantención...).
 * Se anotan como egreso en la caja y descuentan de la ganancia real.
 */
export function GastosClient({
  month,
  monthName,
  items,
  categories,
}: {
  month: string;
  monthName: string;
  items: VariableExpense[];
  categories: ExpenseCategory[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<string | null>(null);
  const { collapsed, toggle } = usePlegado("dash-gastos");

  const today = todayCL();
  const defaultDate = today.startsWith(month) ? today : `${month}-01`;
  const [form, setForm] = useState({ date: defaultDate, category: "Marketing", description: "", amount: "", payment_method: "transfer" });

  const total = items.reduce((s, i) => s + i.amount, 0);
  const catNames = Array.from(new Set([...SUGERIDAS, ...categories.map((c) => c.name)]));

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

  function save() {
    run(
      () =>
        addVariableExpense({
          date: form.date,
          category: form.category,
          description: form.description,
          amount: Number(form.amount),
          payment_method: form.payment_method,
        }),
      () => {
        setAdding(false);
        setForm((f) => ({ ...f, description: "", amount: "" }));
      }
    );
  }

  return (
    <div className="bg-card border border-border rounded-xl">
      <div className={cn("px-4 py-2.5 flex items-center justify-between gap-2", !collapsed && "border-b border-border")}>
        <h2 className="font-bold text-foreground flex items-center gap-1">
          <BotonPlegar collapsed={collapsed} onClick={toggle} className="-ml-2" />
          <button type="button" onClick={toggle} className="hover:underline">Gastos</button>
          <OjoMonto k="variables" />
        </h2>
        {collapsed ? (
          <span className="text-sm font-mono font-semibold">
            <Monto k="variables" value={total} />
          </span>
        ) : (
          <button
            type="button"
            onClick={() => {
              setAdding(true);
              setForm((f) => ({ ...f, date: defaultDate }));
            }}
            className="text-xs font-semibold text-primary inline-flex items-center gap-1 hover:underline"
          >
            <PlusCircle className="w-3.5 h-3.5" /> Agregar
          </button>
        )}
      </div>

      {!collapsed && (
        <>
          {error && <p className="px-4 pt-3 text-xs text-rose-600">{error}</p>}

          {adding && (
            <div className="p-3 space-y-2 border-b border-border bg-muted/40">
              <div className="flex flex-wrap gap-1.5">
                {catNames.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setForm({ ...form, category: c })}
                    className={cn(
                      "px-2.5 py-1 rounded-full border text-xs font-semibold",
                      form.category === c ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border hover:border-primary"
                    )}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <input
                className={inputCls}
                placeholder="Otra categoría (escríbela si no está arriba)"
                value={catNames.includes(form.category) ? "" : form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value || "Marketing" })}
              />
              <input
                className={inputCls}
                placeholder="Detalle (ej: Campaña Meta Ads prótesis)"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                autoFocus
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  className={cn(inputCls, "font-mono")}
                  type="number"
                  min="1"
                  placeholder="Monto"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
                <input
                  className={inputCls}
                  type="date"
                  value={form.date}
                  max={today}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                />
                <select
                  className={inputCls}
                  value={form.payment_method}
                  onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                >
                  {Object.entries(PAYMENT_METHOD_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAdding(false)}
                  className="px-3 py-1.5 rounded-lg border border-border text-xs font-semibold hover:bg-accent inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> Cancelar
                </button>
                <button
                  type="button"
                  disabled={isPending || !form.amount}
                  onClick={save}
                  className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" /> Guardar gasto
                </button>
              </div>
            </div>
          )}

          <div className="divide-y divide-border">
            {items.map((i) => (
              <div key={i.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate">{i.description}</p>
                  <p className="text-xs text-muted-foreground">
                    {shortDate(i.date)} · {i.category_name ?? "Sin categoría"} · {PAYMENT_METHOD_LABEL[i.payment_method] ?? i.payment_method}
                    {" · "}
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => run(() => setExpensePersonal(i.id, true))}
                      className="text-primary hover:underline disabled:opacity-50"
                      title="Pasarlo a Tus retiros: no cuenta como gasto de la clínica"
                    >
                      Es personal
                    </button>
                  </p>
                </div>
                {voiding === i.id ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-xs text-rose-600 mr-1">¿Borrar este gasto?</span>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => run(() => voidVariableExpense(i.id), () => setVoiding(null))}
                      className="px-2 py-1 rounded-md bg-rose-600 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      Sí
                    </button>
                    <button type="button" onClick={() => setVoiding(null)} className="px-2 py-1 rounded-md border border-border text-xs">
                      No
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="font-mono font-semibold mr-1">
                      <Monto k="variables" value={i.amount} />
                    </span>
                    <button
                      type="button"
                      onClick={() => setVoiding(i.id)}
                      className="p-1.5 rounded-md text-muted-foreground hover:text-rose-600 hover:bg-rose-50"
                      title="Borrar gasto"
                      aria-label="Borrar gasto"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
            {items.length === 0 && !adding && (
              <p className="px-4 py-4 text-xs text-muted-foreground">
                Sin gastos anotados en {monthName.toLowerCase()}. Aquí van los que no son fijos: marketing, insumos, mantención…
              </p>
            )}
          </div>

          {items.length > 0 && (
            <div className="px-4 py-2.5 border-t border-border flex justify-between text-sm font-bold">
              <span>Total gastos</span>
              <span className="font-mono">
                <Monto k="variables" value={total} />
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
