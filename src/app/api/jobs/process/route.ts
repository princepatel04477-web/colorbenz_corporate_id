import { NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/session";
import { processPendingJobs } from "@/lib/jobs/worker";
import { secretsMatch } from "@/lib/security/tokens";

export async function POST(request: Request) {
  const cronSecret = process.env.WORKER_CRON_SECRET;
  const authHeader = request.headers.get("authorization") ?? "";

  const hasValidCronSecret =
    Boolean(cronSecret) && secretsMatch(authHeader, `Bearer ${cronSecret}`);

  if (!hasValidCronSecret) {
    try {
      await requireAuthContext();
    } catch {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const summary = await processPendingJobs(20);
  return NextResponse.json({ ok: true, ...summary });
}
