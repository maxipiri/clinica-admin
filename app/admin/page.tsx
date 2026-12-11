import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck, Receipt, Users, UserRound, Tags, BarChart3 } from "lucide-react";

export const metadata: Metadata = {
  title: "Admin",
};

const items = [
  { href: "/graficos", label: "Gráficos", desc: "Entradas y salidas mes a mes", icon: BarChart3 },
  { href: "/liquidaciones", label: "Liquidaciones", desc: "Pagar a las doctoras y ver lo pagado", icon: Receipt },
  { href: "/pacientes", label: "Pacientes", desc: "Datos y celulares de los pacientes", icon: Users },
  { href: "/dentistas", label: "Dentistas", desc: "Doctoras y sus porcentajes", icon: UserRound },
  { href: "/prestaciones", label: "Prestaciones", desc: "Tratamientos y precios", icon: Tags },
];

export default function AdminPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-primary" />
          Admin
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">Lo que se usa de vez en cuando.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {items.map(({ href, label, desc, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="flex items-center gap-3 p-4 rounded-xl border border-border bg-card hover:border-primary transition-colors"
          >
            <Icon className="w-6 h-6 text-primary shrink-0" />
            <span>
              <span className="block font-semibold text-foreground">{label}</span>
              <span className="block text-xs text-muted-foreground">{desc}</span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
