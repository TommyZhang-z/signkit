#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
envfile=.env.docker
if [ ! -f "$envfile" ]; then
  port=${SIGNKIT_PORT:-3000}
  case "$port" in ""|*[!0-9]*) exit 1;; esac
  origin=${APP_URL:-http://localhost:$port}
  case "$origin" in
    https://*|http://localhost:*|http://127.0.0.1:*) ;;
    *) echo "Use an HTTPS public origin or localhost" >&2; exit 1;;
  esac
  printf '%s\n' "$origin" | grep -Eq '^https?://[a-zA-Z0-9.-]+(:[0-9]+)?$' || exit 1
  (
    set -C
    printf 'APP_URL=%s\nSIGNKIT_PORT=%s\n' "$origin" "$port"
    for name in SIGNKIT_OWNER_KEY SIGNKIT_SIGNING_KEY SIGNKIT_MCP_KEY SIGNKIT_SERVICE_KEY; do
      key=$(openssl rand -hex 32)
      printf '%s=%s\n' "$name" "$key"
    done
  ) > "$envfile"
fi
unset SIGNKIT_OWNER_KEY SIGNKIT_SERVICE_KEY SIGNKIT_MCP_KEY SIGNKIT_SIGNING_KEY SIGNKIT_PORT APP_URL
compose() { docker compose --env-file "$envfile" "$@"; }
compose build app
compose up -d --wait backend
compose exec -T backend ./generate_admin_key.sh | compose run --rm --no-deps -T app sh -ec '
  read -r CONVEX_SELF_HOSTED_ADMIN_KEY
  test -n "$CONVEX_SELF_HOSTED_ADMIN_KEY"
  export CONVEX_SELF_HOSTED_ADMIN_KEY CONVEX_SELF_HOSTED_URL=$CONVEX_INTERNAL_URL
  node scripts/sync-backend.mjs
  ./node_modules/.bin/convex deploy -y
'
compose up -d --wait app
echo "Open $(sed -n 's/^APP_URL=//p' "$envfile") and sign in with SIGNKIT_OWNER_KEY from $envfile. Keep this file private."
