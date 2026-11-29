# Site statique : index.html + samples/ servis par nginx non privilégié (port 8080).
# Contexte de build = racine du dépôt.
FROM nginxinc/nginx-unprivileged:1.28.0-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chown=101:101 index.html /usr/share/nginx/html/index.html
COPY --chown=101:101 samples/ /usr/share/nginx/html/samples/
EXPOSE 8080
