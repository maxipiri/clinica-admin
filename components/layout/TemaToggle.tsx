"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

const KEY = "clinica-admin:tema";

/** Botón luna/sol: cambia entre tema claro y oscuro y lo recuerda en este navegador. */
export function TemaToggle() {
  const [oscuro, setOscuro] = useState(false);
  useEffect(() => {
    setOscuro(document.documentElement.classList.contains("dark"));
  }, []);

  function cambiar() {
    const next = !oscuro;
    setOscuro(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem(KEY, next ? "oscuro" : "claro");
    } catch {}
  }

  return (
    <button
      type="button"
      onClick={cambiar}
      aria-pressed={oscuro}
      aria-label={oscuro ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
      title={oscuro ? "Tema claro" : "Tema oscuro"}
      className="p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors"
    >
      {oscuro ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
    </button>
  );
}
