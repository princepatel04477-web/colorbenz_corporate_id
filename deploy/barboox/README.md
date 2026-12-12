# barboox: Supabase tunnel for Colorbenz ID Cards

Same setup as School Store (`supabase/store-api/` there):

1. `cloudflared` runs a quick tunnel to this project's Supabase API and restarts by itself. It goes through a
   small nginx gate (`gate.conf`) that only lets `/auth/v1`, `/rest/v1` and `/storage/v1` through.
2. Every minute a timer reads the tunnel's current `*.trycloudflare.com` address and, when it changes,
   POSTs it to the Worker's `/api/origin` (stored in Worker KV `sb_origin`).
3. The Worker always uses the address in KV. The random address changing never breaks the app,
   and users stay signed in.

Supabase Studio is never exposed. Port 8400 also serves Studio at `/`, so never point a tunnel straight at 8400.

## Install (once, on barboox)

```sh
sudo mkdir -p /opt/colorbenz-id-tunnel
sudo cp docker-compose.yml gate.conf register-origin.sh /opt/colorbenz-id-tunnel/
sudo chmod +x /opt/colorbenz-id-tunnel/register-origin.sh

# Secrets (never in git):
#   anon.key        = the project's anon key (Studio > Settings > API, or .env of the Supabase stack)
#   register.secret = the same value as the Worker secret REGISTER_SECRET
sudo sh -c 'printf %s "<anon key>" > /opt/colorbenz-id-tunnel/anon.key'
sudo sh -c 'printf %s "<register secret>" > /opt/colorbenz-id-tunnel/register.secret'
sudo chmod 600 /opt/colorbenz-id-tunnel/*.key /opt/colorbenz-id-tunnel/*.secret

cd /opt/colorbenz-id-tunnel && sudo docker compose up -d

sudo cp colorbenz-id-register.service colorbenz-id-register.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now colorbenz-id-register.timer
```

## Check

```sh
curl -s http://127.0.0.1:20242/quicktunnel        # current tunnel address
sudo /opt/colorbenz-id-tunnel/register-origin.sh  # "registered https://....trycloudflare.com"
journalctl -u colorbenz-id-register -n 20
```

Then open `https://colorbenz-id-cards.colorbenz.workers.dev/api/health` and look for `"reachable": true`.
