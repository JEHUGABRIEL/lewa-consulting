-- ---------------------------------------------------------------------------
-- Historique du store d'administration (constat F-04 de l'audit de sécurité).
--
-- `admin_store` ne contient qu'une ligne (id « main ») : chaque écriture écrase
-- la précédente. Une requête malformée, un bug d'interface ou un geste
-- malheureux effaçait donc le contenu du site sans retour possible.
--
-- L'application archive ici la version précédente avant chaque écriture venant
-- du dashboard (POST /api/admin), et ne conserve que les 20 plus récentes. Les
-- écritures automatiques (soumission publique d'une demande d'inscription,
-- rappels J-48h) ne sont pas archivées, pour ne pas noyer l'historique.
--
-- Restauration, depuis l'éditeur SQL :
--   select id, created_at from public.admin_store_versions
--    where store_id = 'main' order by created_at desc;
--   update public.admin_store
--      set data = (select data from public.admin_store_versions where id = <id>),
--          updated_at = now()
--    where id = 'main';
-- ---------------------------------------------------------------------------

create table if not exists public.admin_store_versions (
  id         bigint generated always as identity primary key,
  store_id   text        not null default 'main',
  data       jsonb       not null,
  created_at timestamptz not null default now()
);

alter table public.admin_store_versions enable row level security;
-- Aucune policy → deny-all pour anon/authenticated.
-- L'application accède via la clé service (SUPABASE_SECRET_KEY), qui contourne
-- la RLS.

comment on table public.admin_store_versions is
  'Versions successives du contenu du dashboard, avant écrasement (20 conservées).';

-- Index de purge et de listing : on lit toujours par store_id, du plus récent
-- au plus ancien.
create index if not exists admin_store_versions_recent_idx
  on public.admin_store_versions (store_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Défense en profondeur, cohérente avec 0004 : la RLS suffit, mais on retire
-- aussi les droits de table hérités des grants par défaut de Supabase. Ces
-- versions contiennent les mêmes données personnelles que `admin_store`
-- (demandes d'inscription : nom, téléphone, email).
-- ---------------------------------------------------------------------------

do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = v_role) then
      execute format('revoke all on table public.admin_store_versions from %I', v_role);
    end if;
  end loop;
end;
$$;
