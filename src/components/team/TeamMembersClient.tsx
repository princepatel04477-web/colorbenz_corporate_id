"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, MailPlus, UserPlus } from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface MemberRow {
  id: string;
  user_id: string;
  email: string;
  full_name: string;
  status: string;
  created_at: string;
}

interface InvitationRow {
  id: string;
  email: string;
  full_name: string;
  status: string;
  expires_at: string;
  created_at: string;
}

const inputClass =
  "min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none";
const primaryBtn =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-60";
const secondaryBtn =
  "inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#D8DED7] bg-white px-3 text-xs font-medium text-[#1B201C] hover:bg-[#F6F5F1] disabled:opacity-60";

export function TeamMembersClient({
  organizationId,
  organizationName,
  currentUserId,
}: {
  organizationId: string;
  organizationName: string;
  currentUserId: string;
}) {
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invitations, setInvitations] = useState<InvitationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [mode, setMode] = useState<"create" | "invite">("create");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [resetFor, setResetFor] = useState<MemberRow | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const api = `/api/organizations/${organizationId}/members`;

  const load = useCallback(async () => {
    setLoading(true);
    setListError(null);
    try {
      const res = await fetch(api, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load team.");
      setMembers(data.members ?? []);
      setInvitations(data.invitations ?? []);
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Could not load team.");
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setNotice(null);
    setInviteUrl(null);
    try {
      const res = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "create"
            ? { mode, email, fullName, password: password || undefined }
            : { mode, email, fullName }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Could not add team member.");
        return;
      }
      if (mode === "create") {
        setNotice(
          data.accountCreated
            ? `Account created for ${email}. Share the password with them securely; they can sign in now.`
            : `${email} already had an account and now has access to ${organizationName}.`
        );
      } else {
        setInviteUrl(data.inviteUrl);
        setNotice(
          data.emailSent
            ? `Invitation emailed to ${email}. You can also copy the link below.`
            : `Invitation created. Email was not sent (${data.emailNote}). Copy the link below and send it to ${email}.`
        );
      }
      setFullName("");
      setEmail("");
      setPassword("");
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSaving(false);
    }
  }

  async function patch(body: Record<string, unknown>, busyKey: string) {
    setBusyId(busyKey);
    setListError(null);
    try {
      const res = await fetch(api, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed.");
      return true;
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Update failed.");
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetFor) return;
    const ok = await patch(
      { action: "reset_password", membershipId: resetFor.id, password: resetPassword },
      resetFor.id
    );
    if (ok) {
      setNotice(`Password updated for ${resetFor.email}.`);
      setResetFor(null);
      setResetPassword("");
    }
  }

  async function copyInviteUrl() {
    if (!inviteUrl) return;
    await navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const pendingInvites = invitations.filter((i) => i.status === "pending");

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="border-b border-[#D8DED7] pb-5">
        <h1 className="text-[28px] font-semibold tracking-tight text-[#1B201C] sm:text-[32px]">
          Team
        </h1>
        <p className="mt-1 text-sm text-[#545C56]">
          People who can manage {organizationName}&apos;s roster, invites, and printing.
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Add member */}
        <section className="rounded-lg border border-[#D8DED7] bg-white p-5 lg:col-span-5 lg:self-start">
          <div className="mb-4 grid grid-cols-2 rounded-md border border-[#D8DED7] bg-[#F6F5F1] p-1">
            {(["create", "invite"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setFormError(null);
                }}
                className={`min-h-[38px] rounded text-sm font-medium ${
                  mode === m
                    ? "border border-[#D8DED7] bg-white text-[#1B201C]"
                    : "text-[#545C56] hover:text-[#1B201C]"
                }`}
              >
                {m === "create" ? "Add directly" : "Invite by link"}
              </button>
            ))}
          </div>

          <p className="mb-4 text-xs text-[#545C56]">
            {mode === "create"
              ? "Creates their login now with a password you set. If they already have a Colorbenz account, they just get access to this company."
              : "Creates a private link where they set their own password. It is emailed when email delivery is configured."}
          </p>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label htmlFor="member-name" className="mb-1.5 block text-sm font-medium text-[#1B201C]">
                Full name
              </label>
              <input
                id="member-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Priya Shah"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="member-email" className="mb-1.5 block text-sm font-medium text-[#1B201C]">
                Work email
              </label>
              <input
                id="member-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="hr@company.com"
                className={inputClass}
              />
            </div>
            {mode === "create" && (
              <div>
                <label htmlFor="member-password" className="mb-1.5 block text-sm font-medium text-[#1B201C]">
                  Password
                </label>
                <input
                  id="member-password"
                  type="text"
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className={`${inputClass} font-mono-id`}
                />
                <p className="mt-1 text-xs text-[#545C56]">
                  Not needed if they already have an account.
                </p>
              </div>
            )}

            {formError && (
              <p role="alert" className="text-sm text-[#991B1B]">
                {formError}
              </p>
            )}

            <button type="submit" disabled={saving} className={`${primaryBtn} w-full`}>
              {mode === "create" ? <UserPlus className="h-4 w-4" /> : <MailPlus className="h-4 w-4" />}
              <span>
                {saving ? "Saving..." : mode === "create" ? "Add team member" : "Create invitation"}
              </span>
            </button>
          </form>

          {notice && (
            <div className="mt-4 rounded-md border border-[#22C55E]/40 bg-[#DCFCE7] px-3 py-2.5 text-sm text-[#166534]">
              {notice}
            </div>
          )}

          {inviteUrl && (
            <div className="mt-3 flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={inviteUrl}
                aria-label="Invitation link"
                className="min-h-[36px] flex-1 rounded border border-[#D8DED7] bg-white px-2 font-mono-id text-xs text-[#1B201C]"
              />
              <button type="button" onClick={copyInviteUrl} className={secondaryBtn}>
                {copied ? <Check className="h-3.5 w-3.5 text-[#166534]" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>
          )}
        </section>

        {/* Members + invitations */}
        <section className="space-y-6 lg:col-span-7">
          {listError && (
            <div role="alert" className="rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2.5 text-sm text-[#991B1B]">
              {listError}
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border border-[#D8DED7] bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#D8DED7] bg-[#F6F5F1] text-xs font-medium uppercase tracking-wider text-[#545C56]">
                  <th className="px-4 py-3">Member</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D8DED7]">
                {loading ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-[#545C56]">
                      Loading team...
                    </td>
                  </tr>
                ) : members.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-[#545C56]">
                      No team members yet. Add the first company admin on the left.
                    </td>
                  </tr>
                ) : (
                  members.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#1B201C]">
                          {m.full_name || m.email}
                          {m.user_id === currentUserId && (
                            <span className="ml-2 text-xs font-normal text-[#545C56]">(you)</span>
                          )}
                        </p>
                        {m.full_name && <p className="text-xs text-[#545C56]">{m.email}</p>}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={m.status === "revoked" ? "revoked" : "active"} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            className={secondaryBtn}
                            onClick={() => {
                              setResetFor(m);
                              setResetPassword("");
                            }}
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>Reset password</span>
                          </button>
                          {m.user_id !== currentUserId && (
                            <button
                              type="button"
                              className={secondaryBtn}
                              disabled={busyId === m.id}
                              onClick={async () => {
                                const ok = await patch(
                                  {
                                    action: m.status === "active" ? "deactivate" : "reactivate",
                                    membershipId: m.id,
                                  },
                                  m.id
                                );
                                if (ok) await load();
                              }}
                            >
                              {m.status === "active" ? "Deactivate" : "Reactivate"}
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
              onSubmit={handleResetPassword}
              className="rounded-lg border border-[#D8DED7] bg-white p-4"
            >
              <p className="text-sm font-medium text-[#1B201C]">
                New password for {resetFor.email}
              </p>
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

          <div className="rounded-lg border border-[#D8DED7] bg-white p-4">
            <h2 className="text-xs font-medium uppercase tracking-wider text-[#545C56]">
              Pending invitations
            </h2>
            {pendingInvites.length === 0 ? (
              <p className="mt-2 text-sm text-[#545C56]">No pending invitations.</p>
            ) : (
              <ul className="mt-2 divide-y divide-[#D8DED7]">
                {pendingInvites.map((inv) => (
                  <li key={inv.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate text-[#1B201C]">{inv.full_name || inv.email}</p>
                      <p className="text-xs text-[#545C56]">
                        {inv.full_name ? `${inv.email} · ` : ""}expires{" "}
                        {new Date(inv.expires_at).toLocaleDateString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      className={secondaryBtn}
                      disabled={busyId === inv.id}
                      onClick={async () => {
                        const ok = await patch(
                          { action: "revoke_invite", invitationId: inv.id },
                          inv.id
                        );
                        if (ok) await load();
                      }}
                    >
                      Revoke
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
