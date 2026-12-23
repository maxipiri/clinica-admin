import type { Metadata } from "next";
import { DatabaseBackup } from "lucide-react";
import { getBackups } from "@/app/actions/respaldo";
import { RespaldarAhora } from "./RespaldarAhora";

export const metadata: Metadata = {
  title: "Respaldo",
};

function cuando(iso: string) {
  const s = new Date(iso).toLocaleString("es-CL", {
    timeZone: "America/Santiago",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default async function RespaldoPage() {
  const backups = await getBackups();

  return (
    <div className="space-y-4 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <DatabaseBackup className="w-6 h-6 text-primary" />
          Respaldo
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Cada madrugada se guarda sola una copia de todo: pacientes, atenciones, caja, laboratorio y pagos.
        </p>
      </div>

      {backups === null ? (
        <p className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-sm text-amber-900">
          Falta activar el respaldo en la base de datos.
        </p>
      ) : (
        <>
          <div className="p-4 rounded-xl bg-card border border-border space-y-3">
            <p className="text-sm text-foreground">
              Descarga una copia a tu computador <b>una vez al mes</b>. Así tienes tus datos aunque falle el servicio
              donde están guardados. Trae datos de pacientes: no la compartas.
            </p>
            <RespaldarAhora latestId={backups[0]?.id ?? null} />
          </div>

          <section className="rounded-xl bg-card border border-border">
            <h2 className="px-4 py-3 font-bold text-foreground border-b border-border">Copias guardadas</h2>
            {backups.length === 0 ? (
              <p className="px-4 py-4 text-sm text-muted-foreground">Todavía no hay copias. Aprieta &quot;Respaldar ahora&quot;.</p>
            ) : (
              <ul className="divide-y divide-border">
                {backups.map((b) => (
                  <li key={b.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                    <span>
                      <span className="block text-foreground">{cuando(b.created_at)}</span>
                      <span className="text-xs text-muted-foreground">
                        {b.kind === "auto" ? "Automática" : "Hecha por ti"}, {b.row_count.toLocaleString("es-CL")} registros
                      </span>
                    </span>
                    <span className="flex gap-3 text-xs font-semibold">
                      <a href={`/respaldo/descargar?id=${b.id}&tipo=excel`} download className="text-primary hover:underline py-1">
                        Excel
                      </a>
                      <a href={`/respaldo/descargar?id=${b.id}`} download className="text-primary hover:underline py-1">
                        Copia completa
                      </a>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <p className="text-xs text-muted-foreground">
            El Excel es para leerlo. La copia completa es la que sirve para recuperar los datos. Se guardan los últimos 30
            días y una copia por mes durante un año.
          </p>
        </>
      )}
    </div>
  );
}
