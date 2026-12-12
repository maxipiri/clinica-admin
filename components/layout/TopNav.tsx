"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const items = [
  { href: "/dashboard", label: "Hoy" },
  { href: "/atenciones", label: "Atenciones" },
  { href: "/caja", label: "Caja" },
  { href: "/laboratorio", label: "Laboratorio" },
  { href: "/cobranza", label: "Cobranza" },
  { href: "/graficos", label: "Gráficos" },
];
const adminPaths = ["/admin", "/liquidaciones", "/pacientes", "/dentistas", "/prestaciones"];

/** Barra de navegación superior (azul marino del logo). En el celular solo muestra el logo. */
export function TopNav() {
  const pathname = usePathname();
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");
  const inAdmin = adminPaths.some(isActive);

  return (
    <header className="sticky top-0 z-40 bg-[#12305a] text-white">
      <div className="max-w-6xl mx-auto flex items-center gap-6 px-4 md:px-6 h-14">
        <Link href="/dashboard" className="flex items-center gap-2 shrink-0" title="Ir a Hoy">
          <img src="/icon.png" alt="" width={30} height={30} className="w-[30px] h-[30px] rounded-lg" />
          <span className="font-display text-[17px] font-bold tracking-tight">
            Dentify<span className="text-[#4cc3f0]">Admin</span>
          </span>
        </Link>
        <nav className="hidden md:flex items-center gap-1 text-sm" aria-label="Secciones">
          {items.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              aria-current={isActive(href) ? "page" : undefined}
              className={cn(
                "px-3 py-1.5 rounded-lg font-medium transition-colors",
                isActive(href) ? "bg-[#0e9bd4] text-white" : "text-white/75 hover:text-white hover:bg-white/10"
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
        <Link
          href="/admin"
          aria-current={inAdmin ? "page" : undefined}
          className={cn(
            "hidden md:block ml-auto px-3 py-1.5 rounded-lg text-sm font-medium transition-colors",
            inAdmin ? "bg-[#0e9bd4] text-white" : "text-white/75 hover:text-white hover:bg-white/10"
          )}
        >
          Admin
        </Link>
      </div>
    </header>
  );
}
