#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
case "$1" in
  dev) branch=main; sites=(dev) ;;
  prod) branch=stable; sites=(online ru) ;;
  *) exit 2 ;;
esac
sha=$(git rev-parse HEAD)
published=$(git ls-remote --exit-code origin "refs/heads/$branch" | cut -f1)
if [[ "$published" != "$sha" ]]; then
  echo "HEAD must match published $branch" >&2
  exit 1
fi
git diff --exit-code --quiet HEAD -- scripts
host=root@144.31.254.153
options=(-o BatchMode=yes -o ConnectTimeout=15)
if [[ -f "$HOME/.ssh/id_rsa_emdr" ]]; then
  options+=(-i "$HOME/.ssh/id_rsa_emdr")
fi
remote() {
  ssh "${options[@]}" "$host" "$@"
}

stage=$(remote 'mktemp -d /var/tmp/bilateral.XXXXXXXX')
[[ "$stage" =~ ^/var/tmp/bilateral\.[a-zA-Z0-9]{8}$ ]] || exit 1
echo "Deploying $sha from $branch via $stage"
apply() {
  remote "cd $stage && bash scripts/apply-release.sh $1 $2"
}
started=()
finish() {
  result=$?
  trap - EXIT
  if (( result != 0 )); then
    failed=0
    for ((i=${#started[@]}-1; i>=0; i--)); do
      apply rollback "${started[i]}" || failed=1
    done
    if (( failed )); then
      echo "Rollback needs attention, keeping backups and lock: $stage" >&2
      exit 1
    fi
  fi
  remote "if [ -f $stage/locked ]; then rmdir /var/tmp/bilateral-deploy.lock; fi && find $stage -depth -delete"
  exit "$result"
}
trap finish EXIT
remote "mkdir /var/tmp/bilateral-deploy.lock && touch $stage/locked"
git archive "$sha" | gzip | remote "tar xzf - -C $stage"
remote "cd $stage && npm ci --ignore-scripts --no-audit --no-fund && npm run build:prod && npm prune --omit=dev --ignore-scripts --no-audit --no-fund"
for site in "${sites[@]}"; do
  case "$site" in
    dev) domain=dev.emdrbilateral.online ;;
    online) domain=emdrbilateral.online ;;
    ru) domain=emdrbilateral.ru ;;
  esac
  apply backup "$site"
  started+=("$site")
  apply install "$site"
  curl -fsS --max-time 15 "https://$domain/health" | node -e '
    if (JSON.parse(require("fs").readFileSync(0)).status !== "ok") process.exit(1)'
  node scripts/e2e/test-session-recovery.js "https://$domain"
done
