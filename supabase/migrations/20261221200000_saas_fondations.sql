-- =====================================================================================
-- 221 DIGITAL — plateforme SaaS : fondations (comptes, multi-sites, thèmes, publication,
-- domaines, abonnements, paiements, administration, journaux, accès propriétaire).
-- Projet Supabase DÉDIÉ à 221 Digital. Ne jamais appliquer sur le projet TerangaResto.
-- Principe : le navigateur ne peut écrire que ce que les politiques RLS autorisent ;
-- tout ce qui touche à l'argent, aux limites de formule, à la publication et aux rôles
-- passe par des fonctions SECURITY DEFINER qui revérifient les droits côté serveur.
-- =====================================================================================

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;          -- non exposé par l'API
revoke all on schema private from public;
-- usage nécessaire pour évaluer les politiques ; le schéma n'est pas exposé par l'API et ses tables n'ont aucun droit
grant usage on schema private to anon, authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- Types
-- -------------------------------------------------------------------------------------
create type public.member_role       as enum ('owner', 'admin', 'editor');
create type public.platform_role     as enum ('owner', 'admin', 'support');
create type public.workspace_status  as enum ('active', 'suspended');
create type public.site_status       as enum ('draft', 'published', 'unpublished', 'suspended');
create type public.theme_status      as enum ('draft', 'testing', 'published', 'retired');
create type public.version_status    as enum ('draft', 'published', 'deprecated');
create type public.sub_status        as enum ('trialing', 'active', 'past_due', 'canceled', 'expired');
create type public.billing_period    as enum ('month', 'year');
create type public.payment_status    as enum ('pending', 'completed', 'failed', 'canceled', 'refunded');
create type public.payment_purpose   as enum ('subscription', 'theme');
create type public.domain_kind       as enum ('subdomain', 'custom');
create type public.domain_status     as enum ('pending', 'verifying', 'active', 'error', 'removed');

-- -------------------------------------------------------------------------------------
-- Comptes
-- -------------------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '' check (length(full_name) <= 120),
  phone       text not null default '' check (length(phone) <= 40),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.platform_admins (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  role        public.platform_role not null,
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id)
);

create table public.workspaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 120),
  owner_id    uuid not null references auth.users(id) on delete restrict,
  status      public.workspace_status not null default 'active',
  suspended_reason text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.workspaces (owner_id);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  role         public.member_role not null,
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index on public.workspace_members (user_id);

