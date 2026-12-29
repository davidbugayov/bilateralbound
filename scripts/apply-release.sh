#!/bin/bash
# Runs inside the uploaded release on the VPS.
set -euo pipefail
case "$2" in
  dev) live=/var/www/dev.emdrbilateral.online; port=3003 ;;
  online) live=/var/www/emdrbilateral.online; port=8080 ;;
  ru) live=/var/www/emdrbilateral.ru; port=8081 ;;
  *) exit 2 ;;
esac
service="emdrbilateral-$2"
backup="$PWD/before-$2"
base="http://localhost:$port"
wait_idle() {
  local counts errors=0
  while true; do
    if counts=$(curl -fsS --max-time 5 "$base/api/analytics" | node -e '
      const c = JSON.parse(require("fs").readFileSync(0)).connections
      const values = [c.currentWsViewers, c.currentWsControllers]
      if (!values.every(Number.isSafeInteger)) process.exit(1)
      console.log(values.join(" "))'); then
      [[ "$counts" == "0 0" ]] && return 0
      errors=0
      echo "Waiting for zero participants on $service ($counts)"
    else
      errors=$((errors + 1))
      if (( errors >= 3 )); then
        echo "Cannot confirm participant counts for $service" >&2
        return 1
      fi
    fi
    sleep 15
  done
}
health() {
  local response
  for attempt in {1..30}; do
    if systemctl is-active --quiet "$service" &&
      response=$(curl -fsS --max-time 4 "$base/health") &&
      node -e '
        try {
          if (JSON.parse(require("fs").readFileSync(0)).status !== "ok") process.exit(1)
        } catch { process.exit(1) }' <<<"$response"
    then return 0; fi
    sleep 2
  done
  echo "Health check failed for $service" >&2
  return 1
}
# Only manage the runtime tree. The live ledger and host files stay in place.
sync_runtime() {
  local src=$1 dest=$2
  rsync -a --checksum --delete --exclude /server-core/data/ "$src/packages/" "$dest/packages/"
  rsync -a --checksum --delete "$src/node_modules/" "$dest/node_modules/"
  rsync -a "$src/package.json" "$src/package-lock.json" "$dest/"
}
case "$1" in
  backup)
    mkdir "$backup"
    cp -al "$live/node_modules" "$backup/"
    sync_runtime "$live" "$backup"
    ;;
  install)
    wait_idle
    touch "$backup/changed"
    sync_runtime "$PWD" "$live"
    wait_idle
    systemctl restart "$service"
    health
    ;;
  rollback)
    [[ -f "$backup/changed" ]] || exit 0
    echo "Restoring $service"
    if systemctl is-active --quiet "$service" && curl -fsS --max-time 5 "$base/health" >/dev/null; then wait_idle; fi
    sync_runtime "$backup" "$live"
    systemctl restart "$service"
    health
    ;;
  *) exit 2 ;;
esac
