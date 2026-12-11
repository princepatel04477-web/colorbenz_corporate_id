"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Building2, Copy, Check, MailPlus, Plus, ArrowRight } from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface OrganizationRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  created_at: string;
}

interface AdminInvitationRow {
  id: string;
  email: string;
  status: string;
  expires_at: string;
}

export function PlatformWorkspaceClient({
  initialOrganizations,
}: {
  initialOrganizations: OrganizationRow[];
}) {
  const [organizations, setOrganizations] =
    useState<OrganizationRow[]>(initialOrganizations);
  const [showCreate, setShowCreate] = useState(false);
  const [orgName, setOrgName] = useState("");
  const [orgSlug, setOrgSlug] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [selectedOrg, setSelectedOrg] = useState<OrganizationRow | null>(null);
  const [invites, setInvites] = useState<AdminInvitationRow[]>([]);
  const [loadingInvites, setLoadingInvites] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function slugify(value: string) {
    return value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);
  }

  async function handleCreateOrg(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: orgName, slug: orgSlug }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data.error || "Failed to create company workspace.");
        return;
      }
      setOrganizations((prev) => [data.organization, ...prev]);
      setOrgName("");
      setOrgSlug("");
      setShowCreate(false);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setCreating(false);
    }
  }

  async function openOrgAdminPanel(org: OrganizationRow) {
    setSelectedOrg(org);
    setGeneratedUrl(null);
    setInviteError(null);
    setLoadingInvites(true);
    try {
      const res = await fetch(`/api/organizations/${org.id}/admin-invites`);
      const data = await res.json();
      if (res.ok) {
        setInvites(data.invitations ?? []);
      }
    } finally {
      setLoadingInvites(false);
    }
  }

  async function handleSendAdminInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOrg) return;
    setInviting(true);
    setInviteError(null);
    setGeneratedUrl(null);
    try {
      const res = await fetch(
        `/api/organizations/${selectedOrg.id}/admin-invites`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: inviteEmail }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setInviteError(data.error || "Failed to create admin invitation.");
        return;
      }
      setInvites((prev) => [data.invitation, ...prev]);
      setGeneratedUrl(data.inviteUrl);
      setInviteEmail("");
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setInviting(false);
    }
  }

  async function handleCopyUrl() {
    if (!generatedUrl) return;
    await navigator.clipboard.writeText(generatedUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[#D8DED7] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight text-[#1B201C] sm:text-[32px]">
            Companies
          </h1>
          <p className="mt-1 text-sm text-[#545C56]">
            Create isolated company workspaces and invite company admins.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white transition-colors hover:bg-[#1B4432]"
        >
          <Plus className="h-4 w-4" />
          <span>Create company</span>
        </button>
      </div>

      {/* Main Content + Side Panel */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className={selectedOrg ? "lg:col-span-7" : "lg:col-span-12"}>
          {organizations.length === 0 ? (
            <div className="rounded-lg border border-[#D8DED7] bg-white p-8 text-center">
              <Building2 className="mx-auto h-8 w-8 text-[#545C56]" />
              <h2 className="mt-3 text-base font-semibold text-[#1B201C]">
                No company workspaces yet
              </h2>
              <p className="mt-1 text-sm text-[#545C56]">
                Create your first customer workspace to begin onboarding their
                admins and employee roster.
              </p>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432]"
              >
                <Plus className="h-4 w-4" />
                <span>Create company</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#D8DED7] bg-white">
              <table className="w-full border-collapse text-left text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-[#D8DED7] bg-[#F6F5F1] text-xs font-medium uppercase tracking-wider text-[#545C56]">
                    <th className="px-4 py-3">Organization</th>
                    <th className="px-4 py-3">Slug</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D8DED7]">
                  {organizations.map((org) => (
                    <tr
                      key={org.id}
                      className={`transition-colors hover:bg-[#F6F5F1]/60 ${
                        selectedOrg?.id === org.id ? "bg-[#F6F5F1]" : ""
                      }`}
                    >
                      <td className="px-4 py-3.5 font-medium text-[#1B201C]">
                        {org.name}
                      </td>
                      <td className="px-4 py-3.5 font-mono-id text-xs text-[#545C56]">
                        {org.slug}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={org.status} />
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openOrgAdminPanel(org)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#D8DED7] bg-white px-3 text-xs font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
                          >
                            <MailPlus className="h-3.5 w-3.5" />
                            <span>Admins</span>
                          </button>
                          <Link
                            href={`/org/${org.id}/employees`}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-[#D8DED7] bg-white px-3 text-xs font-medium text-[#23563F] hover:bg-[#F6F5F1]"
                          >
                            <span>Roster</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Company Admin Invitations Side Panel */}
        {selectedOrg && (
          <aside className="rounded-lg border border-[#D8DED7] bg-white p-5 lg:col-span-5">
            <div className="flex items-start justify-between border-b border-[#D8DED7] pb-3">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-[#545C56]">
                  Company Admins
                </p>
                <h2 className="text-lg font-semibold text-[#1B201C]">
                  {selectedOrg.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrg(null)}
                className="rounded-md px-2 py-1 text-xs font-medium text-[#545C56] hover:bg-[#ECEEEB]"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSendAdminInvite} className="mt-4 space-y-3">
              <label
                htmlFor="invite-admin-email"
                className="block text-sm font-medium text-[#1B201C]"
              >
                Invite company admin
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="invite-admin-email"
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="hr@northwind.com"
                  className="min-h-[44px] flex-1 rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={inviting}
                  className="min-h-[44px] shrink-0 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-60"
                >
                  {inviting ? "Creating..." : "Create invite"}
                </button>
              </div>
              {inviteError && (
                <p className="text-xs text-[#991B1B]" role="alert">
                  {inviteError}
                </p>
              )}
            </form>

            {generatedUrl && (
              <div className="mt-4 rounded-md border border-[#22C55E]/40 bg-[#DCFCE7] p-3">
                <p className="text-xs font-medium text-[#166534]">
                  One-time admin invite link created
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={generatedUrl}
                    aria-label="Generated invite URL"
                    className="min-h-[36px] flex-1 rounded border border-[#D8DED7] bg-white px-2 font-mono-id text-xs text-[#1B201C]"
                  />
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded border border-[#D8DED7] bg-white px-2.5 text-xs font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#166534]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            <div className="mt-5">
              <h3 className="text-xs font-medium uppercase tracking-wider text-[#545C56]">
                Recent invitations
              </h3>
              {loadingInvites ? (
                <p className="mt-3 text-sm text-[#545C56]">Loading...</p>
              ) : invites.length === 0 ? (
                <p className="mt-3 text-sm text-[#545C56]">
                  No admin invitations yet.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-[#D8DED7]">
                  {invites.map((inv) => (
                    <li
                      key={inv.id}
                      className="flex items-center justify-between py-2.5 text-sm"
                    >
                      <span className="truncate pr-2 text-[#1B201C]">
                        {inv.email}
                      </span>
                      <StatusBadge status={inv.status} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Create Company Modal */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B201C]/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-company-title"
        >
          <div className="w-full max-w-md rounded-lg border border-[#D8DED7] bg-white p-6 shadow-lg">
            <h2
              id="create-company-title"
              className="text-lg font-semibold text-[#1B201C]"
            >
              Create company workspace
            </h2>
            <p className="mt-1 text-sm text-[#545C56]">
              Each company gets an isolated roster, storage prefix, and card
              issuance history.
            </p>

            {createError && (
              <div
                role="alert"
                className="mt-4 rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2 text-sm text-[#991B1B]"
              >
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateOrg} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="org-name"
                  className="mb-1.5 block text-sm font-medium text-[#1B201C]"
                >
                  Company name
                </label>
                <input
                  id="org-name"
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOrgName(val);
                    setOrgSlug(slugify(val));
                  }}
                  placeholder="Northwind Logistics"
                  className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="org-slug"
                  className="mb-1.5 block text-sm font-medium text-[#1B201C]"
                >
                  Workspace slug
                </label>
                <input
                  id="org-slug"
                  type="text"
                  required
                  value={orgSlug}
                  onChange={(e) => setOrgSlug(e.target.value)}
                  placeholder="northwind-logistics"
                  className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 font-mono-id text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="min-h-[44px] rounded-md border border-[#D8DED7] bg-white px-4 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="min-h-[44px] rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-60"
                >
                  {creating ? "Creating..." : "Create company"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
