"""Tests de l'administration avancée (à lancer après test_db.py sur la même base de TEST) :
fréquentation, statistiques et variations, rappels, mail collectif (file, doublons, confirmation),
bibliothèque de sections (code contrôlé, versions figées), santé, notifications, droits."""
import json, sys, uuid, hashlib, datetime as dt
sys.argv = sys.argv[:2]
exec(open(__file__.replace('test_admin.py', 'test_db.py')).read().split("print('Comptes et inscription')")[0])

print('Fréquentation')
vh = lambda s: hashlib.sha256(s.encode()).hexdigest()[:32]
site = sql("select s.id, s.subdomain from public.sites s where s.status='published' limit 1", one=True)
host = site['subdomain'] + '.221.digital'
def t_track():
    for i, v in enumerate(['a', 'a', 'b', 'c']):
        assert srv.q("select public.srv_track(%s, %s, %s, '', 'mobile') ok", (host, '/' if i < 3 else '/contact', vh(v)), one=True)['ok'] is True
    assert srv.q("select public.srv_track('inconnu.221.digital', '/', %s, '', 'desktop') ok", (vh('z'),), one=True)['ok'] is False
    denied(lambda: ua.q("select public.srv_track(%s, '/', %s, '', 'desktop')", (host, vh('x'))), 'permission denied')
check("pages vues enregistrées par le serveur uniquement, site inconnu refusé", t_track)
now = dt.datetime.now(dt.timezone.utc); m0 = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
prev0 = (m0 - dt.timedelta(days=1)).replace(day=1)
def t_stats():
    st = uo.q("select public.admin_stats(%s, %s, %s, %s, 'day') s", (m0, now + dt.timedelta(seconds=1), prev0, m0), one=True)['s']
    c = st['current']
    assert c['pageviews'] >= 4 and c['visitors'] >= 3 and c['visits'] >= 3, c
    assert st['change']['pageviews'] is None, 'période précédente à zéro : pas de pourcentage inventé'
    assert sum(x['pageviews'] for x in st['series']) == c['pageviews']
    assert any(p['path'] == '/contact' for p in st['top_pages'])
    assert st['visitors_unique_reliable'] is True
    y = uo.q("select public.admin_stats(%s, %s, %s, %s, 'month') s", (now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0), now + dt.timedelta(seconds=1), now.replace(year=now.year - 1, month=1, day=1, hour=0, minute=0, second=0, microsecond=0), now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)), one=True)['s']
    assert y['visitors_unique_reliable'] is False or now.month == 1
    denied(lambda: ua.q("select public.admin_stats(now() - interval '1 day', now(), now() - interval '2 day', now() - interval '1 day', 'day')"), 'Accès refusé')
check("statistiques : visites ≠ visiteurs ≠ pages vues ; séries cohérentes ; variation nulle si base zéro", t_stats)
def t_pct():
    assert sql("select private.pct(118, 100) p", one=True)['p'] == 18
    assert sql("select private.pct(5, 0) p", one=True)['p'] is None
    assert sql("select private.pct(0, 4) p", one=True)['p'] == -100
check("calcul des pourcentages (+18 %, base zéro, baisse totale)", t_pct)
def t_overview():
    o = uo.q("select public.admin_overview() o", one=True)['o']
    for k in ['clients_paying', 'clients_free', 'sites_active', 'sites_expired', 'subs_active', 'subs_expired', 'revenue_xof_month', 'expected_xof_month', 'views_week']:
        assert k in o, k
    assert o['clients_paying'] + o['clients_free'] == o['workspaces'], o
check("vue d'ensemble : payants + gratuits = total des clients", t_overview)
def t_sites():
    r = uo.q("select public.admin_sites('', '', '', '', 'created_desc', 5, 0) r", one=True)['r']
    assert r['kpi']['total'] == sql("select count(*) n from public.sites", one=True)['n'] and len(r['rows']) <= 5
    pub = uo.q("select public.admin_sites('', 'published', '', '', 'name', 100, 0) r", one=True)['r']
    assert all(x['status'] == 'published' for x in pub['rows']) and pub['total'] == r['kpi']['published']
    s = uo.q("select public.admin_sites(%s, '', '', '', 'name', 100, 0) r", (site['subdomain'],), one=True)['r']
    assert s['total'] == 1
    d = uo.q("select public.admin_client_detail(%s) d", (s['rows'][0]['workspace_id'],), one=True)['d']
    assert d['sites'] and d['owner']['email'] and 'verification_token' not in json.dumps(d['domains'])
