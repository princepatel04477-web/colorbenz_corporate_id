"use client";

import React, { useCallback, useEffect, useState } from "react";
import { KeyRound, UserPlus } from "lucide-react";

interface StaffRow {
  id: string;
  email: string;
  full_name: string;
  created_at: string;
}

const inputClass =
  "min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none";
const primaryBtn =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-60";
const secondaryBtn =
  "inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#D8DED7] bg-white px-3 text-xs font-medium text-[#1B201C] hover:bg-[#F6F5F1] disabled:opacity-60";

export function PlatformStaffClient({ currentUserId }: { currentUserId: string }) {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const [resetFor, setResetFor] = useState<StaffRow | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/platform/staff", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load staff.");
      setStaff(data.staff ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load staff.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function send(method: "POST" | "PATCH", body: Record<string, unknown>) {
    setError(null);
    const res = await fetch("/api/platform/staff", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Request failed.");
    return data;
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const data = await send("POST", {
        email,
        fullName,
        password: password || undefined,
      });
      setNotice(
        data.accountCreated
          ? `Colorbenz staff account created for ${email}.`
          : `${email} already had an account and is now Colorbenz staff.`
      );
      setFullName("");
      setEmail("");
      setPassword("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add staff.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="border-b border-[#D8DED7] pb-5">
        <h1 className="text-[28px] font-semibold tracking-tight text-[#1B201C] sm:text-[32px]">
          Colorbenz staff
        </h1>
        <p className="mt-1 text-sm text-[#545C56]">
          Platform admins can create companies, edit templates, and manage every workspace.
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleAdd}
          className="space-y-3 rounded-lg border border-[#D8DED7] bg-white p-5 lg:col-span-5 lg:self-start"
        >
          <h2 className="text-sm font-semibold text-[#1B201C]">Add staff member</h2>
          <input
            type="text"
            aria-label="Full name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Full name"
            className={inputClass}
          />
          <input
            type="email"
            aria-label="Email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@colorbenz.com"
            className={inputClass}
          />
          <input
            type="text"
            aria-label="Password"
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (at least 8, not needed for existing accounts)"
            className={`${inputClass} font-mono-id`}
          />
          <button type="submit" disabled={saving} className={`${primaryBtn} w-full`}>
            <UserPlus className="h-4 w-4" />
            <span>{saving ? "Saving..." : "Add staff member"}</span>
          </button>
          {notice && (
            <div className="rounded-md border border-[#22C55E]/40 bg-[#DCFCE7] px-3 py-2.5 text-sm text-[#166534]">
              {notice}
            </div>
          )}
        </form>

        <section className="space-y-4 lg:col-span-7">
          {error && (
            <div role="alert" className="rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2.5 text-sm text-[#991B1B]">
              {error}
            </div>
          )}
          <div className="overflow-x-auto rounded-lg border border-[#D8DED7] bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#D8DED7] bg-[#F6F5F1] text-xs font-medium uppercase tracking-wider text-[#545C56]">
                  <th className="px-4 py-3">Staff member</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D8DED7]">
                {loading ? (
                  <tr>
                    <td colSpan={2} className="px-4 py-6 text-center text-[#545C56]">
                      Loading...
                    </td>
                  </tr>
                ) : (
                  staff.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#1B201C]">
                          {s.full_name || s.email}
                          {s.id === currentUserId && (
                            <span className="ml-2 text-xs font-normal text-[#545C56]">(you)</span>
                          )}
                        </p>
                        {s.full_name && <p className="text-xs text-[#545C56]">{s.email}</p>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            className={secondaryBtn}
                            onClick={() => {
                              setResetFor(s);
                              setResetPassword("");
                            }}
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>Reset password</span>
                          </button>
                          {s.id !== currentUserId && (
                            <button
                              type="button"
                              className={secondaryBtn}
                              disabled={busyId === s.id}
                              onClick={async () => {
                                if (!window.confirm(`Remove platform admin access for ${s.email}?`)) return;
                                setBusyId(s.id);
                                try {
                                  await send("PATCH", { action: "remove", userId: s.id });
                                  await load();
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : "Could not remove.");
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                            >
                              Remove access
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {resetFor && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusyId(resetFor.id);
                try {
                  await send("PATCH", {
                    action: "reset_password",
                    userId: resetFor.id,
                    password: resetPassword,
                  });
                  setNotice(`Password updated for ${resetFor.email}.`);
                  setResetFor(null);
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not reset password.");
                } finally {
                  setBusyId(null);
                }
              }}
              className="rounded-lg border border-[#D8DED7] bg-white p-4"
            >
              <p className="text-sm font-medium text-[#1B201C]">New password for {resetFor.email}</p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className={`${inputClass} font-mono-id`}
                />
                <button type="submit" disabled={busyId === resetFor.id} className={primaryBtn}>
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setResetFor(null)}
                  className="min-h-[44px] rounded-md border border-[#D8DED7] bg-white px-4 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
