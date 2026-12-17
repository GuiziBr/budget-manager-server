#!/bin/bash
# Runs an integration-test npm script against the throwaway Postgres from
# docker-compose.test.yml, then removes it. Usage: e2e-local.sh <npm-script>
set -u
script="${1:-test:e2e}"
export DATABASE_URL_TEST="postgresql://admin:admin@localhost:5434/budget_manager_test?schema=public"

npm run test:e2e:db:up || exit 1
npm run "$script"
status=$?
npm run test:e2e:db:down
exit $status
