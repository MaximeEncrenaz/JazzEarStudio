#!/usr/bin/env bash
# Exécuté sur le VPS par l'action .github/actions/deploy : deploy.sh <overlay> <namespace>
set -euo pipefail
OVERLAY="$1"; NS="$2"
APP="jazzear"
DIR="$(cd "$(dirname "$0")" && pwd)"
BACKEND="$APP-backend"
JOB="$APP-migrate"

if [ -f "$DIR/migrate/job.yaml" ]; then
  echo "== volume"
  kubectl -n "$NS" apply -f "$DIR/base/pvc.yaml"

  echo "== arrêt du backend (SQLite : un seul écrivain à la fois)"
  kubectl -n "$NS" scale "deploy/$BACKEND" --replicas=0 2>/dev/null || true
  kubectl -n "$NS" wait --for=delete pod -l "app=$BACKEND" --timeout=120s 2>/dev/null || true

  echo "== migrations"
  kubectl -n "$NS" delete "job/$JOB" --ignore-not-found --wait=true
  kubectl -n "$NS" apply -f "$DIR/migrate/job.yaml"
  ok=""
  for _ in $(seq 1 100); do
    s=$(kubectl -n "$NS" get "job/$JOB" -o jsonpath='{.status.succeeded}')
    f=$(kubectl -n "$NS" get "job/$JOB" -o jsonpath='{.status.failed}')
    if [ "$s" = "1" ]; then ok=1; break; fi
    if [ -n "$f" ]; then break; fi
    sleep 3
  done
  echo "-- logs de la migration"
  kubectl -n "$NS" logs "job/$JOB" --tail=40 || true
  if [ -z "$ok" ]; then
    echo "!! Migration échouée ou trop longue : application non déployée."
    kubectl -n "$NS" get pods -l "job-name=$JOB" -o wide || true
    kubectl -n "$NS" describe pod -l "job-name=$JOB" 2>/dev/null | tail -25 || true
    echo "-- remise en marche de la version précédente"
    kubectl -n "$NS" scale "deploy/$BACKEND" --replicas=1 || true
    exit 1
  fi
fi

echo "== application"
kubectl apply -k "$DIR/overlays/$OVERLAY"
kubectl -n "$NS" scale "deploy/$BACKEND" --replicas=1
for d in $(kubectl -n "$NS" get deploy -l "app.kubernetes.io/part-of=$APP" -o name); do
  kubectl -n "$NS" rollout status "$d" --timeout=180s
done
