#!/usr/bin/env bash
# Starts a throwaway server with two accounts of one provider and seeds one long thread.
set -euo pipefail
BASE=$1; PORT=$2; REPO=$(cd "$(dirname "$0")/../.." && pwd); NODE=$(command -v node)
mkdir -p "$BASE/userdata" "$BASE/ws/demo"
AGENT="$REPO/apps/server/scripts/dev-replay-agent.ts"
inst() { echo "\"$1\":{\"driver\":\"acpRegistry\",\"displayName\":\"$2\",\"enabled\":true,\"config\":{\"source\":\"local\",\"commandPath\":\"$NODE\",\"commandArgs\":[\"$AGENT\"]}}"; }
echo "{\"providerInstances\":{$(inst replayMohan Mohan),$(inst replayMaxx Maxx)}}" > "$BASE/userdata/settings.json"
(cd "$BASE/ws/demo" && git init -q -b main && echo demo > README.md && git add . && git -c user.name=x -c user.email=x@example.invalid commit -qm init)
cd "$REPO"
serve() {
T3CODE_TELEMETRY_ENABLED=false T3_DEV_REPLAY_MAX_DELAY_MS=10 node apps/server/src/bin.ts serve --host 127.0.0.1 --port "$PORT" --base-dir "$BASE" > "$BASE/server.log" 2>&1 &
echo $! > "$BASE/server.pid"
for _ in $(seq 60); do curl -fs "http://127.0.0.1:$PORT/.well-known/t3/environment" > "$BASE/env.json" && break; sleep 1; done
}
serve
t3() { node apps/server/src/bin.ts "$@" --base-dir "$BASE"; }
t3 project add "$BASE/ws/demo" --title demo || t3 project --help
for i in $(seq 20); do
  t3 thread start "$BASE/ws/demo" "Tidy the release notes" --title "Tidy the release notes and check that every link in them still opens on the website" --provider replayMohan --model showcase --wait --json > "$BASE/thread.json" 2> "$BASE/thread.err" && break; sleep 2
done
cat "$BASE/thread.json" "$BASE/thread.err"
THREAD=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).threadId' "$BASE/thread.json")
for i in 1 2 3; do t3 thread send "$THREAD" "And check step $i again" --wait --json > /dev/null; done
node -p 'const f=require("fs");encodeURIComponent(JSON.parse(f.readFileSync(process.argv[1]+"/env.json","utf8")).environmentId)+"/"+encodeURIComponent(JSON.parse(f.readFileSync(process.argv[1]+"/thread.json","utf8")).threadId)' "$BASE" > "$BASE/path"
# The replay agent reports no usage: give the thread a context reading, as Claude's threads have.
kill "$(cat "$BASE/server.pid")"; for _ in $(seq 20); do kill -0 "$(cat "$BASE/server.pid")" 2>/dev/null || break; sleep 1; done
sqlite3 "$BASE/userdata/statev2.sqlite" "update orchestration_v2_projection_provider_threads set payload_json=json_set(payload_json,'$.contextUsage',json('{\"usedTokens\":126400,\"maxTokens\":1000000,\"autoCompactThreshold\":336000,\"compactsAutomatically\":true,\"breakdown\":{\"systemPrompt\":3200,\"tools\":14800,\"mcp\":9100,\"rules\":6400,\"skills\":2900,\"subagents\":1200}}'));"
serve
t3 pair --ttl 1h | sed -n "s/^Pairing URL: //p" > "$BASE/pair"
test -s "$BASE/pair"
