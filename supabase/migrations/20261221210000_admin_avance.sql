-- =====================================================================================
-- 221 DIGITAL — administration avancée : fréquentation réelle, statistiques par période,
-- notifications administratives, rappels d'abonnement, mail collectif (file sécurisée),
-- domaines (fournisseur / expiration), bibliothèque de sections, santé du système.
-- Projet Supabase de 221 Digital uniquement.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- Fréquentation : un événement par page vue réellement chargée (pixel sans cookie).
-- visitor_hash = empreinte (sel mensuel + IP + navigateur) calculée par le serveur :
--   pages vues  = nombre d'événements
--   visites     = couples distincts (visiteur, site, jour)
--   visiteurs uniques = empreintes distinctes ; mesurable à l'intérieur d'un même mois civil
-- -------------------------------------------------------------------------------------
create table public.page_views (
  id           bigint generated always as identity primary key,
  site_id      uuid references public.sites(id) on delete cascade,     -- null = site public 221 Digital
  workspace_id uuid references public.workspaces(id) on delete cascade,
  path         text not null check (length(path) <= 300),
  visitor_hash text not null check (visitor_hash ~ '^[a-f0-9]{32}$'),
  referrer_host text,
  device       text not null default 'desktop' check (device in ('desktop','mobile','tablet','bot')),
  created_at   timestamptz not null default now()
);
create index on public.page_views (created_at);
create index on public.page_views (site_id, created_at);

-- -------------------------------------------------------------------------------------
-- Notifications administratives
-- -------------------------------------------------------------------------------------
create table public.admin_notifications (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('system','payment','subscription','domain','security','publication','error')),
  severity    text not null default 'info' check (severity in ('info','warning','critical')),
  title       text not null,
  body        text not null default '',
  entity_type text, entity_id text, workspace_id uuid,
  status      text not null default 'new' check (status in ('new','read','resolved')),
  resolved_by uuid, resolved_at timestamptz, note text,
  created_at  timestamptz not null default now()
);
create index on public.admin_notifications (status, created_at desc);

