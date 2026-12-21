-- Données de départ de 221 Digital (formules, catégories, thème de base, essai gratuit).
-- Les prix sont des valeurs initiales modifiables depuis l'administration.
insert into public.plans (id, name, description, rank, price_month_xof, price_year_xof, max_sites, max_pages_per_site, storage_mb, custom_domain, remove_branding, features, sort) values
 ('essentiel', 'Essentiel', 'Un site vitrine professionnel sur un sous-domaine 221.digital.', 1, 5000, 50000, 1, 5, 200, false, false, '["1 site","5 pages","Sous-domaine 221.digital","Certificat HTTPS","Thèmes inclus"]', 1),
 ('pro', 'Pro', 'Votre nom de domaine, plus de pages et plus de thèmes.', 2, 12000, 120000, 3, 20, 1000, true, true, '["3 sites","20 pages par site","Domaine personnalisé","Sans mention 221 Digital","Thèmes Pro"]', 2),
 ('business', 'Business', 'Pour les agences et les entreprises multi-marques.', 3, 25000, 250000, 10, 50, 5000, true, true, '["10 sites","50 pages par site","Domaines personnalisés","Tous les thèmes","Assistance prioritaire"]', 3)
on conflict (id) do nothing;

insert into public.platform_settings (key, value) values ('trial', '{"plan":"essentiel","days":14}') on conflict (key) do nothing;

insert into public.theme_categories (slug, name, sort) values
 ('entreprise','Entreprise',1), ('restaurant','Restauration',2), ('boutique','Boutique',3), ('portfolio','Portfolio',4), ('evenement','Événement',5)
on conflict (slug) do nothing;

insert into public.feature_flags (key, enabled, description) values
 ('signup_open', true, 'Inscriptions ouvertes'),
 ('custom_domains', true, 'Connexion de domaines personnalisés'),
 ('payments', true, 'Paiements PayTech')
on conflict (key) do nothing;
