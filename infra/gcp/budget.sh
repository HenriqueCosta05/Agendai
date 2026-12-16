#!/usr/bin/env bash
# A budget alert at US$ 10 a month. It sends e-mail to the billing admins; it does not stop spending.
#   GCP_PROJECT_ID=... GCP_BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX infra/gcp/budget.sh
set -euo pipefail
cd "$(dirname "$0")"
. ./env.sh
: "${GCP_BILLING_ACCOUNT:?set GCP_BILLING_ACCOUNT to the billing account id}"
# The amount must be in the currency of the billing account: set BUDGET_AMOUNT for one that is not in USD.
gcloud billing budgets create --billing-account "$GCP_BILLING_ACCOUNT" --display-name agendai-monthly \
  --budget-amount "${BUDGET_AMOUNT:-10USD}" --filter-projects "projects/$GCP_PROJECT_ID" \
  --threshold-rule percent=0.5 --threshold-rule percent=0.9 --threshold-rule percent=1.0