create or replace function private.notify_admin(p_kind text, p_sev text, p_title text, p_body text, p_type text, p_id text, p_ws uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.admin_notifications (kind, severity, title, body, entity_type, entity_id, workspace_id)
  values (p_kind, p_sev, p_title, coalesce(p_body,''), p_type, p_id, p_ws);
$$;

-- Événements métier → notifications (à partir des journaux et des changements d'état réels)
create or replace function private.audit_to_notification() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  case new.action
    when 'payment.completed' then perform private.notify_admin('payment','info','Paiement reçu', coalesce(new.detail->>'invoice',''), 'payment', new.target_id, new.workspace_id);
    when 'payment.amount_mismatch' then perform private.notify_admin('payment','critical','Montant de paiement incohérent', new.detail::text, 'payment', new.target_id, new.workspace_id);
    when 'owner_sso.replay_refused' then perform private.notify_admin('security','critical','Rejeu d’un jeton d’accès propriétaire refusé', new.detail::text, 'owner_sso', new.target_id, null);
    when 'site.published' then perform private.notify_admin('publication','info','Site publié', 'Révision ' || coalesce(new.detail->>'rev',''), 'site', new.target_id, new.workspace_id);
    when 'admin.site_suspended' then perform private.notify_admin('publication','warning','Site suspendu', coalesce(new.detail->>'reason',''), 'site', new.target_id, new.workspace_id);
    when 'admin.workspace_suspended' then perform private.notify_admin('security','warning','Client suspendu', coalesce(new.detail->>'reason',''), 'workspace', new.target_id, new.workspace_id);
    else null;
  end case;
  return null;
end $$;
create trigger audit_to_notification after insert on public.audit_log for each row execute function private.audit_to_notification();

create or replace function private.sub_to_notification() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status in ('past_due','expired') then
    perform private.notify_admin('subscription', case when new.status = 'expired' then 'warning' else 'info' end,
      case when new.status = 'expired' then 'Abonnement expiré' else 'Abonnement échu (délai de grâce)' end,
      'Formule ' || new.plan_id, 'subscription', new.id::text, new.workspace_id);
  end if;
  return null;
end $$;
create trigger sub_to_notification after update on public.subscriptions for each row execute function private.sub_to_notification();

create or replace function private.payment_to_notification() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status in ('failed','canceled') then
    perform private.notify_admin('payment', 'info', case when new.status = 'failed' then 'Paiement refusé' else 'Paiement annulé' end, new.ref_command, 'payment', new.id::text, new.workspace_id);
  end if;
  return null;
end $$;
create trigger payment_to_notification after update on public.payments for each row execute function private.payment_to_notification();

create or replace function private.domain_to_notification() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status in ('error','active') and new.kind = 'custom' then
    perform private.notify_admin('domain', case when new.status = 'error' then 'warning' else 'info' end,
      case when new.status = 'error' then 'Erreur de domaine' else 'Domaine connecté' end, new.hostname || coalesce(' — ' || new.last_error, ''), 'domain', new.id::text, new.workspace_id);
  end if;
  return null;
end $$;
create trigger domain_to_notification after update on public.domains for each row execute function private.domain_to_notification();

-- -------------------------------------------------------------------------------------
-- Domaines : informations d'enregistrement issues du registre public (RDAP), jamais supposées
-- -------------------------------------------------------------------------------------
alter table public.domains add column registrar text, add column registered_at timestamptz, add column expires_at timestamptz,
  add column purchased_by_platform boolean not null default false, add column registry_checked_at timestamptz;

create or replace function public.srv_domain_registry(p_domain uuid, p_registrar text, p_registered timestamptz, p_expires timestamptz)
returns void language sql security definer set search_path = '' as $$
  update public.domains set registrar = left(p_registrar, 120), registered_at = p_registered, expires_at = p_expires, registry_checked_at = now() where id = p_domain;
$$;

-- -------------------------------------------------------------------------------------
-- Rappels d'abonnement (planifiés par le serveur, envoyés par la file, preuves techniques séparées)
-- -------------------------------------------------------------------------------------
create table public.subscription_reminders (
  id              uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  plan_id         text not null,
  period_end      timestamptz not null,
  stage           text not null check (stage in ('j-7','j-3','j-1','j+1')),
  channel         text not null check (channel in ('email','in_app')),
  status          text not null default 'queued' check (status in ('queued','sent','failed','skipped')),
  attempts        int not null default 0,
  provider_id     text,
  delivered_at    timestamptz,     -- uniquement sur confirmation du fournisseur (webhook)
  opened_at       timestamptz,     -- in_app : notification ouverte par le client
  notification_id bigint,
  error           text,
  sent_at         timestamptz,
  created_at      timestamptz not null default now(),
  unique (subscription_id, period_end, stage, channel)
);
create index on public.subscription_reminders (status, created_at);

-- Planification : crée les rappels dus (idempotent grâce à la contrainte d'unicité)
create or replace function public.srv_plan_reminders()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int; m int;
begin
  insert into public.subscription_reminders (subscription_id, workspace_id, plan_id, period_end, stage, channel)
  select s.id, s.workspace_id, s.plan_id, s.current_period_end, st.stage, ch.channel
  from public.subscriptions s
  cross join (values ('email'), ('in_app')) ch(channel)
  join lateral (select case
      when s.current_period_end - now() between interval '6 days' and interval '7 days' then 'j-7'
      when s.current_period_end - now() between interval '2 days' and interval '3 days' then 'j-3'
      when s.current_period_end - now() between interval '0' and interval '1 day' then 'j-1'
      when now() - s.current_period_end between interval '0' and interval '1 day' then 'j+1' end as stage) st on st.stage is not null
  where s.status in ('active','trialing','past_due')
  on conflict do nothing;
  get diagnostics n = row_count;
  -- canal in_app : remis immédiatement dans l'espace client (preuve d'ouverture = lecture)
  with q as (select r.* from public.subscription_reminders r where r.channel = 'in_app' and r.status = 'queued' for update skip locked),
  ins as (insert into public.notifications (workspace_id, kind, title, body)
          select q.workspace_id, 'subscription', case when q.stage = 'j+1' then 'Votre abonnement est arrivé à échéance' else 'Votre abonnement arrive à échéance' end,
                 'Échéance le ' || to_char(q.period_end, 'DD/MM/YYYY') || '. Renouvelez depuis Abonnement et paiements pour garder vos sites en ligne.' from q
          returning id, workspace_id)
  update public.subscription_reminders r set status = 'sent', sent_at = now(), delivered_at = now(),
         notification_id = (select max(i.id) from ins i where i.workspace_id = r.workspace_id)
  from q where r.id = q.id;
  get diagnostics m = row_count;
  return jsonb_build_object('planned', n, 'in_app_delivered', m);
end $$;

create or replace function private.reminder_opened() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.read_at is not null and old.read_at is null then
    update public.subscription_reminders set opened_at = new.read_at where notification_id = new.id and opened_at is null;
  end if;
  return null;
end $$;
create trigger reminder_opened after update on public.notifications for each row execute function private.reminder_opened();

-- Rappels e-mail à envoyer par le serveur (réservation atomique, pas de doublon)
create or replace function public.srv_claim_reminders(p_limit int)
returns table (id uuid, email text, full_name text, plan_name text, period_end timestamptz, stage text) language sql security definer set search_path = '' as $$
  with c as (select r.id from public.subscription_reminders r where r.channel = 'email' and r.status = 'queued' and r.attempts < 3
             order by r.created_at limit least(p_limit, 50) for update skip locked),
  u as (update public.subscription_reminders r set attempts = r.attempts + 1 from c where r.id = c.id returning r.*)
  select u.id, au.email, coalesce(pr.full_name,''), coalesce(p.name, u.plan_id), u.period_end, u.stage
  from u join public.workspaces w on w.id = u.workspace_id join auth.users au on au.id = w.owner_id
  left join public.profiles pr on pr.id = w.owner_id left join public.plans p on p.id = u.plan_id;
$$;
create or replace function public.srv_reminder_result(p_id uuid, p_ok boolean, p_provider_id text, p_error text)
returns void language sql security definer set search_path = '' as $$
  update public.subscription_reminders set status = case when p_ok then 'sent' when attempts >= 3 then 'failed' else 'queued' end,
    sent_at = case when p_ok then now() else sent_at end, provider_id = case when p_ok then coalesce(p_provider_id, provider_id) else provider_id end, error = case when p_ok then null else left(p_error, 300) end
  where id = p_id;
$$;

-- -------------------------------------------------------------------------------------
-- Mail collectif : campagnes + file de destinataires (unicité = pas de doublon)
-- -------------------------------------------------------------------------------------
create table public.campaigns (
  id          uuid primary key default gen_random_uuid(),
  subject     text not null check (length(subject) between 1 and 200),
  body        text not null check (length(body) between 1 and 20000),   -- texte simple, mis en forme à l'envoi
  segment     jsonb not null default '{}'::jsonb,
  status      text not null default 'draft' check (status in ('draft','queued','sending','done','canceled')),
  created_by  uuid, created_at timestamptz not null default now(),
  queued_at   timestamptz, queued_by uuid, finished_at timestamptz
);
create table public.campaign_recipients (
  id           bigint generated always as identity primary key,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  workspace_id uuid references public.workspaces(id) on delete set null,
  email        text not null,
  status       text not null default 'queued' check (status in ('queued','sending','sent','delivered','failed','bounced','canceled')),
  attempts     int not null default 0, provider_id text, error text, sent_at timestamptz, delivered_at timestamptz,
  unique (campaign_id, email)
);
create index on public.campaign_recipients (status, campaign_id);

-- Sélection des destinataires selon un segment (aperçu et file utilisent la même règle)
create or replace function private.segment_members(p_segment jsonb)
returns table (workspace_id uuid, email text, name text, plan text, sub_status text, paid boolean)
language sql stable security definer set search_path = '' as $$
  with base as (
    select w.id, u.email, w.name,
      (select s.plan_id from public.subscriptions s where s.workspace_id = w.id order by s.created_at desc limit 1) plan,
      (select s.status::text from public.subscriptions s where s.workspace_id = w.id order by s.created_at desc limit 1) sub_status,
      exists (select 1 from public.payments p where p.workspace_id = w.id and p.status = 'completed') paid
    from public.workspaces w join auth.users u on u.id = w.owner_id where u.email is not null)
  select b.id, b.email, b.name, b.plan, b.sub_status, b.paid from base b
  where (coalesce(p_segment->>'audience','all') = 'all'
      or (p_segment->>'audience' = 'paying' and b.paid)
      or (p_segment->>'audience' = 'free' and not b.paid)
      or (p_segment->>'audience' = 'expired' and b.sub_status = 'expired')
      or (p_segment->>'audience' = 'plan' and b.plan = p_segment->>'plan')
      or (p_segment->>'audience' = 'manual' and b.id::text in (select jsonb_array_elements_text(coalesce(p_segment->'include','[]')))))
    and b.id::text not in (select jsonb_array_elements_text(coalesce(p_segment->'exclude','[]')));
$$;

create or replace function public.admin_segment_preview(p_segment jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin('admin') then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return jsonb_build_object('count', (select count(*) from private.segment_members(p_segment)),
    'members', coalesce((select jsonb_agg(to_jsonb(m) order by m.name) from (select * from private.segment_members(p_segment) limit 500) m), '[]'));
end $$;

-- Mise en file : un seul bouton côté interface, mais la confirmation porte le nombre exact affiché
create or replace function public.admin_queue_campaign(p_campaign uuid, p_expected_count int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.campaigns; n int;
begin
  if not private.is_platform_admin('admin') then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select * into c from public.campaigns where id = p_campaign for update;
  if c.status <> 'draft' then raise exception 'Cette campagne a déjà été mise en file.'; end if;
  select count(*) into n from private.segment_members(c.segment);
  if n <> p_expected_count then raise exception 'La sélection a changé (% destinataires au lieu de %) : vérifiez l’aperçu.', n, p_expected_count; end if;
  if n = 0 then raise exception 'Aucun destinataire.'; end if;
  insert into public.campaign_recipients (campaign_id, workspace_id, email) select p_campaign, m.workspace_id, lower(m.email) from private.segment_members(c.segment) m on conflict do nothing;
  update public.campaigns set status = 'queued', queued_at = now(), queued_by = auth.uid() where id = p_campaign;
  perform private.audit('admin.campaign_queued', null, 'campaign', p_campaign::text, jsonb_build_object('recipients', n, 'subject', c.subject));
  return jsonb_build_object('ok', true, 'queued', n);
end $$;

create or replace function public.admin_retry_campaign_failures(p_campaign uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_platform_admin('admin') then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  update public.campaign_recipients set status = 'queued', attempts = 0, error = null where campaign_id = p_campaign and status = 'failed';
  get diagnostics n = row_count;
  if n > 0 then update public.campaigns set status = 'queued', finished_at = null where id = p_campaign; end if;
  perform private.audit('admin.campaign_retry', null, 'campaign', p_campaign::text, jsonb_build_object('requeued', n));
  return n;
end $$;

create or replace function public.admin_cancel_campaign(p_campaign uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin('admin') then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  update public.campaign_recipients set status = 'canceled' where campaign_id = p_campaign and status = 'queued';
  update public.campaigns set status = 'canceled', finished_at = now() where id = p_campaign and status in ('draft','queued','sending');
  perform private.audit('admin.campaign_canceled', null, 'campaign', p_campaign::text);
end $$;

-- Réservation d'un lot par le serveur d'envoi (limitation de débit côté serveur)
create or replace function public.srv_claim_campaign_batch(p_limit int)
returns table (id bigint, campaign_id uuid, email text, subject text, body text) language sql security definer set search_path = '' as $$
  with c as (select r.id from public.campaign_recipients r join public.campaigns k on k.id = r.campaign_id
             where r.status = 'queued' and k.status in ('queued','sending') and r.attempts < 3 order by r.id limit least(p_limit, 50) for update of r skip locked),
  u as (update public.campaign_recipients r set status = 'sending', attempts = r.attempts + 1 from c where r.id = c.id returning r.*),
  s as (update public.campaigns k set status = 'sending' where k.id in (select campaign_id from u) and k.status = 'queued')
  select u.id, u.campaign_id, u.email, k.subject, k.body from u join public.campaigns k on k.id = u.campaign_id;
$$;
create or replace function public.srv_campaign_result(p_id bigint, p_ok boolean, p_provider_id text, p_error text)
returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  update public.campaign_recipients set status = case when p_ok then 'sent' when attempts >= 3 then 'failed' else 'queued' end,
    provider_id = case when p_ok then coalesce(p_provider_id, provider_id) else provider_id end, sent_at = case when p_ok then now() else sent_at end, error = case when p_ok then null else left(p_error, 300) end
  where id = p_id returning campaign_id into cid;
  update public.campaigns set status = 'done', finished_at = now()
  where id = cid and status = 'sending' and not exists (select 1 from public.campaign_recipients where campaign_id = cid and status in ('queued','sending'));
end $$;
-- Confirmations du fournisseur (webhook signé) : distribué / rejeté
create or replace function public.srv_email_event(p_provider_id text, p_event text)
returns void language sql security definer set search_path = '' as $$
  update public.campaign_recipients set status = case p_event when 'delivered' then 'delivered' when 'bounced' then 'bounced' else status end,
    delivered_at = case when p_event = 'delivered' then now() else delivered_at end where provider_id = p_provider_id and status in ('sent','delivered');
  update public.subscription_reminders set delivered_at = case when p_event = 'delivered' then now() else delivered_at end,
    status = case when p_event = 'bounced' then 'failed' else status end where provider_id = p_provider_id;
$$;

-- -------------------------------------------------------------------------------------
-- Bibliothèque de sections (laboratoire) : visuelles (préréglage d'un type) ou code contrôlé
-- -------------------------------------------------------------------------------------
create table public.section_templates (
  id            uuid primary key default gen_random_uuid(),
  key           text not null unique check (key ~ '^[a-z0-9-]{2,40}$'),
  name          text not null,
  description   text not null default '',
  kind          text not null check (kind in ('visual','code')),
  status        text not null default 'draft' check (status in ('draft','testing','published','retired')),
  min_plan_rank int not null default 0,
  created_by    uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.section_template_versions (
  id          uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.section_templates(id) on delete cascade,
  version     text not null check (version ~ '^\d+\.\d+\.\d+$'),
  status      text not null default 'draft' check (status in ('draft','published','deprecated')),
  -- visual : { base: <type>, content: {...}, style: {...} }
  -- code   : { html, css, height, fields: [{key,label}] } — HTML/CSS assainis, rendus dans un cadre isolé sans script
  definition  jsonb not null,
  changelog   text not null default '',
  created_at  timestamptz not null default now(), published_at timestamptz,
  unique (template_id, version)
);
create or replace function private.section_version_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Une version publiée ne peut pas être supprimée.' using errcode = 'P0001'; end if;
    return old;
  end if;
  if old.status <> 'draft' and (new.definition is distinct from old.definition or new.version is distinct from old.version or new.template_id is distinct from old.template_id) then
    raise exception 'Une version publiée est figée : créez une nouvelle version.' using errcode = 'P0001';
  end if;
  if new.status = 'published' and old.status = 'draft' then new.published_at := now(); end if;
  if new.status = 'draft' and old.status <> 'draft' then raise exception 'Retour au brouillon impossible.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger section_version_guard before update or delete on public.section_template_versions for each row execute function private.section_version_guard();
create trigger t_sectpl before update on public.section_templates for each row execute function private.touch();

-- Le rendu publié embarque la définition figée de la version utilisée (aucune dépendance future)
create or replace function private.section_payload(x public.sections)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', x.id, 'type', x.type, 'content', x.content, 'style', x.style)
    || case when x.type = 'library' then jsonb_build_object('template',
         (select jsonb_build_object('kind', t.kind, 'version', v.version, 'definition', v.definition)
          from public.section_template_versions v join public.section_templates t on t.id = v.template_id
          where v.id = nullif(x.content->>'template_version','')::uuid)) else '{}'::jsonb end;
$$;

create or replace function private.library_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v public.section_template_versions; t public.section_templates; plan public.plans;
begin
  if new.type = 'library' and private.client_ctx() and not private.is_platform_admin('admin') then
    select * into v from public.section_template_versions where id = nullif(new.content->>'template_version','')::uuid;
    select * into t from public.section_templates where id = v.template_id;
    if v.id is null or v.status <> 'published' or t.status <> 'published' then
      if tg_op = 'INSERT' or (new.content->>'template_version') is distinct from (old.content->>'template_version') then
        raise exception 'Section de bibliothèque indisponible.' using errcode = 'P0001';
      end if;
    end if;
    plan := private.effective_plan(new.workspace_id);
    if t.id is not null and coalesce(plan.rank, -1) < t.min_plan_rank and (tg_op = 'INSERT' or (new.content->>'template_version') is distinct from (old.content->>'template_version')) then
      raise exception 'Cette section demande une formule supérieure.' using errcode = 'P0001', hint = 'plan_limit';
    end if;
  end if;
  return new;
end $$;
create trigger sections_library_guard before insert or update of content, type on public.sections for each row execute function private.library_guard();

create or replace function public.admin_publish_section_version(p_version uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.section_template_versions;
begin
  if not private.is_platform_admin('admin') then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select * into v from public.section_template_versions where id = p_version;
  update public.section_template_versions set status = 'published' where id = p_version and status = 'draft';
  update public.section_template_versions set status = 'deprecated' where template_id = v.template_id and status = 'published' and id <> p_version;
  perform private.audit('admin.section_version_published', null, 'section_template_version', p_version::text, jsonb_build_object('version', v.version));
end $$;

-- Mise à jour d'un site vers la dernière version publiée de son thème (procédure explicite)
create or replace function public.update_site_theme_version(p_site uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.sites; v uuid;
begin
  select * into s from public.sites where id = p_site;
  if s.id is null or not private.can_edit(s.workspace_id) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select id into v from public.theme_versions where theme_id = s.theme_id and status = 'published' order by published_at desc limit 1;
  if v is null or v = s.theme_version_id then return jsonb_build_object('ok', true, 'changed', false); end if;
  update public.sites set theme_version_id = v where id = p_site;
  perform private.audit('site.theme_updated', s.workspace_id, 'site', s.id::text, jsonb_build_object('from', s.theme_version_id, 'to', v));
  return jsonb_build_object('ok', true, 'changed', true);
end $$;

-- -------------------------------------------------------------------------------------
-- Santé du système : résultats des contrôles techniques exécutés par le serveur
-- -------------------------------------------------------------------------------------
create table public.health_checks (
  id         bigint generated always as identity primary key,
  run_id     uuid not null,
  component  text not null,
  status     text not null check (status in ('ok','warning','problem','down','skipped')),
  latency_ms int,
  detail     text not null default '',
  created_at timestamptz not null default now()
);
create index on public.health_checks (created_at desc);
create table public.cron_runs (
  id bigint generated always as identity primary key, job text not null, ok boolean not null, detail jsonb not null default '{}', created_at timestamptz not null default now()
);

-- Publication : instantanés avec définitions de sections de bibliothèque figées
create or replace function public.publish_site(p_site uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.sites; plan public.plans; ws public.workspaces; tv public.theme_versions; snap jsonb; newrev int;
begin
  select * into s from public.sites where id = p_site for update;
  if s.id is null or not private.can_edit(s.workspace_id) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select * into ws from public.workspaces where id = s.workspace_id;
  if ws.status <> 'active' or s.status = 'suspended' then raise exception 'Site suspendu : publication impossible.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.platform_settings where key = 'maintenance' and (value->>'publishing_paused')::boolean) then raise exception 'Publication momentanément suspendue (maintenance).' using errcode = 'P0001'; end if;
  plan := private.effective_plan(s.workspace_id);
  if plan.id is null then raise exception 'Abonnement expiré : renouvelez-le pour publier.' using errcode = 'P0001', hint = 'no_subscription'; end if;
  if s.theme_version_id is null then raise exception 'Choisissez un thème avant de publier.' using errcode = 'P0001'; end if;
  select * into tv from public.theme_versions where id = s.theme_version_id;
  snap := jsonb_build_object(
    'site', jsonb_build_object('id', s.id, 'name', s.name, 'settings', s.settings, 'navigation', s.navigation, 'branding', not plan.remove_branding),
    'theme', jsonb_build_object('id', s.theme_id, 'version', tv.version, 'tokens', coalesce(tv.definition->'tokens','{}'::jsonb)),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('path', p.path, 'title', p.title, 'seo', p.seo,
                 'sections', coalesce((select jsonb_agg(private.section_payload(x) order by x.position)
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
                 'sections', coalesce((select jsonb_agg(private.section_payload(x) order by x.position)
                                       from public.sections x where x.page_id = p.id and x.visible), '[]'::jsonb)) order by p.position)
              from public.pages p where p.site_id = s.id), '[]'::jsonb),
    'draft_rev', s.draft_rev, 'preview', true);
end $$;

-- Enregistrement d'une page vue (appelé par le serveur après calcul de l'empreinte)
create or replace function public.srv_track(p_host text, p_path text, p_visitor text, p_ref text, p_device text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare sid uuid; ws uuid;
begin
  if p_host not in ('www.221.digital', '221.digital') then
    select d.site_id, d.workspace_id into sid, ws from public.domains d join public.sites s on s.id = d.site_id
    where d.hostname = lower(p_host) and d.status = 'active' and s.status = 'published';
    if sid is null then return false; end if;
  end if;
  insert into public.page_views (site_id, workspace_id, path, visitor_hash, referrer_host, device)
  values (sid, ws, left(coalesce(nullif(p_path,''),'/'), 300), p_visitor, left(p_ref, 120), coalesce(p_device, 'desktop'));
  return true;
end $$;

-- =====================================================================================
-- Statistiques d'administration (toutes calculées sur les tables réelles)
-- =====================================================================================
create or replace function private.pct(cur numeric, prev numeric) returns numeric language sql immutable as $$
  select case when prev is null or prev = 0 then null else round((cur - prev) * 100.0 / prev, 1) end;
$$;

-- Prix attendu d'un abonnement pour sa période
create or replace function private.sub_price(s public.subscriptions) returns int language sql stable security definer set search_path = '' as $$
  select case s.period when 'year' then p.price_year_xof else p.price_month_xof end from public.plans p where p.id = s.plan_id;
$$;

create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m0 timestamptz := date_trunc('month', now()); m1 timestamptz := date_trunc('month', now()) + interval '1 month';
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'users', (select count(*) from auth.users),
    'users_30d', (select count(*) from auth.users where created_at > now() - interval '30 days'),
    'users_month', (select count(*) from auth.users where created_at >= m0),
    'workspaces', (select count(*) from public.workspaces),
    'workspaces_suspended', (select count(*) from public.workspaces where status = 'suspended'),
    'clients_paying', (select count(distinct workspace_id) from public.payments where status = 'completed'),
    'clients_free', (select count(*) from public.workspaces w where not exists (select 1 from public.payments p where p.workspace_id = w.id and p.status = 'completed')),
    'sites', (select count(*) from public.sites),
    'sites_active', (select count(*) from public.sites s where s.status <> 'suspended' and private.effective_plan(s.workspace_id) is not null),
    'sites_published', (select count(*) from public.sites where status = 'published'),
    'sites_suspended', (select count(*) from public.sites where status = 'suspended'),
    'sites_expired', (select count(*) from public.sites s where private.effective_plan(s.workspace_id) is null),
    'subscriptions', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from public.subscriptions group by status) x),
    'subs_active', (select count(*) from public.subscriptions where status in ('active','trialing')),
    'subs_expired', (select count(*) from public.subscriptions where status = 'expired'),
    'revenue_xof_total', (select coalesce(sum(amount_xof),0) from public.payments where status = 'completed'),
    'revenue_xof_30d', (select coalesce(sum(amount_xof),0) from public.payments where status = 'completed' and confirmed_at > now() - interval '30 days'),
    'revenue_xof_month', (select coalesce(sum(amount_xof),0) from public.payments where status = 'completed' and confirmed_at >= m0),
    -- attendu ce mois : abonnements payants dont l'échéance tombe dans le mois (prix de la formule pour leur période)
    'expected_xof_month', (select coalesce(sum(private.sub_price(s)),0) from public.subscriptions s where s.status in ('active','past_due') and s.current_period_end >= m0 and s.current_period_end < m1),
    'revenue_by_month', (select coalesce(jsonb_agg(jsonb_build_object('month', m, 'xof', xof) order by m), '[]') from
                          (select to_char(date_trunc('month', confirmed_at), 'YYYY-MM') m, sum(amount_xof) xof from public.payments
                           where status = 'completed' and confirmed_at > now() - interval '12 months' group by 1) r),
    'payments_pending', (select count(*) from public.payments where status = 'pending'),
    'orders', null,   -- les sites 221 Digital ne proposent pas de commandes en ligne (fonction non disponible)
    'domains', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from public.domains where kind = 'custom' group by status) x),
    'themes', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from public.themes group by status) x),
    'storage_bytes', (select coalesce(sum(size_bytes),0) from public.media_assets),
    'views_week', (select count(*) from public.page_views where created_at >= date_trunc('week', now())),
    'views_month', (select count(*) from public.page_views where created_at >= m0),
    'views_year', (select count(*) from public.page_views where created_at >= date_trunc('year', now())),
    'notifications_new', (select count(*) from public.admin_notifications where status = 'new'),
    'generated_at', now());
end $$;

-- Séries et totaux pour une période, avec la période de comparaison
create or replace function public.admin_stats(p_from timestamptz, p_to timestamptz, p_prev_from timestamptz, p_prev_to timestamptz, p_grain text default 'day', p_site uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare g text := case when p_grain in ('day','week','month','year') then p_grain else 'day' end;
  cur jsonb; prev jsonb;
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if p_to <= p_from or p_to - p_from > interval '3 years' then raise exception 'Période invalide.'; end if;
  select jsonb_build_object(
    'signups', (select count(*) from auth.users where created_at >= p_from and created_at < p_to),
    'sites', (select count(*) from public.sites where created_at >= p_from and created_at < p_to),
    'publications', (select count(*) from public.site_publications where created_at >= p_from and created_at < p_to),
    'subscriptions_started', (select count(*) from public.payments where purpose = 'subscription' and status = 'completed' and confirmed_at >= p_from and confirmed_at < p_to),
    'revenue_xof', (select coalesce(sum(amount_xof),0) from public.payments where status = 'completed' and confirmed_at >= p_from and confirmed_at < p_to),
    'payments', (select count(*) from public.payments where created_at >= p_from and created_at < p_to),
    'pageviews', (select count(*) from public.page_views where created_at >= p_from and created_at < p_to and (p_site is null or site_id = p_site)),
    'visits', (select count(*) from (select distinct visitor_hash, site_id, date_trunc('day', created_at) from public.page_views where created_at >= p_from and created_at < p_to and (p_site is null or site_id = p_site)) v),
    'visitors', (select count(distinct visitor_hash) from public.page_views where created_at >= p_from and created_at < p_to and (p_site is null or site_id = p_site)),
    'sites_viewed', (select count(distinct site_id) from public.page_views where created_at >= p_from and created_at < p_to and site_id is not null),
    'activity', (select count(*) from public.audit_log where at >= p_from and at < p_to)) into cur;
  select jsonb_build_object(
    'signups', (select count(*) from auth.users where created_at >= p_prev_from and created_at < p_prev_to),
    'sites', (select count(*) from public.sites where created_at >= p_prev_from and created_at < p_prev_to),
    'publications', (select count(*) from public.site_publications where created_at >= p_prev_from and created_at < p_prev_to),
    'subscriptions_started', (select count(*) from public.payments where purpose = 'subscription' and status = 'completed' and confirmed_at >= p_prev_from and confirmed_at < p_prev_to),
    'revenue_xof', (select coalesce(sum(amount_xof),0) from public.payments where status = 'completed' and confirmed_at >= p_prev_from and confirmed_at < p_prev_to),
    'payments', (select count(*) from public.payments where created_at >= p_prev_from and created_at < p_prev_to),
    'pageviews', (select count(*) from public.page_views where created_at >= p_prev_from and created_at < p_prev_to and (p_site is null or site_id = p_site)),
    'visits', (select count(*) from (select distinct visitor_hash, site_id, date_trunc('day', created_at) from public.page_views where created_at >= p_prev_from and created_at < p_prev_to and (p_site is null or site_id = p_site)) v),
    'visitors', (select count(distinct visitor_hash) from public.page_views where created_at >= p_prev_from and created_at < p_prev_to and (p_site is null or site_id = p_site)),
    'sites_viewed', (select count(distinct site_id) from public.page_views where created_at >= p_prev_from and created_at < p_prev_to and site_id is not null),
    'activity', (select count(*) from public.audit_log where at >= p_prev_from and at < p_prev_to)) into prev;
  return jsonb_build_object(
    'current', cur, 'previous', prev,
    'change', (select jsonb_object_agg(k, private.pct((cur->>k)::numeric, (prev->>k)::numeric)) from jsonb_object_keys(cur) k),
    'visitors_unique_reliable', date_trunc('month', p_from) = date_trunc('month', p_to - interval '1 microsecond'),
    'series', (
      with b as (select generate_series(date_trunc(g, p_from), p_to - interval '1 microsecond', ('1 ' || g)::interval) t)
      select coalesce(jsonb_agg(jsonb_build_object('t', to_char(b.t, case g when 'month' then 'YYYY-MM' when 'year' then 'YYYY' else 'YYYY-MM-DD' end),
        'signups', (select count(*) from auth.users u where date_trunc(g, u.created_at) = b.t and u.created_at >= p_from and u.created_at < p_to),
        'sites', (select count(*) from public.sites s where date_trunc(g, s.created_at) = b.t and s.created_at >= p_from and s.created_at < p_to),
        'subscriptions', (select count(*) from public.payments p where p.purpose = 'subscription' and p.status = 'completed' and date_trunc(g, p.confirmed_at) = b.t and p.confirmed_at >= p_from and p.confirmed_at < p_to),
        'revenue_xof', (select coalesce(sum(amount_xof),0) from public.payments p where p.status = 'completed' and date_trunc(g, p.confirmed_at) = b.t and p.confirmed_at >= p_from and p.confirmed_at < p_to),
        'payments', (select count(*) from public.payments p where date_trunc(g, p.created_at) = b.t and p.created_at >= p_from and p.created_at < p_to),
        'pageviews', (select count(*) from public.page_views v where date_trunc(g, v.created_at) = b.t and v.created_at >= p_from and v.created_at < p_to and (p_site is null or v.site_id = p_site)),
        'visitors', (select count(distinct visitor_hash) from public.page_views v where date_trunc(g, v.created_at) = b.t and v.created_at >= p_from and v.created_at < p_to and (p_site is null or v.site_id = p_site)),
        'activity', (select count(*) from public.audit_log a where date_trunc(g, a.at) = b.t and a.at >= p_from and a.at < p_to)) order by b.t), '[]') from b),
    'top_sites', coalesce((select jsonb_agg(r) from (select s.id, s.name, s.subdomain, count(*) views, count(distinct v.visitor_hash) visitors from public.page_views v join public.sites s on s.id = v.site_id
                  where v.created_at >= p_from and v.created_at < p_to group by s.id order by views desc limit 10) r), '[]'),
    'top_pages', coalesce((select jsonb_agg(r) from (select coalesce(s.subdomain, '221.digital') site, v.path, count(*) views from public.page_views v left join public.sites s on s.id = v.site_id
                  where v.created_at >= p_from and v.created_at < p_to and (p_site is null or v.site_id = p_site) group by 1, 2 order by views desc limit 10) r), '[]'),
    'devices', coalesce((select jsonb_object_agg(device, n) from (select device, count(*) n from public.page_views where created_at >= p_from and created_at < p_to and (p_site is null or site_id = p_site) group by device) d), '{}'));
end $$;

-- Liste complète des sites (filtres, recherche, tri, pagination côté serveur)
create or replace function public.admin_sites(p_search text default '', p_status text default '', p_plan text default '', p_paid text default '', p_sort text default 'created_desc', p_limit int default 25, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return (with rows as (
    select s.id, s.name, s.subdomain ref, s.status, s.created_at, s.published_at, w.id workspace_id, w.name client, u.email owner_email, coalesce(pr.full_name,'') owner_name, u.created_at signup_at,
      sub.plan_id plan, sub.status sub_status, sub.current_period_end next_due,
      (select max(p.confirmed_at) from public.payments p where p.workspace_id = w.id and p.status = 'completed' and p.purpose = 'subscription') last_renewal,
      greatest(s.updated_at, (select max(a.at) from public.audit_log a where a.workspace_id = w.id)) last_activity,
      (select d.hostname from public.domains d where d.site_id = s.id and d.kind = 'custom' and d.status <> 'removed' order by d.created_at limit 1) custom_domain,
      exists (select 1 from public.payments p where p.workspace_id = w.id and p.status = 'completed') paid,
      private.effective_plan(w.id) is null expired
    from public.sites s join public.workspaces w on w.id = s.workspace_id join auth.users u on u.id = w.owner_id
    left join public.profiles pr on pr.id = w.owner_id
    left join lateral (select x.* from public.subscriptions x where x.workspace_id = w.id order by x.created_at desc limit 1) sub on true),
  f as (select * from rows r where (p_search = '' or r.name ilike '%'||p_search||'%' or r.ref ilike '%'||p_search||'%' or r.owner_email ilike '%'||p_search||'%' or r.client ilike '%'||p_search||'%' or coalesce(r.custom_domain,'') ilike '%'||p_search||'%')
        and (p_status = '' or (p_status = 'expired' and r.expired) or (p_status = 'active' and not r.expired and r.status <> 'suspended') or r.status::text = p_status)
        and (p_plan = '' or r.plan = p_plan) and (p_paid = '' or (p_paid = 'paid' and r.paid) or (p_paid = 'free' and not r.paid)))
  select jsonb_build_object('total', (select count(*) from f),
    'kpi', jsonb_build_object('total', (select count(*) from rows), 'active', (select count(*) from rows where not expired and status <> 'suspended'),
      'free', (select count(*) from rows where not paid), 'paid', (select count(*) from rows where paid), 'expired', (select count(*) from rows where expired),
      'suspended', (select count(*) from rows where status = 'suspended'), 'published', (select count(*) from rows where status = 'published'),
      'by_plan', (select coalesce(jsonb_object_agg(coalesce(plan,'aucune'), n), '{}') from (select plan, count(*) n from rows group by plan) x)),
    'rows', coalesce((select jsonb_agg(to_jsonb(z)) from (select * from f order by
        case when p_sort = 'name' then f.name end asc, case when p_sort = 'due' then f.next_due end asc,
        case when p_sort = 'activity' then f.last_activity end desc nulls last, case when p_sort = 'published' then f.published_at end desc nulls last,
        f.created_at desc limit least(p_limit, 200) offset greatest(p_offset, 0)) z), '[]')));
end $$;

-- Fiche client complète
create or replace function public.admin_client_detail(p_workspace uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return (select jsonb_build_object(
    'workspace', to_jsonb(w), 'owner', jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at, 'confirmed', u.email_confirmed_at is not null, 'full_name', pr.full_name, 'phone', pr.phone),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('email', mu.email, 'role', m.role)), '[]') from public.workspace_members m join auth.users mu on mu.id = m.user_id where m.workspace_id = w.id),
    'sites', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'subdomain', s.subdomain, 'status', s.status, 'theme', t.name, 'theme_version', tv.version, 'published_at', s.published_at, 'created_at', s.created_at, 'unpublished_changes', s.status = 'published' and s.draft_rev <> s.published_rev) order by s.created_at), '[]')
              from public.sites s left join public.themes t on t.id = s.theme_id left join public.theme_versions tv on tv.id = s.theme_version_id where s.workspace_id = w.id),
    'subscriptions', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') from public.subscriptions x where x.workspace_id = w.id),
    'payments', (select coalesce(jsonb_agg(to_jsonb(p) - 'provider_token' order by p.created_at desc), '[]') from public.payments p where p.workspace_id = w.id),
    'invoices', (select coalesce(jsonb_agg(to_jsonb(i) order by i.issued_at desc), '[]') from public.invoices i where i.workspace_id = w.id),
    'domains', (select coalesce(jsonb_agg(to_jsonb(d) - 'verification_token'), '[]') from public.domains d where d.workspace_id = w.id),
    'activity', (select coalesce(jsonb_agg(to_jsonb(a) order by a.at desc), '[]') from (select * from public.audit_log where workspace_id = w.id order by at desc limit 50) a),
    'views_30d', (select count(*) from public.page_views where workspace_id = w.id and created_at > now() - interval '30 days'),
    'storage_bytes', (select coalesce(sum(size_bytes),0) from public.media_assets where workspace_id = w.id),
    'problems', (select coalesce(jsonb_agg(pb), '[]') from (
        select 'Abonnement expiré ou absent' pb where private.effective_plan(w.id) is null
        union all select 'Espace suspendu : ' || coalesce(w.suspended_reason,'') where w.status = 'suspended'
        union all select 'Paiement refusé le ' || to_char(p.created_at,'DD/MM/YYYY') from public.payments p where p.workspace_id = w.id and p.status = 'failed'
        union all select 'Domaine en erreur : ' || d.hostname from public.domains d where d.workspace_id = w.id and d.status = 'error'
        union all select 'Adresse e-mail non confirmée' where u.email_confirmed_at is null) z))
  from public.workspaces w join auth.users u on u.id = w.owner_id left join public.profiles pr on pr.id = w.owner_id where w.id = p_workspace);
