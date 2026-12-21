# 221 Digital — plateforme SaaS (branche `saas/fondations`)

Point de départ : `main` = `cbe09b206dc17e8c712ddfcf32dcd3b3ab3a246f` (référence du 21/12/2026 19:00 UTC).

## Architecture

| Couche | Emplacement | Rôle |
|---|---|---|
| Base de données | `supabase/migrations/20261221200000_saas_fondations.sql` | Comptes, espaces clients, sites, pages, sections, médias, thèmes et versions, publications, domaines, formules, abonnements, paiements, factures, journaux, jetons d'accès propriétaire. RLS sur toutes les tables. |
| Données de départ | `supabase/seed.sql`, `supabase/seed_themes.sql` (généré par `npm run themes:seed` depuis `themes/*.json`) | Formules Essentiel / Pro / Business, essai 14 jours, 4 thèmes. |
| Serveur | `api/index.js` + `lib/*.js` (Vercel) | Rendu public des sites par nom d'hôte, paiements PayTech (création + IPN signée), vérification des domaines, accès privé propriétaire. |
| Rendu des sites | `lib/render/index.js` | Moteur unique (serveur, éditeur, catalogue) : texte échappé, liens filtrés, aucun script. |
| Application | `src/` → `app/assets/` (`npm run build`) | Espace client, éditeur visuel, administration propriétaire (`#/admin`). |
| Site public | `www/index.html` | Présentation, thèmes (aperçus réels), formules (lues en base), inscription. |
| Ancien site mono-client | `legacy/`, `api/_legacy.js`, `lib/store.js`, `lib/content.js`, `lib/auth.js` | Conservé uniquement pour lire le contenu Vercel Blob existant (non sauvegardé à ce jour). À supprimer après export de ce contenu. |
| Intégration TerangaResto | `integration/terangaresto/` | Kit à appliquer dans le dépôt TerangaResto (voir son README). |

Isolation : projet Supabase **dédié** à 221 Digital ; aucune donnée, clé, session ni cookie partagés avec TerangaResto.

## Variables d'environnement (Vercel, projet 221 Digital)

| Variable | Usage |
|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Projet Supabase de 221 Digital (clé publique, envoyée au navigateur). |
| `SUPABASE_SECRET_KEY` | Clé serveur (jamais envoyée au navigateur). |
| `PAYTECH_API_KEY`, `PAYTECH_API_SECRET`, `PAYTECH_ENV` | Compte PayTech **de 221 Digital** (`prod` ou `test`). IPN : `https://www.221.digital/api/payments/ipn`. |
| `PUBLIC_SITE_URL` | `https://www.221.digital` |
| `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID_221`, `VERCEL_TEAM_ID_221` | Rattachement des domaines des clients au projet Vercel de 221 Digital. |
| `OWNER_SSO_PRIVATE_KEY` | Clé privée Ed25519 de 221 Digital (accès vers TerangaResto). |
| `TERANGARESTO_SSO_PUBLIC_KEY` | Clé publique Ed25519 de TerangaResto. |
| `TERANGARESTO_OWNER_ACCEPT_URL` | URL de la fonction `acces-221-recevoir` de TerangaResto. |
| `ADMIN_INITIAL_CODE_HASH`, `BLOB_READ_WRITE_TOKEN` | Ancien gestionnaire (temporaire). |

Clés Ed25519 : `node -e "console.log(require('./lib/owner-sso').generateKeyPair())"` — une paire par produit.

Supabase Auth : activer la confirmation d'e-mail ; URL du site `https://www.221.digital/app/` ; URL de redirection autorisées `https://www.221.digital/app/**`.
DNS : `*.221.digital` (sous-domaines des sites clients) vers Vercel, domaine générique ajouté au projet.

## Mise en service (ordre)

1. Créer le projet Supabase de 221 Digital, appliquer la migration, puis `seed.sql` et `seed_themes.sql`.
2. Créer le compte propriétaire (inscription), puis `insert into public.platform_admins (user_id, role) values ('<id>', 'owner');`
3. Déployer la branche en **prévisualisation** Vercel, renseigner les variables, tester (voir ci-dessous).
4. Production uniquement après validation explicite (DNS, domaine générique, IPN PayTech).

## Tests

- `npm test` — serveur (rendu, sûreté, PayTech, jetons, domaines simulés, API) : 18 tests.
- `python3 -I supabase/tests/test_db.py "<dsn d'une base de TEST>"` — base (RLS, isolation, limites, publication, paiements, administration, jetons) : 47 tests.
- `node --experimental-strip-types --test` sur le test d'interopérabilité des jetons TerangaResto ⇄ 221.

## Retour à l'état du 21/12/2026 19:00

Cette branche ne modifie ni `main` ni la production. Retour : ne pas fusionner la branche, ou `git checkout cbe09b2`.
Sauvegardes de référence : `BACKUP_221_DIGITAL_2026-12-21_19-00` et `BACKUP_TERANGARESTO_2026-12-21_19-00` (jamais modifiées).

## Administration avancée (21/12/2026, 2ᵉ partie)

Migrations `20261221210000_admin_avance.sql` et `20261221220000_server_gateway.sql` : fréquentation réelle (pixel sans cookie, empreinte mensuelle),
statistiques par période avec comparaison, notifications d'administration, rappels d'abonnement (J-7, J-3, J-1, J+1), mail collectif (file, lots, reprise, preuve de distribution),
bibliothèque de sections (visuelles / code contrôlé isolé), santé du système (note sur 100 documentée), centre de contrôle, paramètres journalisés, délai de grâce réglable.

Écrans : `#/admin` (vue d'ensemble), `/controle`, `/statistiques`, `/rapports`, `/sites`, `/clients/<id>`, `/abonnements`, `/paiements`, `/domaines`, `/canaux`,
`/notifications`, `/rappels`, `/mail`, `/themes`, `/sections`, `/formules`, `/sante`, `/securite`, `/parametres`, `/journaux`.
Sites publiés consultables sans DNS : `/s/<sous-domaine>/`.

Variables supplémentaires : `APP_ENV` (`test`/`production`), `TRACK_SALT_SECRET`, `CRON_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`,
`SERVER_GATEWAY_KEY` (si pas de clé service_role), `SETUP_TOKEN`, `POSTGRES_URL_NON_POOLING` (intégration Supabase ⇄ Vercel),
`TEST_OWNER_EMAIL`, `TEST_OWNER_PASSWORD`, `TEST_CLIENT_EMAIL`, `TEST_CLIENT_PASSWORD` (environnement de test uniquement).

Installation d'une base vide : `POST /api/admin/setup` avec l'en-tête `x-setup-token` (applique migrations, données de départ, thèmes et, en test, comptes et démonstrations ; idempotent).
Commandes et ventes des clients : non proposées par les sites 221 Digital à ce jour (aucune donnée, aucun écran fictif).

Tests : `npm test` (25), `npm run test:db -- "<dsn>"` (47), `npm run test:admin -- "<dsn>"` (12).
