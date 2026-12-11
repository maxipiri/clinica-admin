-- ============================================================
-- Migración 013: Saldo en cuenta (banco) y efectivo por depositar
-- Proyecto: Dentify Admin (clinica-admin)
-- Fecha   : 2026-12-11
-- Aplicar : SQL Editor de Supabase (pegar y ejecutar completo)
--
-- kind = 'balance'  → saldo real del banco anotado a mano (punto de partida)
-- kind = 'cash'     → efectivo guardado contado a mano (punto de partida de la caja)
-- kind = 'deposit'  → efectivo de la caja que se depositó en la cuenta
-- kind = 'withdraw' → plata sacada de la cuenta a efectivo
-- Desde el último 'balance', la app suma/resta los movimientos de caja
-- que pasan por la cuenta (débito, crédito, transferencia).
-- ============================================================

create table if not exists public.bank_ledger (
    id          uuid primary key default gen_random_uuid(),
    clinic_id   uuid not null references public.clinics(id) on delete cascade,
    kind        text not null check (kind in ('balance', 'cash', 'deposit', 'withdraw')),
    date        date not null,
    amount      integer not null check (amount >= 0),
    expected    integer,           -- lo que la app esperaba al anotar un saldo real
    note        text,
    created_by  uuid references auth.users(id),
    voided_at   timestamptz,
    created_at  timestamptz not null default now()
);

comment on table public.bank_ledger is 'Saldo real del banco anotado, depósitos de efectivo y retiros.';
create index if not exists idx_bank_ledger_clinic on public.bank_ledger(clinic_id, created_at);

alter table public.bank_ledger enable row level security;

do $$
begin
    if not exists (select 1 from pg_policies where tablename = 'bank_ledger' and policyname = 'bank_ledger_select') then
        create policy "bank_ledger_select" on public.bank_ledger
            for select using (clinic_id = public.my_clinic_id());
    end if;
    if not exists (select 1 from pg_policies where tablename = 'bank_ledger' and policyname = 'bank_ledger_insert') then
        create policy "bank_ledger_insert" on public.bank_ledger
            for insert with check (clinic_id = public.my_clinic_id());
    end if;
    if not exists (select 1 from pg_policies where tablename = 'bank_ledger' and policyname = 'bank_ledger_update') then
        create policy "bank_ledger_update" on public.bank_ledger
            for update using (clinic_id = public.my_clinic_id());
    end if;
end $$;
