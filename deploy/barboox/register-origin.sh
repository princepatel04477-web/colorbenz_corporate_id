#!/bin/sh
# Tells the Colorbenz ID Cards Worker where the Supabase tunnel is (KV "sb_origin").
# Same as School Store's store-api-register.sh: registers when the quick-tunnel
# address changes, and once an hour anyway (KV writes are limited).
D=/opt/colorbenz-id-tunnel
STATE=/var/lib/colorbenz-id-register
WORKER=https://colorbenz-id-cards.colorbenz.workers.dev
mkdir -p "$STATE"
host=$(curl -s --max-time 5 http://127.0.0.1:20242/quicktunnel | grep -oE '[a-z0-9-]+\.trycloudflare\.com' | head -1)
[ -n "$host" ] || { echo "no tunnel address yet"; exit 0; }
origin="https://$host"
last=$(cat "$STATE/last" 2>/dev/null || true)
if [ "$origin" = "$last" ] && [ -n "$(find "$STATE/last" -mmin -60 2>/dev/null)" ]; then exit 0; fi
# The tunnel must answer before the Worker is pointed at it.
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -H "apikey: $(cat $D/anon.key)" "$origin/auth/v1/health")
[ "$code" = 200 ] || { echo "tunnel $origin not answering yet ($code)"; exit 0; }
res=$(curl -s --max-time 30 -X POST "$WORKER/api/origin" \
  -H "x-register-secret: $(cat $D/register.secret)" -H 'content-type: application/json' \
  -d "{\"origin\":\"$origin\"}")
case "$res" in
  *'"target":"supabase"'*) echo "$origin" > "$STATE/last"; echo "registered $origin";;
  *) echo "register refused: $(printf %s "$res" | tr '\n' ' ' | cut -c1-120)";;
esac
