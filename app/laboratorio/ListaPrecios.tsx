"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, ChevronUp, Eye, EyeOff, Pencil, PlusCircle, X } from "lucide-react";
import { cn, formatCLP } from "@/lib/utils";
import { createLabPrice, updateLabPrice } from "@/app/actions/laboratorio";
import type { LabPrice } from "@/app/actions/laboratorio";

const inputCls =
  "px-2.5 py-1.5 text-sm bg-background border border-border rounded-lg outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

/** Lo que cobra un laboratorio por cada trabajo. Se edita aquí y se usa al crear prótesis y órdenes. */
export function ListaPrecios({ labId, prices }: { labId: string; prices: LabPrice[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<{ id: string; price: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ group_name: "", name: "", price: "" });
  const [error, setError] = useState<string | null>(null);

  const groups = [...new Set(prices.map((p) => p.group_name))];
  const count = prices.filter((p) => p.active).length;

  function run(action: () => Promise<{ error: string | null }>, done?: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (res.error) setError(res.error);
      else {
        done?.();
        router.refresh();
      }
    });
  }

  function savePrice() {
    if (!editing) return;
    const value = Math.round(Number(editing.price));
    if (editing.price === "" || !Number.isFinite(value) || value < 0) {
      setError("Precio inválido");
      return;
    }
    run(() => updateLabPrice(editing.id, { price: value }), () => setEditing(null));
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
      >
        {open ? "Ocultar precios" : count > 0 ? `Ver lista de precios (${count})` : "Agregar lista de precios"}
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {open && (
        <div className="mt-3 space-y-4">
          {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

          {groups.map((g) => (
            <div key={g}>
              <p className="px-2.5 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-bold">{g}</p>
              <ul className="divide-y divide-border">
                {prices.filter((p) => p.group_name === g).map((p) => (
                  <li key={p.id} className="flex items-center gap-2 px-2.5 py-2 text-sm">
                    <span className={cn("flex-1 min-w-0 text-foreground", !p.active && "line-through opacity-50")}>
                      {p.name}
                    </span>
                    {editing?.id === p.id ? (
                      <>
                        <input
                          type="number"
                          min="0"
                          autoFocus
                          value={editing.price}
                          onChange={(e) => setEditing({ id: p.id, price: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") savePrice();
                            if (e.key === "Escape") setEditing(null);
                          }}
                          aria-label={`Precio de ${p.name}`}
                          className={cn(inputCls, "w-28 font-mono")}
                        />
                        <button type="button" onClick={savePrice} disabled={isPending} title="Guardar" className="p-1.5 rounded-md text-primary hover:bg-accent">
                          <Check className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => setEditing(null)} title="Cancelar" className="p-1.5 rounded-md text-muted-foreground hover:bg-accent">
                          <X className="w-4 h-4" />
                        </button>
                      </>
                    ) : (
                      <>
                        <span className={cn("font-mono font-semibold whitespace-nowrap", !p.active && "opacity-50")}>
                          {p.price_from && <span className="font-normal text-muted-foreground">desde </span>}
                          {formatCLP(p.price)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setEditing({ id: p.id, price: String(p.price) })}
                          title="Cambiar precio"
                          className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => run(() => updateLabPrice(p.id, { active: !p.active }))}
                          title={p.active ? "Ocultar de la lista" : "Volver a mostrar"}
                          className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent"
                        >
                          {p.active ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}

          {adding ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(
                  () => createLabPrice({ lab_id: labId, group_name: draft.group_name, name: draft.name, price: Number(draft.price) }),
                  () => {
                    setDraft({ group_name: draft.group_name, name: "", price: "" });
                    setAdding(false);
                  }
                );
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                list={`grupos-${labId}`}
                required
                maxLength={80}
                placeholder="Grupo (ej: Acrílicas)"
                value={draft.group_name}
                onChange={(e) => setDraft({ ...draft, group_name: e.target.value })}
                className={cn(inputCls, "w-44")}
              />
              <datalist id={`grupos-${labId}`}>
                {groups.map((g) => <option key={g} value={g} />)}
              </datalist>
              <input
                required
                maxLength={160}
                placeholder="Trabajo"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className={cn(inputCls, "flex-1 min-w-40")}
              />
              <input
                required
                type="number"
                min="0"
                placeholder="Precio"
                value={draft.price}
                onChange={(e) => setDraft({ ...draft, price: e.target.value })}
                className={cn(inputCls, "w-28 font-mono")}
              />
              <button type="submit" disabled={isPending} className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50">
                Guardar
              </button>
              <button type="button" onClick={() => setAdding(false)} className="px-3 py-1.5 rounded-lg border border-border text-sm hover:bg-accent">
                Cancelar
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
            >
              <PlusCircle className="w-3.5 h-3.5" /> Agregar trabajo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