end $$;

create or replace function public.admin_update_client(p_workspace uuid, p_name text, p_full_name text, p_phone text)
returns void language plpgsql security definer set search_path = '' as $$
declare owner uuid;
begin
  if not private.is_platform_admin('admin') then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select owner_id into owner from public.workspaces where id = p_workspace;
  update public.workspaces set name = left(p_name, 120) where id = p_workspace;
  update public.profiles set full_name = left(coalesce(p_full_name,''), 120), phone = left(coalesce(p_phone,''), 40) where id = owner;
  perform private.audit('admin.client_updated', p_workspace, 'workspace', p_workspace::text, jsonb_build_object('name', p_name));
end $$;

-- Abonnements (filtres combinables) — montant = prix de la formule, statut de paiement = dernier paiement lié
create or replace function public.admin_subscriptions(p_plan text default '', p_status text default '', p_from timestamptz default null, p_to timestamptz default null, p_paid text default '', p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return (with rows as (
    select x.id, x.plan_id, x.period, x.status, x.current_period_start, x.current_period_end, x.cancel_at_period_end, x.created_at, w.id workspace_id, w.name client, w.status ws_status,
      (select string_agg(s.name, ', ') from public.sites s where s.workspace_id = w.id) sites,
      private.sub_price(x) amount_xof,
      (select p.status from public.payments p where p.workspace_id = w.id and p.purpose = 'subscription' order by p.created_at desc limit 1) last_payment_status,
      exists (select 1 from public.payments p where p.workspace_id = w.id and p.purpose = 'subscription' and p.status = 'completed' and p.plan_id = x.plan_id and p.confirmed_at >= x.created_at - interval '1 minute') paid
    from public.subscriptions x join public.workspaces w on w.id = x.workspace_id),
  f as (select * from rows r where (p_plan = '' or r.plan_id = p_plan) and (p_status = '' or r.status::text = p_status or (p_status = 'suspended' and r.ws_status = 'suspended'))
     and (p_from is null or r.current_period_start < p_to and r.current_period_end >= p_from)
     and (p_paid = '' or (p_paid = 'paid' and r.paid) or (p_paid = 'unpaid' and not r.paid)))
  select jsonb_build_object('total', (select count(*) from f),
    'kpi', jsonb_build_object('total', (select count(*) from rows), 'free', (select count(*) from rows where not paid), 'paid', (select count(*) from rows where paid),
      'active', (select count(*) from rows where status in ('active','trialing')), 'expired', (select count(*) from rows where status = 'expired'),
      'pending', (select count(*) from rows where status = 'past_due' or last_payment_status = 'pending'), 'suspended', (select count(*) from rows where ws_status = 'suspended'),
      'by_plan', (select coalesce(jsonb_object_agg(plan_id, n), '{}') from (select plan_id, count(*) n from rows group by plan_id) z)),
    'rows', coalesce((select jsonb_agg(to_jsonb(z)) from (select * from f order by current_period_end limit least(p_limit,200) offset greatest(p_offset,0)) z), '[]')));
end $$;

-- Paiements de la plateforme (revenus de 221 Digital uniquement)
create or replace function public.admin_payments(p_from timestamptz, p_to timestamptz, p_status text default '', p_plan text default '', p_workspace uuid default null, p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m0 timestamptz := date_trunc('month', now()); m1 timestamptz := date_trunc('month', now()) + interval '1 month';
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return (with f as (select p.*, w.name client, (select i.number from public.invoices i where i.payment_id = p.id) invoice from public.payments p join public.workspaces w on w.id = p.workspace_id
           where p.created_at >= p_from and p.created_at < p_to and (p_status = '' or p.status::text = p_status) and (p_plan = '' or p.plan_id = p_plan) and (p_workspace is null or p.workspace_id = p_workspace))
  select jsonb_build_object(
    'kpi', jsonb_build_object(
      'total_received', (select coalesce(sum(amount_xof),0) from public.payments where status = 'completed'),
      'month_received', (select coalesce(sum(amount_xof),0) from public.payments where status = 'completed' and confirmed_at >= m0),
      'year_received', (select coalesce(sum(amount_xof),0) from public.payments where status = 'completed' and confirmed_at >= date_trunc('year', now())),
      'month_expected', (select coalesce(sum(private.sub_price(s)),0) from public.subscriptions s where s.status in ('active','past_due') and s.current_period_end >= m0 and s.current_period_end < m1),
      'pending', (select count(*) from public.payments where status = 'pending'), 'failed', (select count(*) from public.payments where status = 'failed'),
      'refunded', (select count(*) from public.payments where status = 'refunded'), 'transactions', (select count(*) from public.payments),
      'period_received', (select coalesce(sum(amount_xof),0) from f where status = 'completed'), 'period_count', (select count(*) from f)),
    'total', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(to_jsonb(z) - 'provider_token') from (select * from f order by created_at desc limit least(p_limit,200) offset greatest(p_offset,0)) z), '[]'),
    'series', coalesce((select jsonb_agg(jsonb_build_object('t', d, 'xof', xof, 'n', n) order by d) from (select to_char(date_trunc(case when p_to - p_from > interval '62 days' then 'month' else 'day' end, confirmed_at), 'YYYY-MM-DD') d, sum(amount_xof) xof, count(*) n from f where status = 'completed' group by 1) s), '[]')));
