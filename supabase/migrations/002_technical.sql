-- Télémétrie technique (v2) — à exécuter une fois dans Supabase › SQL Editor.
alter table public.reports add column if not exists webview text;
alter table public.reports add column if not exists gpu text;
alter table public.reports add column if not exists gfx text;
alter table public.reports add column if not exists ui_scale numeric;
alter table public.reports add column if not exists lang text;
alter table public.reports add column if not exists theme text;
alter table public.reports add column if not exists games int;
alter table public.reports add column if not exists stores int;
alter table public.reports add column if not exists lib_load_ms int;
alter table public.reports add column if not exists fps int;
alter table public.reports add column if not exists device_days int;
alter table public.reports add column if not exists first_run_days int;
alter table public.reports add column if not exists app_minutes int;

-- Vues de suivi.
create or replace view public.perf_daily as
select day,
       count(*) as rapports,
       round(avg(boot_ms)) as boot_moyen_ms,
       round(avg(lib_load_ms)) as librairie_moyenne_ms,
       round(avg(fps) filter (where fps > 0)) as fps_median,
       count(*) filter (where gpu = 'logiciel') as rendu_logiciel
from public.reports
group by day
order by day desc;

create or replace view public.parc as
select app_version,
       count(distinct install_id) as installations,
       round(avg(games)) as jeux_moyen,
       round(avg(stores), 1) as magasins_moyen,
       round(avg(device_days)) as jours_actifs_moyen
from public.reports
group by app_version
order by installations desc;

create or replace view public.reglages as
select gfx, ui_scale, lang, count(*) as utilisateurs
from public.reports
group by gfx, ui_scale, lang
order by utilisateurs desc;

create or replace view public.erreurs_par_version as
select app_version, day, count(*) as messages
from public.logs
group by app_version, day
order by day desc;

-- (optionnel) purge des rapports de plus d'un an
-- delete from public.reports where day < current_date - 365;
-- delete from public.logs where day < current_date - 365;
