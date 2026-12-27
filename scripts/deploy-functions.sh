#!/usr/bin/env bash
set -euo pipefail

# Deploys all 8 Edubridge Supabase Edge Functions and ensures the 2 required secrets are set.
# Usage:
#   ./scripts/deploy-functions.sh <PROJECT_REF> [ALLOWED_ORIGINS]
# Example:
#   ./scripts/deploy-functions.sh abcdefghijklmnop https://portal.myschool.edu.ng

PROJECT_REF="${1:-${SUPABASE_PROJECT_REF:-}}"
ALLOWED_ORIGINS_ARG="${2:-${ALLOWED_ORIGINS:-}}"

if ! command -v supabase >/dev/null 2>&1; then
  echo "Error: Supabase CLI is not installed. Install it from https://supabase.com/docs/guides/cli" >&2
  exit 1
fi

if [[ -z "$PROJECT_REF" ]]; then
  read -r -p "Enter your Supabase Project Ref: " PROJECT_REF
fi

if [[ -z "$PROJECT_REF" ]]; then
  echo "Error: Project Ref is required." >&2
  exit 1
fi

echo "==> Checking Supabase login..."
supabase projects list >/dev/null 2>&1 || supabase login

echo "==> Checking required Edge Function secrets..."
EXISTING_SECRETS="$(supabase secrets list --project-ref "$PROJECT_REF" 2>/dev/null || true)"

if ! echo "$EXISTING_SECRETS" | grep -q "^ALLOWED_ORIGINS[[:space:]]"; then
  if [[ -z "$ALLOWED_ORIGINS_ARG" ]]; then
    read -r -p "ALLOWED_ORIGINS (e.g. https://portal.myschool.edu.ng): " ALLOWED_ORIGINS_ARG
  fi
  if [[ -n "$ALLOWED_ORIGINS_ARG" ]]; then
    supabase secrets set --project-ref "$PROJECT_REF" "ALLOWED_ORIGINS=$ALLOWED_ORIGINS_ARG"
  else
    echo "Warning: ALLOWED_ORIGINS not set yet. Set it with: supabase secrets set --project-ref $PROJECT_REF ALLOWED_ORIGINS=https://your-domain"
  fi
else
  echo "    ALLOWED_ORIGINS is already set."
fi

if ! echo "$EXISTING_SECRETS" | grep -q "^PAYMENT_KEYS_ENCRYPTION_SECRET[[:space:]]"; then
  if [[ -n "${PAYMENT_KEYS_ENCRYPTION_SECRET:-}" ]]; then
    supabase secrets set --project-ref "$PROJECT_REF" "PAYMENT_KEYS_ENCRYPTION_SECRET=$PAYMENT_KEYS_ENCRYPTION_SECRET"
  elif command -v openssl >/dev/null 2>&1; then
    GENERATED_SECRET="$(openssl rand -base64 32)"
    echo "    Generating and storing PAYMENT_KEYS_ENCRYPTION_SECRET..."
    supabase secrets set --project-ref "$PROJECT_REF" "PAYMENT_KEYS_ENCRYPTION_SECRET=$GENERATED_SECRET"
  else
    echo "Warning: PAYMENT_KEYS_ENCRYPTION_SECRET not set. Provide a random 32-byte value via supabase secrets set."
  fi
else
  echo "    PAYMENT_KEYS_ENCRYPTION_SECRET is already set."
fi

echo "==> Deploying 10 Edge Functions to $PROJECT_REF..."
supabase functions deploy provision-school-user --project-ref "$PROJECT_REF"
supabase functions deploy verify-flutterwave-payment --project-ref "$PROJECT_REF"
supabase functions deploy flutterwave-webhook --project-ref "$PROJECT_REF" --no-verify-jwt
supabase functions deploy save-payment-settings --project-ref "$PROJECT_REF"
supabase functions deploy dispatch-notification --project-ref "$PROJECT_REF"
supabase functions deploy send-push --project-ref "$PROJECT_REF" --no-verify-jwt
supabase functions deploy record-subscription-payment --project-ref "$PROJECT_REF"
supabase functions deploy bootstrap-platform-owner --project-ref "$PROJECT_REF" --no-verify-jwt
supabase functions deploy accept-parent-invitation --project-ref "$PROJECT_REF" --no-verify-jwt
supabase functions deploy ai-assist --project-ref "$PROJECT_REF"

echo "==> Done. All 10 Edge Functions are deployed."
echo "==> Reminder: set PLATFORM_OWNER_EMAIL before using /platform setup:"
echo "    supabase secrets set --project-ref $PROJECT_REF PLATFORM_OWNER_EMAIL=you@yourdomain.com"
echo "==> Reminder: set GEMINI_API_KEY to enable AI lesson plans and timetable planning:"
echo "    supabase secrets set --project-ref $PROJECT_REF GEMINI_API_KEY=your-gemini-api-key"