end $$;

-- Canaux de contact configurés par les sites (les sites ne prennent pas de commandes en ligne)
create or replace function public.admin_channels(p_channel text default '')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return (with c as (
    select s.id, s.name, s.subdomain, s.status, w.name client,
      length(regexp_replace(coalesce(s.settings->'identity'->>'whatsapp',''), '\D', '', 'g')) >= 8 whatsapp,
      coalesce(s.settings->'identity'->>'email','') like '%@%' email,
      coalesce(s.settings->'social'->>'instagram','') like 'https://%' instagram,
      coalesce(s.settings->'identity'->>'phone','') <> '' phone,
      coalesce(s.settings->'social'->>'facebook','') like 'https://%' facebook
    from public.sites s join public.workspaces w on w.id = s.workspace_id)
  select jsonb_build_object('total', (select count(*) from c),
    'counts', jsonb_build_object('whatsapp', (select count(*) from c where whatsapp), 'email', (select count(*) from c where email), 'instagram', (select count(*) from c where instagram),
                                 'phone', (select count(*) from c where phone), 'facebook', (select count(*) from c where facebook),
                                 'none', (select count(*) from c where not (whatsapp or email or instagram or phone or facebook))),
    'rows', coalesce((select jsonb_agg(to_jsonb(c)) from c where p_channel = '' or (p_channel = 'none' and not (whatsapp or email or instagram or phone or facebook)) or (to_jsonb(c)->>p_channel)::boolean), '[]')));
