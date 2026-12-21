"""Tests de la base 221 Digital : isolation entre clients (RLS), limites de formule, publication,
paiements idempotents, administration, jetons d'accès propriétaire.

Exécution : python3 -I supabase/tests/test_db.py "<dsn d'une base de TEST vide>"
La base doit contenir l'environnement Supabase (ou supabase/tests/supabase_local_stubs.sql en local),
la migration et seed.sql. Ne jamais lancer sur une base de production : le script crée des comptes.
"""
import json, sys, uuid, psycopg
from psycopg.rows import dict_row

DSN = sys.argv[1]
results = []


def conn():
    c = psycopg.connect(DSN, autocommit=True, row_factory=dict_row)
    return c


class As:
    """Exécute des requêtes avec le rôle et le jeton d'un utilisateur, comme PostgREST."""
    def __init__(self, role, uid=None, email=None):
        self.role, self.uid, self.email = role, uid, email

    def q(self, sql, params=None, one=False):
        with conn() as c, c.transaction():
            cur = c.cursor()
            claims = {"role": self.role}
            if self.uid: claims["sub"] = str(self.uid)
            if self.email: claims["email"] = self.email
            cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
            cur.execute(f"set local role {self.role}")
            cur.execute(sql, params or ())
            rows = cur.fetchall() if cur.description else []
            return (rows[0] if rows else None) if one else rows


def check(name, fn):
    try:
        fn(); results.append((name, True, '')); print('  OK  ', name)
    except AssertionError as e:
        results.append((name, False, str(e))); print('  ÉCHEC', name, '—', e)
    except Exception as e:
        results.append((name, False, repr(e).splitlines()[0])); print('  ÉCHEC', name, '—', repr(e).splitlines()[0])


def denied(fn, contains=None):
    try:
        fn()
    except psycopg.Error as e:
        msg = str(e)
        if contains and contains not in msg: raise AssertionError('refus inattendu : ' + msg.splitlines()[0])
        return msg
    raise AssertionError("l'opération aurait dû être refusée")


admin = conn()
def sql(q, p=None, one=False):
    cur = admin.cursor(); cur.execute(q, p or ()); r = cur.fetchall() if cur.description else []
    return (r[0] if r else None) if one else r

def new_user(email, name):
    uid = uuid.uuid4()
    sql("insert into auth.users (id, email, raw_user_meta_data, created_at) values (%s, %s, %s, now())", (uid, email, json.dumps({"full_name": name})))
    ws = sql("select workspace_id from public.workspace_members where user_id = %s", (uid,), one=True)['workspace_id']
    return uid, ws

sfx = uuid.uuid4().hex[:6]
A, WA = new_user(f'a-{sfx}@test.local', 'Awa')
B, WB = new_user(f'b-{sfx}@test.local', 'Bassirou')
O, WO = new_user(f'owner-{sfx}@test.local', 'Propriétaire')
sql("insert into public.platform_admins (user_id, role) values (%s, 'owner')", (O,))
ua, ub, uo = As('authenticated', A), As('authenticated', B), As('authenticated', O)
anon = As('anon'); srv = As('service_role')

# thèmes de test : un gratuit (Essentiel), un payant, un réservé à Business
def mk_theme(slug, price, rank):
    t = sql("insert into public.themes (slug, name, status, price_xof, min_plan_rank) values (%s, %s, 'published', %s, %s) returning id", (slug + sfx, slug, price, rank), one=True)['id']
    d = {"tokens": {"colors": {"primary": "#2F6BFF"}}, "defaults": {"settings": {"identity": {"name": "Site"}}, "navigation": [{"label": "Accueil", "url": "/"}],
         "pages": [{"path": "/", "title": "Accueil", "sections": [{"type": "hero", "content": {"title": "Bienvenue"}}, {"type": "text", "content": {"text": "Bonjour"}}]},
                   {"path": "/contact", "title": "Contact", "sections": [{"type": "contact", "content": {"title": "Contact"}}]}]}}
    v = sql("insert into public.theme_versions (theme_id, version, status, definition, published_at) values (%s, '1.0.0', 'published', %s, now()) returning id", (t, json.dumps(d)), one=True)['id']
    return t, v
T_FREE, V_FREE = mk_theme('libre-', 0, 1)
T_PAID, V_PAID = mk_theme('payant-', 15000, 1)
T_BIZ, V_BIZ = mk_theme('business-', 0, 3)

