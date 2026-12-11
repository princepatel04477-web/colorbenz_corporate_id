"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

function AcceptInviteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acceptedOrgId, setAcceptedOrgId] = useState<string | null>(null);

  async function handleAccept() {
    if (!token) {
      setError("Missing invitation token in URL.");
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/admin-invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });

      if (res.status === 401) {
        const nextUrl = `/accept-invite?token=${encodeURIComponent(token)}`;
        router.push(`/login?next=${encodeURIComponent(nextUrl)}`);
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not accept invitation.");
        return;
      }

      setAcceptedOrgId(data.organizationId);
      router.push(`/org/${data.organizationId}/employees`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F6F5F1] px-4 py-12">
      <div className="w-full max-w-md rounded-lg border border-[#D8DED7] bg-white p-6 sm:p-8">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-[#23563F] text-xs font-semibold text-white">
            CB
          </span>
          <h1 className="text-xl font-semibold text-[#1B201C]">
            Company Admin Invitation
          </h1>
        </div>

        <p className="mb-5 text-sm text-[#545C56]">
          Accept this invitation to manage your organization&apos;s employee ID
          card roster. You must be signed in with the invited work email.
        </p>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2.5 text-sm text-[#991B1B]"
          >
            {error}
          </div>
        )}

        {acceptedOrgId ? (
          <div className="rounded-md border border-[#22C55E]/40 bg-[#DCFCE7] px-3 py-2.5 text-sm text-[#166534]">
            Invitation accepted. Redirecting to your workspace...
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={handleAccept}
              disabled={loading || !token}
              className="min-h-[44px] w-full rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-60"
            >
              {loading ? "Verifying invitation..." : "Accept invitation"}
            </button>
            <Link
              href={`/login?next=${encodeURIComponent(
                `/accept-invite?token=${encodeURIComponent(token)}`
              )}`}
              className="flex min-h-[44px] w-full items-center justify-center rounded-md border border-[#D8DED7] bg-white px-4 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
            >
              Sign in or create account first
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F6F5F1]" />}>
      <AcceptInviteContent />
    </Suspense>
  );
}