-- -------------------------------------------------------------------------------------
-- Formules et abonnements
-- -------------------------------------------------------------------------------------
create table public.plans (
  id                text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  name              text not null,
  description       text not null default '',
  rank              int  not null default 0,              -- sert aux conditions d'accès des thèmes
  price_month_xof   int  not null check (price_month_xof >= 0),
  price_year_xof    int  not null check (price_year_xof >= 0),
  max_sites         int  not null check (max_sites >= 0),
  max_pages_per_site int not null check (max_pages_per_site >= 1),
  storage_mb        int  not null check (storage_mb >= 0),
  custom_domain     boolean not null default false,
  remove_branding   boolean not null default false,
  features          jsonb not null default '[]'::jsonb,
  is_public         boolean not null default true,
  active            boolean not null default true,
  sort              int not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table public.subscriptions (
  id                   uuid primary key default gen_random_uuid(),
  workspace_id         uuid not null references public.workspaces(id) on delete cascade,
  plan_id              text not null references public.plans(id),
  period               public.billing_period not null default 'month',
  status               public.sub_status not null,
  current_period_start timestamptz not null default now(),
  current_period_end   timestamptz not null,
  cancel_at_period_end boolean not null default false,
  pending_plan_id      text references public.plans(id),  -- changement de formule au prochain paiement
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
-- un seul abonnement « vivant » par espace client
create unique index subscriptions_one_live on public.subscriptions (workspace_id) where status in ('trialing', 'active', 'past_due');

-- -------------------------------------------------------------------------------------
-- Thèmes (catalogue + laboratoire)
-- -------------------------------------------------------------------------------------
create table public.theme_categories (
  id     uuid primary key default gen_random_uuid(),
  slug   text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name   text not null,
  sort   int not null default 0
);

create table public.themes (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  name          text not null check (length(name) between 1 and 120),
  description   text not null default '',
  category_id   uuid references public.theme_categories(id) on delete set null,
  status        public.theme_status not null default 'draft',
  price_xof     int not null default 0 check (price_xof >= 0),   -- 0 = inclus
  min_plan_rank int not null default 0,                           -- disponibilité selon la formule
  preview_images text[] not null default '{}',
  tags          text[] not null default '{}',
  sort          int not null default 0,
  created_by    uuid references auth.users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.theme_versions (
  id            uuid primary key default gen_random_uuid(),
  theme_id      uuid not null references public.themes(id) on delete cascade,
  version       text not null check (version ~ '^\d+\.\d+\.\d+$'),
  status        public.version_status not null default 'draft',
  -- jetons de design (couleurs, polices, rayons), types de sections autorisés,
  -- pages et sections par défaut, options de personnalisation exposées
  definition    jsonb not null,
  changelog     text not null default '',
  created_by    uuid references auth.users(id),
  created_at    timestamptz not null default now(),
  published_at  timestamptz,
  unique (theme_id, version)
);

create table public.theme_purchases (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  theme_id     uuid not null references public.themes(id) on delete restrict,
  payment_id   uuid,
  created_at   timestamptz not null default now(),
  primary key (workspace_id, theme_id)
);

-- -------------------------------------------------------------------------------------
-- Sites, pages, sections, médias
-- -------------------------------------------------------------------------------------
create table public.sites (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  name             text not null check (length(name) between 1 and 120),
  subdomain        text not null unique check (subdomain ~ '^[a-z0-9](?:[a-z0-9-]{1,40}[a-z0-9])$'),
  theme_id         uuid references public.themes(id) on delete restrict,
  theme_version_id uuid references public.theme_versions(id) on delete restrict,
  -- personnalisation propre au client : n'altère jamais le thème d'origine
  settings         jsonb not null default '{}'::jsonb,     -- couleurs, polices, logo, SEO global
  navigation       jsonb not null default '[]'::jsonb,     -- menu
  status           public.site_status not null default 'draft',
  draft_rev        int not null default 1,
  published_rev    int,
  published_at     timestamptz,
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index on public.sites (workspace_id);

create table public.pages (
  id          uuid primary key default gen_random_uuid(),
  site_id     uuid not null references public.sites(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  path        text not null check (path ~ '^/([a-z0-9-]+(/[a-z0-9-]+)*)?$'),
  title       text not null default '' check (length(title) <= 200),
  seo         jsonb not null default '{}'::jsonb,
  position    int not null default 0,
  visible     boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (site_id, path)
);
create index on public.pages (site_id, position);

create table public.sections (
  id          uuid primary key default gen_random_uuid(),
  page_id     uuid not null references public.pages(id) on delete cascade,
  site_id     uuid not null references public.sites(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  type        text not null check (type ~ '^[a-z0-9-]{2,40}$'),
  position    int not null default 0,
  visible     boolean not null default true,
  content     jsonb not null default '{}'::jsonb,
  style       jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.sections (page_id, position);

create table public.media_assets (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  site_id      uuid references public.sites(id) on delete set null,
  storage_path text not null unique,                       -- <workspace_id>/<sha256>.<ext>
  mime         text not null check (mime in ('image/webp','image/png','image/jpeg','image/gif','image/svg+xml','image/avif')),
  size_bytes   bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  sha256       text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  width        int, height int,
  alt          text not null default '' check (length(alt) <= 300),
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  unique (workspace_id, sha256)
);

create table public.site_publications (
  id           uuid primary key default gen_random_uuid(),
  site_id      uuid not null references public.sites(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  rev          int not null,
  snapshot     jsonb not null,                              -- contenu figé servi au public
  published_by uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  unique (site_id, rev)
);

-- -------------------------------------------------------------------------------------
-- Domaines
-- -------------------------------------------------------------------------------------
create table public.domains (
  id                 uuid primary key default gen_random_uuid(),
  site_id            uuid not null references public.sites(id) on delete cascade,
  workspace_id       uuid not null references public.workspaces(id) on delete cascade,
  hostname           text not null check (hostname ~ '^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'),
  kind               public.domain_kind not null,
  status             public.domain_status not null default 'pending',
  verification_token text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  dns_records        jsonb not null default '[]'::jsonb,   -- enregistrements à créer, guidés
  ssl_status         text not null default 'pending',
  last_checked_at    timestamptz,
  last_error         text,
  created_by         uuid references auth.users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index domains_hostname_live on public.domains (hostname) where status <> 'removed';

create table public.domain_events (
  id         bigint generated always as identity primary key,
  domain_id  uuid not null references public.domains(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  event      text not null,
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- -------------------------------------------------------------------------------------
-- Paiements, factures, événements fournisseur (idempotence)
-- -------------------------------------------------------------------------------------
create table public.payments (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete restrict,
  purpose         public.payment_purpose not null,
  plan_id         text references public.plans(id),
  period          public.billing_period,
  theme_id        uuid references public.themes(id),
  provider        text not null default 'paytech',
  ref_command     text not null unique,
  amount_xof      int not null check (amount_xof > 0),
  status          public.payment_status not null default 'pending',
  provider_token  text,
  provider_method text,
  created_by      uuid references auth.users(id),
  created_at      timestamptz not null default now(),
  confirmed_at    timestamptz,
  check ((purpose = 'subscription' and plan_id is not null and period is not null) or (purpose = 'theme' and theme_id is not null))
);
create index on public.payments (workspace_id, created_at desc);

create sequence public.invoice_number_seq;
create table public.invoices (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  payment_id   uuid not null unique references public.payments(id) on delete restrict,
  number       text not null unique,
  amount_xof   int not null,
  lines        jsonb not null,
  issued_at    timestamptz not null default now()
);

create table public.payment_events (
  id          bigint generated always as identity primary key,
  provider    text not null,
  event_key   text not null,                -- clé d'idempotence (ref_command + type d'événement)
  payment_id  uuid references public.payments(id),
  outcome     text not null,
  payload     jsonb not null default '{}'::jsonb,   -- sans secret
  received_at timestamptz not null default now(),
  unique (provider, event_key)
);

create table public.notifications (
  id           bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind         text not null,
  title        text not null,
  body         text not null default '',
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);

-- -------------------------------------------------------------------------------------
-- Administration : journaux, réglages, fonctionnalités, jetons d'accès propriétaire
-- -------------------------------------------------------------------------------------
create table public.audit_log (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  actor_id     uuid,
  workspace_id uuid,
  action       text not null,
  target_type  text,
  target_id    text,
  detail       jsonb not null default '{}'::jsonb
);
create index on public.audit_log (at desc);
create index on public.audit_log (workspace_id, at desc);

create table public.platform_settings (
  key        text primary key check (key ~ '^[a-z0-9_.-]{2,60}$'),
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table public.feature_flags (
  key         text primary key check (key ~ '^[a-z0-9_.-]{2,60}$'),
  enabled     boolean not null default false,
  description text not null default '',
  updated_at  timestamptz not null default now()
);

-- jetons à usage unique de l'accès privé entre administrations (stockés en empreinte)
create table private.owner_sso_tokens (
  jti         text primary key,
  issuer      text not null check (issuer in ('terangaresto', '221-digital')),
  audience    text not null check (audience in ('terangaresto', '221-digital')),
  subject     text not null,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  ip          text,
  created_at  timestamptz not null default now()
);

-- =====================================================================================
-- Fonctions d'autorisation (privées, utilisées par les politiques)
-- =====================================================================================
create or replace function private.is_platform_admin(min_role public.platform_role default 'support')
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.platform_admins a
    where a.user_id = auth.uid()
      and (case a.role when 'owner' then 3 when 'admin' then 2 else 1 end)
          >= (case min_role when 'owner' then 3 when 'admin' then 2 else 1 end));
$$;

create or replace function private.member_role(ws uuid)
returns public.member_role language sql stable security definer set search_path = '' as $$
  select m.role from public.workspace_members m where m.workspace_id = ws and m.user_id = auth.uid();
$$;

create or replace function private.is_member(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = auth.uid());
$$;

create or replace function private.can_edit(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m
                 join public.workspaces w on w.id = m.workspace_id
                 where m.workspace_id = ws and m.user_id = auth.uid() and w.status = 'active');
$$;

create or replace function private.can_manage(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m
                 join public.workspaces w on w.id = m.workspace_id
                 where m.workspace_id = ws and m.user_id = auth.uid() and m.role in ('owner','admin') and w.status = 'active');
$$;

-- Contexte client : vrai pour une requête venant du navigateur (jeton authenticated/anon),
-- faux pour le service serveur, le système d'authentification et les fonctions de confiance
-- qui ont déjà vérifié les droits (drapeau local à la transaction).
create or replace function private.client_ctx()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(current_setting('app.trusted', true), '') <> '1'
     and coalesce(nullif(auth.role(), ''), current_user::text) in ('authenticated', 'anon');
$$;
create or replace function private.trust(on_ boolean) returns void language sql set search_path = '' as $$
  select set_config('app.trusted', case when on_ then '1' else '' end, true);
$$;

-- formule effective d'un espace (abonnement vivant et non échu) ; null si aucun
create or replace function private.effective_plan(ws uuid)
returns public.plans language sql stable security definer set search_path = '' as $$
  select p.* from public.subscriptions s join public.plans p on p.id = s.plan_id
  where s.workspace_id = ws and s.status in ('trialing','active','past_due')
    and s.current_period_end > now() - interval '3 days'          -- délai de grâce
  order by s.created_at desc limit 1;
$$;

create or replace function private.audit(p_action text, p_ws uuid, p_target_type text, p_target_id text, p_detail jsonb default '{}')
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, workspace_id, action, target_type, target_id, detail)
  values (auth.uid(), p_ws, p_action, p_target_type, p_target_id, coalesce(p_detail, '{}'));
$$;

create or replace function private.touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- =====================================================================================
-- Déclencheurs : inscription, cohérence, limites de formule, immutabilité
-- =====================================================================================

-- À l'inscription : profil + espace client + propriétaire + essai gratuit (si la formule d'essai existe)
create or replace function private.on_auth_user_created() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ws uuid; trial_plan text; trial_days int;
begin
  if exists (select 1 from public.feature_flags where key = 'signup_open' and not enabled) then
    raise exception 'Les inscriptions sont momentanément fermées.' using errcode = 'P0001';
  end if;
  insert into public.profiles (id, full_name) values (new.id, left(coalesce(new.raw_user_meta_data->>'full_name', ''), 120))
  on conflict (id) do nothing;
  insert into public.workspaces (name, owner_id)
  values (left(coalesce(nullif(new.raw_user_meta_data->>'company', ''), nullif(new.raw_user_meta_data->>'full_name', ''), split_part(coalesce(new.email,'Mon espace'), '@', 1)), 120), new.id)
  returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, new.id, 'owner');
  select (value->>'plan')::text, coalesce((value->>'days')::int, 14) into trial_plan, trial_days
  from public.platform_settings where key = 'trial';
  if trial_plan is not null and exists (select 1 from public.plans where id = trial_plan and active) then
    insert into public.subscriptions (workspace_id, plan_id, status, current_period_end)
    values (ws, trial_plan, 'trialing', now() + make_interval(days => trial_days));
  end if;
  insert into public.audit_log (actor_id, workspace_id, action, target_type, target_id) values (new.id, ws, 'account.created', 'workspace', ws::text);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.on_auth_user_created();

-- Colonnes dénormalisées (workspace_id / site_id) : imposées par le serveur, jamais par le client
create or replace function private.pages_fill() returns trigger language plpgsql security definer set search_path = '' as $$
declare lim int; n int;
begin
  select s.workspace_id into new.workspace_id from public.sites s where s.id = new.site_id;
  if new.workspace_id is null then raise exception 'site inconnu' using errcode = '23503'; end if;
  if tg_op = 'INSERT' then
    select p.max_pages_per_site into lim from private.effective_plan(new.workspace_id) p;
    select count(*) into n from public.pages where site_id = new.site_id;
    if n >= coalesce(lim, 1) then
      raise exception 'Limite de pages atteinte pour votre formule (%).', coalesce(lim, 1) using errcode = 'P0001', hint = 'plan_limit';
    end if;
  end if;
  return new;
end $$;
create trigger pages_fill before insert or update of site_id on public.pages for each row execute function private.pages_fill();

create or replace function private.sections_fill() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select p.site_id, p.workspace_id into new.site_id, new.workspace_id from public.pages p where p.id = new.page_id;
  if new.site_id is null then raise exception 'page inconnue' using errcode = '23503'; end if;
  if pg_column_size(new.content) > 200000 then raise exception 'Contenu de section trop volumineux.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger sections_fill before insert or update of page_id, content on public.sections for each row execute function private.sections_fill();

-- toute modification de contenu incrémente la révision du brouillon du site
create or replace function private.bump_site_rev() returns trigger language plpgsql security definer set search_path = '' as $$
declare sid uuid := coalesce(new.site_id, old.site_id);
begin
  update public.sites set draft_rev = draft_rev + 1, updated_at = now() where id = sid;
  return null;
end $$;
create trigger pages_bump after insert or update or delete on public.pages for each row execute function private.bump_site_rev();
create trigger sections_bump after insert or update or delete on public.sections for each row execute function private.bump_site_rev();

-- Sites : limites de formule, accès au thème, champs protégés
create or replace function private.sites_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare plan public.plans; n int; th public.themes; tv public.theme_versions;
begin
  if tg_op = 'INSERT' then
    plan := private.effective_plan(new.workspace_id);
    if plan.id is null then raise exception 'Aucun abonnement actif : choisissez une formule pour créer un site.' using errcode = 'P0001', hint = 'no_subscription'; end if;
    select count(*) into n from public.sites where workspace_id = new.workspace_id;
    if n >= plan.max_sites then raise exception 'Limite de sites atteinte pour votre formule (%).', plan.max_sites using errcode = 'P0001', hint = 'plan_limit'; end if;
    new.status := 'draft'; new.published_rev := null; new.published_at := null; new.draft_rev := 1;
    new.created_by := auth.uid();
  else
    -- champs gérés uniquement par les fonctions serveur (publication, suspension)
    if private.client_ctx() then
      new.workspace_id := old.workspace_id; new.status := old.status; new.published_rev := old.published_rev;
      new.published_at := old.published_at; new.created_by := old.created_by;
      if new.draft_rev < old.draft_rev then new.draft_rev := old.draft_rev; end if;
    end if;
  end if;
  if new.theme_id is not null and (tg_op = 'INSERT' or new.theme_id is distinct from old.theme_id or new.theme_version_id is distinct from old.theme_version_id) then
    select * into th from public.themes where id = new.theme_id;
    if private.client_ctx() and not private.is_platform_admin('admin') then
      if th.status <> 'published' then raise exception 'Ce thème n''est pas disponible.' using errcode = 'P0001'; end if;
      plan := private.effective_plan(new.workspace_id);
      if coalesce(plan.rank, -1) < th.min_plan_rank then raise exception 'Ce thème demande une formule supérieure.' using errcode = 'P0001', hint = 'plan_limit'; end if;
      if th.price_xof > 0 and not exists (select 1 from public.theme_purchases where workspace_id = new.workspace_id and theme_id = th.id) then
        raise exception 'Ce thème est payant : achetez-le avant de l''appliquer.' using errcode = 'P0001', hint = 'theme_purchase';
      end if;
    end if;
    if new.theme_version_id is null or (tg_op = 'UPDATE' and new.theme_id is distinct from old.theme_id and new.theme_version_id = old.theme_version_id) then
      select v.id into new.theme_version_id from public.theme_versions v where v.theme_id = new.theme_id and v.status = 'published' order by v.published_at desc limit 1;
    end if;
    select * into tv from public.theme_versions where id = new.theme_version_id;
    if tv.theme_id is distinct from new.theme_id then raise exception 'Version de thème incohérente.' using errcode = 'P0001'; end if;
    if tv.status <> 'published' and private.client_ctx() and not private.is_platform_admin('admin') then
      raise exception 'Version de thème non publiée.' using errcode = 'P0001';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger sites_guard before insert or update on public.sites for each row execute function private.sites_guard();

-- Versions de thème publiées : immuables (les sites existants ne changent jamais à l'insu du client)
create or replace function private.theme_version_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Une version publiée ne peut pas être supprimée.' using errcode = 'P0001'; end if;
    return old;
  end if;
  if old.status <> 'draft' and (new.definition is distinct from old.definition or new.version is distinct from old.version or new.theme_id is distinct from old.theme_id) then
    raise exception 'Une version publiée est figée : créez une nouvelle version.' using errcode = 'P0001';
  end if;
  if new.status = 'published' and old.status = 'draft' then new.published_at := now(); end if;
  if new.status = 'draft' and old.status <> 'draft' then raise exception 'Retour au brouillon impossible.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger theme_version_guard before update or delete on public.theme_versions for each row execute function private.theme_version_guard();

-- Domaines : workspace imposé, domaine personnalisé selon la formule, champs d'état réservés au serveur
create or replace function private.domains_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare plan public.plans;
begin
  if tg_op = 'INSERT' then
    select s.workspace_id into new.workspace_id from public.sites s where s.id = new.site_id;
    new.hostname := lower(new.hostname);
    if private.client_ctx() then
      new.status := 'pending'; new.ssl_status := 'pending'; new.last_checked_at := null; new.last_error := null;
      new.verification_token := encode(extensions.gen_random_bytes(16), 'hex'); new.created_by := auth.uid();
      if exists (select 1 from public.feature_flags where key = 'custom_domains' and not enabled) then
        raise exception 'L''ajout de domaines personnalisés est momentanément suspendu.' using errcode = 'P0001';
      end if;
      if new.kind = 'subdomain' then raise exception 'Le sous-domaine de la plateforme est attribué automatiquement.' using errcode = 'P0001'; end if;
      plan := private.effective_plan(new.workspace_id);
      if not coalesce(plan.custom_domain, false) then raise exception 'Les domaines personnalisés demandent une formule supérieure.' using errcode = 'P0001', hint = 'plan_limit'; end if;
      if new.hostname like '%.221.digital' or new.hostname = '221.digital' then raise exception 'Nom de domaine réservé.' using errcode = 'P0001'; end if;
    end if;
    new.dns_records := jsonb_build_array(
      jsonb_build_object('type', case when array_length(string_to_array(new.hostname, '.'), 1) > 2 then 'CNAME' else 'A' end,
                         'name', new.hostname,
                         'value', case when array_length(string_to_array(new.hostname, '.'), 1) > 2 then 'cname.vercel-dns.com' else '76.76.21.21' end),
      jsonb_build_object('type', 'TXT', 'name', '_221digital.' || new.hostname, 'value', '221-verification=' || new.verification_token));
  elsif private.client_ctx() then
    -- le client peut seulement retirer son domaine ; l'état est mis à jour par le serveur
    if new.status = 'removed' and old.status <> 'removed' then
      new := old; new.status := 'removed';
    else
      raise exception 'Modification réservée au serveur.' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger domains_guard before insert or update on public.domains for each row execute function private.domains_guard();

-- touch updated_at
create trigger t_profiles before update on public.profiles for each row execute function private.touch();
create trigger t_workspaces before update on public.workspaces for each row execute function private.touch();
create trigger t_plans before update on public.plans for each row execute function private.touch();
create trigger t_subs before update on public.subscriptions for each row execute function private.touch();
create trigger t_themes before update on public.themes for each row execute function private.touch();
create trigger t_pages before update on public.pages for each row execute function private.touch();
create trigger t_sections before update on public.sections for each row execute function private.touch();

-- Protection des champs d'espace client modifiables par le client
create or replace function private.workspaces_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if private.client_ctx() then
    new.owner_id := old.owner_id; new.status := old.status; new.suspended_reason := old.suspended_reason; new.created_at := old.created_at;
  end if;
  return new;
end $$;
create trigger workspaces_guard before update on public.workspaces for each row execute function private.workspaces_guard();

-- =====================================================================================
-- RLS
-- =====================================================================================
alter table public.profiles            enable row level security;
alter table public.platform_admins     enable row level security;
alter table public.workspaces          enable row level security;
alter table public.workspace_members   enable row level security;
alter table public.plans               enable row level security;
alter table public.subscriptions       enable row level security;
alter table public.theme_categories    enable row level security;
alter table public.themes              enable row level security;
alter table public.theme_versions      enable row level security;
alter table public.theme_purchases     enable row level security;
alter table public.sites               enable row level security;
alter table public.pages               enable row level security;
alter table public.sections            enable row level security;
alter table public.media_assets        enable row level security;
alter table public.site_publications   enable row level security;
alter table public.domains             enable row level security;
alter table public.domain_events       enable row level security;
alter table public.payments            enable row level security;
alter table public.invoices            enable row level security;
alter table public.payment_events      enable row level security;
alter table public.notifications       enable row level security;
alter table public.audit_log           enable row level security;
alter table public.platform_settings   enable row level security;
alter table public.feature_flags       enable row level security;
alter table private.owner_sso_tokens   enable row level security;

-- Profils : chacun le sien ; l'administration lit tout
create policy profiles_self_read   on public.profiles for select to authenticated using (id = auth.uid() or private.is_platform_admin());
create policy profiles_self_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Administrateurs plateforme : visibles des administrateurs ; gérés via fonction (propriétaire)
create policy padmins_read on public.platform_admins for select to authenticated using (user_id = auth.uid() or private.is_platform_admin('admin'));

-- Espaces clients
create policy ws_read   on public.workspaces for select to authenticated using (private.is_member(id) or private.is_platform_admin());
create policy ws_update on public.workspaces for update to authenticated using (private.can_manage(id)) with check (private.can_manage(id));

create policy wm_read on public.workspace_members for select to authenticated using (private.is_member(workspace_id) or private.is_platform_admin());

-- Formules : catalogue public
create policy plans_public on public.plans for select to anon, authenticated using ((active and is_public) or private.is_platform_admin());

create policy subs_read on public.subscriptions for select to authenticated using (private.is_member(workspace_id) or private.is_platform_admin());

-- Thèmes : le public ne voit que le catalogue publié ; l'administration voit et gère tout
create policy tcat_read  on public.theme_categories for select to anon, authenticated using (true);
create policy tcat_admin on public.theme_categories for all to authenticated using (private.is_platform_admin('admin')) with check (private.is_platform_admin('admin'));
create policy themes_read  on public.themes for select to anon, authenticated using (status = 'published' or private.is_platform_admin());
create policy themes_admin on public.themes for all to authenticated using (private.is_platform_admin('admin')) with check (private.is_platform_admin('admin'));
create policy tver_read  on public.theme_versions for select to anon, authenticated
  using ((status = 'published' and exists (select 1 from public.themes t where t.id = theme_id and t.status = 'published'))
         or private.is_platform_admin()
         or exists (select 1 from public.sites s where s.theme_version_id = theme_versions.id and private.is_member(s.workspace_id)));
create policy tver_admin on public.theme_versions for all to authenticated using (private.is_platform_admin('admin')) with check (private.is_platform_admin('admin'));
create policy tpurch_read on public.theme_purchases for select to authenticated using (private.is_member(workspace_id) or private.is_platform_admin());

-- Sites et contenus : uniquement les membres de l'espace
create policy sites_read   on public.sites for select to authenticated using (private.is_member(workspace_id) or private.is_platform_admin());
create policy sites_update on public.sites for update to authenticated using (private.can_edit(workspace_id)) with check (private.can_edit(workspace_id));
create policy sites_delete on public.sites for delete to authenticated using (private.can_manage(workspace_id));

create policy pages_read on public.pages for select to authenticated using (private.is_member(workspace_id) or private.is_platform_admin());
create policy pages_ins  on public.pages for insert to authenticated with check (exists (select 1 from public.sites s where s.id = site_id and private.can_edit(s.workspace_id)));
create policy pages_upd  on public.pages for update to authenticated using (private.can_edit(workspace_id)) with check (exists (select 1 from public.sites s where s.id = site_id and private.can_edit(s.workspace_id)));
create policy pages_del  on public.pages for delete to authenticated using (private.can_edit(workspace_id));

create policy sec_read on public.sections for select to authenticated using (private.is_member(workspace_id) or private.is_platform_admin());
create policy sec_ins  on public.sections for insert to authenticated with check (exists (select 1 from public.pages p where p.id = page_id and private.can_edit(p.workspace_id)));
create policy sec_upd  on public.sections for update to authenticated using (private.can_edit(workspace_id)) with check (exists (select 1 from public.pages p where p.id = page_id and private.can_edit(p.workspace_id)));
create policy sec_del  on public.sections for delete to authenticated using (private.can_edit(workspace_id));

create policy media_read on public.media_assets for select to authenticated using (private.is_member(workspace_id) or private.is_platform_admin());
create policy media_upd  on public.media_assets for update to authenticated using (private.can_edit(workspace_id)) with check (private.can_edit(workspace_id));
create policy media_del  on public.media_assets for delete to authenticated using (private.can_edit(workspace_id));
-- insertion : par la fonction register_media (contrôle du quota)

create policy pub_read on public.site_publications for select to authenticated using (private.is_member(workspace_id) or private.is_platform_admin());

create policy dom_read on public.domains for select to authenticated using (private.is_member(workspace_id) or private.is_platform_admin());
create policy dom_ins  on public.domains for insert to authenticated with check (exists (select 1 from public.sites s where s.id = site_id and private.can_manage(s.workspace_id)));
create policy dom_upd  on public.domains for update to authenticated using (private.can_manage(workspace_id)) with check (private.can_manage(workspace_id));
create policy domev_read on public.domain_events for select to authenticated using (private.is_member(workspace_id) or private.is_platform_admin());

-- Argent : lecture seule pour le client, écriture exclusivement serveur (service_role)
create policy pay_read on public.payments for select to authenticated using (private.is_member(workspace_id) or private.is_platform_admin());
create policy inv_read on public.invoices for select to authenticated using (private.is_member(workspace_id) or private.is_platform_admin());
create policy payev_read on public.payment_events for select to authenticated using (private.is_platform_admin('admin'));

create policy notif_read on public.notifications for select to authenticated using (private.is_member(workspace_id));
create policy notif_upd  on public.notifications for update to authenticated using (private.is_member(workspace_id)) with check (private.is_member(workspace_id));

create policy audit_read on public.audit_log for select to authenticated using (private.is_platform_admin() or (workspace_id is not null and private.can_manage(workspace_id)));

create policy psettings_read  on public.platform_settings for select to authenticated using (private.is_platform_admin());
create policy psettings_write on public.platform_settings for all to authenticated using (private.is_platform_admin('owner')) with check (private.is_platform_admin('owner'));
create policy flags_read  on public.feature_flags for select to anon, authenticated using (true);
create policy flags_write on public.feature_flags for all to authenticated using (private.is_platform_admin('admin')) with check (private.is_platform_admin('admin'));
-- private.owner_sso_tokens : aucune politique → accessible uniquement au service_role

-- Privilèges de base (RLS fait le tri ensuite)
revoke all on all tables in schema public from anon, authenticated;
grant select on public.plans, public.theme_categories, public.themes, public.theme_versions, public.feature_flags to anon;
grant select on all tables in schema public to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;
grant update (name) on public.workspaces to authenticated;
-- création de site : uniquement via create_site (sous-domaine + pages par défaut) ;
-- colonnes modifiables limitées : impossible de déplacer une ligne vers un autre espace
grant update (name, settings, navigation, theme_id, theme_version_id) on public.sites to authenticated;
grant delete on public.sites to authenticated;
grant insert (site_id, path, title, seo, position, visible), update (path, title, seo, position, visible), delete on public.pages to authenticated;
grant insert (page_id, type, position, visible, content, style), update (type, position, visible, content, style), delete on public.sections to authenticated;
grant update (alt, site_id) on public.media_assets to authenticated;
grant delete on public.media_assets to authenticated;
grant insert (site_id, hostname, kind), update (status) on public.domains to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant insert, update, delete on public.theme_categories, public.themes, public.theme_versions, public.feature_flags, public.platform_settings to authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all tables in schema private to service_role;
revoke all on all functions in schema private from public;
grant execute on all functions in schema private to anon, authenticated, service_role;   -- utilisées dans les politiques

-- =====================================================================================
-- Fonctions métier appelables par le client (RPC) — chacune revérifie les droits
-- =====================================================================================

-- Création d'un site complet à partir d'un thème : pages et sections par défaut copiées
create or replace function public.create_site(p_workspace uuid, p_name text, p_subdomain text, p_theme uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare sid uuid; tv public.theme_versions; pg jsonb; sec jsonb; pid uuid; i int := 0; j int;
begin
  if not private.can_edit(p_workspace) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if exists (select 1 from public.domains where hostname = lower(p_subdomain) || '.221.digital' and status <> 'removed') then
    raise exception 'Ce sous-domaine est déjà pris.' using errcode = '23505';
  end if;
  if lower(p_subdomain) = any (array['www','app','api','admin','gestionnaire','mail','static','cdn','status','support','aide','blog']) then
    raise exception 'Ce sous-domaine est réservé.' using errcode = 'P0001';
  end if;
  -- insertion soumise au déclencheur sites_guard (formule, limites, accès au thème),
  -- exécuté en contexte client : les mêmes contrôles que pour une requête directe s'appliquent
  insert into public.sites (workspace_id, name, subdomain, theme_id) values (p_workspace, p_name, lower(p_subdomain), p_theme)
  returning id into sid;
  select v.* into tv from public.theme_versions v join public.sites s on s.theme_version_id = v.id where s.id = sid;
  perform private.trust(true);
  update public.sites set settings = coalesce(tv.definition->'defaults'->'settings', '{}'::jsonb),
                          navigation = coalesce(tv.definition->'defaults'->'navigation', '[]'::jsonb)
  where id = sid;
  for pg in select * from jsonb_array_elements(coalesce(tv.definition->'defaults'->'pages', '[{"path":"/","title":"Accueil","sections":[]}]'::jsonb)) loop
    insert into public.pages (site_id, workspace_id, path, title, position)
    values (sid, p_workspace, coalesce(pg->>'path','/'), coalesce(pg->>'title',''), i) returning id into pid;
    j := 0;
    for sec in select * from jsonb_array_elements(coalesce(pg->'sections','[]'::jsonb)) loop
      insert into public.sections (page_id, site_id, workspace_id, type, position, content, style)
      values (pid, sid, p_workspace, sec->>'type', j, coalesce(sec->'content','{}'), coalesce(sec->'style','{}'));
      j := j + 1;
    end loop;
    i := i + 1;
  end loop;
  insert into public.domains (site_id, workspace_id, hostname, kind, status, ssl_status)
  values (sid, p_workspace, lower(p_subdomain) || '.221.digital', 'subdomain', 'active', 'active');
  perform private.trust(false);
  perform private.audit('site.created', p_workspace, 'site', sid::text, jsonb_build_object('theme', p_theme));
  return sid;
end $$;

-- Publication : instantané figé de la configuration + contenus ; refuse si l'abonnement n'est pas valide
create or replace function public.publish_site(p_site uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.sites; plan public.plans; ws public.workspaces; tv public.theme_versions; snap jsonb; newrev int;
begin
  select * into s from public.sites where id = p_site for update;
  if s.id is null or not private.can_edit(s.workspace_id) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select * into ws from public.workspaces where id = s.workspace_id;
  if ws.status <> 'active' or s.status = 'suspended' then raise exception 'Site suspendu : publication impossible.' using errcode = 'P0001'; end if;
  plan := private.effective_plan(s.workspace_id);
  if plan.id is null then raise exception 'Abonnement expiré : renouvelez-le pour publier.' using errcode = 'P0001', hint = 'no_subscription'; end if;
  if s.theme_version_id is null then raise exception 'Choisissez un thème avant de publier.' using errcode = 'P0001'; end if;
  select * into tv from public.theme_versions where id = s.theme_version_id;
  snap := jsonb_build_object(
    'site', jsonb_build_object('id', s.id, 'name', s.name, 'settings', s.settings, 'navigation', s.navigation, 'branding', not plan.remove_branding),
    'theme', jsonb_build_object('id', s.theme_id, 'version', tv.version, 'tokens', coalesce(tv.definition->'tokens','{}'::jsonb)),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('path', p.path, 'title', p.title, 'seo', p.seo,
                 'sections', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'type', x.type, 'content', x.content, 'style', x.style) order by x.position)
                                       from public.sections x where x.page_id = p.id and x.visible), '[]'::jsonb)) order by p.position)
              from public.pages p where p.site_id = s.id and p.visible), '[]'::jsonb),
    'published_at', now());
  newrev := s.draft_rev;
  insert into public.site_publications (site_id, workspace_id, rev, snapshot, published_by)
  values (s.id, s.workspace_id, newrev, snap, auth.uid())
  on conflict (site_id, rev) do update set snapshot = excluded.snapshot, published_by = excluded.published_by, created_at = now();
  perform private.trust(true);
  update public.sites set status = 'published', published_rev = newrev, published_at = now() where id = s.id;
  perform private.trust(false);
  perform private.audit('site.published', s.workspace_id, 'site', s.id::text, jsonb_build_object('rev', newrev));
  return jsonb_build_object('ok', true, 'rev', newrev);
end $$;

create or replace function public.unpublish_site(p_site uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.sites;
begin
  select * into s from public.sites where id = p_site for update;
  if s.id is null or not private.can_edit(s.workspace_id) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if s.status = 'suspended' then raise exception 'Site suspendu par la plateforme.' using errcode = 'P0001'; end if;
  perform private.trust(true);
  update public.sites set status = 'unpublished' where id = s.id;
  perform private.trust(false);
  perform private.audit('site.unpublished', s.workspace_id, 'site', s.id::text);
end $$;

-- Revenir à une publication précédente (le brouillon n'est pas modifié)
create or replace function public.restore_publication(p_site uuid, p_rev int)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.sites;
begin
  select * into s from public.sites where id = p_site for update;
  if s.id is null or not private.can_edit(s.workspace_id) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if not exists (select 1 from public.site_publications where site_id = s.id and rev = p_rev) then raise exception 'Version introuvable.'; end if;
  if private.effective_plan(s.workspace_id) is null then raise exception 'Abonnement expiré.' using errcode = 'P0001'; end if;
  perform private.trust(true);
  update public.sites set status = 'published', published_rev = p_rev, published_at = now() where id = s.id;
  perform private.trust(false);
  perform private.audit('site.publication_restored', s.workspace_id, 'site', s.id::text, jsonb_build_object('rev', p_rev));
end $$;

-- Rendu public : renvoie l'instantané publié pour un nom d'hôte (sous-domaine ou domaine actif)
create or replace function public.get_published_site(p_host text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select sp.snapshot || jsonb_build_object('rev', sp.rev)
  from public.domains d
  join public.sites s on s.id = d.site_id
  join public.workspaces w on w.id = s.workspace_id
  join public.site_publications sp on sp.site_id = s.id and sp.rev = s.published_rev
  where d.hostname = lower(p_host) and d.status = 'active'
    and s.status = 'published' and w.status = 'active'
    and exists (select 1 from public.subscriptions x where x.workspace_id = s.workspace_id
                and x.status in ('trialing','active','past_due') and x.current_period_end > now() - interval '3 days')
  limit 1;
$$;

-- Aperçu du brouillon (membres uniquement) — même structure que l'instantané publié
create or replace function public.preview_site(p_site uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.sites; tv public.theme_versions;
begin
  select * into s from public.sites where id = p_site;
  if s.id is null or not (private.is_member(s.workspace_id) or private.is_platform_admin()) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select * into tv from public.theme_versions where id = s.theme_version_id;
  return jsonb_build_object(
    'site', jsonb_build_object('id', s.id, 'name', s.name, 'settings', s.settings, 'navigation', s.navigation, 'branding', true),
    'theme', jsonb_build_object('id', s.theme_id, 'version', tv.version, 'tokens', coalesce(tv.definition->'tokens','{}'::jsonb)),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('path', p.path, 'title', p.title, 'seo', p.seo,
                 'sections', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'type', x.type, 'content', x.content, 'style', x.style) order by x.position)
                                       from public.sections x where x.page_id = p.id and x.visible), '[]'::jsonb)) order by p.position)
              from public.pages p where p.site_id = s.id), '[]'::jsonb),
    'draft_rev', s.draft_rev, 'preview', true);
