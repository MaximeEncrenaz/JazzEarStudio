# Site statique (index.html, account.js, samples/) servi par nginx non privilégié
# (port 8080), qui relaie /api/ vers le backend (BACKEND_URL).
# Contexte de build = racine du dépôt.
FROM nginxinc/nginx-unprivileged:1.28.0-alpine
ENV BACKEND_URL=jazzear-backend:8000
COPY frontend/nginx.conf /etc/nginx/templates/default.conf.template
COPY --chown=101:101 index.html account.js /usr/share/nginx/html/
COPY --chown=101:101 samples/ /usr/share/nginx/html/samples/
EXPOSE 8080