end $$;

create or replace function public.admin_domains()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'kpi', jsonb_build_object('connected', (select count(*) from public.domains where status = 'active'),
      'custom', (select count(*) from public.domains where kind = 'custom' and status <> 'removed'),
      'clients_with', (select count(distinct workspace_id) from public.domains where kind = 'custom' and status <> 'removed'),
      'clients_without', (select count(*) from public.workspaces w where not exists (select 1 from public.domains d where d.workspace_id = w.id and d.kind = 'custom' and d.status <> 'removed')),
      'pending', (select count(*) from public.domains where kind = 'custom' and status in ('pending','verifying')),
      'active', (select count(*) from public.domains where kind = 'custom' and status = 'active'),
      'error', (select count(*) from public.domains where kind = 'custom' and status = 'error'),
      'expired', (select count(*) from public.domains where kind = 'custom' and expires_at < now()),
      'expiring', (select count(*) from public.domains where kind = 'custom' and expires_at between now() and now() + interval '30 days'),
      'unknown_expiry', (select count(*) from public.domains where kind = 'custom' and status <> 'removed' and expires_at is null)),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'hostname', d.hostname, 'kind', d.kind, 'status', d.status, 'ssl', d.ssl_status, 'site', s.name, 'client', w.name,
        'registrar', d.registrar, 'registered_at', d.registered_at, 'expires_at', d.expires_at, 'purchased_by_platform', d.purchased_by_platform, 'last_checked_at', d.last_checked_at, 'last_error', d.last_error) order by d.updated_at desc)
      from public.domains d join public.sites s on s.id = d.site_id join public.workspaces w on w.id = d.workspace_id where d.status <> 'removed'), '[]'));
