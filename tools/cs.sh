#!/usr/bin/env bash
# Run heavy work (test suites, the explorer, browsers) in the GitHub Codespace `clipestry-dev` instead of this laptop.
#   tools/cs.sh setup            install dependencies there (once)
#   tools/cs.sh run '<command>'  copy the working tree over, then run the command in the repo folder there (output comes back)
#   tools/cs.sh get <remote-path> <local-path>   copy a file back (for example an explorer result)
# Examples:  tools/cs.sh run '.venv/bin/python -m pytest -q backend/tests'
#            tools/cs.sh run 'cd frontend && npx vitest run && npx playwright test'
set -uo pipefail
cd "$(dirname "$0")/.."
CS=$(timeout 30 gh codespace list --json name,displayName -q '.[] | select(.displayName=="clipestry-dev") | .name' </dev/null | head -1)
[ -z "$CS" ] && { echo "no codespace named clipestry-dev"; exit 2; }
R=/workspaces/clipestry
ssh_() { timeout "${CS_TIMEOUT:-1500}" gh codespace ssh -c "$CS" -- "$@"; }
sync_() {
  tar czf - --exclude=node_modules --exclude=.venv --exclude=.git --exclude=data --exclude=demo-video --exclude=frontend/dist --exclude=test-results --exclude=.claude --exclude=.env --exclude=".env.*" \
    --exclude=public/generated_assets . | ssh_ "mkdir -p $R && cd $R && tar xzf -"
}
case "${1:-}" in
  setup)
    sync_
    ssh_ "cd $R && (test -d .venv || python3 -m venv .venv) && .venv/bin/pip install -q -r requirements.txt -r requirements-dev.txt && cd frontend && npm install --silent && npx playwright install --with-deps chromium >/dev/null 2>&1; cd $R/tools && npm install --silent >/dev/null 2>&1; echo setup-done" </dev/null;;
  run) sync_ && ssh_ "cd $R && export CLIPESTRY_TOOL=1 && $2" </dev/null;;
  get) ssh_ "cat $2" </dev/null > "$3";;
  *) sed -n 2,9p "$0"; exit 1;;
esac