print('Comptes et inscription')
check("l'inscription crée profil, espace, rôle propriétaire et essai", lambda: (
    (lambda r: (r['role'] == 'owner') or (_ for _ in ()).throw(AssertionError(r)))(sql("select role from public.workspace_members where user_id=%s", (A,), one=True)),
    (lambda r: (r and r['status'] == 'trialing' and r['plan_id'] == 'essentiel') or (_ for _ in ()).throw(AssertionError(r)))(sql("select status, plan_id from public.subscriptions where workspace_id=%s", (WA,), one=True))))
check("un client ne voit que son propre espace", lambda: (
    (lambda r: (len(r) == 1 and r[0]['id'] == WA) or (_ for _ in ()).throw(AssertionError(r)))(ua.q("select id from public.workspaces"))))
check("un client ne peut pas se suspendre/réactiver ni changer le propriétaire de son espace", lambda: (
    ua.q("update public.workspaces set name = 'Nouveau nom' where id = %s", (WA,)),
    denied(lambda: ua.q("update public.workspaces set status = 'active', owner_id = %s where id = %s", (B, WA)), 'permission denied')))
check("un client ne peut pas se donner un rôle d'administrateur plateforme", lambda: denied(lambda: ua.q("insert into public.platform_admins (user_id, role) values (%s, 'owner')", (A,)), 'permission denied'))

print('Sites et isolation entre clients')
SA = None
def t_create():
    global SA
    SA = ua.q("select public.create_site(%s, 'Boutique Awa', %s, %s) id", (WA, 'awa' + sfx, T_FREE), one=True)['id']
    pages = ua.q("select path from public.pages where site_id = %s order by position", (SA,))
    assert [p['path'] for p in pages] == ['/', '/contact'], pages
    secs = ua.q("select count(*) n from public.sections where site_id = %s", (SA,), one=True)['n']
    assert secs == 3, secs
    d = ua.q("select hostname, status from public.domains where site_id = %s", (SA,), one=True)
    assert d['hostname'] == 'awa' + sfx + '.221.digital' and d['status'] == 'active', d
check("création d'un site depuis un thème (pages, sections, sous-domaine)", t_create)
check("la limite de sites de la formule est appliquée (Essentiel = 1)", lambda: denied(lambda: ua.q("select public.create_site(%s, 'Deux', %s, %s)", (WA, 'deux' + sfx, T_FREE)), 'Limite de sites'))
check("un thème payant non acheté est refusé", lambda: denied(lambda: ub.q("select public.create_site(%s, 'B', %s, %s)", (WB, 'bb' + sfx, T_PAID)), 'payant'))
check("un thème réservé à une formule supérieure est refusé", lambda: denied(lambda: ub.q("select public.create_site(%s, 'B', %s, %s)", (WB, 'bb' + sfx, T_BIZ)), 'formule supérieure'))
check("sous-domaine réservé refusé", lambda: denied(lambda: ub.q("select public.create_site(%s, 'B', 'admin', %s)", (WB, T_FREE)), 'réservé'))
check("B ne voit aucun site, page, section, domaine ni média de A", lambda: (
    (lambda n: n == 0 or (_ for _ in ()).throw(AssertionError(n)))(sum(ub.q(f"select count(*) n from public.{t} where workspace_id = %s", (WA,), one=True)['n'] for t in ['sites', 'pages', 'sections', 'domains', 'media_assets', 'site_publications']))))
check("B ne peut pas modifier une section de A (0 ligne touchée)", lambda: (
    ub.q("update public.sections set content = '{\"title\":\"piraté\"}' where site_id = %s", (SA,)),
    (lambda r: ('piraté' not in json.dumps(r)) or (_ for _ in ()).throw(AssertionError('modifié')))(sql("select content from public.sections where site_id=%s", (SA,)))))
check("B ne peut pas ajouter une section dans une page de A (pages de A invisibles : 0 ligne)", lambda: (
    ub.q("insert into public.sections (page_id, type, content) select id, 'text', '{}' from public.pages where site_id = %s", (SA,)),
    (lambda n: n == 3 or (_ for _ in ()).throw(AssertionError(n)))(sql("select count(*) n from public.sections where site_id=%s", (SA,), one=True)['n'])))
def t_b_insert_direct():
    pid = sql("select id from public.pages where site_id=%s limit 1", (SA,), one=True)['id']
    denied(lambda: ub.q("insert into public.sections (page_id, type, content) values (%s, 'text', '{}')", (pid,)), 'row-level security')