end $$;

create or replace function public.admin_reminders(p_from timestamptz, p_to timestamptz, p_plan text default '', p_status text default '')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return (with r as (
    select x.*, w.name client, (select string_agg(s.name, ', ') from public.sites s where s.workspace_id = x.workspace_id) sites,
      exists (select 1 from public.payments p where p.workspace_id = x.workspace_id and p.status = 'completed' and p.purpose = 'subscription' and p.confirmed_at > coalesce(x.sent_at, x.created_at)) renewed
    from public.subscription_reminders x join public.workspaces w on w.id = x.workspace_id
    where x.created_at >= p_from and x.created_at < p_to and (p_plan = '' or x.plan_id = p_plan) and (p_status = '' or x.status = p_status))
  select jsonb_build_object(
    'kpi', jsonb_build_object(
      'to_send', (select count(*) from public.subscription_reminders where status = 'queued'),
      'sent', (select count(*) from r where status = 'sent'),
      'delivered', (select count(*) from r where delivered_at is not null),
      'opened', (select count(*) from r where opened_at is not null),
      'failed', (select count(*) from r where status = 'failed'),
      'clients_responded', (select count(distinct workspace_id) from r where opened_at is not null),
      'renewed_after', (select count(distinct workspace_id) from r where renewed)),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from r), '[]')));
end $$;

