"use client";

import { Wallet, HandCoins, PiggyBank } from "lucide-react";
import { Monto, OjoMonto } from "@/components/MontosPrivados";
import { cn } from "@/lib/utils";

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

const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Los 3 números del día a día: plata que hay, la que no es tuya y la disponible. */
export function VistaSimple({ data }: { data: VistaSimpleData }) {
  const owed = data.owedDentists.reduce((t, d) => t + d.amount, 0);
  const plata = data.bank + data.cash;
  const owedLab = data.owedLabs.reduce((t, l) => t + l.amount, 0);
  const noEsTuya = owed + data.reserveProtesis + owedLab;
  const disponible = plata - noEsTuya;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Tu plata hoy</h1>
          <p className="text-sm text-muted-foreground">Lo que hay, lo que no es tuyo y lo que puedes usar.</p>
        </div>
        <OjoMonto k="simple" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-5 rounded-xl border border-border bg-card">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
            <Wallet className="w-4 h-4 text-sky-600" /> 1 · Plata que hay
          </p>
          <p className="text-3xl font-extrabold text-foreground mt-1">
            <Monto k="simple" value={plata} />
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Cuenta <Monto k="simple" value={data.bank} />
            {data.cash > 0 && (
              <>
                {" "}+ efectivo <Monto k="simple" value={data.cash} />
              </>
            )}
          </p>
        </div>

        <div className="p-5 rounded-xl border border-rose-200 bg-card">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
            <HandCoins className="w-4 h-4 text-rose-600" /> 2 · No es tuya
          </p>
          <p className="text-3xl font-extrabold text-rose-600 mt-1">
            <Monto k="simple" value={noEsTuya} />
          </p>
          <div className="text-xs text-muted-foreground mt-1 space-y-0.5">
            {data.owedDentists.map((d) => (
              <p key={d.name}>
                Se le debe a {d.name}: <Monto k="simple" value={d.amount} />
              </p>
            ))}
            {data.owedLabs.map((l) => (
              <p key={l.name}>
                Se le debe al laboratorio {l.name}: <Monto k="simple" value={l.amount} />
              </p>
            ))}
            {data.reserveProtesis > 0 && (
              <p>
                Guardar para entregar prótesis: <Monto k="simple" value={data.reserveProtesis} />
              </p>
            )}
            {noEsTuya === 0 && <p>No le debes nada a nadie.</p>}
          </div>
        </div>

        <div className="p-5 rounded-xl border-2 border-emerald-300 bg-card">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
            <PiggyBank className="w-4 h-4 text-emerald-600" /> 3 · Disponible
          </p>
          <p className={cn("text-4xl font-extrabold mt-1", disponible >= 0 ? "text-emerald-600" : "text-rose-600")}>
            <Monto k="simple" value={disponible} />
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {disponible >= 0 ? "Es lo único que puedes gastar." : "Ojo: lo que debes es más de lo que hay."}
          </p>
        </div>
      </div>

      {data.pendingCardNet > 0 && (
        <p className="text-xs text-muted-foreground px-1">
          Además, {data.pendingCardArrives ? `el ${ddmm(data.pendingCardArrives)}` : "pronto"} llegan{" "}
          <strong className="text-foreground">
            <Monto k="simple" value={data.pendingCardNet} />
          </strong>{" "}
          de la máquina
          {data.pendingOwed > 0 && (
            <>
              {" "}(de eso, <Monto k="simple" value={data.pendingOwed} /> es de las doctoras)
            </>
          )}
          .
        </p>
      )}
    </div>
  );
}
