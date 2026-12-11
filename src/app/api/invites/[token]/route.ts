import { NextResponse } from "next/server";
import { validateInviteToken } from "@/lib/invites/validate";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const result = await validateInviteToken(token);

  if (!result.ok) {
    const status =
      result.reason === "invalid"
        ? 404
        : result.reason === "used"
          ? 409
          : 410;
    return NextResponse.json(
      { error: result.message, reason: result.reason },
      { status }
    );
  }

  return NextResponse.json({
    organization: result.organization,
    employee: result.employee,
    templateVersion: result.templateVersion,
    previousSubmission: result.previousSubmission,
    invite: {
      id: result.invite.id,
      purpose: result.invite.purpose,
      expires_at: result.invite.expires_at,
    },
  });
}
