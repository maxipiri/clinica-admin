"use client";

import { useEffect, useState } from "react";
import { HandCoins } from "lucide-react";
import { Monto, OjoMonto } from "@/components/MontosPrivados";
import { usePlegado, BotonPlegar } from "@/components/Plegable";
import { cn } from "@/lib/utils";

const PCT_KEY = "clinica-admin:sueldo-maxi-pct";

/**
 * Solo una SUGERENCIA: cuánto podría retirar Maxi este mes (un % de las ventas).
 * No descuenta nada de la ganancia real; muestra cómo quedaría la clínica si lo hace.
 */
export function SugerenciaSueldo({ production, profit }: { production: number; profit: number }) {
  const { collapsed, toggle } = usePlegado("dash-sueldo-maxi");
  const [pct, setPct] = useState(10);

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

  const sueldo = Math.round((production * pct) / 100);
  const queda = profit - sueldo;

  return (
    <div className="bg-card border border-emerald-200 rounded-xl">
      <div className={cn("px-4 py-2.5 flex items-center justify-between gap-2", !collapsed && "border-b border-emerald-100")}>
        <h2 className="font-bold text-foreground flex items-center gap-1">
          <BotonPlegar collapsed={collapsed} onClick={toggle} className="-ml-2" />
          <HandCoins className="w-4 h-4 text-emerald-600" />
          <button type="button" onClick={toggle} className="hover:underline">
            Sugerencia: tu sueldo
          </button>
          <OjoMonto k="maxi" />
        </h2>
        {collapsed && (
          <span className="text-sm font-mono font-semibold text-emerald-700">
            <Monto k="maxi" value={sueldo} />
          </span>
        )}
      </div>

      {!collapsed && (
        <div className="p-4 space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Ventas del mes (atenciones realizadas)</span>
            <span className="font-mono">
              <Monto k="maxi" value={production} />
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-muted-foreground flex items-center gap-1">
              Para Maxi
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
            <span className="font-mono font-bold text-emerald-700">
              <Monto k="maxi" value={sueldo} />
            </span>
          </div>
          <div className="flex justify-between border-t border-border pt-2">
            <span className="text-muted-foreground">Le queda a la clínica (sin tocar)</span>
            <span className="font-mono">
              <Monto k="maxi" value={profit} />
            </span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>Si te pagas, la clínica queda con</span>
            <span className={cn("font-mono", queda >= 0 ? "text-foreground" : "text-rose-600")}>
              <Monto k="maxi" value={queda} />
            </span>
          </div>
          <p className={cn("text-xs pt-1", queda >= 0 ? "text-muted-foreground" : "text-rose-600")}>
            {queda >= 0
              ? "Es solo una sugerencia: no se descuenta de nada. Si decides retirarlo, anótalo en Gastos como “Sueldo Maxi” para que quede registrado."
              : "Este mes la ganancia no alcanza para el sueldo completo: retirarlo dejaría a la clínica en negativo."}
          </p>
        </div>
      )}
    </div>
  );
}
