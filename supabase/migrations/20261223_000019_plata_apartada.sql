-- ============================================================
-- Migración 019: Plata apartada
-- Proyecto: Dentify Admin (clinica-admin)
-- Fecha   : 2026-12-23
-- Aplicar : SQL Editor de Supabase (pegar y ejecutar completo)
-- No cambia ni borra datos existentes. Se puede ejecutar más de una vez.
--
-- kind = 'reserve' → plata que está en la cuenta pero no se puede usar.
-- No cambia el saldo de la cuenta: solo se descuenta de "Disponible".
-- ============================================================

alter table public.bank_ledger drop constraint if exists bank_ledger_kind_check;
alter table public.bank_ledger add constraint bank_ledger_kind_check
    check (kind in ('balance', 'cash', 'deposit', 'withdraw', 'reserve'));
