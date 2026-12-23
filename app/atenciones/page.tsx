import type { Metadata } from "next";
import { ClipboardList } from "lucide-react";
import { getAppointments, getTreatmentsCatalog } from "@/app/actions/atenciones";
import { getDentists } from "@/app/actions/dentistas";
import { getPatients } from "@/app/actions/pacientes";
import type { Appointment, TreatmentItem } from "@/app/actions/atenciones";
import type { Dentist } from "@/app/actions/dentistas";
import type { Patient } from "@/app/actions/pacientes";
import { getLabs, getLabPrices, getLabOrderRefs } from "@/app/actions/laboratorio";
import type { Lab, LabPrice, LabOrderRef } from "@/app/actions/laboratorio";
import { AtencionesClient } from "./AtencionesClient";

export const metadata: Metadata = {
  title: "Atenciones",
};

export default async function AtencionesPage() {
  // Si algo falla se muestra el aviso de error (app/error.tsx), no una lista vacía
  const [appointments, dentists, patients, treatments, labs, labPrices, labOrderRefs] = await Promise.all([
    getAppointments(),
    getDentists(false),
    getPatients(),
    getTreatmentsCatalog(),
    getLabs(),
    getLabPrices(),
    getLabOrderRefs(),
  ]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <ClipboardList className="w-6 h-6 text-primary" />
          Atenciones Realizadas
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Registro de tratamientos clínicos, cobros a pacientes y abonos automáticos a la caja diaria.
        </p>
      </div>

      <AtencionesClient
        appointments={appointments}
        dentists={dentists}
        patients={patients}
        treatments={treatments}
        labs={labs}
        labPrices={labPrices}
        labOrderRefs={labOrderRefs}
      />
    </div>
  );
}
