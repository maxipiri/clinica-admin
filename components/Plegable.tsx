"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "clinica-admin:plegados";

function readAll(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
  } catch {
    return {};
  }
}

/**
 * Estado abierto/minimizado de un bloque, recordado en este navegador.
 * `id` identifica el bloque (ej: "dash-gastos", "lab-<idOrden>").
 */
export function usePlegado(id: string, defaultCollapsed = false) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  useEffect(() => {
    const saved = readAll()[id];
    if (typeof saved === "boolean") setCollapsed(saved);
  }, [id]);
  function set(next: boolean) {
    setCollapsed(next);
    try {
      const all = readAll();
      all[id] = next;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch {
      /* sin almacenamiento: solo dura esta visita */
    }
  }
  return { collapsed, setCollapsed: set, toggle: () => set(!collapsed) };
}

/** Guarda de una vez el estado de varios bloques (ej: "minimizar todas"). */
export function setPlegados(ids: string[], collapsed: boolean) {
  try {
    const all = readAll();
    ids.forEach((id) => (all[id] = collapsed));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* ignorar */
  }
}

/** Flecha para minimizar / agrandar. */
export function BotonPlegar({
  collapsed,
  onClick,
  className,
}: {
  collapsed: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      className={cn("p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent", className)}
      title={collapsed ? "Agrandar" : "Minimizar"}
      aria-label={collapsed ? "Agrandar" : "Minimizar"}
      aria-expanded={!collapsed}
    >
      <ChevronDown className={cn("w-4 h-4 transition-transform", collapsed && "-rotate-90")} />
    </button>
  );
}

/** Panel con título que se puede minimizar (el contenido puede venir del servidor). */
export function PanelPlegable({
  id,
  title,
  right,
  children,
  className,
}: {
  id: string;
  title: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const { collapsed, toggle } = usePlegado(id);
  return (
    <div className={cn("bg-card border border-border rounded-xl", className)}>
      <div className={cn("px-4 py-2 flex items-center justify-between gap-2", !collapsed && "border-b border-border")}>
        <h2 className="font-bold text-foreground flex items-center gap-1">
          <BotonPlegar collapsed={collapsed} onClick={toggle} className="-ml-2" />
          <button type="button" onClick={toggle} className="hover:underline">
            {title}
          </button>
        </h2>
        {right}
      </div>
      {!collapsed && children}
    </div>
  );
}
