// Sends the app's secrets from .env.local to the Cloudflare Worker.
// REGISTER_SECRET and WORKER_CRON_SECRET are just long random passwords, so
// they are created here the first time and saved in .env.local (not in git).
// Values are never printed.
//
//   npm run secrets:cf               create what is missing, then send
//   npm run secrets:cf -- --dry-run  show what would happen, change nothing
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const ENV_FILE = process.env.SECRETS_ENV_FILE || ".env.local";
const FROM_SUPABASE = ["SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"];
const GENERATED = ["REGISTER_SECRET", "WORKER_CRON_SECRET"];
const TRIES = 10;
const dryRun = process.argv.includes("--dry-run");

if (!existsSync(ENV_FILE)) {
  console.error(`${ENV_FILE} not found. Copy .env.example to .env.local and fill it in first.`);
  process.exit(1);
}
let text = readFileSync(ENV_FILE, "utf8");
const nl = text.includes("\r\n") ? "\r\n" : "\n";
const read = (name) => {
  const m = text.match(new RegExp(`^${name}=[ \\t]*(.*?)[ \\t]*$`, "m"));
  return m ? m[1].replace(/\r$/, "").replace(/^(["'])(.*)\1$/, "$2") : "";
};

const missing = FROM_SUPABASE.filter((name) => read(name).length < 20);
if (missing.length) {
  console.error(`Missing in ${ENV_FILE}: ${missing.join(", ")}`);
  process.exit(1);
}

const created = [];
for (const name of GENERATED) {
  if (read(name)) continue;
  const line = `${name}=${randomBytes(32).toString("hex")}`;
  const existing = new RegExp(`^${name}=.*$`, "m");
  text = existing.test(text) ? text.replace(existing, line) : text.replace(/\s*$/, nl) + line + nl;
  created.push(name);
}

const secrets = Object.fromEntries([...FROM_SUPABASE, ...GENERATED].map((n) => [n, read(n)]));
if (dryRun) {
  console.log(`Would create: ${created.join(", ") || "nothing"}`);
  console.log(`Would send:   ${Object.keys(secrets).join(", ")}`);
  process.exit(0);
}
if (created.length) {
  writeFileSync(ENV_FILE, text);
  console.log(`Created ${created.join(" and ")} in ${ENV_FILE}`);
}

for (let attempt = 1; attempt <= TRIES; attempt++) {
  console.log(`Sending ${Object.keys(secrets).length} secrets to Cloudflare (try ${attempt} of ${TRIES})...`);
  const res = spawnSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "secret", "bulk"], {
    input: JSON.stringify(secrets),
    stdio: ["pipe", "inherit", "inherit"],
  });
  if (res.status === 0) {
    console.log("\nAll secrets are set.");
    process.exit(0);
  }
  if (attempt < TRIES) {
    console.log("The connection dropped. Trying again in 10 seconds, leave this running...");
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);
  }
}
console.error("\nCould not send the secrets. Check the internet connection and run this again.");
process.exit(1);