create or replace function public.admin_campaign_stats()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'subject', c.subject, 'status', c.status, 'segment', c.segment, 'created_at', c.created_at, 'queued_at', c.queued_at, 'finished_at', c.finished_at,
    'total', (select count(*) from public.campaign_recipients r where r.campaign_id = c.id),
    'sent', (select count(*) from public.campaign_recipients r where r.campaign_id = c.id and r.status in ('sent','delivered')),
    'delivered', (select count(*) from public.campaign_recipients r where r.campaign_id = c.id and r.status = 'delivered'),
    'failed', (select count(*) from public.campaign_recipients r where r.campaign_id = c.id and r.status in ('failed','bounced')),
    'queued', (select count(*) from public.campaign_recipients r where r.campaign_id = c.id and r.status in ('queued','sending'))) order by c.created_at desc) from public.campaigns c), '[]');
end $$;

-- Centre de contrôle : indicateurs stratégiques et techniques, chacun avec sa source
create or replace function public.admin_control_center()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m0 timestamptz := date_trunc('month', now()); p0 timestamptz := date_trunc('month', now()) - interval '1 month';
  last_run uuid;
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select run_id into last_run from public.health_checks order by created_at desc limit 1;
  return jsonb_build_object(
    'signups', jsonb_build_object('cur', (select count(*) from auth.users where created_at >= m0), 'prev', (select count(*) from auth.users where created_at >= p0 and created_at < m0), 'source', 'auth.users.created_at'),
    'sites', jsonb_build_object('cur', (select count(*) from public.sites where created_at >= m0), 'prev', (select count(*) from public.sites where created_at >= p0 and created_at < m0), 'source', 'sites.created_at'),
    'publish_rate', jsonb_build_object('num', (select count(*) from public.sites where status = 'published'), 'den', (select count(*) from public.sites), 'source', 'sites.status'),
    -- renouvellement : échéances passées sur 90 jours suivies d'un paiement de la même formule
    'renewal_rate', jsonb_build_object(
       'num', (select count(*) from public.subscriptions s where s.current_period_end between now() - interval '90 days' and now() and s.status <> 'trialing'
                 and exists (select 1 from public.payments p where p.workspace_id = s.workspace_id and p.status = 'completed' and p.purpose = 'subscription' and p.confirmed_at >= s.current_period_end - interval '10 days')),
       'den', (select count(*) from public.subscriptions s where s.current_period_end between now() - interval '90 days' and now() and s.status <> 'trialing'), 'source', 'subscriptions + payments (90 j)'),
    'expiration_rate', jsonb_build_object('num', (select count(*) from public.subscriptions where status = 'expired'), 'den', (select count(*) from public.subscriptions), 'source', 'subscriptions.status'),
    'trial_conversion', jsonb_build_object('num', (select count(distinct workspace_id) from public.payments where status = 'completed' and purpose = 'subscription'), 'den', (select count(*) from public.workspaces), 'source', 'payments / workspaces'),
    'revenue', jsonb_build_object('cur', (select coalesce(sum(amount_xof),0) from public.payments where status = 'completed' and confirmed_at >= m0), 'prev', (select coalesce(sum(amount_xof),0) from public.payments where status = 'completed' and confirmed_at >= p0 and confirmed_at < m0), 'source', 'payments.amount_xof'),
    'active_clients', jsonb_build_object('num', (select count(distinct workspace_id) from public.audit_log where at > now() - interval '30 days' and workspace_id is not null), 'den', (select count(*) from public.workspaces), 'source', 'audit_log (30 j)'),
    'traffic', jsonb_build_object('cur', (select count(*) from public.page_views where created_at >= m0), 'prev', (select count(*) from public.page_views where created_at >= p0 and created_at < m0), 'source', 'page_views'),
    'errors_7d', jsonb_build_object('n', (select count(*) from public.admin_notifications where kind = 'error' and created_at > now() - interval '7 days'), 'source', 'admin_notifications'),
    'health_last', coalesce((select jsonb_agg(jsonb_build_object('component', component, 'status', status, 'latency_ms', latency_ms, 'at', created_at)) from public.health_checks where run_id = last_run), '[]'),
    'availability_7d', jsonb_build_object('ok', (select count(*) from public.health_checks where component in ('backend','database') and status = 'ok' and created_at > now() - interval '7 days'),
       'total', (select count(*) from public.health_checks where component in ('backend','database') and status <> 'skipped' and created_at > now() - interval '7 days'), 'source', 'health_checks (backend + base)'),
    'latency_db', jsonb_build_object('avg', (select round(avg(latency_ms)) from public.health_checks where component = 'database' and created_at > now() - interval '7 days'), 'source', 'health_checks'),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('title', title, 'severity', severity, 'at', created_at)) from (select * from public.admin_notifications where status = 'new' and severity in ('warning','critical') order by created_at desc limit 8) a), '[]'));
end $$;

-- Santé : dernière exécution + historique
create or replace function public.admin_health()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare last_run uuid;
begin
  if not private.is_platform_admin() then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select run_id into last_run from public.health_checks order by created_at desc limit 1;
  return jsonb_build_object(
    'last', coalesce((select jsonb_agg(to_jsonb(h) order by h.component) from public.health_checks h where h.run_id = last_run), '[]'),
    'history', coalesce((select jsonb_agg(r order by r->>'at') from (select jsonb_build_object('run', run_id, 'at', min(created_at),
        'ok', count(*) filter (where status = 'ok'), 'warning', count(*) filter (where status = 'warning'), 'problem', count(*) filter (where status in ('problem','down')), 'skipped', count(*) filter (where status = 'skipped')) r
        from public.health_checks where created_at > now() - interval '7 days' group by run_id order by min(created_at) desc limit 50) z), '[]'),
    'crons', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from (select * from public.cron_runs order by created_at desc limit 20) c), '[]'));
end $$;

create or replace function public.srv_health_record(p_run uuid, p_component text, p_status text, p_latency int, p_detail text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.health_checks (run_id, component, status, latency_ms, detail) values (p_run, p_component, p_status, p_latency, left(coalesce(p_detail,''), 300));
  if p_status in ('problem','down') then
    perform private.notify_admin('error', case when p_status = 'down' then 'critical' else 'warning' end, 'Contrôle « ' || p_component || ' » en échec', coalesce(p_detail,''), 'health', p_component, null);
  end if;
end $$;
create or replace function public.srv_ping() returns timestamptz language sql stable as $$ select now() $$;

-- Sécurité : connexions et sessions (données de Supabase Auth, sans secret)
create or replace function public.admin_security()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin('admin') then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'admins', (select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'role', a.role, 'since', a.created_at, 'last_sign_in_at', u.last_sign_in_at)), '[]') from public.platform_admins a join auth.users u on u.id = a.user_id),
    'recent_sign_ins', (select coalesce(jsonb_agg(jsonb_build_object('email', email, 'at', last_sign_in_at) order by last_sign_in_at desc), '[]') from (select email, last_sign_in_at from auth.users where last_sign_in_at is not null order by last_sign_in_at desc limit 20) x),
    'unconfirmed', (select count(*) from auth.users where email_confirmed_at is null),
    'security_events', (select coalesce(jsonb_agg(to_jsonb(a) order by a.at desc), '[]') from (select * from public.audit_log where action like 'owner_sso.%' or action like 'admin.%' order by at desc limit 50) a));
end $$;

-- -------------------------------------------------------------------------------------
-- RLS et droits
-- -------------------------------------------------------------------------------------
alter table public.page_views enable row level security;
alter table public.admin_notifications enable row level security;
alter table public.subscription_reminders enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_recipients enable row level security;
alter table public.section_templates enable row level security;
alter table public.section_template_versions enable row level security;
alter table public.health_checks enable row level security;
alter table public.cron_runs enable row level security;

create policy pv_admin on public.page_views for select to authenticated using (private.is_platform_admin() or (workspace_id is not null and private.is_member(workspace_id)));
create policy an_read on public.admin_notifications for select to authenticated using (private.is_platform_admin());
create policy an_upd on public.admin_notifications for update to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
create policy rem_read on public.subscription_reminders for select to authenticated using (private.is_platform_admin());
create policy camp_read on public.campaigns for select to authenticated using (private.is_platform_admin('admin'));
create policy camp_ins on public.campaigns for insert to authenticated with check (private.is_platform_admin('admin') and status = 'draft');
create policy camp_upd on public.campaigns for update to authenticated using (private.is_platform_admin('admin') and status = 'draft') with check (status = 'draft');
create policy camp_del on public.campaigns for delete to authenticated using (private.is_platform_admin('admin') and status = 'draft');
create policy camprec_read on public.campaign_recipients for select to authenticated using (private.is_platform_admin('admin'));
create policy st_read on public.section_templates for select to authenticated using (status = 'published' or private.is_platform_admin());
create policy st_admin on public.section_templates for all to authenticated using (private.is_platform_admin('admin')) with check (private.is_platform_admin('admin'));
create policy stv_read on public.section_template_versions for select to authenticated using ((status = 'published' and exists (select 1 from public.section_templates t where t.id = template_id and t.status = 'published')) or private.is_platform_admin());
create policy stv_admin on public.section_template_versions for all to authenticated using (private.is_platform_admin('admin')) with check (private.is_platform_admin('admin'));
create policy hc_read on public.health_checks for select to authenticated using (private.is_platform_admin());
create policy cron_read on public.cron_runs for select to authenticated using (private.is_platform_admin());

