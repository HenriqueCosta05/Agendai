#!/usr/bin/env bash
# Run once by the project owner. Creates billable resources. Safe to run again.
#   GCP_PROJECT_ID=... GITHUB_REPOSITORY_ID=... infra/gcp/setup.sh
set -euo pipefail
cd "$(dirname "$0")"
. ./env.sh
# The number, not owner/name: a name can be taken by someone else after a rename or a deletion.
if ! [[ "${GITHUB_REPOSITORY_ID:-}" =~ ^[0-9]+$ ]]; then
  echo "set GITHUB_REPOSITORY_ID to the numeric id: gh api repos/<owner>/<name> --jq .id" >&2
  exit 1
fi

gcloud config set project "$GCP_PROJECT_ID"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com \
  cloudscheduler.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  billingbudgets.googleapis.com

gcloud artifacts repositories describe "$REPOSITORY" --location "$GCP_REGION" >/dev/null 2>&1 ||
  gcloud artifacts repositories create "$REPOSITORY" --location "$GCP_REGION" --repository-format docker

for account in "$DEPLOY_ACCOUNT" "$RUNTIME_ACCOUNT" "$MIGRATE_ACCOUNT" "$SCHEDULER_ACCOUNT"; do
  gcloud iam service-accounts describe "$account" >/dev/null 2>&1 ||
    gcloud iam service-accounts create "${account%%@*}"
done

# Secrets are created empty. Their values are added by hand, as docs/runbook.md describes.
for secret in $RUNTIME_SECRETS $OPTIONAL_SECRETS "$MIGRATION_SECRET"; do
  gcloud secrets describe "$secret" >/dev/null 2>&1 || gcloud secrets create "$secret" --replication-policy automatic
done
for secret in $RUNTIME_SECRETS $OPTIONAL_SECRETS; do
  gcloud secrets add-iam-policy-binding "$secret" \
    --member "serviceAccount:$RUNTIME_ACCOUNT" --role roles/secretmanager.secretAccessor >/dev/null
done
gcloud secrets add-iam-policy-binding "$MIGRATION_SECRET" \
  --member "serviceAccount:$MIGRATE_ACCOUNT" --role roles/secretmanager.secretAccessor >/dev/null

# The deploy account may push images, manage Cloud Run and run as the two accounts it deploys.
gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" \
  --member "serviceAccount:$DEPLOY_ACCOUNT" --role roles/run.admin --condition None >/dev/null
gcloud artifacts repositories add-iam-policy-binding "$REPOSITORY" --location "$GCP_REGION" \
  --member "serviceAccount:$DEPLOY_ACCOUNT" --role roles/artifactregistry.writer >/dev/null
for account in "$RUNTIME_ACCOUNT" "$MIGRATE_ACCOUNT"; do
  gcloud iam service-accounts add-iam-policy-binding "$account" \
    --member "serviceAccount:$DEPLOY_ACCOUNT" --role roles/iam.serviceAccountUser >/dev/null
done

# Workload Identity Federation: GitHub proves who it is with a short token, and no key file exists.
# Only a push to main of this repository gets in; a pull request, from a fork or not, does not.
gcloud iam workload-identity-pools describe github --location global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create github --location global
provider=(github --location global --workload-identity-pool github)
# Updated when it exists, so that running this again applies the condition written here.
verb=create-oidc
if gcloud iam workload-identity-pools providers describe "${provider[@]}" >/dev/null 2>&1; then
  verb=update-oidc
fi
gcloud iam workload-identity-pools providers "$verb" "${provider[@]}" \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition "assertion.repository_id=='$GITHUB_REPOSITORY_ID' && assertion.ref=='refs/heads/main' && assertion.event_name=='push'"

number="$(gcloud projects describe "$GCP_PROJECT_ID" --format 'value(projectNumber)')"
pool="projects/$number/locations/global/workloadIdentityPools/github"
gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_ACCOUNT" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/$pool/attribute.repository_id/$GITHUB_REPOSITORY_ID" >/dev/null

echo "Repository variables to set in GitHub:"
echo "  GCP_PROJECT_ID=$GCP_PROJECT_ID"
echo "  GCP_REGION=$GCP_REGION"
echo "  GCP_WORKLOAD_IDENTITY_PROVIDER=$pool/providers/github"
