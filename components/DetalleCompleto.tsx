"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

/** Esconde el detalle completo del dashboard detrás de un botón (se recuerda en este navegador). */
export function DetalleCompleto({ children }: { children: ReactNode }) {
  const KEY = "clinica-admin:detalle-abierto";
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(KEY) === "1");
    } catch {}
  }, []);
  function toggle() {
    setOpen((v) => {
      try {
        localStorage.setItem(KEY, v ? "0" : "1");
      } catch {}
      return !v;
    });
  }
  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={toggle}
        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed border-border text-sm font-semibold text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        {open ? "Ocultar detalle" : "Ver detalle completo (resultado del mes, gastos, prótesis…)"}
      </button>
      {open && children}
    </div>
  );
}
