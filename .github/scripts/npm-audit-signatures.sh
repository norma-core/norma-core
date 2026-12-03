#!/usr/bin/env bash
# `npm audit signatures`, keeping what it takes to say why it failed.
#
# The check asks npm's registry, live, for every installed package's signatures
# and attestations, and Sigstore's TUF CDN for npm's signing keys. On CI it has
# failed on answers no later run could reproduce: a 200 whose body was "OK"
# where the attestations' JSON was due, and attestations that named no key npm
# had been given. npm says only its last error, and its debug log, which holds
# every request with its status, goes with the machine.
#
# So npm's debug log is kept in NPM_SIGNATURES_LOGS (the workflow uploads it
# where the check fails), and where the check fails this prints:
# - the requests that did not answer 200, and the end of the log;
# - the answers the error names as npm was given them, read back from npm's
#   cache with the headers npm keeps of them (type, date, caching), and for
#   attestations the key each signature names; the bodies are kept beside the
#   log, with npm's copy of the signing keys from Sigstore;
# - how the same addresses, and npm's signing keys, answer when asked again,
#   with the headers that say which server and which cache answered (npm keeps
#   none of those).
# The check itself is npm's, unchanged: it fails where npm's does.
set -uo pipefail

logs="${NPM_SIGNATURES_LOGS:-${RUNNER_TEMP:-/tmp}/npm-signatures-logs}"
mkdir -p "$logs"
registry="$(npm config get registry)"
registry="${registry%/}"
# A cache of its own, so the answers npm was given are where this looks for
# them (npm will not say where its own cache is).
cache="${NPM_SIGNATURES_CACHE:-${RUNNER_TEMP:-/tmp}/npm-signatures-cache}"
echo "node $(node --version), npm $(npm --version), registry $registry"

said="$logs/audit-signatures.out"
npm audit signatures --cache "$cache" --logs-dir "$logs" 2>&1 | tee "$said"
status=${PIPESTATUS[0]}
if [ "$status" -eq 0 ]; then
  exit 0
fi

# The addresses the error names: an answer that was not JSON names its own; a
# package whose attestations named no key npm had names itself, as name@version.
named="$logs/named-addresses.txt"
{
  grep -oE 'response body at [^ ]+' "$said" | sed 's/^response body at //'
  grep -oE 'error (@[^/ ]+/)?[^@ /]+@[0-9][^ ]* has ' "$said" | sed -E 's/^error //; s/ has $//' | while read -r spec; do
    echo "$registry/-/npm/v1/attestations/${spec/\//%2f}"
  done
} | sort -u > "$named"

log="$(ls -t "$logs"/*-debug-0.log 2>/dev/null | head -n 1)"
if [ -n "$log" ]; then
  echo "::group::npm's requests that did not answer 200, of $(grep -c 'http fetch' "$log" || true)"
  grep 'http fetch' "$log" | grep -v ' 200 ' || echo "(none)"
  echo "::endgroup::"
  echo "::group::the end of npm's debug log"
  tail -n 40 "$log"
  echo "::endgroup::"
fi

echo "::group::the answers the error names, as npm was given them (from its cache)"
mkdir -p "$logs/answers"
node - "$(npm root -g)/npm/node_modules/cacache" "$cache/_cacache" "$logs/answers" "$named" <<'EOF' || true
const fs = require('node:fs');
const path = require('node:path');
const [cacacheAt, cacheDir, keepIn, namedAt] = process.argv.slice(2);
const cacache = require(cacacheAt);
const wanted = fs.readFileSync(namedAt, 'utf8').split('\n').filter(Boolean);
(async () => {
  const entries = Object.values(await cacache.ls(cacheDir));
  for (const url of wanted) {
    const entry = entries.find((e) => e.key === `make-fetch-happen:request-cache:${url}`);
    console.log(`--- ${url}`);
    if (!entry) {
      console.log('not in npm\'s cache: npm kept no copy of this answer');
      continue;
    }
    const { data } = await cacache.get(cacheDir, entry.key);
    console.log(`answered ${new Date(entry.time).toISOString()}, ${data.length} bytes`);
    for (const [name, value] of Object.entries(entry.metadata?.resHeaders ?? {})) {
      console.log(`${name}: ${value}`);
    }
    console.log(`body begins: ${data.toString('utf8', 0, 200).replace(/\n/g, ' ')}`);
    fs.writeFileSync(path.join(keepIn, url.replace(/^https?:\/\//, '').replace(/[^A-Za-z0-9@.-]+/g, '_')), data);
    try {
      for (const { predicateType, bundle } of JSON.parse(data).attestations ?? []) {
        console.log(`attestation ${predicateType}: keyid ${JSON.stringify(bundle?.dsseEnvelope?.signatures?.[0]?.keyid ?? null)}`);
      }
    } catch {
      console.log('(the body is not JSON)');
    }
  }
})();
EOF
# npm's copy of its signing keys, as Sigstore's TUF repository gave them.
if [ -d "$cache/_tuf" ]; then
  cp -R "$cache/_tuf" "$logs/tuf"
fi
echo "::endgroup::"

# How an address answers now: the status, the headers that say which server
# answered and whether from a cache, and how the body begins.
ask() {
  local url="$1" headers body
  headers="$(mktemp)"
  body="$(mktemp)"
  echo "--- GET $url"
  if curl -sS --max-time 20 -D "$headers" -o "$body" "$url"; then
    tr -d '\r' < "$headers" | grep -iE '^(HTTP/|content-type|content-length|age|date|server|via|cf-ray|cf-cache-status|x-cache|x-served-by|x-amz-cf-pop|x-amz-cf-id|npm-notice):?' || true
    echo "body: $(wc -c < "$body" | tr -d ' ') bytes, beginning: $(head -c 200 "$body" | tr '\n' ' ')"
  fi
  rm -f "$headers" "$body"
}

echo "::group::the same addresses, and npm's signing keys, asked again now"
while read -r url; do
  ask "$url"
done < "$named"
ask "$registry/-/npm/v1/keys"
ask "https://tuf-repo-cdn.sigstore.dev/timestamp.json"
echo "::endgroup::"
echo "npm's debug log: ${log:-none was written}; everything is in $logs"
exit "$status"
