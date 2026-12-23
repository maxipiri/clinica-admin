import type { Metadata } from "next";
import { Receipt } from "lucide-react";
import { getSettlements, getPayouts } from "@/app/actions/liquidaciones";
import { getDentists } from "@/app/actions/dentistas";
import type { Settlement, Payout } from "@/app/actions/liquidaciones";
import type { Dentist } from "@/app/actions/dentistas";
import { LiquidacionesClient } from "./LiquidacionesClient";

export const metadata: Metadata = {
  title: "Liquidaciones",
};

function currentMonthSantiago() {
  return new Date()
    .toLocaleDateString("en-CA", { timeZone: "America/Santiago" })
    .slice(0, 7);
}

export default async function LiquidacionesPage() {
  const currentMonth = currentMonthSantiago();

  // Si algo falla se muestra el aviso de error (app/error.tsx), no una lista vacía
  const [settlements, dentists, payouts] = await Promise.all([
    getSettlements(),
    getDentists(true),
    getPayouts(),
  ]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Receipt className="w-6 h-6 text-primary" />
          Liquidación de Dentistas
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Calcula lo que le toca a cada doctor, marca lo que le pagas y queda registrado para no pagarlo dos veces.
        </p>
      </div>

      <LiquidacionesClient
        settlements={settlements}
        payouts={payouts}
        dentists={dentists}
        currentMonth={currentMonth}
      />
    </div>
  );
}
