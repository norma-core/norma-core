#!/usr/bin/env bash
# `npm audit signatures`, keeping what it takes to say why it failed, and
# getting past the one fault of npm's registry that is not in our dependencies.
#
# The check asks npm's registry, live, for every installed package's signatures
# and attestations, and Sigstore's TUF repository for npm's signing keys.
#
# npm's CDN keeps each version's attestations for a year (max-age=31557600),
# while the registry's first answer is not always its last: a copy taken in the
# seconds after a release lacks npm's own publish attestation, the one signed
# with npm's key ("has attestations but no corresponding public key(s)"; npm
# 11.11 and later accept such a copy on its build provenance, npm 10 does not),
# and from late November 2026 some answers were a 200 whose body was "OK" ("invalid
# json response body"). Each CDN location keeps whatever it took first, and
# runners reach different locations, so the same lockfile passes or fails by
# where the runner lands (npm/cli#10300, npm/cli#10368). registry.npmjs.com is
# the same registry, and the CDN does not cache its attestations.
#
# So where the check fails with one of those two errors on an attestations
# answer, it is run again, whole, against registry.npmjs.com
# (NPM_SIGNATURES_FALLBACK names another). Sigstore's TUF repository has no keys
# for that host, and npm takes them from the registry itself: the step first
# compares them with the keys TUF gives for registry.npmjs.org, and runs the
# check again only where they are the same. A package that fails there fails
# the step, as it would have.
#
# npm says only its last error, and its debug log, which holds every request
# with its status, goes with the machine. So npm's debug log is kept in
# NPM_SIGNATURES_LOGS (the workflow uploads it where the check failed, or was
# run again), and where the check fails this prints:
# - the requests that did not answer 200, and the end of the log;
# - the answers the error names as npm was given them, read back from npm's
#   cache with the headers npm keeps of them (type, date, caching), and for
#   attestations the key each signature names; the bodies are kept beside the
#   log, with npm's copy of the signing keys from Sigstore;
# - how the same addresses, and npm's signing keys, answer when asked again,
#   with the headers that say which server and which cache answered (npm keeps
#   none of those).
# The check itself is npm's, unchanged.
set -uo pipefail

logs="${NPM_SIGNATURES_LOGS:-${RUNNER_TEMP:-/tmp}/npm-signatures-logs}"
mkdir -p "$logs"
registry="$(npm config get registry)"
registry="${registry%/}"
# A cache of its own, so the answers npm was given are where this looks for
# them (npm will not say where its own cache is).
cache="${NPM_SIGNATURES_CACHE:-${RUNNER_TEMP:-/tmp}/npm-signatures-cache}"
# Where the check is run again on the CDN's fault: npm's own registry, uncached.
fallback="${NPM_SIGNATURES_FALLBACK:-}"
if [ -z "$fallback" ] && [ "$registry" = "https://registry.npmjs.org" ]; then
  fallback="https://registry.npmjs.com"
fi
fallback="${fallback%/}"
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

# The CDN's fault, and nothing else, is checked again: an attestations answer
# that is not JSON, or attestations npm finds none of its keys for.
fault=""
if grep -qF "invalid json response body at $registry/-/npm/v1/attestations/" "$said"; then
  fault="an attestations answer that is not JSON"
elif grep -qF 'has attestations but no corresponding public key(s) can be found' "$said"; then
  fault="attestations without npm's publish attestation"
fi
if [ -z "$fault" ] || [ -z "$fallback" ]; then
  exit "$status"
fi

echo "::group::npm's signing keys at $fallback, against those Sigstore's TUF repository gives for registry.npmjs.org"
node - "$(npm root -g)/npm/node_modules/@sigstore/tuf" "$cache/_tuf" "$fallback" <<'EOF'
const [tufAt, tufCache, fallback] = process.argv.slice(2);
const { initTUF } = require(tufAt);
// Each key as npm reads it, from either place: its id, the key, and when it stops being good.
const asRead = (keys) =>
  [...new Set(keys.map(({ keyid, key, expires }) => JSON.stringify([keyid, key, expires ? new Date(expires).toISOString() : null])))].sort();
(async () => {
  const tuf = await initTUF({ cachePath: tufCache });
  const trusted = asRead(
    JSON.parse(await tuf.getTarget('registry.npmjs.org/keys.json')).keys.map((k) => ({ keyid: k.keyId, key: k.publicKey.rawBytes, expires: k.publicKey.validFor.end })),
  );
  const response = await fetch(`${fallback}/-/npm/v1/keys`);
  if (!response.ok) {
    throw new Error(`${fallback}/-/npm/v1/keys answered ${response.status}`);
  }
  const given = asRead((await response.json()).keys);
  for (const [where, keys] of [['TUF', trusted], [fallback, given]]) {
    console.log(`${where}: ${keys.map((k) => { const [id, , expires] = JSON.parse(k); return `${id} (${expires ? `until ${expires}` : 'no end date'})`; }).join(', ')}`);
  }
  if (JSON.stringify(trusted) !== JSON.stringify(given)) {
    console.log('not the same keys: the check is not run again');
    process.exit(1);
  }
  console.log('the same keys');
})().catch((error) => {
  console.log(`the keys could not be compared, and the check is not run again: ${error.message}`);
  process.exit(1);
});
EOF
same=$?
echo "::endgroup::"
if [ "$same" -ne 0 ]; then
  exit "$status"
fi

echo "::warning title=npm's CDN::The CDN in front of $registry gave $fault (above; npm/cli#10300, npm/cli#10368). Every package is checked again against $fallback."
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "again=$fallback" >> "$GITHUB_OUTPUT"
fi
again="$logs/audit-signatures-again.out"
npm audit signatures --cache "$cache" --logs-dir "$logs" --registry="$fallback" 2>&1 | tee "$again"
status=${PIPESTATUS[0]}
if [ "$status" -eq 0 ]; then
  echo "Every package's signatures and attestations verified against $fallback, with npm's keys as Sigstore's TUF repository gives them."
fi
exit "$status"
