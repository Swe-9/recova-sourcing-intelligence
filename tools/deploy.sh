#!/bin/sh
# Deploy to Vercel and copy the company assistant key from .env.local into the project's environment variables.
# First run asks you to log in to Vercel and to link/create the project.   Usage:  sh tools/deploy.sh
set -e
cd "$(dirname "$0")/.."
[ -f .env.local ] || { echo ".env.local not found - copy .env.example and add GEMINI_API_KEY"; exit 1; }
set -a; . ./.env.local; set +a
[ -n "$GEMINI_API_KEY" ] || { echo "GEMINI_API_KEY is empty in .env.local"; exit 1; }

npx --yes vercel@latest link
for ENV in production preview; do
  for NAME in GEMINI_API_KEY GEMINI_MODEL GEMINI_FALLBACK_MODELS ACCESS_CODE; do
    VALUE=$(eval echo "\${$NAME:-}")
    [ -n "$VALUE" ] || continue
    npx --yes vercel@latest env rm "$NAME" "$ENV" --yes >/dev/null 2>&1 || true
    printf %s "$VALUE" | npx --yes vercel@latest env add "$NAME" "$ENV" >/dev/null
    echo "Set $NAME for $ENV"
  done
done
npx --yes vercel@latest deploy --prod
