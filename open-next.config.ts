import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Standard OpenNext-on-Cloudflare setup. No incremental cache is needed:
// every page reads live data from Supabase on the server.
export default defineCloudflareConfig({});
