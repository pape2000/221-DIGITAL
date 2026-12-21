# Accès privé TerangaResto ⇄ 221 Digital — kit à appliquer dans le dépôt TerangaResto

Rien ici n'a été appliqué à TerangaResto. Tout est **additif** : aucune fonctionnalité existante modifiée.

## 1. Base TerangaResto (après sauvegarde vérifiée)
`supabase/migrations/20261222_acces_prive_221.sql` : nouvelle table `tr_acces_221_jetons` (usage unique, RLS sans politique).

## 2. Fonctions Edge TerangaResto
- `acces-221` (verify_jwt = **true**) : `statut` / `emettre`.
- `acces-221-recevoir` (verify_jwt = **false**) : reçoit le jeton de 221 Digital et ouvre une session TerangaResto.
- Partage : `_partage/jeton-proprietaire.ts`.
Secrets : `TR_OWNER_SSO_PRIVATE_KEY`, `DIGITAL221_SSO_PUBLIC_KEY`, `TR_PROPRIETAIRE_EMAIL` (adresse du propriétaire, saisie par vous), `ACCES_221_URL=https://www.221.digital/api/owner-sso/accept`.

## 3. Interface (administration TerangaResto)
Dans `index.html`, remplacer :
```html
<div class="tr-admin-sidebar-foot"><span class="tr-admin-lock" aria-hidden="true">●</span> Accès privé · contrôle serveur</div>
```
par :
```html
<div class="tr-admin-sidebar-foot"><span class="tr-admin-lock" aria-hidden="true">●</span> Accès privé · contrôle serveur<span id="trAcces221" class="tr-acces" hidden><button type="button" class="tr-acces-fleche" aria-haspopup="menu" aria-expanded="false" aria-label="Accès privé">▾</button><span class="tr-acces-menu" role="menu" hidden><button type="button" role="menuitem" class="tr-acces-221">221 Digital</button></span></span></div>
```
Ajouter `assets/acces-221.js` à la fin de `assets/js/admin/02-session-donnees.js`, appeler `trAcces221Init()` juste après la vérification réussie de la session administrateur, ajouter `assets/acces-221.css` à `assets/css/admin-3.css`, puis `node tools/maj-versions.js`.

Comportement : la flèche ▾ et le menu « 221 Digital » n'apparaissent que si le serveur confirme que le compte connecté est le propriétaire. Double-clic sur le logo de l'administration → même accès ; le simple clic est inchangé. Sur mobile (< 820 px), la zone « Accès privé » est masquée par la feuille de style existante : seul le double-clic sur le logo reste disponible.
