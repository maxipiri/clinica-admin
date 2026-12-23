import ExcelJS from "exceljs";
import { getClinicId } from "@/lib/supabase/clinic";

const HOJAS: Record<string, string> = {
  patients: "Pacientes",
  appointments_work: "Atenciones",
  cash_movements: "Caja",
  cash_categories: "Categorías",
  cash_closings: "Cierres de caja",
  dentists: "Dentistas",
  dentist_payouts: "Pagos a doctores",
  dentist_payout_items: "Detalle pagos doctores",
  dentist_settlements: "Liquidaciones",
  dentist_settlement_items: "Detalle liquidaciones",
  lab_orders: "Órdenes laboratorio",
  lab_order_events: "Movimientos laboratorio",
  lab_payments: "Pagos laboratorio",
  lab_prices: "Precios laboratorio",
  labs: "Laboratorios",
  bank_ledger: "Saldo banco",
  recurring_expenses: "Gastos fijos",
  treatments_catalog: "Prestaciones",
  clinics: "Clínica",
  profiles: "Usuarios",
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Copia inválida", { status: 400 });
  try {
    const { supabase } = await getClinicId();
    // La base de datos solo entrega las copias de la clínica propia
    const { data: b, error } = await supabase.from("backups").select("created_at, data").eq("id", id).maybeSingle();
    if (error) return new Response("No se pudo leer la copia", { status: 500 });
    if (!b) return new Response("Copia no encontrada", { status: 404 });
    const day = new Date(b.created_at).toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
    const headers = { "Cache-Control": "no-store" };

    if (url.searchParams.get("tipo") !== "excel") {
      return new Response(JSON.stringify({ created_at: b.created_at, data: b.data }), {
        headers: {
          ...headers,
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="respaldo-dentify-admin-${day}.json"`,
        },
      });
    }

    const wb = new ExcelJS.Workbook();
    const tables = b.data as Record<string, Record<string, unknown>[]>;
    const orden = [...Object.keys(HOJAS), ...Object.keys(tables).filter((t) => !(t in HOJAS))];
    for (const t of orden) {
      const rows = tables[t];
      if (!rows?.length) continue;
      const ws = wb.addWorksheet((HOJAS[t] ?? t).slice(0, 31), { views: [{ state: "frozen", ySplit: 1 }] });
      const cols = Object.keys(rows[0]);
      ws.addRow(cols).font = { bold: true };
      for (const r of rows)
        ws.addRow(cols.map((c) => (r[c] !== null && typeof r[c] === "object" ? JSON.stringify(r[c]) : (r[c] as ExcelJS.CellValue))));
      ws.columns.forEach((c) => (c.width = 18));
    }
    const buf = await wb.xlsx.writeBuffer();
    return new Response(buf as ArrayBuffer, {
      headers: {
        ...headers,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="respaldo-dentify-admin-${day}.xlsx"`,
      },
    });
  } catch {
    return new Response("No autenticado", { status: 401 });
  }
}
