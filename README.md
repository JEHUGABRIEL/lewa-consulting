# Cabinet COSI Lewa-Consulting Group — Site web

Site institutionnel multi-pages pour le Cabinet COSI Lewa-Consulting Group (Bangui, RCA),
cabinet d'audit, d'assistance comptable et fiscale, et centre de formations professionnelles.

## Stack
- Next.js 16 (App Router) + TypeScript
- Tailwind CSS v4
- Polices : Fraunces (titres), Inter (texte courant), IBM Plex Mono (chiffres/tarifs)

## Pages
Toutes les routes existent en `/fr/…` et `/en/…` (locale à préfixer) :

- `/` — Accueil : présentation du cabinet et domaines d'intervention
- `/services` — Liste des 6 domaines d'expertise (Audit, Expertise comptable & finance, Conseil en gouvernance, Formation & renforcement des capacités, Accompagnement des entreprises, Événements professionnels)
- `/services/[slug]` — Détail d'un domaine : prestations, déroulement en 4 étapes, formations liées
- `/formations/bureautique-developpement` — Formations Bureautique & Développement (fiches tarifaires)
- `/formations/comptabilite-finance` — Formations Comptabilité & Finance (fiches tarifaires)
- `/formations/[slug]` — Fiche détaillée d'une formation : tarif, niveau, durée, contenu
- `/actualites` — Actualités du cabinet (articles de blog)
- `/actualites/[slug]` — Article d'actualité complet
- `/a-propos` — Mission, approche, clientèle
- `/contact` — Coordonnées, WhatsApp, Facebook, carte
- `/mentions-legales` — Mentions légales : éditeur, hébergement, propriété intellectuelle, données personnelles

## Frontend et backend

Le site public et le tableau de bord sont dans ce dépôt. L'API, le stockage
Supabase et les rappels planifiés sont dans le dépôt privé
[lewa-consulting-backend](https://github.com/JEHUGABRIEL/lewa-consulting-backend).
Le navigateur utilise les routes existantes `/api/...` sur le domaine du site.
Le frontend relaie ces appels et les lectures serveur vers le backend.

## Démarrer en local

1. Clonez les deux dépôts dans des dossiers voisins. Installez les dépendances
   avec `npm ci` dans chaque dépôt et copiez les deux `.env.example`
   en `.env.local`.
2. Générez un secret avec `openssl rand -hex 32` et renseignez le même
   `BACKEND_PROXY_SECRET` dans les deux fichiers. Sur le backend, configurez
   aussi les identifiants et le secret de session admin.
3. Démarrez le backend avec `npm run dev` sur le port 3001, puis le frontend
   avec `npm run dev` sur le port 3000. Vérifiez notamment `/fr` et `/admin`.

## Vérifier les changements

- `npm run lint` et `npm run build` vérifient le frontend.
- `npm run check:i18n`, `npm run check:images`, `npm run check:lib` et
  `npm run check:csp-admin` contrôlent les traductions, images, champs et styles admin.
- `npm run check:admin` lance les deux serveurs et couvre la connexion,
  la publication, les inscriptions, les rappels et la déconnexion. Le backend
  utilise un stockage de test temporaire. Définissez `LEWA_BACKEND_DIR` si
  le clone backend se trouve ailleurs.
- Le workflow GitHub Actions du parcours admin utilise `LEWA_BACKEND_READ_TOKEN`,
  un jeton en lecture sur le dépôt backend privé, pour récupérer sa branche `develop`.

## Déploiement Vercel

Créez un projet Vercel par dépôt. Configurez `BACKEND_URL` avec l'URL du
projet backend et `BACKEND_PROXY_SECRET` côté frontend et backend. Si la
protection de déploiement Vercel bloque les appels serveur, ajoutez
`BACKEND_VERCEL_BYPASS_SECRET` au frontend. Utilisez le domaine public exact
dans `SITE_URL`, sur chaque projet, pour le contrôle d'origine côté frontend
et les liens envoyés par le backend. Conservez le secret de session actuel
dans le backend pour garder les sessions existantes.

Vérifiez la préproduction sur une base de test avant de transférer le domaine
public. Lors de la bascule, gardez un seul cron de production actif et
réservez les variables Supabase, Resend et WhatsApp au projet backend.

Le script local `npm run upload:images` utilise les variables d'identification
Cloudinary dans le shell du contributeur.
