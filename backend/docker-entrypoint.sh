#!/bin/sh
# Prépare les secrets persistés et (hors Kubernetes) joue les migrations, puis
# lance la commande du conteneur.
set -eu

DATA_DIR="${DATA_DIR:-/app/data}"
JWT_SECRET_FILE="$DATA_DIR/.jwt_secret"
MIGRATION_LOCK_DIR="$DATA_DIR/.migration-lock"
MIGRATION_LOCK_TIMEOUT_SECONDS="${MIGRATION_LOCK_TIMEOUT_SECONDS:-120}"
RUN_MIGRATIONS="${RUN_MIGRATIONS:-true}"

umask 077
mkdir -p "$DATA_DIR"

# JWT_SECRET : fourni (Secret k8s) ou généré une fois et conservé dans le volume.
if [ -z "${JWT_SECRET:-}" ]; then
  if [ -s "$JWT_SECRET_FILE" ]; then
    JWT_SECRET="$(tr -d '\r\n' < "$JWT_SECRET_FILE")"
  else
    echo "JWT_SECRET absent : génération d'un secret persistant dans le volume"
    JWT_SECRET="$(openssl rand -hex 32)"
    printf '%s' "$JWT_SECRET" > "$JWT_SECRET_FILE"
  fi
fi
export JWT_SECRET

# Migrations au démarrage (Docker / local). En Kubernetes : RUN_MIGRATIONS=false,
# c'est le Job k8s/migrate/job.yaml qui s'en charge, backend arrêté.
if [ "$RUN_MIGRATIONS" = "true" ] || [ "$RUN_MIGRATIONS" = "1" ]; then
  waited=0
  while ! mkdir "$MIGRATION_LOCK_DIR" 2>/dev/null; do
    if [ "$waited" -ge "$MIGRATION_LOCK_TIMEOUT_SECONDS" ]; then
      echo "Verrou de migration toujours pris après ${MIGRATION_LOCK_TIMEOUT_SECONDS}s ($MIGRATION_LOCK_DIR)" >&2
      exit 1
    fi
    waited=$((waited + 1)); sleep 1
  done
  trap 'rmdir "$MIGRATION_LOCK_DIR" 2>/dev/null || true' EXIT INT TERM
  echo "Migrations de la base…"
  node node_modules/prisma/build/index.js migrate deploy
  rmdir "$MIGRATION_LOCK_DIR" 2>/dev/null || true
  trap - EXIT INT TERM
else
  echo "Migrations ignorées (RUN_MIGRATIONS=$RUN_MIGRATIONS)"
fi

[ -f "$DATA_DIR/app.db" ] && chmod 600 "$DATA_DIR/app.db" 2>/dev/null || true
exec "$@"
