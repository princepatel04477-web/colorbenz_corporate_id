import { validateInviteToken } from "@/lib/invites/validate";
import { EmployeeInviteFlow } from "@/components/invite/EmployeeInviteFlow";
import { AlertCircle, CheckCircle2, Clock } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function EmployeeInvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const result = await validateInviteToken(token);

  if (!result.ok) {
    const icon =
      result.reason === "used" ? (
        <CheckCircle2 className="mx-auto h-10 w-10 text-[#23563F]" />
      ) : result.reason === "expired" ? (
        <Clock className="mx-auto h-10 w-10 text-[#92400E]" />
      ) : (
        <AlertCircle className="mx-auto h-10 w-10 text-[#991B1B]" />
      );

    const title =
      result.reason === "used"
        ? "Already submitted"
        : result.reason === "expired"
          ? "Invite link expired"
          : result.reason === "revoked"
            ? "Invite link revoked"
            : "Invalid invite link";

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F5F1] px-4">
        <div className="w-full max-w-md rounded-lg border border-[#D8DED7] bg-white p-6 text-center">
          {icon}
          <h1 className="mt-3 text-xl font-semibold text-[#1B201C]">{title}</h1>
          <p className="mt-2 text-sm text-[#545C56]">{result.message}</p>
        </div>
      </div>
    );
  }

  return <EmployeeInviteFlow token={token} data={result} />;
}