check("liste des sites filtrable et triable ; fiche client complète sans secret", t_sites)
check("abonnements et paiements filtrés, cohérents", lambda: (
    (lambda s: (s['kpi']['total'] == sql("select count(*) n from public.subscriptions", one=True)['n']) or (_ for _ in ()).throw(AssertionError(s['kpi'])))(uo.q("select public.admin_subscriptions() s", one=True)['s']),
    (lambda p: (p['kpi']['total_received'] == sql("select coalesce(sum(amount_xof),0) n from public.payments where status='completed'", one=True)['n'] and all(x['status'] == 'completed' for x in p['rows'])) or (_ for _ in ()).throw(AssertionError(p['kpi'])))(uo.q("select public.admin_payments(now() - interval '1 year', now() + interval '1 day', 'completed') p", one=True)['p'])))

print('Rappels et notifications')
def t_reminders():
    sub = sql("select id, workspace_id from public.subscriptions where status in ('active','trialing') limit 1", one=True)
    sql("update public.subscriptions set current_period_end = now() + interval '2 days 12 hours' where id = %s", (sub['id'],))
    r1 = srv.q("select public.srv_plan_reminders() r", one=True)['r']; r2 = srv.q("select public.srv_plan_reminders() r", one=True)['r']
    assert r1['planned'] >= 2 and r2['planned'] == 0, (r1, r2)
    em = sql("select status, delivered_at from public.subscription_reminders where subscription_id=%s and channel='email'", (sub['id'],), one=True)
    assert em['status'] == 'queued' and em['delivered_at'] is None, 'un e-mail ne doit pas être considéré comme reçu sans preuve'
    n = sql("select notification_id from public.subscription_reminders where subscription_id=%s and channel='in_app'", (sub['id'],), one=True)['notification_id']
    sql("update public.notifications set read_at = now() where id = %s", (n,))
    assert sql("select opened_at from public.subscription_reminders where notification_id=%s", (n,), one=True)['opened_at'] is not None
    k = uo.q("select public.admin_reminders(now() - interval '1 day', now() + interval '1 day') r", one=True)['r']['kpi']
    assert k['opened'] >= 1 and k['to_send'] >= 1, k
check("rappels : planification sans doublon ; e-mail non « reçu » sans preuve ; ouverture mesurée", t_reminders)
check("notifications créées par les événements réels (paiements, publication)", lambda: (lambda n: n >= 3 or (_ for _ in ()).throw(AssertionError(n)))(uo.q("select count(*) n from public.admin_notifications", one=True)['n']))
check("un client ne voit ni notifications d'administration ni rappels ni fréquentation des autres", lambda: (
    (lambda n: n == 0 or (_ for _ in ()).throw(AssertionError(n)))(ua.q("select count(*) n from public.admin_notifications", one=True)['n']),
    (lambda n: n == 0 or (_ for _ in ()).throw(AssertionError(n)))(ub.q("select count(*) n from public.page_views where workspace_id <> %s", (WB,), one=True)['n'])))

