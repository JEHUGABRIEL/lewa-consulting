-- ---------------------------------------------------------------------------
-- Verrouillage des RPC d'administration (constat F-02 de l'audit de sécurité).
--
-- Deux défauts sur les fonctions créées en 0003 :
--
--   1. `security definer` sans `search_path` figé. La fonction s'exécute avec
--      les droits de son propriétaire tout en résolvant ses noms d'objets via
--      le `search_path` de l'appelant : c'est le vecteur classique d'élévation
--      de privilèges (un rôle appelant place un objet homonyme dans un schéma
--      qu'il contrôle, la fonction l'exécute avec les droits du propriétaire).
--
--   2. PostgreSQL accorde `EXECUTE` à `PUBLIC` par défaut sur toute fonction
--      nouvellement créée. PostgREST expose donc ces RPC sous /rest/v1/rpc/*
--      aux rôles `anon` et `authenticated` — et comme elles sont `security
--      definer`, elles contournent la RLS « deny-all » de la table.
--      Concrètement : `rate_limit_reset('<ip>')` efface un verrouillage
--      anti-brute-force, ce qui rend la protection du login contournable.
--
-- Aucun impact sur l'application : le serveur se connecte avec
-- SUPABASE_SECRET_KEY (rôle service), qui contourne aussi bien la RLS que les
-- droits `GRANT`. Seuls les rôles `anon` / `authenticated` perdent un accès
-- qu'ils n'auraient jamais dû avoir.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. Fige le search_path des fonctions security definer.
-- ---------------------------------------------------------------------------

alter function public.rate_limit_consume(text, int, bigint)
  set search_path = public, pg_temp;

alter function public.rate_limit_reset(text)
  set search_path = public, pg_temp;

alter function public.login_record_failure(text, int, bigint)
  set search_path = public, pg_temp;

alter function public.login_lock_remaining_ms(text)
  set search_path = public, pg_temp;

alter function public.rate_limits_cleanup()
  set search_path = public, pg_temp;

-- ---------------------------------------------------------------------------
-- 2. Retire le droit d'exécution accordé implicitement à PUBLIC.
--
-- La révocation sur PUBLIC suffit tant qu'aucun GRANT nominatif n'a été posé ;
-- on révoque donc aussi explicitement sur `anon` et `authenticated`, dans un
-- bloc conditionnel pour rester exécutable sur une instance PostgreSQL sans
-- les rôles Supabase (base de développement, test d'intégration).
-- ---------------------------------------------------------------------------

revoke execute on function
  public.rate_limit_consume(text, int, bigint),
  public.rate_limit_reset(text),
  public.login_record_failure(text, int, bigint),
  public.login_lock_remaining_ms(text),
  public.rate_limits_cleanup()
from public;

do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = v_role) then
      execute format(
        'revoke execute on function
           public.rate_limit_consume(text, int, bigint),
           public.rate_limit_reset(text),
           public.login_record_failure(text, int, bigint),
           public.login_lock_remaining_ms(text),
           public.rate_limits_cleanup()
         from %I',
        v_role
      );
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Défense en profondeur sur les tables.
--
-- Les trois tables sont déjà en RLS sans aucune policy (donc inaccessibles aux
-- rôles anon/authenticated). On retire en plus les droits de table hérités des
-- grants par défaut de Supabase : le jour où une policy permissive serait
-- ajoutée par erreur, elle ne suffirait pas à ouvrir l'accès.
--
-- `admin_users` contient les condensats de mots de passe et les invitations ;
-- `admin_store` contient les demandes d'inscription (nom, téléphone, email).
-- ---------------------------------------------------------------------------

do $$
declare
  v_role text;
  v_table text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = v_role) then
      foreach v_table in array array['admin_store', 'admin_users', 'admin_rate_limits'] loop
        execute format('revoke all on table public.%I from %I', v_table, v_role);
      end loop;
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Vérification (à exécuter après la migration) : la requête ne doit renvoyer
-- aucune ligne.
--
--   select p.proname, r.rolname
--   from pg_proc p
--   cross join unnest(array['anon', 'authenticated']) as r(rolname)
--   where p.pronamespace = 'public'::regnamespace
--     and p.proname in (
--       'rate_limit_consume', 'rate_limit_reset', 'login_record_failure',
--       'login_lock_remaining_ms', 'rate_limits_cleanup'
--     )
--     and has_function_privilege(r.rolname, p.oid, 'execute');
-- ---------------------------------------------------------------------------
