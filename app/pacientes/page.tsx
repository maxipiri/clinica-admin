import type { Metadata } from "next";
import { Users } from "lucide-react";
import { getPatients } from "@/app/actions/pacientes";
import type { Patient } from "@/app/actions/pacientes";
import { PacientesClient } from "./PacientesClient";

export const metadata: Metadata = {
  title: "Pacientes",
};

export default async function PacientesPage() {

  // Si algo falla se muestra el aviso de error (app/error.tsx), no una lista vacía
  const [patients] = await Promise.all([getPatients()]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Users className="w-6 h-6 text-primary" />
          Ficha de Pacientes
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Listado de pacientes registrados, datos de contacto y observaciones clínicas.
        </p>
      </div>

      <PacientesClient patients={patients} />
    </div>
  );
}