check("B ne peut pas insérer une section en visant directement l'identifiant d'une page de A", t_b_insert_direct)
check("B ne peut pas publier, dépublier ni prévisualiser le site de A", lambda: (
    denied(lambda: ub.q("select public.publish_site(%s)", (SA,)), 'Accès refusé'),
    denied(lambda: ub.q("select public.unpublish_site(%s)", (SA,)), 'Accès refusé'),
    denied(lambda: ub.q("select public.preview_site(%s)", (SA,)), 'Accès refusé')))
check("B ne peut pas supprimer le site de A", lambda: (ub.q("delete from public.sites where id = %s", (SA,)), (sql("select 1 from public.sites where id=%s", (SA,)) or (_ for _ in ()).throw(AssertionError('supprimé')))))
check("B ne peut pas lire l'aperçu ni l'état du compte de A", lambda: denied(lambda: ub.q("select public.workspace_overview(%s)", (WA,)), 'Accès refusé'))
check("un client ne peut pas changer lui-même le statut de publication", lambda: (
    ua.q("update public.sites set status = 'published', published_rev = 99 where id = %s", (SA,)) if False else denied(lambda: ua.q("update public.sites set status = 'published' where id = %s", (SA,)), 'permission denied')))
check("un client ne peut pas déplacer une page vers un autre espace", lambda: denied(lambda: ua.q("update public.pages set workspace_id = %s where site_id = %s", (WB, SA)), 'permission denied'))
def t_edit():
    sid = ua.q("select id from public.sections where site_id = %s and type='hero'", (SA,), one=True)['id']
    before = sql("select draft_rev from public.sites where id=%s", (SA,), one=True)['draft_rev']
    ua.q("update public.sections set content = jsonb_set(content, '{title}', '\"Bienvenue chez Awa\"') where id = %s", (sid,))
    after = sql("select draft_rev from public.sites where id=%s", (SA,), one=True)['draft_rev']
    assert after > before, (before, after)
check("le propriétaire modifie ses contenus ; la révision du brouillon augmente", t_edit)
check("la limite de pages de la formule est appliquée (Essentiel = 5)", lambda: (
    [ua.q("insert into public.pages (site_id, path, title) values (%s, %s, 'p')", (SA, f'/p{i}')) for i in range(3)],
    denied(lambda: ua.q("insert into public.pages (site_id, path, title) values (%s, '/p9', 'p')", (SA,)), 'Limite de pages')))
check("la modification du thème original est impossible pour un client", lambda: (
    ua.q("update public.theme_versions set definition = '{}' where id = %s", (V_FREE,)),
    (lambda d: d.get('tokens') or (_ for _ in ()).throw(AssertionError('thème modifié')))(sql("select definition from public.theme_versions where id=%s", (V_FREE,), one=True)['definition'])) if True else None)
check("une version de thème publiée est figée, même pour l'administrateur", lambda: denied(lambda: uo.q("update public.theme_versions set definition = '{}' where id = %s", (V_FREE,)), 'figée'))

print('Publication')
check("site non publié : invisible au public", lambda: (anon.q("select public.get_published_site(%s) s", ('awa' + sfx + '.221.digital',), one=True)['s'] is None) or (_ for _ in ()).throw(AssertionError('visible')))
def t_publish():
    r = ua.q("select public.publish_site(%s) r", (SA,), one=True)['r']; assert r['ok'], r
    s = anon.q("select public.get_published_site(%s) s", ('awa' + sfx + '.221.digital',), one=True)['s']
    assert s and s['pages'][0]['sections'][0]['content']['title'] == 'Bienvenue chez Awa', s
check("publication : instantané servi au public par le sous-domaine", t_publish)
def t_draft_isolated():
    sid = ua.q("select id from public.sections where site_id = %s and type='hero'", (SA,), one=True)['id']
    ua.q("update public.sections set content = jsonb_set(content, '{title}', '\"Brouillon non publié\"') where id = %s", (sid,))
    s = anon.q("select public.get_published_site(%s) s", ('awa' + sfx + '.221.digital',), one=True)['s']
    assert s['pages'][0]['sections'][0]['content']['title'] == 'Bienvenue chez Awa', 'le brouillon a fuité'
    p = ua.q("select public.preview_site(%s) p", (SA,), one=True)['p']
    assert p['pages'][0]['sections'][0]['content']['title'] == 'Brouillon non publié'
