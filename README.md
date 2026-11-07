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
