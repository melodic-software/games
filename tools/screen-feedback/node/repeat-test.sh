#!/usr/bin/env bash
set -u
folder=$1 file=$2 pattern=$3 copies=$4 limit=$5
out=$(mktemp -d)
cd "$folder" || exit 2
repeat() {
  local count=0 log
  while ((SECONDS < limit)); do
    log="$out/$1-$count.log"
    if node --test --test-reporter=spec --test-name-pattern="$pattern" "$file" >"$log" 2>&1; then
      if grep -qE '^ℹ pass [1-9]' "$log"; then mv "$log" "$log.passed"; else mv "$log" "$log.empty"; fi
    else
      mv "$log" "$log.failed"
    fi
    count=$((count + 1))
  done
}
for copy in $(seq "$copies"); do repeat "$copy" & done
wait
shopt -s nullglob
passed=("$out"/*.passed) failed=("$out"/*.failed) empty=("$out"/*.empty)
echo "RESULT $file | $pattern | failed ${#failed[@]} of $((${#failed[@]} + ${#passed[@]})) | without a test ${#empty[@]} | cores $(nproc) copies $copies"
cat "${passed[@]}" "${failed[@]}" /dev/null | grep -E '^SEEN (load|folds)' | sort | uniq -c | sort -rn | head -40 | cut -c1-900
cat "${passed[@]}" "${failed[@]}" /dev/null | grep -E '^[✖✔] ' | sed -E 's/ \([0-9.]+ms\)$//' | sort | uniq -c | sort -rn | sed 's/^/COUNT /' | head -60
cat "${failed[@]}" /dev/null | grep -cE 'test timed out' | sed 's/^/TIMEDOUT /'
for log in "${failed[@]:0:6}"; do
  grep -E 'pw:protocol' "$log" | grep -vE 'dispatchMouse|Runtime.callFunctionOn' | tail -60 | cut -c1-420
  echo "FAILED $log"
  grep -E '^SEEN' "$log" | head -40
  sed -n '/failing tests/,$p' "$log" | head -45
done
