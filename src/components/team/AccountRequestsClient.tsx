"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, UserCheck } from "lucide-react";
import { ACCOUNT_REQUESTS_CHANGED } from "@/components/layout/AppShell";

interface AccountRequest {
  id: string;
  email: string;
  fullName: string;
  companyName: string;
  createdAt: string;
}

interface Org {
  id: string;
  name: string;
}

const NEW_COMPANY = "new";
const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

export function AccountRequestsClient({ organizations }: { organizations: Org[] }) {
  const router = useRouter();
  const [requests, setRequests] = useState<AccountRequest[]>([]);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/platform/account-requests", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load requests.");
      setRequests(data.requests ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Anyone can type an existing company's name, so a match is never chosen
  // automatically: the admin has to pick that company.
  const choiceFor = (r: AccountRequest) =>
    choices[r.id] ??
    (organizations.some((o) => sameName(o.name, r.companyName)) ? "" : NEW_COMPANY);

  async function decide(r: AccountRequest, body: Record<string, unknown>, done: string) {
    setBusyId(r.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/platform/account-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: r.id, ...body }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Request failed.");
      setNotice(done);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      await load();
      window.dispatchEvent(new Event(ACCOUNT_REQUESTS_CHANGED));
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="border-b border-[#D8DED7] pb-5">
        <h1 className="text-[28px] font-semibold tracking-tight text-[#1B201C] sm:text-[32px]">
          Account requests
        </h1>
        <p className="mt-1 text-sm text-[#545C56]">
          People who signed up and are waiting for you. They can sign in once you approve
          them. Email addresses are not verified, so approve only people you know.
        </p>
      </div>

      <div className="mt-6 space-y-4">
        {error && (
          <div role="alert" className="rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2.5 text-sm text-[#991B1B]">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-md border border-[#22C55E]/40 bg-[#DCFCE7] px-3 py-2.5 text-sm text-[#166534]">
            {notice}
          </div>
        )}

        {loading ? (
          <p className="rounded-lg border border-[#D8DED7] bg-white p-6 text-center text-sm text-[#545C56]">
            Loading...
          </p>
        ) : requests.length === 0 ? (
          <div className="rounded-lg border border-[#D8DED7] bg-white p-8 text-center">
            <UserCheck className="mx-auto h-8 w-8 text-[#545C56]" />
            <p className="mt-3 text-base font-semibold text-[#1B201C]">No requests waiting</p>
            <p className="mt-1 text-sm text-[#545C56]">
              New sign-ups show here for you to approve.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#D8DED7] rounded-lg border border-[#D8DED7] bg-white">
            {requests.map((r) => {
              const choice = choiceFor(r);
              const company =
                choice === NEW_COMPANY
                  ? r.companyName
                  : organizations.find((o) => o.id === choice)?.name;
              return (
                <li
                  key={r.id}
                  className="flex flex-col gap-4 p-4 lg:flex-row lg:items-end lg:justify-between"
                >
                  <div className="min-w-0">
                    <p className="break-words font-medium text-[#1B201C]">{r.fullName}</p>
                    <p className="break-all text-sm text-[#545C56]">{r.email}</p>
                    <p className="mt-1 break-words text-xs text-[#545C56]">
                      Company: {r.companyName} · Signed up{" "}
                      {new Date(r.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div>
                      <label
                        htmlFor={`company-${r.id}`}
                        className="mb-1 block text-xs font-medium text-[#545C56]"
                      >
                        Give access to
                      </label>
                      <select
                        id={`company-${r.id}`}
                        value={choice}
                        onChange={(e) =>
                          setChoices((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                        className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none sm:w-64"
                      >
                        <option value="" disabled>
                          Choose a company
                        </option>
                        <option value={NEW_COMPANY}>New company: {r.companyName}</option>
                        {organizations.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={!choice || busyId !== null}
                      onClick={() =>
                        void decide(
                          r,
                          choice === NEW_COMPANY
                            ? { action: "approve", newCompanyName: r.companyName }
                            : { action: "approve", organizationId: choice },
                          `${r.email} is approved and can now sign in to ${company}.`
                        )
                      }
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-60"
                    >
                      <Check className="h-4 w-4" />
                      <span>{busyId === r.id ? "Saving..." : "Approve"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => {
                        if (!window.confirm(`Decline ${r.email}? This deletes their request.`)) return;
                        void decide(r, { action: "decline" }, `${r.email} was declined.`);
                      }}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-[#D8DED7] bg-white px-4 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1] disabled:opacity-60"
                    >
                      Decline
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
