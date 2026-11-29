# Jazz Ear Studio

Application web (fichier unique `index.html`) d'entraînement de l'oreille jazz, avec accompagnement échantillonné.

## Lancer

Les samples sont chargés via `fetch`, il faut donc servir le dossier en HTTP :

```bash
python -m http.server 8000
# puis ouvrir http://localhost:8000
```

## Structure

```
index.html          application (HTML/CSS/JS)
samples/            un dossier par instrument (nom = clé dans le code)
  piano/            piano (3 couches de vélocité : *_2, *_3, *_4)
  rhodes/           Rhodes
  vibes/            vibraphone (2 couches : *_s2, *_h3)
  ubass/            contrebasse
  ebass/            basse électrique
  kit/              batterie & percussions
```

## Déploiement (k3s)

Convention commune `deploiement-k8s` : image nginx statique (`frontend/Dockerfile`) publiée sur
`ghcr.io/<owner>/jazzear-frontend:<sha12>`, manifestes Kustomize dans `k8s/`, pipeline
`.github/workflows/ci-cd.yml` : test → build → intégration → prod (validation manuelle).

| Environnement | URL |
|---|---|
| intégration | https://integ.jazz.madmachinemax.cloud |
| prod | https://jazz.madmachinemax.cloud |

Pré-requis (une fois) : enregistrements DNS des deux hôtes vers le VPS, secrets du dépôt
`VPS_SSH_KEY`, `VPS_HOST`, `VPS_KNOWN_HOSTS`, environnements GitHub `integration` et
`production` (relecteur obligatoire), image ghcr.io rendue publique après le premier build.

Vérifications locales : `node scripts/check.mjs` et `kubectl kustomize k8s/overlays/integration`.
