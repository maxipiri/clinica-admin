import Link from "next/link";
import { getBackups } from "@/app/actions/respaldo";

/** Aviso en Inicio solo si el respaldo diario dejó de hacerse. */
export async function AvisoRespaldo() {
  const backups = await getBackups(1).catch(() => null);
  if (!backups) return null;
  const last = backups[0] ? Date.parse(backups[0].created_at) : 0;
  if (Date.now() - last < 3 * 86400000) return null;
  return (
    <Link
      href="/respaldo"
      className="flex items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-sm text-amber-900"
    >
      <span>Hace más de 3 días que no se guarda una copia de tus datos.</span>
      <span className="font-semibold underline shrink-0">Revisar</span>
    </Link>
  );
}