print('Mail collectif')
def t_campaign():
    cid = uo.q("insert into public.campaigns (subject, body, segment, created_by) values ('Test', 'Bonjour', %s, %s) returning id", (json.dumps({'audience': 'all'}), O), one=True)['id']
    pv = uo.q("select public.admin_segment_preview(%s) p", (json.dumps({'audience': 'all'}),), one=True)['p']
    assert pv['count'] >= 2
    denied(lambda: uo.q("select public.admin_queue_campaign(%s, %s)", (cid, pv['count'] + 5)), 'sélection a changé')
    r = uo.q("select public.admin_queue_campaign(%s, %s) r", (cid, pv['count']), one=True)['r']; assert r['queued'] == pv['count']
    denied(lambda: uo.q("select public.admin_queue_campaign(%s, %s)", (cid, pv['count'])), 'déjà')
    batch = srv.q("select * from public.srv_claim_campaign_batch(50)")
    assert len(batch) == pv['count'] and len({b['email'] for b in batch}) == len(batch)
    assert srv.q("select count(*) n from public.srv_claim_campaign_batch(50)", one=True)['n'] == 0, 'double réservation'
    for i, b in enumerate(batch): srv.q("select public.srv_campaign_result(%s, %s, %s, %s)", (b['id'], i > 0, 'prov-' + str(b['id']), 'erreur simulée'))
    srv.q("select public.srv_email_event(%s, 'delivered')", ('prov-' + str(batch[-1]['id']),))
    st = uo.q("select public.admin_campaign_stats() s", one=True)['s'][0]
    assert st['delivered'] == 1 and st['queued'] == 1 and st['sent'] == len(batch) - 1, st
    n = uo.q("select public.admin_retry_campaign_failures(%s) n", (cid,), one=True)['n']; assert n == 0, 'rien à reprendre : l’échec est encore en file'
    denied(lambda: ua.q("select public.admin_segment_preview('{}')"), 'Accès refusé')
    denied(lambda: ua.q("insert into public.campaigns (subject, body) values ('x','y')"), 'row-level security')
check("campagne : confirmation sur le nombre exact, pas de doublon, reprise des échecs, distribution prouvée", t_campaign)

print('Bibliothèque de sections')
def t_library():
    tid = uo.q("insert into public.section_templates (key, name, kind, status) values ('bandeau-promo', 'Bandeau promo', 'code', 'published') returning id", one=True)['id']
    vid = uo.q("insert into public.section_template_versions (template_id, version, definition) values (%s, '1.0.0', %s) returning id", (tid, json.dumps({'html': '<div class=b>{{titre}}</div>', 'css': '.b{color:red}', 'height': 120, 'fields': [{'key': 'titre', 'label': 'Titre'}]})), one=True)['id']
    sid0 = ua.q("select public.create_site(%s, 'Labo', %s, %s) id", (WA, 'labo' + sfx, T_FREE), one=True)['id']
    pid = sql("select id from public.pages where site_id=%s order by position limit 1", (sid0,), one=True)['id']
    denied(lambda: ua.q("insert into public.sections (page_id, type, content) values (%s, 'library', %s)", (pid, json.dumps({'template_version': str(vid)}))), 'indisponible')
    uo.q("select public.admin_publish_section_version(%s)", (vid,))
    ua.q("insert into public.sections (page_id, type, content) values (%s, 'library', %s)", (pid, json.dumps({'template_version': str(vid), 'values': {'titre': 'Promo'}})))
    denied(lambda: uo.q("update public.section_template_versions set definition = '{}' where id = %s", (vid,)), 'figée')
    sid = sql("select site_id from public.pages where id=%s", (pid,), one=True)['site_id']
    p = ua.q("select public.preview_site(%s) p", (sid,), one=True)['p']
    lib = [x for pg in p['pages'] for x in pg['sections'] if x['type'] == 'library']
    assert lib and lib[0]['template']['definition']['html'].startswith('<div'), lib
check("section en code contrôlé : indisponible avant publication, figée après, embarquée dans le rendu", t_library)

print('Santé')
def t_health():
    run = uuid.uuid4()
    srv.q("select public.srv_health_record(%s, 'database', 'ok', 12, '')", (run,)); srv.q("select public.srv_health_record(%s, 'emails', 'skipped', null, 'non configuré')", (run,))
    srv.q("select public.srv_health_record(%s, 'storage', 'down', null, 'injoignable')", (run,))
    h = uo.q("select public.admin_health() h", one=True)['h']
    assert len(h['last']) == 3 and any(x['status'] == 'skipped' for x in h['last'])
    assert uo.q("select count(*) n from public.admin_notifications where kind='error' and entity_id='storage'", one=True)['n'] >= 1
    cc = uo.q("select public.admin_control_center() c", one=True)['c']
    assert all('source' in cc[k] for k in ['signups', 'publish_rate', 'renewal_rate', 'revenue', 'traffic'])
    denied(lambda: ua.q("select public.admin_health()"), 'Accès refusé')
check("santé : contrôles enregistrés, panne → alerte, centre de contrôle avec sources", t_health)

ok = sum(1 for r in results if r[1]); print(f'\n{ok}/{len(results)} tests réussis')
sys.exit(0 if ok == len(results) else 1)
