import { NextResponse } from "next/server";
import { z } from "zod";
import { handleAuthError, requirePlatformAdmin } from "@/lib/auth/session";
import { AccountError } from "@/lib/team/accounts";
import { approveSignup, declineSignup, listSignups } from "@/lib/team/signups";

/** Accounts waiting for approval. Platform admins only. */

const patchSchema = z.union([
  z.object({
    action: z.literal("approve"),
    userId: z.string().uuid(),
    organizationId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("approve"),
    userId: z.string().uuid(),
    newCompanyName: z.string().trim().min(2).max(120),
  }),
  z.object({ action: z.literal("decline"), userId: z.string().uuid() }),
]);

export async function GET() {
  try {
    await requirePlatformAdmin();
    return NextResponse.json({ requests: await listSignups() });
  } catch (err) {
    return handleRequestError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requirePlatformAdmin();
    const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "Choose a company first." }, { status: 400 });
    }
    const body = parsed.data;
    if (body.action === "decline") {
      await declineSignup(body.userId);
      return NextResponse.json({ ok: true });
    }
    const approved = await approveSignup({
      userId: body.userId,
      approvedBy: ctx.userId,
      ...("organizationId" in body
        ? { organizationId: body.organizationId }
        : { newCompanyName: body.newCompanyName }),
    });
    return NextResponse.json({ ok: true, ...approved });
  } catch (err) {
    return handleRequestError(err);
  }
}

function handleRequestError(err: unknown) {
  if (err instanceof AccountError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  return handleAuthError(err);
}
