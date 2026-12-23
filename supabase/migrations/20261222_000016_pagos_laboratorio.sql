-- ============================================================
-- Migración 016: Varios pagos al laboratorio en un mismo mes
-- Proyecto: Dentify Admin (clinica-admin)
-- Fecha   : 2026-12-22
-- Aplicar : SQL Editor de Supabase (pegar y ejecutar completo)
--
-- Antes había UN pago por laboratorio y mes: un segundo pago pisaba al primero
-- y ese primero se contaba además como gasto. Ahora cada pago queda aparte y
-- cada orden sabe con qué pago se pagó (para poder anularlo).
-- ============================================================

alter table public.lab_payments drop constraint if exists lab_payments_clinic_id_lab_id_month_key;
alter table public.lab_payments add column if not exists voided_at timestamptz;
alter table public.lab_orders
    add column if not exists lab_payment_id uuid references public.lab_payments(id) on delete set null;
create index if not exists idx_lab_orders_payment on public.lab_orders(lab_payment_id);
