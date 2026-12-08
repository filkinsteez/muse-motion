#!/usr/bin/env bash
# Turnkey Vercel cloud provisioning script for Muse Studio.
# Prerequisites: `npx vercel login` (run once in your browser).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VC="${VERCEL_BIN:-npx --yes vercel@latest}"

echo "[muse:provision] Checking Vercel authentication..."
if ! $VC whoami >/dev/null 2>&1; then
  echo "You are not logged in to Vercel CLI."
  echo "Run: npx vercel login"
  exit 1
fi

echo "[muse:provision] Linking Vercel project..."
if [ ! -f ".vercel/project.json" ]; then
  $VC link --yes
fi

echo "[muse:provision] Provisioning Neon Postgres via Vercel Marketplace..."
$VC integration add neon --no-claim || true

echo "[muse:provision] Provisioning Private Vercel Blob store..."
$VC blob create-store muse-studio --access private || true

generate_secret() {
  node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
}

set_env_if_missing() {
  local name="$1"
  local value="$2"
  if ! $VC env ls 2>/dev/null | grep -qE "^[[:space:]]*${name}[[:space:]]"; then
    echo "[muse:provision] Setting ${name} in Vercel environments..."
    printf "%s" "$value" | $VC env add "$name" production
    printf "%s" "$value" | $VC env add "$name" preview
    printf "%s" "$value" | $VC env add "$name" development
  else
    echo "[muse:provision] ${name} already configured."
  fi
}

set_env_if_missing "BETTER_AUTH_SECRET" "$(generate_secret)"
set_env_if_missing "MUSE_MCP_AUTH_TOKEN" "muse_$(generate_secret)"
set_env_if_missing "MUSE_INTERNAL_WORKER_SECRET" "$(generate_secret)"
set_env_if_missing "VERCEL_SUPPORT_LARGE_FUNCTIONS" "1"

echo "[muse:provision] Pulling environment variables to .env.local..."
$VC env pull .env.local --yes

echo "[muse:provision] Applying Postgres schema..."
npm run db:migrate

echo "[muse:provision] Running Better Auth database migrations..."
npm run auth:migrate

echo "[muse:provision] Seeding templates and private Blob assets..."
npm run cloud:seed

echo "[muse:provision] Done! Next steps:"
echo "  1. Build the pre-baked cloud render snapshot (zero local Docker required):"
echo "     npm run build && npm run sandbox:snapshot"
echo "  2. Set MUSE_SANDBOX_SNAPSHOT_ID in Vercel env vars (Production + Preview)."
echo "  3. Deploy: npx --yes vercel@latest --prod"
