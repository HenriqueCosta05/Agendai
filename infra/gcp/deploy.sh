#!/usr/bin/env bash
# Builds the image, applies the migrations and then moves traffic to the new revision. Run by CI.
set -euo pipefail
cd "$(dirname "$0")/../.."
. infra/gcp/env.sh
: "${APP_RELEASE:?set APP_RELEASE to the commit being deployed}"

registry="$GCP_REGION-docker.pkg.dev"
image="$registry/$GCP_PROJECT_ID/$REPOSITORY/api:$APP_RELEASE"
target=(--project "$GCP_PROJECT_ID" --region "$GCP_REGION")

gcloud auth configure-docker "$registry" --quiet
docker build --target runtime --tag "$image" .
docker push "$image"

# Migrations first, with the owner's login, while the previous revision still serves. A failure stops here.
gcloud run jobs deploy "$MIGRATE_JOB" "${target[@]}" --image "$image" --service-account "$MIGRATE_ACCOUNT" \
  --command node --args dist/migrate.js --max-retries 0 --task-timeout 600 \
  --set-secrets "MIGRATION_DATABASE_URL=agendai-migration-database-url:latest"
gcloud run jobs execute "$MIGRATE_JOB" "${target[@]}" --wait

secrets="DATABASE_URL=agendai-database-url:latest,WORKER_DATABASE_URL=agendai-worker-database-url:latest"
secrets+=",JWT_SECRET=agendai-jwt-secret:latest,SMTP_URL=agendai-smtp-url:latest"
secrets+=",WEBHOOK_HMAC_SECRET=agendai-webhook-secret:latest"
if [ "${SENTRY_ENABLED:-}" = true ]; then
  secrets+=",SENTRY_DSN=agendai-sentry-dsn:latest"
fi

# The worker's timer is off: Cloud Run gives no CPU between requests, so the scheduler calls the drain route.
# MAIL_FROM holds spaces and may hold commas, so the list uses | as its separator.
vars="APP_RELEASE=$APP_RELEASE|API_DOCS=true|TRUST_PROXY_HOPS=1|WORKER_ENABLED=false"
vars+="|MAIL_FROM=${MAIL_FROM:-Agendai <no-reply@agendai.test>}"
vars+="|MAIL_LIMIT_GLOBAL_PER_DAY=${MAIL_LIMIT_GLOBAL_PER_DAY:-100}"
vars+="|MAIL_LIMIT_PER_TENANT_PER_HOUR=${MAIL_LIMIT_PER_TENANT_PER_HOUR:-20}"
if [ -n "${OTEL_EXPORTER_OTLP_ENDPOINT:-}" ]; then
  vars+="|OTEL_EXPORTER_OTLP_ENDPOINT=$OTEL_EXPORTER_OTLP_ENDPOINT"
  secrets+=",OTEL_EXPORTER_OTLP_HEADERS=agendai-otlp-headers:latest"
fi
# The service's URL is known only after the first deploy. Until PUBLIC_URL is set, there is no drain route.
if [ -n "${PUBLIC_URL:-}" ]; then
  vars+="|DRAIN_AUDIENCE=${PUBLIC_URL%/}/internal/outbox/drain|DRAIN_SERVICE_ACCOUNT=$SCHEDULER_ACCOUNT"
fi

# One instance: the rate limits count in memory, and it caps what a flood can cost.
gcloud run deploy "$SERVICE" "${target[@]}" --image "$image" --service-account "$RUNTIME_ACCOUNT" \
  --allow-unauthenticated --port 3000 --cpu 1 --memory 512Mi --concurrency 80 --timeout 300 \
  --min-instances 0 --max-instances 1 \
  --startup-probe "httpGet.path=/ready,periodSeconds=5,timeoutSeconds=4,failureThreshold=24" \
  --liveness-probe "httpGet.path=/health,periodSeconds=30,timeoutSeconds=4,failureThreshold=3" \
  --set-env-vars "^|^$vars" --set-secrets "$secrets"

# After a rollback the traffic is pinned to a revision; this sends it to the newest one again.
gcloud run services update-traffic "$SERVICE" "${target[@]}" --to-latest
