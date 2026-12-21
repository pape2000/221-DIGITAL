-- Données de TEST — appliquées uniquement par /api/admin/setup quand APP_ENV=test.
-- Les paramètres :'…' sont remplacés par le serveur (valeurs échappées) ; aucun secret dans ce fichier.
do $setup$
declare
  owner_id uuid := gen_random_uuid(); client_id uuid := gen_random_uuid(); demo1 uuid := gen_random_uuid(); demo2 uuid := gen_random_uuid();
  ws_client uuid; ws_demo1 uuid; ws_demo2 uuid; s1 uuid; s2 uuid; s3 uuid; pay public.payments; tpl uuid; v uuid; sec uuid;
begin
  if :'gateway_hash' <> '' then insert into private.server_keys (key_hash, label) values (:'gateway_hash', 'Vercel 221-digital-test') on conflict do nothing; end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, phone_change_token, reauthentication_token)
  values
   ('00000000-0000-0000-0000-000000000000', owner_id, 'authenticated', 'authenticated', :'owner_email', extensions.crypt(:'owner_pw', extensions.gen_salt('bf', 10)), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Propriétaire (test)","company":"221 Digital — administration (test)"}', now() - interval '40 days', now(), '', '', '', '', '', '', ''),
   ('00000000-0000-0000-0000-000000000000', client_id, 'authenticated', 'authenticated', :'client_email', extensions.crypt(:'client_pw', extensions.gen_salt('bf', 10)), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Awa Diop (test)","company":"Boutique Awa (test)"}', now() - interval '20 days', now(), '', '', '', '', '', '', ''),
   ('00000000-0000-0000-0000-000000000000', demo1, 'authenticated', 'authenticated', 'restaurant-demo@test.221.digital', extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Moussa Ndiaye (démo)","company":"Restaurant Saveurs (démo)"}', now() - interval '35 days', now(), '', '', '', '', '', '', ''),
   ('00000000-0000-0000-0000-000000000000', demo2, 'authenticated', 'authenticated', 'studio-demo@test.221.digital', extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Fatou Sall (démo)","company":"Studio Baobab (démo)"}', now() - interval '60 days', now(), '', '', '', '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  select gen_random_uuid(), u.id, u.id::text, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now()
  from auth.users u where u.id in (owner_id, client_id, demo1, demo2);

  insert into public.platform_admins (user_id, role) values (owner_id, 'owner');
  select workspace_id into ws_client from public.workspace_members where user_id = client_id;
  select workspace_id into ws_demo1 from public.workspace_members where user_id = demo1;
  select workspace_id into ws_demo2 from public.workspace_members where user_id = demo2;
  update public.workspaces set created_at = now() - interval '35 days' where id = ws_demo1;
  update public.workspaces set created_at = now() - interval '60 days' where id = ws_demo2;

  -- Client de test : un site publié (thème Atlas), en essai gratuit
  perform set_config('request.jwt.claims', json_build_object('sub', client_id, 'role', 'authenticated')::text, true);
  s1 := public.create_site(ws_client, 'Boutique Awa', 'boutique-awa', (select id from public.themes where slug = 'atlas'));
  update public.sites set settings = jsonb_set(jsonb_set(settings, '{identity,name}', '"Boutique Awa"'), '{identity,tagline}', '"Mode et accessoires à Dakar"') where id = s1;
  update public.sections set content = jsonb_set(content, '{title}', '"Bienvenue chez Boutique Awa"') where site_id = s1 and type = 'hero';
  perform public.publish_site(s1);

  -- Démo 1 : restaurant, formule Pro payée (PAIEMENT SIMULÉ en test, aucun argent réel)
  perform set_config('request.jwt.claims', json_build_object('sub', demo1, 'role', 'authenticated')::text, true);
  s2 := public.create_site(ws_demo1, 'Restaurant Saveurs', 'restaurant-saveurs', (select id from public.themes where slug = 'teranga-saveurs'));
  perform public.publish_site(s2);
  perform set_config('request.jwt.claims', '', true);
  pay := public.srv_create_payment(demo1, ws_demo1, 'subscription', 'pro', 'month', null);
  perform public.srv_confirm_payment(pay.ref_command, pay.amount_xof, 'test-simule:' || pay.ref_command, 'TEST — paiement simulé', '{"environnement":"test"}');

  -- Démo 2 : studio, abonnement expiré (site hors ligne)
  perform set_config('request.jwt.claims', json_build_object('sub', demo2, 'role', 'authenticated')::text, true);
  update public.subscriptions set plan_id = 'pro' where workspace_id = ws_demo2;
  s3 := public.create_site(ws_demo2, 'Studio Baobab', 'studio-baobab', (select id from public.themes where slug = 'baobab-studio'));
  perform public.publish_site(s3);
  perform set_config('request.jwt.claims', '', true);
  update public.subscriptions set current_period_end = now() - interval '9 days', current_period_start = now() - interval '39 days' where workspace_id = ws_demo2;
  perform public.srv_expire_subscriptions();

  -- Bibliothèque : une section en code contrôlé publiée
  insert into public.section_templates (key, name, description, kind, status, min_plan_rank) values ('bandeau-annonce', 'Bandeau d’annonce', 'Bandeau coloré pour une promotion ou une information', 'code', 'published', 0) returning id into tpl;
  insert into public.section_template_versions (template_id, version, definition, changelog)
  values (tpl, '1.0.0', '{"html":"<div class=\"b\"><strong>{{titre}}</strong><span>{{texte}}</span></div>","css":".b{display:flex;gap:14px;justify-content:center;align-items:center;flex-wrap:wrap;padding:20px;background:var(--c-primary);color:var(--c-on-primary);font-size:17px}","height":80,"fields":[{"key":"titre","label":"Titre"},{"key":"texte","label":"Texte"}]}', 'Version initiale') returning id into v;
  update public.section_template_versions set status = 'published' where id = v;

  insert into public.platform_settings (key, value) values ('environment', '{"name":"test","note":"Données de test : paiements simulés, aucun argent réel"}') on conflict (key) do update set value = excluded.value;
end $setup$;
