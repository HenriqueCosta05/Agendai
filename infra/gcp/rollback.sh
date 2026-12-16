#!/usr/bin/env bash
# Sends all traffic to the revision before the one serving now, or to the one named.
#   GCP_PROJECT_ID=... infra/gcp/rollback.sh [revision]
set -euo pipefail
cd "$(dirname "$0")"
. ./env.sh
target=(--project "$GCP_PROJECT_ID" --region "$GCP_REGION")

revision="${1:-}"
if [ -z "$revision" ]; then
  serving="$(gcloud run services describe "$SERVICE" "${target[@]}" --format 'value(status.traffic[0].revisionName)')"
  # Newest first: the previous revision is the line after the one serving.
  revision="$(gcloud run revisions list --service "$SERVICE" "${target[@]}" \
    --sort-by '~metadata.creationTimestamp' --format 'value(metadata.name)' |
    awk -v serving="$serving" 'found { print; exit } $0 == serving { found = 1 }')"
fi
: "${revision:?no earlier revision found; name one from gcloud run revisions list}"

gcloud run services update-traffic "$SERVICE" "${target[@]}" --to-revisions "$revision=100"
