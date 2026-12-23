import type { Metadata } from "next";
import { Wallet } from "lucide-react";
import {
  getMovementsByDate,
  getDaySummary,
  getCashCategories,
} from "@/app/actions/caja";
import { CajaClient } from "./CajaClient";

export const metadata: Metadata = {
  title: "Caja",
};

// Zona horaria Santiago para calcular fecha actual en el servidor
function todaySantiago() {
  return new Date()
    .toLocaleDateString("en-CA", { timeZone: "America/Santiago" })
    .slice(0, 10);
}

export default async function CajaPage({
  searchParams,
}: {
  searchParams: Promise<{ fecha?: string }>;
}) {
  const params = await searchParams;
  const date = params.fecha ?? todaySantiago();

  // Si algo falla se muestra el aviso de error (app/error.tsx), no una lista vacía
  const [movements, summary, categories] = await Promise.all([
    getMovementsByDate(date, true), // incluye anulados para mostrarlos tachados
    getDaySummary(date),
    getCashCategories(),
  ]);

  return (
    <div className="space-y-4">
      {/* Encabezado */}
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Wallet className="w-6 h-6 text-primary" />
          Caja diaria
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Ingresos, egresos y cierre de caja por día.
        </p>
      </div>

      {/* Módulo interactivo */}
      <CajaClient
        initialDate={date}
        movements={movements}
        summary={summary}
        categories={categories}
      />
    </div>
  );
}