grant select on public.page_views, public.admin_notifications, public.subscription_reminders, public.campaigns, public.campaign_recipients,
  public.section_templates, public.section_template_versions, public.health_checks, public.cron_runs to authenticated;
grant update (status, note, resolved_by, resolved_at) on public.admin_notifications to authenticated;
grant insert (subject, body, segment, created_by), update (subject, body, segment), delete on public.campaigns to authenticated;
grant insert, update, delete on public.section_templates, public.section_template_versions to authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema private to anon, authenticated, service_role;
revoke execute on function private.trust(boolean) from anon, authenticated;

revoke all on function public.srv_domain_registry(uuid, text, timestamptz, timestamptz), public.srv_plan_reminders(), public.srv_claim_reminders(int),
  public.srv_reminder_result(uuid, boolean, text, text), public.srv_claim_campaign_batch(int), public.srv_campaign_result(bigint, boolean, text, text),
  public.srv_email_event(text, text), public.srv_track(text, text, text, text, text), public.srv_health_record(uuid, text, text, int, text), public.srv_ping()
  from public, anon, authenticated;
grant execute on function public.srv_domain_registry(uuid, text, timestamptz, timestamptz), public.srv_plan_reminders(), public.srv_claim_reminders(int),
  public.srv_reminder_result(uuid, boolean, text, text), public.srv_claim_campaign_batch(int), public.srv_campaign_result(bigint, boolean, text, text),
  public.srv_email_event(text, text), public.srv_track(text, text, text, text, text), public.srv_health_record(uuid, text, text, int, text), public.srv_ping() to service_role;
revoke all on function public.admin_segment_preview(jsonb), public.admin_queue_campaign(uuid, int), public.admin_retry_campaign_failures(uuid), public.admin_cancel_campaign(uuid),
  public.admin_publish_section_version(uuid), public.update_site_theme_version(uuid), public.admin_stats(timestamptz, timestamptz, timestamptz, timestamptz, text, uuid),
  public.admin_sites(text, text, text, text, text, int, int), public.admin_client_detail(uuid), public.admin_update_client(uuid, text, text, text),
  public.admin_subscriptions(text, text, timestamptz, timestamptz, text, int, int), public.admin_payments(timestamptz, timestamptz, text, text, uuid, int, int),
  public.admin_channels(text), public.admin_domains(), public.admin_reminders(timestamptz, timestamptz, text, text), public.admin_campaign_stats(),
  public.admin_control_center(), public.admin_health(), public.admin_security() from public, anon;
grant execute on function public.admin_segment_preview(jsonb), public.admin_queue_campaign(uuid, int), public.admin_retry_campaign_failures(uuid), public.admin_cancel_campaign(uuid),
  public.admin_publish_section_version(uuid), public.update_site_theme_version(uuid), public.admin_stats(timestamptz, timestamptz, timestamptz, timestamptz, text, uuid),
  public.admin_sites(text, text, text, text, text, int, int), public.admin_client_detail(uuid), public.admin_update_client(uuid, text, text, text),
  public.admin_subscriptions(text, text, timestamptz, timestamptz, text, int, int), public.admin_payments(timestamptz, timestamptz, text, text, uuid, int, int),
  public.admin_channels(text), public.admin_domains(), public.admin_reminders(timestamptz, timestamptz, text, text), public.admin_campaign_stats(),
  public.admin_control_center(), public.admin_health(), public.admin_security() to authenticated;
revoke all on function public.publish_site(uuid), public.preview_site(uuid), public.admin_overview() from public, anon;
grant execute on function public.publish_site(uuid), public.preview_site(uuid), public.admin_overview() to authenticated;
grant execute on all functions in schema public to service_role;

insert into public.platform_settings (key, value) values
  ('maintenance', '{"publishing_paused": false, "message": ""}'),
  ('subscriptions', '{"grace_days": 3, "reminders": ["j-7","j-3","j-1","j+1"]}'),
  ('emails', '{"from_name": "221 Digital", "batch_size": 20}')
on conflict (key) do nothing;

create or replace function public.srv_cron_record(p_job text, p_ok boolean, p_detail jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.cron_runs (job, ok, detail) values (p_job, p_ok, coalesce(p_detail,'{}'));
$$;
revoke all on function public.srv_cron_record(text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.srv_cron_record(text, boolean, jsonb) to service_role;

-- Délai de grâce configurable (Paramètres → Abonnements), 3 jours par défaut
create or replace function private.grace() returns interval language sql stable security definer set search_path = '' as $$
  select make_interval(days => coalesce((select (value->>'grace_days')::int from public.platform_settings where key = 'subscriptions'), 3));
$$;
create or replace function private.effective_plan(ws uuid)
returns public.plans language sql stable security definer set search_path = '' as $$
  select p.* from public.subscriptions s join public.plans p on p.id = s.plan_id
  where s.workspace_id = ws and s.status in ('trialing','active','past_due') and s.current_period_end > now() - private.grace()
  order by s.created_at desc limit 1;
$$;
create or replace function public.get_published_site(p_host text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select sp.snapshot || jsonb_build_object('rev', sp.rev)
  from public.domains d join public.sites s on s.id = d.site_id join public.workspaces w on w.id = s.workspace_id
  join public.site_publications sp on sp.site_id = s.id and sp.rev = s.published_rev
  where d.hostname = lower(p_host) and d.status = 'active' and s.status = 'published' and w.status = 'active'
    and private.effective_plan(s.workspace_id) is not null
  limit 1;
$$;
create or replace function public.srv_expire_subscriptions()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a int; b int;
begin
  update public.subscriptions set status = 'past_due' where status in ('active','trialing') and current_period_end <= now();
  get diagnostics a = row_count;
  update public.subscriptions set status = 'expired' where status = 'past_due' and current_period_end <= now() - private.grace();
  get diagnostics b = row_count;
  return jsonb_build_object('past_due', a, 'expired', b);
end $$;

-- Fichiers de la plateforme (aperçus de thèmes, images des sections) : dossier « platform/ », administration uniquement
create policy platform_media_write on storage.objects for insert to authenticated with check (bucket_id = 'site-media' and (storage.foldername(name))[1] = 'platform' and private.is_platform_admin('admin'));
create policy platform_media_update on storage.objects for update to authenticated using (bucket_id = 'site-media' and (storage.foldername(name))[1] = 'platform' and private.is_platform_admin('admin'));
create policy platform_media_delete on storage.objects for delete to authenticated using (bucket_id = 'site-media' and (storage.foldername(name))[1] = 'platform' and private.is_platform_admin('admin'));

-- Toute modification des paramètres, fonctionnalités et formules est journalisée
create or replace function private.audit_config() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log (actor_id, action, target_type, target_id, detail)
  values (auth.uid(), 'admin.config_' || lower(tg_op), tg_table_name, coalesce((to_jsonb(new)->>'key'), (to_jsonb(new)->>'id'), (to_jsonb(old)->>'key'), (to_jsonb(old)->>'id')),
          jsonb_build_object('avant', to_jsonb(old), 'apres', to_jsonb(new)));
  return null;
end $$;
create trigger audit_settings after insert or update or delete on public.platform_settings for each row execute function private.audit_config();
create trigger audit_flags after insert or update or delete on public.feature_flags for each row execute function private.audit_config();
create trigger audit_plans after insert or update or delete on public.plans for each row execute function private.audit_config();
create trigger audit_themes after insert or update or delete on public.themes for each row execute function private.audit_config();
create trigger audit_sectpl after insert or update or delete on public.section_templates for each row execute function private.audit_config();
grant execute on all functions in schema private to anon, authenticated, service_role;
revoke execute on function private.trust(boolean) from anon, authenticated;

insert into public.platform_settings (key, value) values
  ('general', '{"platform_name": "221 Digital", "support_email": "", "support_whatsapp": ""}'),
  ('publication', '{"default_noindex": false}'),
  ('notifications', '{"admin_email_alerts": false}')
on conflict (key) do nothing;
