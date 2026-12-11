"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Building2, Plus, ArrowRight, UserCog } from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface OrganizationRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  created_at: string;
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

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[#D8DED7] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight text-[#1B201C] sm:text-[32px]">
            Companies
          </h1>
          <p className="mt-1 text-sm text-[#545C56]">
            Create isolated company workspaces, then add each company's admins from its Team page.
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
        <div className="lg:col-span-12">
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
                      className="transition-colors hover:bg-[#F6F5F1]/60"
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
                          <Link
                            href={`/org/${org.id}/team`}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#D8DED7] bg-white px-3 text-xs font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
                          >
                            <UserCog className="h-3.5 w-3.5" />
                            <span>Team</span>
                          </Link>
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
