# Jazz Ear Studio

Application web d'entraînement de l'oreille jazz, avec accompagnement échantillonné, comptes
utilisateurs et suivi de la progression.

- `index.html` : l'application (HTML/CSS/JS, fichier unique)
- `account.js` : connexion, premier compte admin, synchronisation de la progression, administration
- `backend/` : API Node (Express 5, Prisma + SQLite)

## Lancer en local

```bash
npm --prefix backend install
npm --prefix backend run dev          # API sur :8000 (migre data/dev.db au démarrage)
node scripts/dev-server.mjs           # http://localhost:5173 (statique + relais /api/)
```

Au premier lancement, le backend écrit dans sa console un code d'installation :
`[BOOTSTRAP SETUP] One-time admin setup code (startup): XXXX-XXXX`. La page demande ce code pour
créer le compte administrateur.

Sans backend (`python -m http.server 8000`), l'application fonctionne comme avant : pas de compte,
progression gardée dans le navigateur.

## Comptes et progression

Conventions communes : skills `base-de-donnees` et `admin-premiere-connexion`.

- **Premier admin** : pas de compte par défaut. Code à usage unique dans les logs du backend
  (15 min, 10 essais, réémis automatiquement), stocké haché.
- **Utilisateurs** : inscription publique **fermée** par défaut. L'admin crée les comptes
  (mot de passe provisoire à changer à la première connexion) ou ouvre l'inscription.
- **Progression** : l'état de l'application (`oreille-premium-v3`) est chargé depuis le compte à la
  connexion, puis renvoyé au serveur après chaque modification (2,5 s plus tard, et à la fermeture
  de la page). À la première connexion depuis un navigateur, la progression déjà présente dans ce
  navigateur est reprise sur le compte.
- **Administration** (bouton « Utilisateurs ») : XP, réponses et précision, leçons, temps,
  dernière activité, XP par jour sur 90 jours ; rôle, désactivation, mot de passe provisoire,
  suppression, remise à zéro de la progression. Garde-fou : il reste toujours un admin actif.

Données (`backend/prisma/schema.prisma`) : `User`, `Progress` (état JSON + compteurs),
`DailyActivity` (une ligne par jour d'entraînement), `AuditLog`, `SystemConfig` (ligne unique).

| Commande (dans `backend/`) | Rôle |
|---|---|
| `npm test` | tests sur une vraie base SQLite temporaire |
| `npm run db:new-migration -- <nom>` | nouvelle migration dans `prisma/migrations/sqlite/` |
| `npm run admin:recover -- --identifier <email> --generate` | admin perdu (dans le conteneur) |

## Structure

```
index.html, account.js   application
samples/                 un dossier par instrument (nom = clé dans le code)
backend/                 API : src/ (auth, progress, admin, backups), prisma/, Dockerfile
frontend/                image nginx : statique + relais /api/ vers le backend
k8s/                     Kustomize base + overlays, Job de migration, deploy.sh
scripts/                 check.mjs (vérifs CI), dev-server.mjs
```

## Déploiement (k3s)

Convention commune `deploiement-k8s` : images `ghcr.io/<owner>/jazzear-backend` et
`jazzear-frontend` étiquetées `<sha12>`, pipeline `.github/workflows/ci-cd.yml` :
test → build → intégration → prod (validation manuelle). `deploy.sh` arrête le backend, lance le
Job `jazzear-migrate` (SQLite : un seul écrivain), puis applique l'overlay.

| Environnement | URL |
|---|---|
| intégration | https://integ.jazz.madmachinemax.cloud |
| prod | https://jazz.madmachinemax.cloud |

Après le premier déploiement d'un environnement :

```bash
# conseillé (sinon le secret est généré et conservé dans le volume)
kubectl -n prod create secret generic jazzear-secrets --from-literal=JWT_SECRET=$(openssl rand -hex 32)
kubectl -n prod rollout restart deploy/jazzear-backend
# code du premier compte admin
kubectl -n prod logs deploy/jazzear-backend | grep "BOOTSTRAP SETUP"
```

Sauvegardes : `VACUUM INTO` chaque nuit à 3 h dans `/app/data/backups` (14 jours). Elles
contiennent les hash de mots de passe : ne jamais les publier.

Pré-requis (une fois) : enregistrements DNS des deux hôtes vers le VPS, secrets du dépôt
`VPS_SSH_KEY`, `VPS_HOST`, `VPS_KNOWN_HOSTS`, environnements GitHub `integration` et
`production` (relecteur obligatoire), images ghcr.io rendues publiques après le premier build
(la nouvelle image `jazzear-backend` aussi).

Vérifications locales : `node scripts/check.mjs`, `npm --prefix backend test` et
`kubectl kustomize k8s/overlays/integration`.
