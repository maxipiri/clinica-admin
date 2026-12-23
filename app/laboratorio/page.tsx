import type { Metadata } from "next";
import { FlaskConical } from "lucide-react";
import {
  getLabs,
  getLabOrders,
  getLabBillingSummary,
  getLabPrices,
} from "@/app/actions/laboratorio";
import type { Lab, LabOrder, LabBillingSummary, LabPrice } from "@/app/actions/laboratorio";
import { LaboratorioClient } from "./LaboratorioClient";

export const metadata: Metadata = {
  title: "Laboratorio",
};

export default async function LaboratorioPage() {

  // Si algo falla se muestra el aviso de error (app/error.tsx), no una lista vacía
  const [labs, orders, billingSummaries, labPrices] = await Promise.all([
    getLabs(false), // obtener laboratorios (activos e inactivos)
    getLabOrders(),
    getLabBillingSummary(),
    getLabPrices(false),
  ]);

  const overdueCount = (orders ?? []).filter((o) => o?.is_overdue).length;

  return (
    <div className="space-y-4">
      {/* Encabezado */}
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <FlaskConical className="w-6 h-6 text-primary" />
          Laboratorio y Prótesis
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Control de órdenes protésicas, plazos de entrega y cuentas por pagar a laboratorios.
        </p>
      </div>

      {/* Módulo interactivo */}
      <LaboratorioClient
        labs={labs}
        orders={orders}
        labPrices={labPrices}
        billingSummaries={billingSummaries}
        overdueCount={overdueCount}
      />
    </div>
  );
}
