-- Statistiques de l'espace client (tableau de bord du gestionnaire) : uniquement les sites de l'espace
-- dont l'utilisateur est membre ; mêmes définitions que l'administration (pages vues = événements,
-- visites = visiteur × site × jour, visiteurs uniques = empreintes distinctes, fiables sur un mois civil).
create or replace function public.workspace_stats(p_workspace uuid, p_from timestamptz, p_to timestamptz,
  p_prev_from timestamptz default null, p_prev_to timestamptz default null, p_grain text default 'day')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cur jsonb; prev jsonb; series jsonb; pages jsonb; sites jsonb;
begin
  if not private.is_member(p_workspace) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if p_to <= p_from or p_to - p_from > interval '400 days' then raise exception 'Période invalide.' using errcode = '22023'; end if;
  if p_grain not in ('hour', 'day', 'month') then p_grain := 'day'; end if;
  select jsonb_build_object(
      'pageviews', count(*),
      'visits', count(distinct (visitor_hash, site_id, date_trunc('day', created_at))),
      'visitors', count(distinct visitor_hash),
      'sites_viewed', count(distinct site_id))
    into cur from public.page_views where workspace_id = p_workspace and created_at >= p_from and created_at < p_to;
  if p_prev_from is not null and p_prev_to is not null then
    select jsonb_build_object('pageviews', count(*),
        'visits', count(distinct (visitor_hash, site_id, date_trunc('day', created_at))),
        'visitors', count(distinct visitor_hash))
      into prev from public.page_views where workspace_id = p_workspace and created_at >= p_prev_from and created_at < p_prev_to;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('t', to_char(b, case p_grain when 'hour' then 'HH24"h"' when 'month' then 'YYYY-MM' else 'YYYY-MM-DD' end),
           'views', coalesce(v.n, 0)) order by b), '[]'::jsonb)
    into series
    from generate_series(date_trunc(p_grain, p_from), p_to - interval '1 second', ('1 ' || p_grain)::interval) b
    left join (select date_trunc(p_grain, created_at) k, count(*) n from public.page_views
               where workspace_id = p_workspace and created_at >= p_from and created_at < p_to group by 1) v on v.k = b;
  select coalesce(jsonb_agg(x order by x->>'views' desc), '[]'::jsonb) into pages from (
    select jsonb_build_object('path', path, 'site', s.name, 'views', count(*)) x
    from public.page_views pv join public.sites s on s.id = pv.site_id
    where pv.workspace_id = p_workspace and pv.created_at >= p_from and pv.created_at < p_to
    group by path, s.name order by count(*) desc limit 8) t;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into sites from (
    select jsonb_build_object('id', s.id, 'name', s.name, 'views', count(pv.*)) x
    from public.sites s left join public.page_views pv on pv.site_id = s.id and pv.created_at >= p_from and pv.created_at < p_to
    where s.workspace_id = p_workspace group by s.id, s.name order by count(pv.*) desc) t;
  return jsonb_build_object('current', cur, 'previous', prev, 'series', series, 'top_pages', pages, 'sites', sites,
    'visitors_unique_reliable', date_trunc('month', p_from) = date_trunc('month', p_to - interval '1 second'));
end $$;
revoke all on function public.workspace_stats(uuid, timestamptz, timestamptz, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.workspace_stats(uuid, timestamptz, timestamptz, timestamptz, timestamptz, text) to authenticated;