check("les modifications non publiées restent dans l'aperçu, pas en ligne", t_draft_isolated)
check("le public ne lit pas les tables de contenu directement", lambda: denied(lambda: anon.q("select * from public.sections"), 'permission denied'))
def t_unpub():
    ua.q("select public.unpublish_site(%s)", (SA,))
    assert anon.q("select public.get_published_site(%s) s", ('awa' + sfx + '.221.digital',), one=True)['s'] is None
    ua.q("select public.publish_site(%s)", (SA,))
check("dépublication puis republication", t_unpub)

print('Domaines personnalisés')
check("domaine personnalisé refusé avec la formule Essentiel", lambda: denied(lambda: ua.q("insert into public.domains (site_id, hostname, kind) values (%s, %s, 'custom')", (SA, f'awa{sfx}.sn')), 'formule supérieure'))
check("un client ne peut pas marquer son domaine comme actif", lambda: denied(lambda: ua.q("update public.domains set status = 'active' where site_id = %s", (SA,)), 'réservée au serveur'))

print('Paiements et abonnements')
check("un client ne peut ni créer ni confirmer un paiement", lambda: (
    denied(lambda: ua.q("insert into public.payments (workspace_id, purpose, plan_id, period, ref_command, amount_xof) values (%s, 'subscription', 'pro', 'month', 'x', 1)", (WA,)), 'permission denied'),
    denied(lambda: ua.q("select public.srv_confirm_payment('x', 1, 'k', 'm', '{}')"), 'permission denied'),
    denied(lambda: ua.q("select public.srv_create_payment(%s, %s, 'subscription', 'pro', 'month', null)", (A, WA)), 'permission denied')))
PAY = {}
def t_pay_create():
    p = srv.q("select * from public.srv_create_payment(%s, %s, 'subscription', 'pro', 'month', null)", (A, WA), one=True)
    assert p['amount_xof'] == 12000 and p['status'] == 'pending', p; PAY.update(p)
check("intention de paiement : montant fixé par la base (Pro mensuel = 12 000 FCFA)", t_pay_create)
check("un membre d'un autre espace ne peut pas créer de paiement pour A", lambda: denied(lambda: srv.q("select public.srv_create_payment(%s, %s, 'subscription', 'pro', 'month', null)", (B, WA)), 'Accès refusé'))
check("montant incorrect : paiement refusé, abonnement inchangé", lambda: (
    (lambda r: (r['ok'] is False and r['error'] == 'amount_mismatch') or (_ for _ in ()).throw(AssertionError(r)))(srv.q("select public.srv_confirm_payment(%s, 100, %s, 'Wave', '{}') r", (PAY['ref_command'], 'evt-bad-' + sfx), one=True)['r']),
    (lambda s: s['plan_id'] == 'essentiel' or (_ for _ in ()).throw(AssertionError(s)))(sql("select plan_id from public.subscriptions where workspace_id=%s and status in ('trialing','active')", (WA,), one=True))))
def t_pay_ok():
    p = srv.q("select * from public.srv_create_payment(%s, %s, 'subscription', 'pro', 'month', null)", (A, WA), one=True)
    r = srv.q("select public.srv_confirm_payment(%s, 12000, %s, 'Orange Money', '{}') r", (p['ref_command'], 'evt-ok-' + sfx), one=True)['r']
    assert r['ok'] and r['invoice'].startswith('221D-'), r
    s = sql("select plan_id, status, current_period_end > now() + interval '27 days' ok from public.subscriptions where workspace_id=%s and status='active'", (WA,), one=True)
    assert s and s['plan_id'] == 'pro' and s['ok'], s
    r2 = srv.q("select public.srv_confirm_payment(%s, 12000, %s, 'Orange Money', '{}') r", (p['ref_command'], 'evt-ok-' + sfx), one=True)['r']
    assert r2.get('duplicate'), r2
    r3 = srv.q("select public.srv_confirm_payment(%s, 12000, %s, 'Orange Money', '{}') r", (p['ref_command'], 'evt-ok2-' + sfx), one=True)['r']
    assert r3.get('duplicate'), r3
    n = sql("select count(*) n from public.invoices where payment_id=%s", (p['id'],), one=True)['n']; assert n == 1, n
    PAY['ok'] = p
