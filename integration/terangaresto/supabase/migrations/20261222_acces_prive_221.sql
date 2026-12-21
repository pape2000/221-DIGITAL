-- TerangaResto — accès privé vers/depuis 221 Digital. AJOUT UNIQUEMENT : aucune table, fonction ou
-- politique existante n'est modifiée. Jetons à usage unique, lisibles par le seul service serveur.
create table if not exists public.tr_acces_221_jetons (
  jti         text primary key,
  sens        text not null check (sens in ('emis', 'recu')),
  adresse     text not null,
  expire_le   timestamptz not null,
  utilise_le  timestamptz not null default now(),
  ip          text
);
alter table public.tr_acces_221_jetons enable row level security;   -- aucune politique : service serveur seulement
revoke all on public.tr_acces_221_jetons from anon, authenticated;
