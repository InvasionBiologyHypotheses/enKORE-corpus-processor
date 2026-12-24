#!/usr/bin/env bash
# Validate oai_dc records against schemas/oai_dc.xsd with xmllint (issue #88).
# Zero-byte files are deletion markers for the OAI-PMH server and are skipped.
# Usage: scripts/xsd-validate.sh [file-or-directory ...]   (default: corpus/oai_pmh/oai_dc)
set -euo pipefail
cd "$(dirname "$0")/.."
targets=("$@")
[ ${#targets[@]} -eq 0 ] && targets=(corpus/oai_pmh/oai_dc)

list=$(mktemp)
trap 'rm -f "$list"' EXIT
find "${targets[@]}" -name '*.xml' -type f -size +0 -print0 > "$list"
count=$(tr -cd '\0' < "$list" | wc -c)
if [ "$count" -eq 0 ]; then
  echo "No non-empty records found."
  exit 0
fi
echo "Validating $count records against schemas/oai_dc.xsd"
out=$(mktemp)
trap 'rm -f "$list" "$out"' EXIT
status=0
xargs -0 -n 500 xmllint --noout --nonet --schema schemas/oai_dc.xsd < "$list" > "$out" 2>&1 || status=$?
grep -v ' validates$' "$out" || true
if [ "$status" -ne 0 ]; then
  echo "::error::Some records failed oai_dc schema validation (see above)."
fi
exit $status
