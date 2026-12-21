-- =====================================================================================
-- 221 DIGITAL — passerelle serveur : permet au serveur Vercel d'appeler les fonctions srv_*
-- avec une clé serveur dédiée (empreinte SHA-256 en base), sans clé service_role.
-- Seules les fonctions dont le nom commence par « srv_ » sont appelables ; la clé n'est jamais
-- renvoyée au navigateur. Remplaçable à tout moment (nouvelle empreinte).
-- =====================================================================================
create table if not exists private.server_keys (
  key_hash   text primary key check (key_hash ~ '^[a-f0-9]{64}$'),
  label      text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table private.server_keys enable row level security;

create or replace function public.srv_call(p_key text, p_fn text, p_args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; call text; res jsonb;
begin
  if p_key is null or length(p_key) < 40 or not exists (
       select 1 from private.server_keys where revoked_at is null and key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex')) then
    raise exception 'Clé serveur invalide.' using errcode = '42501';
  end if;
  if p_fn !~ '^srv_[a-z_]+$' then raise exception 'Fonction non autorisée.' using errcode = '42501'; end if;
  select p.oid, p.proretset, p.proargnames, p.proargtypes, p.pronargs into f
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = p_fn and p_fn <> 'srv_call' limit 1;
  if f.oid is null then raise exception 'Fonction inconnue.' using errcode = '42883'; end if;
  select string_agg(format('%I => %s::%s', f.proargnames[i], coalesce(quote_literal(p_args->>f.proargnames[i]), 'null'), format_type(f.proargtypes[i-1], null)), ', ')
    into call from generate_subscripts(f.proargnames, 1) i where i <= f.pronargs;
  if f.proretset then
    execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]'') from public.%I(%s) t', p_fn, coalesce(call, '')) into res;
  else
    execute format('select to_jsonb(public.%I(%s))', p_fn, coalesce(call, '')) into res;
  end if;
  return res;
end $$;
revoke all on function public.srv_call(text, text, jsonb) from public;
grant execute on function public.srv_call(text, text, jsonb) to anon, service_role;

-- Sonde pour la santé du système (sans données personnelles)
create or replace function public.srv_health_probe()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'published_host', (select d.hostname from public.domains d join public.sites s on s.id = d.site_id where d.kind = 'subdomain' and d.status = 'active' and s.status = 'published' limit 1),
    'last_cron', (select jsonb_build_object('ok', ok, 'at', created_at) from public.cron_runs order by created_at desc limit 1),
    'sending', (select count(*) from public.campaign_recipients where status = 'sending'));
$$;
revoke all on function public.srv_health_probe() from public, anon, authenticated;
grant execute on function public.srv_health_probe() to service_role;
