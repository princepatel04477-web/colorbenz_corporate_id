"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

interface InviteInfo {
  organizationName: string;
  email: string;
  fullName: string;
  accountExists: boolean;
  signedInEmail: string | null;
}

const inputClass =
  "min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none";

function AcceptInviteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) {
      setLoadError("This invitation link is missing its token.");
      return;
    }
    fetch(`/api/admin-invites/accept?token=${encodeURIComponent(token)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Invitation could not be loaded.");
        setInfo(data);
        setFullName(data.fullName || "");
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Invitation could not be loaded."));
  }, [token]);

  const signedInAsInvitee = Boolean(
    info?.signedInEmail && info.signedInEmail === info.email
  );
  const isNewAccount = Boolean(info && !info.accountExists && !signedInAsInvitee);

  async function handleAccept(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (isNewAccount && password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin-invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          ...(signedInAsInvitee ? {} : { password, fullName }),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not accept invitation.");
        return;
      }
      setDone(true);
      router.push(`/org/${data.organizationId}/employees`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F6F5F1] px-4 py-12">
      <div className="w-full max-w-md rounded-lg border border-[#D8DED7] bg-white p-6 sm:p-8">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-[#23563F] text-xs font-semibold text-white">
            CB
          </span>
          <h1 className="text-xl font-semibold text-[#1B201C]">Join your company workspace</h1>
        </div>

        {loadError ? (
          <div className="space-y-4">
            <div role="alert" className="rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2.5 text-sm text-[#991B1B]">
              {loadError}
            </div>
            <Link
              href="/login"
              className="flex min-h-[44px] w-full items-center justify-center rounded-md border border-[#D8DED7] bg-white px-4 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
            >
              Go to sign in
            </Link>
          </div>
        ) : !info ? (
          <p className="text-sm text-[#545C56]">Checking invitation...</p>
        ) : done ? (
          <div className="rounded-md border border-[#22C55E]/40 bg-[#DCFCE7] px-3 py-2.5 text-sm text-[#166534]">
            Invitation accepted. Opening your workspace...
          </div>
        ) : (
          <form onSubmit={handleAccept} className="space-y-4">
            <p className="text-sm text-[#545C56]">
              You&apos;ve been invited to manage employee ID cards for{" "}
              <strong className="text-[#1B201C]">{info.organizationName}</strong> as{" "}
              <strong className="text-[#1B201C]">{info.email}</strong>.
            </p>

            {info.signedInEmail && !signedInAsInvitee && (
              <p className="rounded-md border border-[#F59E0B]/40 bg-[#FEF3C7] px-3 py-2 text-xs text-[#92400E]">
                You are signed in as {info.signedInEmail}. Accepting will sign you in as {info.email} instead.
              </p>
            )}

            {isNewAccount && (
              <div>
                <label htmlFor="accept-name" className="mb-1.5 block text-sm font-medium text-[#1B201C]">
                  Your name
                </label>
                <input
                  id="accept-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={inputClass}
                />
              </div>
            )}

            {!signedInAsInvitee && (
              <div>
                <label htmlFor="accept-password" className="mb-1.5 block text-sm font-medium text-[#1B201C]">
                  {isNewAccount ? "Choose a password" : "Your password"}
                </label>
                <input
                  id="accept-password"
                  type="password"
                  required
                  minLength={isNewAccount ? 8 : 1}
                  autoComplete={isNewAccount ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                />
              </div>
            )}

            {isNewAccount && (
              <div>
                <label htmlFor="accept-confirm" className="mb-1.5 block text-sm font-medium text-[#1B201C]">
                  Confirm password
                </label>
                <input
                  id="accept-confirm"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className={inputClass}
                />
              </div>
            )}

            {error && (
              <div role="alert" className="rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2.5 text-sm text-[#991B1B]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] w-full rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-60"
            >
              {submitting
                ? "Joining..."
                : isNewAccount
                  ? "Create account and join"
                  : "Accept invitation"}
            </button>
          </form>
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