check("paiement confirmé → Pro actif, facture unique ; notifications rejouées sans double effet", t_pay_ok)
check("le client lit ses paiements et factures, pas ceux des autres", lambda: (
    (lambda n: n >= 1 or (_ for _ in ()).throw(AssertionError(n)))(ua.q("select count(*) n from public.invoices", one=True)['n']),
    (lambda n: n == 0 or (_ for _ in ()).throw(AssertionError(n)))(ub.q("select count(*) n from public.invoices where workspace_id=%s", (WA,), one=True)['n']),
    (lambda n: n == 0 or (_ for _ in ()).throw(AssertionError(n)))(ua.q("select count(*) n from public.payment_events", one=True)['n'])))
def t_custom_domain():
    denied(lambda: ua.q("insert into public.domains (site_id, hostname, kind, status) values (%s, %s, 'custom', 'active')", (SA, f'awa{sfx}.sn')), 'permission denied')
    ua.q("insert into public.domains (site_id, hostname, kind) values (%s, %s, 'custom')", (SA, f'awa{sfx}.sn'))
    d = sql("select status, dns_records from public.domains where hostname=%s", (f'awa{sfx}.sn',), one=True)
    assert d['status'] == 'pending' and any(r['type'] == 'TXT' for r in d['dns_records']), d
check("après passage en Pro : domaine personnalisé accepté, statut imposé « en attente », DNS guidé", t_custom_domain)
check("un domaine déjà utilisé par un autre site est refusé", lambda: denied(lambda: (srv.q("select 1"), sql("insert into public.subscriptions (workspace_id, plan_id, status, current_period_end) select %s, 'pro', 'active', now() + interval '30 days' where not exists (select 1 from public.subscriptions where workspace_id=%s and status='active')", (WB, WB)),
                                                                              sql("update public.subscriptions set status='canceled' where workspace_id=%s and status='trialing'", (WB,)),
                                                                              ub.q("select public.create_site(%s, 'B', %s, %s)", (WB, 'bsite' + sfx, T_FREE)),
                                                                              ub.q("insert into public.domains (site_id, hostname, kind) select id, %s, 'custom' from public.sites where workspace_id=%s", (f'awa{sfx}.sn', WB))), 'duplicate key'))
def t_theme_purchase():
    p = srv.q("select * from public.srv_create_payment(%s, %s, 'theme', null, null, %s)", (A, WA, T_PAID), one=True)
    assert p['amount_xof'] == 15000
    srv.q("select public.srv_confirm_payment(%s, 15000, %s, 'Wave', '{}')", (p['ref_command'], 'evt-th-' + sfx))
    ua.q("update public.sites set theme_id = %s where id = %s", (T_PAID, SA))
    assert sql("select theme_version_id from public.sites where id=%s", (SA,), one=True)['theme_version_id'] == V_PAID
check("achat d'un thème payant puis application au site", t_theme_purchase)
def t_expire():
    sql("update public.subscriptions set current_period_end = now() - interval '10 days' where workspace_id=%s and status='active'", (WA,))
    r = srv.q("select public.srv_expire_subscriptions() r", one=True)['r']
    assert sql("select status from public.subscriptions where workspace_id=%s order by created_at desc limit 1", (WA,), one=True)['status'] == 'expired'
    assert anon.q("select public.get_published_site(%s) s", ('awa' + sfx + '.221.digital',), one=True)['s'] is None, 'site encore en ligne'
    denied(lambda: ua.q("select public.publish_site(%s)", (SA,)), 'Abonnement expiré')
check("abonnement échu : expiration, site hors ligne, publication bloquée", t_expire)
def t_renew():
    p = srv.q("select * from public.srv_create_payment(%s, %s, 'subscription', 'pro', 'year', null)", (A, WA), one=True)
    assert p['amount_xof'] == 120000
    srv.q("select public.srv_confirm_payment(%s, 120000, %s, 'Wave', '{}')", (p['ref_command'], 'evt-renew-' + sfx))
    assert anon.q("select public.get_published_site(%s) s", ('awa' + sfx + '.221.digital',), one=True)['s'] is not None
check("renouvellement annuel : le site revient en ligne sans republication", t_renew)

print('Administration propriétaire')
check("un client n'accède pas aux fonctions d'administration", lambda: (
    denied(lambda: ua.q("select public.admin_overview()"), 'Accès refusé'),
    denied(lambda: ua.q("select public.admin_list_clients()"), 'Accès refusé'),
    denied(lambda: ua.q("select public.admin_set_platform_role(%s, 'owner')", (f'a-{sfx}@test.local',)), 'propriétaire')))
