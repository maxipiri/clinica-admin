"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  UserRound,
  Users,
  ClipboardList,
  FlaskConical,
  Wallet,
  Receipt,
  HandCoins,
  Tags,
} from "lucide-react";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/dashboard", label: "Resultado del mes", icon: LayoutDashboard },
  { href: "/dentistas", label: "Dentistas", icon: UserRound },
  { href: "/pacientes", label: "Pacientes", icon: Users },
  { href: "/atenciones", label: "Atenciones", icon: ClipboardList },
  { href: "/prestaciones", label: "Prestaciones", icon: Tags },
  { href: "/laboratorio", label: "Laboratorio", icon: FlaskConical },
  { href: "/caja", label: "Caja", icon: Wallet },
  { href: "/liquidaciones", label: "Liquidaciones", icon: Receipt },
  { href: "/cobranza", label: "Cobranza", icon: HandCoins },
];

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="hidden md:flex flex-col w-60 min-h-screen bg-sidebar border-r border-border shrink-0">
      {/* Logo Dentify Admin: lleva al Resultado del mes */}
      <Link
        href="/dashboard"
        className="flex items-center gap-2.5 px-4 py-4 border-b border-border hover:bg-accent/40 transition-colors"
        title="Ir al Resultado del mes"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.png" alt="Dentify Admin" width={40} height={40} className="w-10 h-10 shrink-0" />
        <span className="leading-tight">
          <span className="block text-[17px] font-extrabold tracking-tight">
            <span style={{ color: "#12305a" }}>Dentify</span>
            <span style={{ color: "#0e9bd4" }}>Admin</span>
          </span>
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Gestión clínica
          </span>
        </span>
      </Link>

      {/* Navegación */}
      <nav className="flex-1 py-4 px-3 space-y-1">
        {navItems.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(href + "/");
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors",
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              )}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {label}
            </Link>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="px-5 py-4 border-t border-border">
        <p className="text-xs text-muted-foreground">v0.1.0</p>
      </div>
    </aside>
  );
}
