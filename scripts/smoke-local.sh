#!/bin/bash
# Builds the app, starts it against a throwaway Postgres (docker-compose.test.yml)
# and runs the smoke suite against it. Everything it starts is stopped on exit.
set -u
cd "$(dirname "$0")/.."

PORT="${SMOKE_PORT:-3100}"
DB_URL="postgresql://admin:admin@localhost:5434/budget_manager_smoke?schema=public"
LOG="$(mktemp -t budget-manager-smoke.XXXXXX)"
SERVER_PID=""

cleanup() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null && wait "$SERVER_PID" 2>/dev/null
  npm run test:e2e:db:down >/dev/null 2>&1
}
trap cleanup EXIT

export ADMIN_API_KEY="smoke-admin-api-key-0123456789abcdef"
export BETTER_AUTH_SECRET="smoke-better-auth-secret-0123456789ab"

npm run test:e2e:db:up || exit 1
docker compose -f docker-compose.test.yml exec -T test-db \
  psql -U admin -d postgres -c 'CREATE DATABASE budget_manager_smoke' || exit 1
DATABASE_URL="$DB_URL" DATABASE_URL_UNPOOLED="$DB_URL" npx prisma migrate deploy || exit 1
npm run build || exit 1

DATABASE_URL="$DB_URL" PORT="$PORT" \
  EXPENSE_API_URL="http://localhost:4000" EXPENSE_API_KEY="smoke" \
  BETTER_AUTH_URL="http://localhost:3001" FRONTEND_ORIGIN="http://localhost:3001" \
  node dist/main >"$LOG" 2>&1 &
SERVER_PID=$!

for _ in $(seq 1 60); do
  curl -fs --max-time 5 "http://localhost:$PORT/health" >/dev/null 2>&1 && break
  kill -0 "$SERVER_PID" 2>/dev/null || { echo "server exited early"; cat "$LOG"; exit 1; }
  sleep 1
done
curl -fs --max-time 5 "http://localhost:$PORT/health" >/dev/null 2>&1 || { echo "server not ready"; cat "$LOG"; exit 1; }

SMOKE_BASE_URL="http://localhost:$PORT" SMOKE_ORIGIN="http://localhost:3001" npm run smoke
status=$?
[ $status -ne 0 ] && { echo "--- server log ---"; cat "$LOG"; }
exit $status
