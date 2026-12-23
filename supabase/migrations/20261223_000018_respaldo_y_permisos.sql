-- ============================================================
-- Migración 018: Respaldo automático diario y permisos de cuentas
-- Proyecto: Dentify Admin (clinica-admin)
-- Fecha   : 2026-12-23
-- Aplicar : SQL Editor de Supabase (pegar y ejecutar completo)
-- No cambia ni borra datos existentes. Se puede ejecutar más de una vez.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Respaldos: una copia completa de los datos de la clínica
-- ------------------------------------------------------------
create table if not exists public.backups (
    id         uuid primary key default gen_random_uuid(),
    clinic_id  uuid not null references public.clinics(id) on delete cascade,
    kind       text not null default 'auto' check (kind in ('auto', 'manual')),
    row_count  integer not null default 0,
    data       jsonb not null,           -- {"tabla": [filas...], ...}
    created_at timestamptz not null default now()
);
create index if not exists idx_backups_clinic on public.backups(clinic_id, created_at desc);
comment on table public.backups is 'Copias completas de los datos de cada clínica (una automática por día).';

-- Se pueden leer (para descargarlos), pero nadie puede modificarlos ni borrarlos desde la app
alter table public.backups enable row level security;
drop policy if exists "backups_select" on public.backups;
create policy "backups_select" on public.backups
    for select to authenticated using (clinic_id = public.my_clinic_id());
revoke all on public.backups from anon;
revoke insert, update, delete, truncate on public.backups from authenticated;

create or replace function public.make_clinic_backup(p_clinic uuid, p_kind text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    t       text;
    v_rows  jsonb;
    v_data  jsonb := '{}'::jsonb;
    v_count integer := 0;
    v_id    uuid;
begin
    select jsonb_agg(to_jsonb(c)) into v_rows from public.clinics c where c.id = p_clinic;
    if v_rows is null then
        raise exception 'Clínica no encontrada';
    end if;
    v_data := jsonb_build_object('clinics', v_rows);

    -- Todas las tablas con clinic_id: si mañana se agrega una, entra sola
    for t in
        select c.table_name
        from information_schema.columns c
        join information_schema.tables b
          on b.table_schema = c.table_schema and b.table_name = c.table_name and b.table_type = 'BASE TABLE'
        where c.table_schema = 'public' and c.column_name = 'clinic_id' and c.table_name <> 'backups'
        order by c.table_name
    loop
        execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.clinic_id = $1', t)
            into v_rows using p_clinic;
        v_data := v_data || jsonb_build_object(t, v_rows);
        v_count := v_count + jsonb_array_length(v_rows);
    end loop;

    insert into public.backups (clinic_id, kind, row_count, data)
    values (p_clinic, p_kind, v_count, v_data)
    returning id into v_id;

    -- Se guardan los últimos 30 días y el primero de cada mes del último año
    delete from public.backups b
    where b.clinic_id = p_clinic
      and b.created_at < now() - interval '30 days'
      and (
          b.created_at < now() - interval '1 year'
          or b.id not in (
              select distinct on (date_trunc('month', k.created_at)) k.id
              from public.backups k
              where k.clinic_id = p_clinic
              order by date_trunc('month', k.created_at), k.created_at
          )
      );
    return v_id;
end;
$$;

create or replace function public.make_all_backups()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    c uuid;
begin
    for c in select id from public.clinics loop
        perform public.make_clinic_backup(c, 'auto');
    end loop;
end;
$$;

-- Botón "Respaldar ahora": solo la clínica propia y como máximo uno cada 5 minutos
create or replace function public.make_my_backup()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_clinic uuid := public.my_clinic_id();
begin
    if v_clinic is null then
        raise exception 'No autenticado';
    end if;
    if exists (
        select 1 from public.backups
        where clinic_id = v_clinic and kind = 'manual' and created_at > now() - interval '5 minutes'
    ) then
        raise exception 'Ya hiciste un respaldo hace menos de 5 minutos';
    end if;
    return public.make_clinic_backup(v_clinic, 'manual');
end;
$$;

revoke execute on function public.make_clinic_backup(uuid, text) from public, anon, authenticated;
revoke execute on function public.make_all_backups() from public, anon, authenticated;
revoke execute on function public.make_my_backup() from public, anon;
grant execute on function public.make_my_backup() to authenticated;

-- ------------------------------------------------------------
-- 2. Cuentas: registro cerrado
--    La primera cuenta crea la clínica. Después nadie más se puede registrar solo.
-- ------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_clinic_id uuid;
begin
    if exists (select 1 from public.clinics) then
        raise exception 'El registro de cuentas está cerrado';
    end if;
    insert into public.clinics (name)
    values (coalesce(nullif(new.raw_user_meta_data->>'clinic_name', ''), 'Mi Clínica'))
    returning id into v_clinic_id;
    insert into public.profiles (id, clinic_id, full_name, role)
    values (new.id, v_clinic_id, coalesce(new.raw_user_meta_data->>'full_name', ''), 'admin');
    return new;
end;
$$;

-- ------------------------------------------------------------
-- 3. Nadie puede cambiarse de clínica, de rol ni reactivarse
--    (el SQL Editor sí puede: ahí no hay usuario de la app)
-- ------------------------------------------------------------
create or replace function public.protect_profile()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    if auth.uid() is not null and (
        new.id is distinct from old.id
        or new.clinic_id is distinct from old.clinic_id
        or new.role is distinct from old.role
        or new.active is distinct from old.active
    ) then
        raise exception 'No puedes cambiar el rol ni la clínica de una cuenta';
    end if;
    return new;
end;
$$;
drop trigger if exists protect_profile on public.profiles;
create trigger protect_profile before update on public.profiles
    for each row execute function public.protect_profile();

drop policy if exists "profiles_insert_admin" on public.profiles;
create policy "profiles_insert_admin" on public.profiles
    for insert to authenticated
    with check (
        clinic_id = public.my_clinic_id()
        and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
    );

drop policy if exists "clinics_update_admin" on public.clinics;
create policy "clinics_update_admin" on public.clinics
    for update to authenticated
    using (
        id = public.my_clinic_id()
        and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
    )
    with check (id = public.my_clinic_id());

-- ------------------------------------------------------------
-- 4. Programar el respaldo: todos los días a las 07:00 UTC (4:00 en Chile, verano)
-- ------------------------------------------------------------
create extension if not exists pg_cron;
select cron.schedule('respaldo-diario', '0 7 * * *', 'select public.make_all_backups()');

-- Primer respaldo, ahora
select public.make_all_backups();

-- ------------------------------------------------------------
-- Para recuperar filas borradas (SQL Editor, tabla por tabla, primero las que no dependen de otras):
--   insert into public.patients
--   select * from jsonb_populate_recordset(null::public.patients,
--     (select data->'patients' from public.backups where id = '<id del respaldo>'))
--   on conflict do nothing;
-- ------------------------------------------------------------
