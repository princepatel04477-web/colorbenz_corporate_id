import { NextResponse } from "next/server";
import { z } from "zod";
import { handleAuthError, requireOrgAccess } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { issueReplacementForEmployee } from "@/lib/cards/replacement";

const replaceSchema = z.object({
  reason: z.enum(["lost", "damaged", "outdated"]),
  forceNewPhoto: z.boolean().optional().default(false),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ orgId: string; cardId: string }> }
) {
  try {
    const { orgId, cardId } = await context.params;
    const ctx = await requireOrgAccess(orgId);
    const body = await request.json();
    const parsed = replaceSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid replacement request" },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data: card } = await supabase
      .from("issued_cards")
      .select("id, employee_id, organization_id")
      .eq("id", cardId)
      .eq("organization_id", orgId)
      .single();

    if (!card) {
      return NextResponse.json({ error: "Card not found." }, { status: 404 });
    }

    const result = await issueReplacementForEmployee({
      organizationId: orgId,
      employeeId: card.employee_id,
      reason: parsed.data.reason,
      previousCardId: card.id,
      requestedByUserId: ctx.userId,
      forceNewPhoto: parsed.data.forceNewPhoto,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleAuthError(err);
  }
}
