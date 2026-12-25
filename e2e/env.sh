#!/bin/sh
# Manages the e2e environment (e2e/docker-compose.yml). Run from the repository root through npm:
#   npm run e2e:up      build the SPA, start everything
#   npm run e2e         run the Playwright tests against the running environment
#   npm run e2e:down    stop everything and delete its data
#   npm run e2e:ci      up, run the tests (extra arguments go to Playwright), down
#
# The SPA is built from the working tree; E2E_COMMIT (default: git HEAD) is the commit embedded in it. The backends
# run from PARTBOOK_IMAGE and PROCUREMENT_HUB_IMAGE, by default the images of the commits pinned in package.json
# (config.partbookOpenapi and config.procurementHubOpenapi).
set -eu

cd "$(dirname "$0")/.."
E2E_COMMIT="${E2E_COMMIT:-$(git rev-parse --verify --quiet HEAD 2>/dev/null || echo 0000000000000000000000000000000000000000)}"
PARTBOOK_IMAGE="${PARTBOOK_IMAGE:-ghcr.io/team6083/partbook:sha-$(node -p "require('./package.json').config.partbookOpenapi.slice(0, 7)")}"
PROCUREMENT_HUB_IMAGE="${PROCUREMENT_HUB_IMAGE:-ghcr.io/team6083/procurement-hub:sha-$(node -p "require('./package.json').config.procurementHubOpenapi.slice(0, 7)")}"
export E2E_COMMIT PARTBOOK_IMAGE PROCUREMENT_HUB_IMAGE

compose() {
  docker compose -f e2e/docker-compose.yml "$@"
}

up() {
  APP_COMMIT="$E2E_COMMIT" npm run build
  compose up -d --remove-orphans
}

down() {
  compose down -v --remove-orphans
}

cmd="${1:-}"
[ $# -gt 0 ] && shift
case "$cmd" in
  up) up ;;
  down) down ;;
  ci)
    trap down EXIT
    up
    npx playwright test "$@"
    ;;
  *)
    echo "usage: $0 up|down|ci [playwright args]" >&2
    exit 2
    ;;
esac
