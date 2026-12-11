# Names shared by the scripts in this folder. Source it; it creates nothing.
# GCP_PROJECT_ID is the only value without a default.
: "${GCP_PROJECT_ID:?set GCP_PROJECT_ID to the Google Cloud project}"
GCP_REGION="${GCP_REGION:-southamerica-east1}"
SERVICE=agendai-api
MIGRATE_JOB=agendai-migrate
REPOSITORY=agendai
DEPLOY_ACCOUNT="agendai-deploy@${GCP_PROJECT_ID}.iam.gserviceaccount.com"
RUNTIME_ACCOUNT="agendai-api@${GCP_PROJECT_ID}.iam.gserviceaccount.com"
MIGRATE_ACCOUNT="agendai-migrate@${GCP_PROJECT_ID}.iam.gserviceaccount.com"
SCHEDULER_ACCOUNT="agendai-scheduler@${GCP_PROJECT_ID}.iam.gserviceaccount.com"
# Secret Manager names. The API reads the first five; the migration job reads only the owner's login.
RUNTIME_SECRETS="agendai-database-url agendai-worker-database-url agendai-jwt-secret agendai-smtp-url agendai-webhook-secret"
OPTIONAL_SECRETS="agendai-sentry-dsn agendai-otlp-headers"
MIGRATION_SECRET=agendai-migration-database-url