end $$;

-- Réordonner les sections d'une page en une opération
create or replace function public.reorder_sections(p_page uuid, p_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare ws uuid; i int;
begin
  select workspace_id into ws from public.pages where id = p_page;
  if ws is null or not private.can_edit(ws) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if (select count(*) from public.sections where page_id = p_page and id = any(p_ids)) <> coalesce(array_length(p_ids,1),0) then
    raise exception 'Liste de sections invalide.';
  end if;
  for i in 1 .. coalesce(array_length(p_ids,1),0) loop
    update public.sections set position = i - 1 where id = p_ids[i] and page_id = p_page;
  end loop;
end $$;

-- Enregistrement d'un média après envoi dans le Storage (quota de la formule)
create or replace function public.register_media(p_workspace uuid, p_path text, p_mime text, p_size bigint, p_sha text, p_w int default null, p_h int default null, p_alt text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare plan public.plans; used bigint; mid uuid;
begin
  if not private.can_edit(p_workspace) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if split_part(p_path, '/', 1) <> p_workspace::text then raise exception 'Chemin invalide.' using errcode = '42501'; end if;
  plan := private.effective_plan(p_workspace);
  if plan.id is null then raise exception 'Abonnement requis.' using errcode = 'P0001', hint = 'no_subscription'; end if;
  select coalesce(sum(size_bytes),0) into used from public.media_assets where workspace_id = p_workspace;
  if used + p_size > plan.storage_mb::bigint * 1048576 then raise exception 'Espace de stockage de votre formule plein.' using errcode = 'P0001', hint = 'plan_limit'; end if;
  insert into public.media_assets (workspace_id, storage_path, mime, size_bytes, sha256, width, height, alt, created_by)
  values (p_workspace, p_path, p_mime, p_size, p_sha, p_w, p_h, coalesce(p_alt,''), auth.uid())
  on conflict (workspace_id, sha256) do update set alt = public.media_assets.alt
  returning id into mid;
  return mid;
end $$;

-- Quotas et état du compte pour l'espace client
create or replace function public.workspace_overview(p_workspace uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare plan public.plans; sub public.subscriptions;
begin
  if not (private.is_member(p_workspace) or private.is_platform_admin()) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  plan := private.effective_plan(p_workspace);
  select * into sub from public.subscriptions where workspace_id = p_workspace order by created_at desc limit 1;
  return jsonb_build_object(
    'plan', to_jsonb(plan), 'subscription', to_jsonb(sub),
    'sites', (select count(*) from public.sites where workspace_id = p_workspace),
    'published', (select count(*) from public.sites where workspace_id = p_workspace and status = 'published'),
    'storage_bytes', (select coalesce(sum(size_bytes),0) from public.media_assets where workspace_id = p_workspace),
    'role', private.member_role(p_workspace));
end $$;

-- =====================================================================================
-- Fonctions serveur (service_role uniquement) : paiements, domaines, jetons propriétaire
-- =====================================================================================

-- Création d'une intention de paiement : le montant vient TOUJOURS de la base, jamais du navigateur
create or replace function public.srv_create_payment(p_user uuid, p_workspace uuid, p_purpose public.payment_purpose, p_plan text, p_period public.billing_period, p_theme uuid)
returns public.payments language plpgsql security definer set search_path = '' as $$
declare amount int; pay public.payments; is_mgr boolean;
begin
  select exists (select 1 from public.workspace_members where workspace_id = p_workspace and user_id = p_user and role in ('owner','admin')) into is_mgr;
  if not is_mgr then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if exists (select 1 from public.feature_flags where key = 'payments' and not enabled) then
    raise exception 'Les paiements sont momentanément suspendus.' using errcode = 'P0001';
  end if;
  if p_purpose = 'subscription' then
    select case p_period when 'year' then price_year_xof else price_month_xof end into amount from public.plans where id = p_plan and active;
  else
    select price_xof into amount from public.themes where id = p_theme and status = 'published';
    if exists (select 1 from public.theme_purchases where workspace_id = p_workspace and theme_id = p_theme) then raise exception 'Thème déjà acheté.'; end if;
  end if;
  if coalesce(amount, 0) <= 0 then raise exception 'Article indisponible ou gratuit.' using errcode = 'P0001'; end if;
  insert into public.payments (workspace_id, purpose, plan_id, period, theme_id, ref_command, amount_xof, created_by)
  values (p_workspace, p_purpose, case when p_purpose = 'subscription' then p_plan end, case when p_purpose = 'subscription' then p_period end,
          case when p_purpose = 'theme' then p_theme end,
          '221-' || to_char(now(), 'YYYYMMDD') || '-' || encode(extensions.gen_random_bytes(6), 'hex'), amount, p_user)
  returning * into pay;
  insert into public.audit_log (actor_id, workspace_id, action, target_type, target_id, detail)
  values (p_user, p_workspace, 'payment.created', 'payment', pay.id::text, jsonb_build_object('amount', amount, 'purpose', p_purpose));
  return pay;
end $$;

-- Confirmation d'un paiement (appelée par le webhook APRÈS vérification de la signature PayTech).
-- Idempotente : un même événement ou un paiement déjà confirmé ne produit aucun double effet.
create or replace function public.srv_confirm_payment(p_ref text, p_amount int, p_event_key text, p_method text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare pay public.payments; sub public.subscriptions; plan public.plans; start_at timestamptz; inv_no text; ins int;
begin
  insert into public.payment_events (provider, event_key, outcome, payload) values ('paytech', p_event_key, 'received', coalesce(p_payload,'{}'))
  on conflict (provider, event_key) do nothing;
  get diagnostics ins = row_count;
  if ins = 0 then return jsonb_build_object('ok', true, 'duplicate', true); end if;

  select * into pay from public.payments where ref_command = p_ref for update;
  if pay.id is null then
    update public.payment_events set outcome = 'unknown_ref' where provider = 'paytech' and event_key = p_event_key;
    return jsonb_build_object('ok', false, 'error', 'unknown_ref');
  end if;
  update public.payment_events set payment_id = pay.id where provider = 'paytech' and event_key = p_event_key;
  if pay.status = 'completed' then
    update public.payment_events set outcome = 'already_completed' where provider = 'paytech' and event_key = p_event_key;
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  if p_amount is distinct from pay.amount_xof then
    update public.payment_events set outcome = 'amount_mismatch' where provider = 'paytech' and event_key = p_event_key;
    update public.payments set status = 'failed' where id = pay.id;
    insert into public.audit_log (workspace_id, action, target_type, target_id, detail) values (pay.workspace_id, 'payment.amount_mismatch', 'payment', pay.id::text, jsonb_build_object('expected', pay.amount_xof, 'received', p_amount));
    return jsonb_build_object('ok', false, 'error', 'amount_mismatch');
  end if;

  update public.payments set status = 'completed', confirmed_at = now(), provider_method = left(p_method, 60) where id = pay.id;

  if pay.purpose = 'subscription' then
    select * into plan from public.plans where id = pay.plan_id;
    select * into sub from public.subscriptions where workspace_id = pay.workspace_id and status in ('trialing','active','past_due') for update;
    if sub.id is not null and sub.plan_id = pay.plan_id and sub.status = 'active' and sub.current_period_end > now() then
      start_at := sub.current_period_end;                          -- renouvellement : prolonge la période en cours
    else
      start_at := now();
    end if;
    if sub.id is not null then
      update public.subscriptions set plan_id = pay.plan_id, period = pay.period, status = 'active',
             current_period_start = start_at,
             current_period_end = start_at + case pay.period when 'year' then interval '1 year' else interval '1 month' end,
             cancel_at_period_end = false, pending_plan_id = null
      where id = sub.id;
    else
      insert into public.subscriptions (workspace_id, plan_id, period, status, current_period_start, current_period_end)
      values (pay.workspace_id, pay.plan_id, pay.period, 'active', start_at, start_at + case pay.period when 'year' then interval '1 year' else interval '1 month' end);
    end if;
  else
    insert into public.theme_purchases (workspace_id, theme_id, payment_id) values (pay.workspace_id, pay.theme_id, pay.id) on conflict do nothing;
  end if;

  inv_no := '221D-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.invoice_number_seq')::text, 6, '0');
  insert into public.invoices (workspace_id, payment_id, number, amount_xof, lines)
  values (pay.workspace_id, pay.id, inv_no, pay.amount_xof,
          jsonb_build_array(jsonb_build_object('label', case when pay.purpose = 'subscription'
                                                        then 'Abonnement ' || coalesce(plan.name, pay.plan_id) || case pay.period when 'year' then ' (1 an)' else ' (1 mois)' end
                                                        else 'Thème ' || (select name from public.themes where id = pay.theme_id) end,
                                               'amount_xof', pay.amount_xof)));
  insert into public.notifications (workspace_id, kind, title, body) values (pay.workspace_id, 'payment', 'Paiement confirmé', 'Facture ' || inv_no || ' disponible.');
  update public.payment_events set outcome = 'completed' where provider = 'paytech' and event_key = p_event_key;
  insert into public.audit_log (workspace_id, action, target_type, target_id, detail) values (pay.workspace_id, 'payment.completed', 'payment', pay.id::text, jsonb_build_object('invoice', inv_no));
  return jsonb_build_object('ok', true, 'invoice', inv_no);
end $$;

create or replace function public.srv_fail_payment(p_ref text, p_event_key text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ins int;
begin
  insert into public.payment_events (provider, event_key, outcome, payload) values ('paytech', p_event_key, 'failed', coalesce(p_payload,'{}'))
  on conflict (provider, event_key) do nothing;
  get diagnostics ins = row_count;
  if ins = 0 then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  update public.payments set status = 'canceled' where ref_command = p_ref and status = 'pending';
  return jsonb_build_object('ok', true);
end $$;

-- Échéances : passage en impayé puis expiration (planifié toutes les heures)
create or replace function public.srv_expire_subscriptions()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a int; b int;
begin
  update public.subscriptions set status = 'past_due' where status in ('active','trialing') and current_period_end <= now();
  get diagnostics a = row_count;
  update public.subscriptions set status = 'expired' where status = 'past_due' and current_period_end <= now() - interval '3 days';
  get diagnostics b = row_count;
  insert into public.notifications (workspace_id, kind, title, body)
  select s.workspace_id, 'subscription', 'Votre abonnement arrive à échéance', 'Renouvelez avant le ' || to_char(s.current_period_end, 'DD/MM/YYYY') || ' pour garder vos sites en ligne.'
  from public.subscriptions s where s.status = 'active' and s.current_period_end between now() + interval '3 days' and now() + interval '3 days 1 hour';
  return jsonb_build_object('past_due', a, 'expired', b);
end $$;

-- Mise à jour d'un domaine par le vérificateur serveur
create or replace function public.srv_domain_status(p_domain uuid, p_status public.domain_status, p_ssl text, p_error text, p_detail jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.domains;
begin
  update public.domains set status = p_status, ssl_status = coalesce(p_ssl, ssl_status), last_error = p_error, last_checked_at = now(), updated_at = now()
  where id = p_domain returning * into d;
  insert into public.domain_events (domain_id, workspace_id, event, detail) values (d.id, d.workspace_id, p_status::text, coalesce(p_detail,'{}'));
end $$;

-- Jetons d'accès propriétaire : enregistrement à usage unique (refus si déjà vu ou expiré)
create or replace function public.srv_consume_owner_token(p_jti text, p_issuer text, p_audience text, p_subject text, p_exp timestamptz, p_ip text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare ins int;
begin
  if p_exp <= now() or p_exp > now() + interval '2 minutes' then return false; end if;
  insert into private.owner_sso_tokens (jti, issuer, audience, subject, expires_at, used_at, ip)
  values (p_jti, p_issuer, p_audience, lower(p_subject), p_exp, now(), p_ip)
  on conflict (jti) do nothing;
  get diagnostics ins = row_count;
  insert into public.audit_log (action, target_type, target_id, detail)
  values (case when ins = 1 then 'owner_sso.accepted' else 'owner_sso.replay_refused' end, 'owner_sso', p_jti, jsonb_build_object('issuer', p_issuer, 'subject', lower(p_subject), 'ip', p_ip));
  return ins = 1;
end $$;

-- Le propriétaire de la plateforme correspondant à une adresse (pour l'accès privé)
create or replace function public.srv_owner_user_by_email(p_email text)
returns uuid language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u join public.platform_admins a on a.user_id = u.id
  where lower(u.email) = lower(p_email) and a.role = 'owner' limit 1;
$$;

-- =====================================================================================
-- Administration propriétaire (statistiques réelles, actions sensibles)
-- =====================================================================================
create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'users', (select count(*) from auth.users),
    'users_30d', (select count(*) from auth.users where created_at > now() - interval '30 days'),
    'workspaces', (select count(*) from public.workspaces),
    'workspaces_suspended', (select count(*) from public.workspaces where status = 'suspended'),
    'sites', (select count(*) from public.sites),
    'sites_published', (select count(*) from public.sites where status = 'published'),
    'sites_suspended', (select count(*) from public.sites where status = 'suspended'),
    'subscriptions', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.subscriptions group by status) x),
    'revenue_xof_total', (select coalesce(sum(amount_xof),0) from public.payments where status = 'completed'),
    'revenue_xof_30d', (select coalesce(sum(amount_xof),0) from public.payments where status = 'completed' and confirmed_at > now() - interval '30 days'),
    'revenue_by_month', (select coalesce(jsonb_agg(jsonb_build_object('month', m, 'xof', xof) order by m), '[]') from
                          (select to_char(date_trunc('month', confirmed_at), 'YYYY-MM') m, sum(amount_xof) xof from public.payments
                           where status = 'completed' and confirmed_at > now() - interval '12 months' group by 1) r),
    'payments_pending', (select count(*) from public.payments where status = 'pending'),
    'domains', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.domains where kind = 'custom' group by status) x),
    'themes', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.themes group by status) x),
    'storage_bytes', (select coalesce(sum(size_bytes),0) from public.media_assets),
    'generated_at', now());
