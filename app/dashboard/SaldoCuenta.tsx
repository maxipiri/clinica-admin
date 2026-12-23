"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Landmark, Banknote, Trash2, Check, X, RefreshCw, Lock } from "lucide-react";
import { Monto, OjoMonto } from "@/components/MontosPrivados";
import { usePlegado, BotonPlegar } from "@/components/Plegable";
import { cn, formatCLP } from "@/lib/utils";
import { CARD_FEE_LABEL } from "@/lib/card-fee";
import { addBankEntry, voidBankEntry, type BankStatus } from "@/app/actions/saldo";

const inputCls =
  "w-full px-2.5 py-1.5 bg-background border border-border rounded-lg outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 text-sm font-mono";

function todayCL() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
}
function when(iso: string) {
  return new Date(iso).toLocaleString("es-CL", {
    timeZone: "America/Santiago",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
const num = (v: string) => Math.max(0, Math.round(Number(String(v).replace(/[.\s$]/g, "")) || 0));

type Mode = null | "balance" | "deposit" | "cash" | "reserve";

/**
 * Cuánto debería haber en la cuenta del banco ahora y cuánto efectivo falta depositar.
 * Parte del último saldo real anotado y suma/resta lo que pasa por la cuenta.
 */
export function SaldoCuenta({ status }: { status: BankStatus }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const { collapsed, toggle } = usePlegado("dash-saldo-cuenta");
  const [mode, setMode] = useState<Mode>(null);
  const [amount, setAmount] = useState("");
  const [cashAmount, setCashAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [showLines, setShowLines] = useState(false);

  const s = status;

  function open(m: Mode) {
    setMode(m);
    setError(null);
    setInfo(null);
    setAmount(m === "deposit" ? String(Math.max(0, s.cash)) : "");
    setCashAmount("");
    setNote("");
  }

  function save() {
    setError(null);
    const value = num(amount);
    startTransition(async () => {
      if (mode === "balance") {
        const res = await addBankEntry({ kind: "balance", amount: value, date: todayCL() });
        if (res.error) return setError(res.error);
        if (cashAmount !== "") {
          const r2 = await addBankEntry({ kind: "cash", amount: num(cashAmount), date: todayCL() });
          if (r2.error) return setError(r2.error);
        }
        if (res.expected != null) {
          const diff = value - res.expected;
          setInfo(
            diff === 0
              ? "¡Calza exacto con lo que esperaba la plataforma!"
              : `La plataforma esperaba ${formatCLP(res.expected)}. Diferencia: ${diff > 0 ? "+" : "−"}${formatCLP(Math.abs(diff))}${
                  diff < 0 ? " (falta plata: revisa gastos o pagos sin registrar)" : " (sobra: revisa pagos sin registrar)"
                }.`
          );
        }
      } else if (mode === "cash") {
        const res = await addBankEntry({ kind: "cash", amount: value, date: todayCL() });
        if (res.error) return setError(res.error);
      } else if (mode === "deposit") {
        const res = await addBankEntry({ kind: "deposit", amount: value, date: todayCL() });
        if (res.error) return setError(res.error);
      } else if (mode === "reserve") {
        const res = await addBankEntry({ kind: "reserve", amount: value, date: todayCL(), note });
        if (res.error) return setError(res.error);
      }
      setMode(null);
      router.refresh();
    });
  }

  function removeEntry(id: string, question = "¿Borrar este depósito?") {
    if (!confirm(question)) return;
    startTransition(async () => {
      const res = await voidBankEntry(id);
      if (res.error) setError(res.error);
      else router.refresh();
    });
  }

  const form = mode && (
    <div className="p-3 rounded-lg border border-primary/30 bg-primary/5 space-y-2">
      <label className="block text-xs font-semibold text-foreground">
        {mode === "balance"
          ? "¿Cuánto dice hoy tu cuenta del banco?"
          : mode === "deposit"
          ? "¿Cuánto efectivo depositaste en la cuenta?"
          : mode === "reserve"
          ? "¿Cuánta plata quieres apartar?"
          : "¿Cuánto efectivo tienes guardado ahora?"}
      </label>
      <input
        type="text"
        inputMode="numeric"
        autoFocus
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        placeholder="Ej: 512000"
        className={inputCls}
      />
      {mode === "reserve" && (
        <>
          <label htmlFor="apartar-nota" className="block text-xs font-semibold text-foreground pt-1">
            ¿Para qué es?
          </label>
          <input
            id="apartar-nota"
            type="text"
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ej: arriendo de enero"
            className={cn(inputCls, "font-sans")}
          />
          <p className="text-[11px] text-muted-foreground">
            Sigue contando en la cuenta, pero se descuenta de &quot;Disponible para usar&quot;.
          </p>
        </>
      )}
      {mode === "balance" && (
        <>
          <label className="block text-xs font-semibold text-foreground pt-1">
            Efectivo guardado sin depositar <span className="font-normal text-muted-foreground">(opcional)</span>
          </label>
          <input
            type="text"
            inputMode="numeric"
            value={cashAmount}
            onChange={(e) => setCashAmount(e.target.value)}
            placeholder="Déjalo vacío si no sabes"
            className={inputCls}
          />
          <p className="text-[11px] text-muted-foreground">
            Desde este momento la plataforma sumará los pagos con tarjeta y transferencias, y restará los gastos que se
            paguen desde la cuenta.
          </p>
        </>
      )}
      {error && <p className="text-xs text-rose-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={save}
          disabled={isPending || amount === "" || (mode === "reserve" && !note.trim())}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50"
        >
          <Check className="w-3.5 h-3.5" /> Guardar
        </button>
        <button
          type="button"
          onClick={() => setMode(null)}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-xs font-semibold hover:bg-accent"
        >
          <X className="w-3.5 h-3.5" /> Cancelar
        </button>
      </div>
    </div>
  );

  return (
    <div className="bg-card border-2 border-sky-200 rounded-xl">
      <div className={cn("px-4 py-2.5 flex items-center justify-between gap-2", !collapsed && "border-b border-sky-100")}>
        <h2 className="font-bold text-foreground flex items-center gap-1">
          <BotonPlegar collapsed={collapsed} onClick={toggle} className="-ml-2" />
          <Landmark className="w-4 h-4 text-sky-600" />
          <button type="button" onClick={toggle} className="hover:underline">
            Saldo en cuenta
          </button>
          <OjoMonto k="saldo" />
        </h2>
        {collapsed && s.base && (
          <span className="text-sm font-mono font-semibold text-sky-700">
            <Monto k="saldo" value={s.expected} />
          </span>
        )}
      </div>

      {!collapsed && (
        <div className="p-4 space-y-3 text-sm">
          {!s.ready ? (
            <p className="text-xs text-amber-600">
              Falta activar este panel en la base de datos (tabla <code>bank_ledger</code>).
            </p>
          ) : !s.base ? (
            <>
              <p className="text-muted-foreground text-xs">
                Anota una vez cuánto tienes en la cuenta del banco y desde ahí la plataforma te dirá cuánto debería
                haber, sumando y restando lo que registres.
              </p>
              {form ?? (
                <button
                  type="button"
                  onClick={() => open("balance")}
                  className="w-full py-2 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700"
                >
                  Anotar saldo de la cuenta
                </button>
              )}
            </>
          ) : (
            <>
              <div>
                <p className="text-xs text-muted-foreground">Debería haber en la cuenta</p>
                <p className={cn("text-3xl font-extrabold", s.expected >= 0 ? "text-sky-700" : "text-rose-600")}>
                  <Monto k="saldo" value={s.expected} />
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Partió de <Monto k="saldo" value={s.base.amount} /> anotado el {when(s.base.created_at)}
                </p>
              </div>

              <div className="space-y-1 text-xs">
                <Row label="Saldo anotado" value={s.base.amount} />
                {s.card_in > 0 && <Row label="+ Llegó de la máquina" value={s.card_in} />}
                {s.card_fees > 0 && <Row label={`− Comisión máquina (${CARD_FEE_LABEL} por día)`} value={-s.card_fees} />}
                {s.transfer_in > 0 && <Row label="+ Transferencias recibidas" value={s.transfer_in} />}
                {s.deposits > 0 && <Row label="+ Efectivo depositado" value={s.deposits} />}
                {s.bank_out > 0 && <Row label="− Gastos pagados desde la cuenta" value={-s.bank_out} />}
                {s.withdrawals > 0 && <Row label="− Retiros a efectivo" value={-s.withdrawals} />}
              </div>

              {s.card_pending.length > 0 && (
                <div className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-xs space-y-1">
                  <p className="font-semibold text-sky-900">Por llegar de la máquina</p>
                  {s.card_pending.map((p) => (
                    <div key={p.arrives} className="flex justify-between">
                      <span className="text-sky-900/80">
                        Llega el {p.arrives.split("-").reverse().slice(0, 2).join("/")}{" "}
                        <span className="text-[11px]">
                          (<Monto k="saldo" value={p.gross} /> − comisión <Monto k="saldo" value={p.fee} />)
                        </span>
                      </span>
                      <span className="font-mono font-semibold text-sky-900">
                        <Monto k="saldo" value={p.gross - p.fee} />
                      </span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-sky-200 pt-1 font-semibold text-sky-900">
                    <span>Cuando llegue, la cuenta quedará en</span>
                    <span className="font-mono">
                      <Monto
                        k="saldo"
                        value={s.expected + s.card_pending.reduce((t, p) => t + p.gross - p.fee, 0)}
                      />
                    </span>
                  </div>
                </div>
              )}

              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-amber-800 flex items-center gap-1">
                    <Banknote className="w-3.5 h-3.5" /> Efectivo por depositar
                  </p>
                  <p className="font-mono font-bold text-amber-900">
                    <Monto k="saldo" value={s.cash} />
                  </p>
                  {(s.cash_in > 0 || s.cash_out > 0) && (
                    <p className="text-[11px] text-amber-800/80">
                      Entró <Monto k="saldo" value={s.cash_in} />
                      {s.cash_out > 0 && (
                        <>
                          {" "}· salió <Monto k="saldo" value={s.cash_out} />
                        </>
                      )}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => open("deposit")}
                  disabled={!!mode}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-50"
                >
                  Lo deposité
                </button>
              </div>

              {s.reserves.length > 0 && (
                <div className="p-3 rounded-lg border border-border bg-muted/40 text-xs">
                  <p className="font-semibold text-foreground flex items-center gap-1">
                    <Lock className="w-3.5 h-3.5" /> Plata apartada
                  </p>
                  <ul className="divide-y divide-border">
                    {s.reserves.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                        <span className="min-w-0 break-words">{r.note}</span>
                        <span className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-semibold">
                            <Monto k="saldo" value={r.amount} />
                          </span>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => removeEntry(r.id, "¿Soltar esta plata? Volverá a contar como disponible.")}
                            className="py-1 font-semibold text-primary hover:underline disabled:opacity-50"
                          >
                            Soltar
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {form}
              {!mode && error && <p className="text-xs text-rose-600">{error}</p>}
              {info && <p className="text-xs font-semibold text-sky-800 bg-sky-50 rounded-lg p-2">{info}</p>}

              {!mode && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => open("balance")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-sky-300 text-sky-800 text-xs font-semibold hover:bg-sky-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Revisar con el banco
                  </button>
                  <button
                    type="button"
                    onClick={() => open("cash")}
                    className="px-3 py-1.5 rounded-lg border border-border text-xs font-semibold hover:bg-accent"
                  >
                    Contar efectivo
                  </button>
                  <button
                    type="button"
                    onClick={() => open("reserve")}
                    className="px-3 py-1.5 rounded-lg border border-border text-xs font-semibold hover:bg-accent"
                  >
                    Apartar plata
                  </button>
                  {s.lines.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowLines((v) => !v)}
                      className="px-3 py-1.5 rounded-lg border border-border text-xs font-semibold hover:bg-accent"
                    >
                      {showLines ? "Ocultar" : "Ver"} movimientos ({s.lines.length})
                    </button>
                  )}
                </div>
              )}

              {showLines && (
                <div className="divide-y divide-border border border-border rounded-lg text-xs">
                  {s.lines.map((l) => (
                    <div key={l.id} className="px-2.5 py-1.5 flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate">{l.label}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {when(l.when)} · {l.method} · {l.where === "cash" ? "efectivo" : "cuenta"}
                        </p>
                      </div>
                      <span className={cn("font-mono shrink-0", l.amount < 0 ? "text-rose-600" : "text-emerald-700")}>
                        <Monto k="saldo" value={l.amount} negative={l.amount < 0} />
                      </span>
                      {l.entryId && (
                        <button
                          type="button"
                          onClick={() => removeEntry(l.entryId!)}
                          className="p-1 text-muted-foreground hover:text-rose-600"
                          title="Borrar depósito"
                          aria-label="Borrar depósito"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {s.checks.filter((c) => c.expected != null).length > 0 && (
                <div className="text-[11px] text-muted-foreground space-y-0.5">
                  <p className="font-semibold text-foreground">Revisiones con el banco</p>
                  {s.checks
                    .filter((c) => c.expected != null)
                    .slice(0, 3)
                    .map((c) => {
                      const d = c.amount - (c.expected ?? 0);
                      return (
                        <p key={c.id}>
                          {when(c.created_at)}: esperaba <Monto k="saldo" value={c.expected ?? 0} />, había{" "}
                          <Monto k="saldo" value={c.amount} />{" "}
                          <span className={cn("font-semibold", d === 0 ? "text-emerald-700" : "text-rose-600")}>
                            {d === 0 ? "✓ calza" : `(${d > 0 ? "+" : "−"}${formatCLP(Math.abs(d))})`}
                          </span>
                        </p>
                      );
                    })}
                </div>
              )}

              <p className="text-[11px] text-muted-foreground">
                Lo de la máquina se suma al día hábil siguiente al pago (salta fines de semana, feriados y el 31 de diciembre). El efectivo se suma
                a la cuenta cuando aprietas &quot;Lo deposité&quot;.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("font-mono", value < 0 ? "text-rose-600" : "text-foreground")}>
        <Monto k="saldo" value={value} negative={value < 0} />
      </span>
    </div>
  );
}
