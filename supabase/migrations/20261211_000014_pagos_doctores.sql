-- ============================================================
-- Migración 014: Pagos a doctores por partes (marcar lo ya pagado)
-- Proyecto: Dentify Admin (clinica-admin)
-- Fecha   : 2026-12-11
-- Aplicar : SQL Editor de Supabase (pegar y ejecutar completo)
--
-- dentist_payouts       → cada pago hecho a un doctor (egreso en caja)
-- dentist_payout_items  → qué pagos de pacientes cubrió ese pago.
--                         Un pago de paciente se le paga al doctor una sola vez.
-- ============================================================

create table if not exists public.dentist_payouts (
    id               uuid primary key default gen_random_uuid(),
    clinic_id        uuid not null references public.clinics(id) on delete cascade,
    dentist_id       uuid not null references public.dentists(id) on delete restrict,
    date             date not null,
    amount           integer not null check (amount >= 0),
    payment_method   text not null default 'transfer',
    cash_movement_id uuid references public.cash_movements(id) on delete set null,
    note             text,
    created_by       uuid references auth.users(id),
    voided_at        timestamptz,
    created_at       timestamptz not null default now()
);

comment on table public.dentist_payouts is 'Pagos hechos a doctores (pueden cubrir solo parte de lo del mes).';
create index if not exists idx_dentist_payouts on public.dentist_payouts(clinic_id, dentist_id, date);

create table if not exists public.dentist_payout_items (
    id                 uuid primary key default gen_random_uuid(),
    clinic_id          uuid not null references public.clinics(id) on delete cascade,
    payout_id          uuid not null references public.dentist_payouts(id) on delete cascade,
    income_movement_id uuid not null references public.cash_movements(id) on delete cascade,
    appointment_id     uuid references public.appointments_work(id) on delete set null,
    amount             integer not null check (amount >= 0),
    created_at         timestamptz not null default now()
);

comment on table public.dentist_payout_items is 'Pagos de pacientes ya pagados al doctor (uno por pago).';
create unique index if not exists uq_dentist_payout_items_income on public.dentist_payout_items(income_movement_id);
create index if not exists idx_dentist_payout_items_payout on public.dentist_payout_items(payout_id);

alter table public.dentist_payouts enable row level security;
alter table public.dentist_payout_items enable row level security;

do $$
declare t text;
begin
    foreach t in array array['dentist_payouts', 'dentist_payout_items'] loop
        if not exists (select 1 from pg_policies where tablename = t and policyname = t || '_select') then
            execute format('create policy %I on public.%I for select using (clinic_id = public.my_clinic_id())', t || '_select', t);
        end if;
        if not exists (select 1 from pg_policies where tablename = t and policyname = t || '_insert') then
            execute format('create policy %I on public.%I for insert with check (clinic_id = public.my_clinic_id())', t || '_insert', t);
        end if;
        if not exists (select 1 from pg_policies where tablename = t and policyname = t || '_update') then
            execute format('create policy %I on public.%I for update using (clinic_id = public.my_clinic_id())', t || '_update', t);
        end if;
        if not exists (select 1 from pg_policies where tablename = t and policyname = t || '_delete') then
            execute format('create policy %I on public.%I for delete using (clinic_id = public.my_clinic_id())', t || '_delete', t);
        end if;
    end loop;
end $$;
