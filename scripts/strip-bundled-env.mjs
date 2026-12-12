// OpenNext copies every value from .env* files (including .env.local secrets)
// into .open-next/cloudflare/next-env.mjs, which ends up inside the Worker's
// code. On Cloudflare all settings must come from Worker secrets and `vars`,
// so empty that file after each build and fail if a secret is still found.
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const OUT = ".open-next";
const ENV_FILE = join(OUT, "cloudflare", "next-env.mjs");

if (!existsSync(ENV_FILE)) {
  console.error(`${ENV_FILE} not found. Did the OpenNext build layout change?`);
  process.exit(1);
}
writeFileSync(
  ENV_FILE,
  "export const production = {};\nexport const development = {};\nexport const test = {};\n"
);

const secrets = [];
for (const name of readdirSync(".").filter((f) => f.startsWith(".env") && f !== ".env.example")) {
  for (const line of readFileSync(name, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|CODE)[A-Z0-9_]*)\s*=\s*["']?([^"'\s]+)/);
    if (m && m[2].length >= 16) secrets.push([m[1], m[2]]);
  }
}

const leaks = new Set();
for (const entry of readdirSync(OUT, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const file = join(entry.parentPath ?? entry.path, entry.name);
  const text = readFileSync(file, "latin1");
  for (const [key, value] of secrets) if (text.includes(value)) leaks.add(`${key} in ${file}`);
}
if (leaks.size) {
  console.error("Secrets found in the Worker build, do not deploy:\n  " + [...leaks].join("\n  "));
  process.exit(1);
}
console.log(`Worker build contains no .env secrets (${secrets.length} checked).`);
