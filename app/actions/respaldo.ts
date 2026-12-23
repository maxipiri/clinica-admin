"use server";

import { revalidatePath } from "next/cache";
import { getClinicId } from "@/lib/supabase/clinic";

export type Backup = { id: string; kind: "auto" | "manual"; row_count: number; created_at: string };

/** Respaldos guardados, del más nuevo al más antiguo (null si falta activarlos en la base de datos). */
export async function getBackups(limit = 60): Promise<Backup[] | null> {
  const { supabase } = await getClinicId();
  const { data, error } = await supabase
    .from("backups")
    .select("id, kind, row_count, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") return null;
    throw new Error(error.message);
  }
  return (data ?? []) as Backup[];
}

export async function makeBackup(): Promise<{ error: string | null }> {
  try {
    const { supabase } = await getClinicId();
    const { error } = await supabase.rpc("make_my_backup");
    if (error) return { error: error.message };
    revalidatePath("/respaldo");
    return { error: null };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
