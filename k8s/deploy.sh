#!/usr/bin/env bash
# Exécuté sur le VPS par l'action .github/actions/deploy : deploy.sh <overlay> <namespace>
# Site statique : ni volume ni migration, on applique l'overlay et on attend le rollout.
set -euo pipefail
OVERLAY="$1"; NS="$2"
APP="jazzear"
DIR="$(cd "$(dirname "$0")" && pwd)"

echo "== application"
kubectl apply -k "$DIR/overlays/$OVERLAY"
for d in $(kubectl -n "$NS" get deploy -l "app.kubernetes.io/part-of=$APP" -o name); do
  kubectl -n "$NS" rollout status "$d" --timeout=180s
done
