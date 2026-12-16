#!/usr/bin/env bash
# Calls the drain route every 5 minutes with an identity token. Run once, after PUBLIC_URL is known.
#   GCP_PROJECT_ID=... PUBLIC_URL=https://... infra/gcp/scheduler.sh
set -euo pipefail
cd "$(dirname "$0")"
. ./env.sh
: "${PUBLIC_URL:?set PUBLIC_URL to the URL of the Cloud Run service}"
url="${PUBLIC_URL%/}/internal/outbox/drain"
target=(--project "$GCP_PROJECT_ID" --location "$GCP_REGION")

verb=create
if gcloud scheduler jobs describe agendai-drain "${target[@]}" >/dev/null 2>&1; then
  verb=update
fi
# The deadline is longer than DRAIN_BUDGET_SECONDS (120) and shorter than the service's timeout (300).
gcloud scheduler jobs "$verb" http agendai-drain "${target[@]}" --schedule '*/5 * * * *' --time-zone Etc/UTC \
  --uri "$url" --http-method POST --attempt-deadline 180s --max-retry-attempts 1 \
  --oidc-service-account-email "$SCHEDULER_ACCOUNT" --oidc-token-audience "$url"
