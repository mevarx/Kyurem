#!/usr/bin/env bash
# Smoke the demo images and ClickHouse persistence on a disposable CI runner.
# Deliberately not a production-host or TLS test.
set -euo pipefail

[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_RUN_ID:-} =~ ^[0-9]+$ && ${GITHUB_RUN_ATTEMPT:-} =~ ^[0-9]+$ ]] || {
  echo 'This smoke check is for an isolated GitHub Actions runner.' >&2
  exit 2
}

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
project="kyurem-smoke-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
compose=(docker compose --project-name "$project" --file deploy/compose/docker-compose.yml)
export CLICKHOUSE_PASSWORD="$(openssl rand -hex 24)"
export KYUREM_MANAGEMENT_AUTH_TOKEN="$(openssl rand -hex 24)"
printf '::add-mask::%s\n' "$CLICKHOUSE_PASSWORD" "$KYUREM_MANAGEMENT_AUTH_TOKEN"

scratch="$(mktemp -d)"
cleanup() {
  local code=$?
  if ((code != 0)); then
    "${compose[@]}" ps >&2 || true
    "${compose[@]}" logs --no-color --tail 60 gateway dashboard otel-collector clickhouse >&2 || true
  fi
  "${compose[@]}" down --timeout 15 --volumes --remove-orphans || true
  rm -rf -- "$scratch"
}
trap cleanup EXIT

"${compose[@]}" config --quiet
"${compose[@]}" up --build --wait --wait-timeout 240 clickhouse otel-collector gateway dashboard go-echo go-upper

origin=http://127.0.0.1:3001
auth=(-H "Authorization: Bearer $KYUREM_MANAGEMENT_AUTH_TOKEN")
status="$(curl --silent --show-error --max-time 15 --dump-header "$scratch/headers" --output "$scratch/problem" \
  --write-out '%{http_code}' "$origin/api/v1/settings")"
[[ "$status" == 401 ]]
grep -qiE '^X-Content-Type-Options: nosniff[[:space:]]*$' "$scratch/headers"
grep -qiE '^X-Frame-Options: DENY[[:space:]]*$' "$scratch/headers"
grep -qiE '^Referrer-Policy: no-referrer[[:space:]]*$' "$scratch/headers"
curl --fail --silent --show-error --max-time 15 "$origin/" | grep -i 'Kyurem'
curl --fail --silent --show-error --max-time 15 "${auth[@]}" "$origin/api/v1/settings" \
  | jq -e '.storage.driver == "clickhouse"' >/dev/null
printf '%s\n' 'PASS: dashboard serves HTML and management auth, with security headers on 401'

"${compose[@]}" run --rm --build --no-deps demo-client
find_task() {
  curl --fail --silent --show-error --max-time 8 "${auth[@]}" "$origin/api/v1/tasks?limit=50" \
    | jq -er '.items[] | select(.status == "succeeded" or .status == "completed") | .task_id' \
    | sed -n '1p'
}
wait_for() {
  local attempts="$1"; shift
  local i
  for ((i=0; i<attempts; i++)); do
    if "$@"; then return 0; fi
    sleep 2
  done
  return 1
}
task_id="$(wait_for 40 find_task)"
[[ "$task_id" =~ ^[a-zA-Z0-9_-]+$ ]]
read_task() {
  curl --fail --silent --show-error --max-time 8 "${auth[@]}" "$origin/api/v1/tasks/$task_id" \
    | jq -e --arg id "$task_id" '.task.task_id == $id and (.spans | length >= 2)' >/dev/null
}
wait_for 25 read_task
printf '%s\n' 'PASS: chained task and multiple spans are queryable through ClickHouse'

"${compose[@]}" restart clickhouse gateway
# Nginx may still hold connections while the gateway returns; poll through it.
wait_for 45 read_task
printf '%s\n' 'PASS: same task and spans survived ClickHouse and gateway restart'
