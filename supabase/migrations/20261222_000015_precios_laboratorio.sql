-- ============================================================
-- Migración 015: Lista de precios por laboratorio + JesDent
-- Proyecto: Dentify Admin (clinica-admin)
-- Fecha   : 2026-12-22
-- Aplicar : SQL Editor de Supabase (pegar y ejecutar completo)
--
-- lab_prices → lo que cobra cada laboratorio por cada trabajo.
-- Se puede ejecutar más de una vez: no duplica ni pisa precios editados.
-- ============================================================

create table if not exists public.lab_prices (
    id          uuid primary key default gen_random_uuid(),
    clinic_id   uuid not null references public.clinics(id) on delete cascade,
    lab_id      uuid not null references public.labs(id) on delete cascade,
    group_name  text not null default 'Otros',
    name        text not null,
    price       integer not null check (price >= 0),
    price_from  boolean not null default false,
    active      boolean not null default true,
    sort        integer not null default 0,
    created_at  timestamptz not null default now()
);

comment on table public.lab_prices is 'Lista de precios de cada laboratorio (costo para la clínica).';
create unique index if not exists uq_lab_prices on public.lab_prices(lab_id, group_name, name);
create index if not exists idx_lab_prices_clinic on public.lab_prices(clinic_id);

alter table public.lab_prices enable row level security;

do $$
begin
    if not exists (select 1 from pg_policies where tablename = 'lab_prices' and policyname = 'lab_prices_select') then
        create policy lab_prices_select on public.lab_prices for select using (clinic_id = public.my_clinic_id());
    end if;
    if not exists (select 1 from pg_policies where tablename = 'lab_prices' and policyname = 'lab_prices_insert') then
        create policy lab_prices_insert on public.lab_prices for insert with check (clinic_id = public.my_clinic_id());
    end if;
    if not exists (select 1 from pg_policies where tablename = 'lab_prices' and policyname = 'lab_prices_update') then
        create policy lab_prices_update on public.lab_prices for update
            using (clinic_id = public.my_clinic_id()) with check (clinic_id = public.my_clinic_id());
    end if;
end $$;

-- Laboratorio JesDent (en la misma clínica que ya tiene a Loreto González)
insert into public.labs (clinic_id, name)
select distinct l.clinic_id, 'JesDent'
from public.labs l
where l.name ilike '%loret%'
  and not exists (
    select 1 from public.labs j where j.clinic_id = l.clinic_id and j.name ilike '%jesdent%'
);

-- Precios de JesDent (lista entregada en diciembre de 2026)
insert into public.lab_prices (clinic_id, lab_id, group_name, name, price, price_from, sort)
select l.clinic_id, l.id, p.group_name, p.name, p.price, p.price_from, p.sort
from public.labs l
cross join (values
    ('Acrílicas', 'Parcial unilateral tipo cucharita (1 a 3 dientes)', 40000, false, 101),
    ('Acrílicas', 'Parcial bilateral', 78000, false, 102),
    ('Acrílicas', 'Total convencional', 85000, false, 103),
    ('Acrílicas', 'Total caracterizada', 105000, false, 104),
    ('Acrílicas', 'Provisoria acrílica', 55000, false, 105),
    ('Cromo-cobalto', 'Estructura metálica sola', 75000, false, 201),
    ('Cromo-cobalto', 'Unilateral terminada en acrílico (1 a 2 dientes)', 110000, false, 202),
    ('Cromo-cobalto', 'Parcial bilateral terminada en acrílico', 130000, false, 203),
    ('Flexibles Valplast', 'Unilateral', 85000, false, 301),
    ('Flexibles Valplast', 'Parcial bilateral', 110000, false, 302),
    ('Flexibles Valplast', 'Total', 130000, false, 303),
    ('Flexibles Valplast', 'Parcial con base metálica', 170000, false, 304),
    ('Reparaciones y complementos', 'Reparación simple de fractura acrílica', 28000, false, 401),
    ('Reparaciones y complementos', 'Agregar un diente o un retenedor', 35000, false, 402),
    ('Reparaciones y complementos', 'Reparación acrílica compleja', 40000, true, 403),
    ('Reparaciones y complementos', 'Rebasado acrílico', 40000, false, 404),
    ('Reparaciones y complementos', 'Refuerzo con malla metálica superior', 22000, false, 405),
    ('Reparaciones y complementos', 'Refuerzo con barra labrada inferior', 16000, false, 406)
) as p(group_name, name, price, price_from, sort)
where l.name ilike '%jesdent%'
on conflict (lab_id, group_name, name) do nothing;

select l.name as laboratorio, count(p.id) as trabajos, coalesce(sum(p.price), 0) as suma
from public.labs l
left join public.lab_prices p on p.lab_id = l.id
group by l.name order by l.name;