end $$;

create or replace function public.admin_list_clients(p_search text default '', p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(r) from (
    select w.id, w.name, w.status, w.created_at, u.email owner_email, pr.full_name owner_name,
           (select count(*) from public.sites s where s.workspace_id = w.id) sites,
           (select jsonb_build_object('plan', s.plan_id, 'status', s.status, 'end', s.current_period_end) from public.subscriptions s where s.workspace_id = w.id order by s.created_at desc limit 1) subscription,
           (select coalesce(sum(amount_xof),0) from public.payments p where p.workspace_id = w.id and p.status = 'completed') paid_xof
    from public.workspaces w join auth.users u on u.id = w.owner_id left join public.profiles pr on pr.id = w.owner_id
    where p_search = '' or w.name ilike '%' || p_search || '%' or u.email ilike '%' || p_search || '%'
    order by w.created_at desc limit least(p_limit, 200) offset greatest(p_offset, 0)) r), '[]'::jsonb);
end $$;

create or replace function public.admin_set_workspace_status(p_workspace uuid, p_status public.workspace_status, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin('admin') then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  perform private.trust(true);
  update public.workspaces set status = p_status, suspended_reason = case when p_status = 'suspended' then p_reason end where id = p_workspace;
  perform private.trust(false);
  perform private.audit('admin.workspace_' || p_status::text, p_workspace, 'workspace', p_workspace::text, jsonb_build_object('reason', p_reason));
end $$;

create or replace function public.admin_set_site_suspended(p_site uuid, p_suspended boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  if not private.is_platform_admin('admin') then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  perform private.trust(true);
  update public.sites set status = case when p_suspended then 'suspended'::public.site_status
                                        when published_rev is not null then 'published'::public.site_status else 'draft'::public.site_status end
  where id = p_site returning workspace_id into ws;
  perform private.trust(false);
  perform private.audit(case when p_suspended then 'admin.site_suspended' else 'admin.site_restored' end, ws, 'site', p_site::text, jsonb_build_object('reason', p_reason));
end $$;

-- Attribution manuelle d'un abonnement (geste commercial) — tracée
create or replace function public.admin_grant_subscription(p_workspace uuid, p_plan text, p_days int, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin('admin') then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if p_days < 1 or p_days > 730 then raise exception 'Durée invalide.'; end if;
  update public.subscriptions set status = 'canceled' where workspace_id = p_workspace and status in ('trialing','active','past_due');
  insert into public.subscriptions (workspace_id, plan_id, status, current_period_end) values (p_workspace, p_plan, 'active', now() + make_interval(days => p_days));
  perform private.audit('admin.subscription_granted', p_workspace, 'subscription', p_plan, jsonb_build_object('days', p_days, 'reason', p_reason));
end $$;

create or replace function public.admin_set_platform_role(p_email text, p_role public.platform_role)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  if not private.is_platform_admin('owner') then raise exception 'Réservé au propriétaire.' using errcode = '42501'; end if;
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then raise exception 'Compte introuvable.'; end if;
  if p_role is null then
    if uid = auth.uid() then raise exception 'Vous ne pouvez pas retirer votre propre accès.'; end if;
    delete from public.platform_admins where user_id = uid;
  else
    insert into public.platform_admins (user_id, role, created_by) values (uid, p_role, auth.uid())
    on conflict (user_id) do update set role = excluded.role;
  end if;
  perform private.audit('admin.platform_role', null, 'user', uid::text, jsonb_build_object('role', p_role));
end $$;

-- Laboratoire de thèmes : publier une version (fige la définition) et le thème
create or replace function public.admin_publish_theme_version(p_version uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.theme_versions;
begin
  if not private.is_platform_admin('admin') then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select * into v from public.theme_versions where id = p_version;
  if v.definition->'tokens' is null or jsonb_typeof(v.definition->'defaults'->'pages') <> 'array' then
    raise exception 'Définition incomplète : jetons de design et pages par défaut obligatoires.';
  end if;
  update public.theme_versions set status = 'published' where id = p_version and status = 'draft';
  update public.theme_versions set status = 'deprecated' where theme_id = v.theme_id and status = 'published' and id <> p_version;
  perform private.audit('admin.theme_version_published', null, 'theme_version', p_version::text, jsonb_build_object('theme', v.theme_id, 'version', v.version));
end $$;

-- Droits d'exécution : le client n'appelle que les RPC prévues ; srv_* réservées au serveur
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function public.create_site(uuid, text, text, uuid), public.publish_site(uuid), public.unpublish_site(uuid),
  public.restore_publication(uuid, int), public.preview_site(uuid), public.reorder_sections(uuid, uuid[]),
  public.register_media(uuid, text, text, bigint, text, int, int, text), public.workspace_overview(uuid),
  public.admin_overview(), public.admin_list_clients(text, int, int), public.admin_set_workspace_status(uuid, public.workspace_status, text),
  public.admin_set_site_suspended(uuid, boolean, text), public.admin_grant_subscription(uuid, text, int, text),
  public.admin_set_platform_role(text, public.platform_role), public.admin_publish_theme_version(uuid)
  to authenticated;
grant execute on function public.get_published_site(text) to anon, authenticated;
grant execute on all functions in schema public to service_role;
revoke execute on function private.trust(boolean) from anon, authenticated;

-- =====================================================================================
-- Stockage des médias : compartiment public en lecture (images des sites publiés),
-- écriture limitée au dossier de son propre espace client : <workspace_id>/<fichier>
-- =====================================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-media', 'site-media', true, 10485760, array['image/webp','image/png','image/jpeg','image/gif','image/avif','image/svg+xml'])
on conflict (id) do nothing;

create policy site_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'site-media' and private.can_edit(((storage.foldername(name))[1])::uuid));
create policy site_media_update on storage.objects for update to authenticated
  using (bucket_id = 'site-media' and private.can_edit(((storage.foldername(name))[1])::uuid));
create policy site_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'site-media' and private.can_edit(((storage.foldername(name))[1])::uuid));
create policy site_media_read on storage.objects for select to anon, authenticated using (bucket_id = 'site-media');
