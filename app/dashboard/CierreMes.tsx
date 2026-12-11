"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarCheck, FileSpreadsheet, Check } from "lucide-react";

/**
 * Aviso de cierre de mes: la clínica cierra el mes anterior el día 5.
 * Se muestra del 1 al 10 hasta que se aprieta "Listo, ya cerré".
 */
export function CierreMes({ day, prevMonth, prevName }: { day: number; prevMonth: string; prevName: string }) {
  const KEY = `clinica-admin:cierre-hecho-${prevMonth}`;
  const [hecho, setHecho] = useState(true);
  useEffect(() => {
    try {
      setHecho(localStorage.getItem(KEY) === "1");
    } catch {
      setHecho(false);
    }
  }, [KEY]);
  if (hecho || day > 10) return null;

  const titulo =
    day < 5
      ? `El día 5 se cierra ${prevName} (faltan ${5 - day} día${5 - day === 1 ? "" : "s"})`
      : day === 5
      ? `Hoy se cierra ${prevName}`
      : `Falta cerrar ${prevName}`;

  return (
    <div className="p-4 rounded-xl border-2 border-amber-300 bg-amber-50 text-amber-900 space-y-2">
      <p className="font-bold flex items-center gap-2">
        <CalendarCheck className="w-5 h-5" /> {titulo}
      </p>
      <ol className="text-sm list-decimal pl-5 space-y-0.5">
        <li>Revisa que estén anotados todos los pagos y gastos de {prevName}.</li>
        <li>Págale a cada doctora lo de {prevName} en Liquidaciones.</li>
        <li>Descarga el resumen en Excel y guárdalo como respaldo.</li>
      </ol>
      <div className="flex flex-wrap gap-2 pt-1">
        <Link
          href={`/dashboard?mes=${prevMonth}`}
          className="px-3 py-1.5 rounded-lg border border-amber-400 text-xs font-semibold hover:bg-amber-100"
        >
          Ver {prevName}
        </Link>
        <Link
          href="/liquidaciones"
          className="px-3 py-1.5 rounded-lg border border-amber-400 text-xs font-semibold hover:bg-amber-100"
        >
          Liquidaciones
        </Link>
        <a
          href={`/dashboard/exportar?mes=${prevMonth}`}
          download
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-400 text-xs font-semibold hover:bg-amber-100"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" /> Descargar Excel de {prevName}
        </a>
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem(KEY, "1");
            } catch {}
            setHecho(true);
          }}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700"
        >
          <Check className="w-3.5 h-3.5" /> Listo, ya cerré
        </button>
      </div>
    </div>
  );
}
