import { redirect } from "next/navigation";
import Link from "next/link";
import { getAuthContext } from "@/lib/auth/session";
import { AppShell } from "@/components/layout/AppShell";

export default async function HomePage() {
  const ctx = await getAuthContext();
  if (!ctx) {
    redirect("/login");
  }

  if (ctx.isPlatformAdmin) {
    redirect("/platform");
  }

  if (ctx.memberships.length > 0) {
    redirect(`/org/${ctx.memberships[0].organization_id}/employees`);
  }

  return (
    <AppShell
      userEmail={ctx.email}
      isPlatformAdmin={false}
      organizations={[]}
      activeOrg={null}
    >
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <div className="rounded-lg border border-[#D8DED7] bg-white p-6 sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight text-[#1B201C]">
            No organization workspace assigned
          </h1>
          <p className="mt-2 text-sm text-[#545C56]">
            Your account ({ctx.email}) does not currently have access to any
            company workspace. Ask your Colorbenz platform administrator for a
            company-admin invitation link.
          </p>
          <div className="mt-6">
            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center rounded-md border border-[#D8DED7] bg-white px-4 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
            >
              Switch account
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
