-- ============================================================
-- Migración 017: Cuotas de prótesis, retiros personales y descuentos a doctores
-- Proyecto: Dentify Admin (clinica-admin)
-- Fecha   : 2026-12-23
-- Aplicar : SQL Editor de Supabase (pegar y ejecutar completo)
-- No cambia ningún dato existente: solo agrega columnas y una categoría.
-- ============================================================

-- Cuotas: [{"etapa":"inicio","amount":100000}, ...]
alter table public.appointments_work add column if not exists payment_plan jsonb;

-- Descuento hecho al pagarle a un doctor (ej: almuerzo). amount = lo que se le pagó de verdad.
alter table public.dentist_payouts add column if not exists discount integer not null default 0 check (discount >= 0);
alter table public.dentist_payouts add column if not exists discount_note text;

-- Categoría para la plata que saca el dueño
insert into public.cash_categories (clinic_id, name, type)
select c.id, 'Retiros personales', 'expense'
from public.clinics c
where not exists (
    select 1 from public.cash_categories cc
    where cc.clinic_id = c.id and cc.type = 'expense' and lower(cc.name) = 'retiros personales'
);
