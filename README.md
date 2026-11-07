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
samples/
  sp/               piano
  rhodes/           Rhodes
  vib/              vibraphone
  ubass/            contrebasse
  ebass/            basse électrique
  kit/              batterie & percussions
```