def t_admin():
    o = uo.q("select public.admin_overview() o", one=True)['o']
    real = sql("select count(*) n from public.sites", one=True)['n']
    assert o['sites'] == real and o['revenue_xof_total'] >= 147000, o
    cl = uo.q("select public.admin_list_clients(%s) c", (f'a-{sfx}',), one=True)['c']
    assert len(cl) == 1 and cl[0]['paid_xof'] == 147000, cl
check("statistiques d'administration calculées sur les données réelles", t_admin)
def t_suspend():
    uo.q("select public.admin_set_site_suspended(%s, true, 'test')", (SA,))
    assert anon.q("select public.get_published_site(%s) s", ('awa' + sfx + '.221.digital',), one=True)['s'] is None
    denied(lambda: ua.q("select public.publish_site(%s)", (SA,)), 'suspendu')
    uo.q("select public.admin_set_site_suspended(%s, false, 'test')", (SA,))
    assert anon.q("select public.get_published_site(%s) s", ('awa' + sfx + '.221.digital',), one=True)['s'] is not None
check("suspension et rétablissement d'un site par l'administration", t_suspend)
check("toutes les actions sensibles sont journalisées", lambda: (lambda n: n >= 8 or (_ for _ in ()).throw(AssertionError(n)))(sql("select count(*) n from public.audit_log where workspace_id=%s", (WA,), one=True)['n']))

print("Accès privé entre administrations")
def t_sso():
    jti = 'jti-' + sfx
    assert srv.q("select public.srv_consume_owner_token(%s, 'terangaresto', '221-digital', %s, now() + interval '60 seconds', '1.2.3.4') ok", (jti, f'owner-{sfx}@test.local'), one=True)['ok'] is True
    assert srv.q("select public.srv_consume_owner_token(%s, 'terangaresto', '221-digital', %s, now() + interval '60 seconds', '1.2.3.4') ok", (jti, f'owner-{sfx}@test.local'), one=True)['ok'] is False
    assert srv.q("select public.srv_consume_owner_token(%s, 'terangaresto', '221-digital', %s, now() - interval '1 second', '1.2.3.4') ok", (jti + 'x', 'x'), one=True)['ok'] is False
    assert srv.q("select public.srv_consume_owner_token(%s, 'terangaresto', '221-digital', %s, now() + interval '1 hour', '1.2.3.4') ok", (jti + 'y', 'x'), one=True)['ok'] is False
    assert srv.q("select public.srv_owner_user_by_email(%s) u", (f'owner-{sfx}@test.local',), one=True)['u'] == O
    assert srv.q("select public.srv_owner_user_by_email(%s) u", (f'a-{sfx}@test.local',), one=True)['u'] is None
check("jeton à usage unique : accepté une fois, rejeu et expiration refusés ; seul le propriétaire est reconnu", t_sso)
check("les jetons ne sont lisibles ni par les clients ni par le public", lambda: (
    denied(lambda: ua.q("select * from private.owner_sso_tokens"), 'permission denied'),
    denied(lambda: ua.q("select public.srv_consume_owner_token('a','terangaresto','221-digital','x', now(), 'x')"), 'permission denied')))

print('Médias')
def t_storage():
    ua.q("insert into storage.objects (bucket_id, name) values ('site-media', %s)", (f'{WA}/{"a"*64}.webp',))
    denied(lambda: ua.q("insert into storage.objects (bucket_id, name) values ('site-media', %s)", (f'{WB}/{"b"*64}.webp',)), 'row-level security')
    mid = ua.q("select public.register_media(%s, %s, 'image/webp', 1000, %s) id", (WA, f'{WA}/{"a"*64}.webp', 'a'*64), one=True)['id']
    assert mid
    denied(lambda: ua.q("select public.register_media(%s, %s, 'image/webp', 1000, %s)", (WB, f'{WB}/{"c"*64}.webp', 'c'*64)), 'Accès refusé')
    denied(lambda: ua.q("select public.register_media(%s, %s, 'image/webp', 1000, %s)", (WA, f'{WB}/{"c"*64}.webp', 'c'*64)), 'Chemin invalide')
check("envoi d'images limité au dossier de son espace ; enregistrement contrôlé", t_storage)

ok = sum(1 for r in results if r[1]); print(f'\n{ok}/{len(results)} tests réussis')
sys.exit(0 if ok == len(results) else 1)
