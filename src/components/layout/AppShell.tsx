"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  LogOut,
  Menu,
  Users,
  X,
  ChevronDown,
  LayoutTemplate,
  Printer,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserCog,
} from "lucide-react";

export interface AppShellOrg {
  id: string;
  name: string;
  slug: string;
}

/** Fired after a request is approved or declined, so the menu count updates. */
export const ACCOUNT_REQUESTS_CHANGED = "colorbenz:account-requests-changed";

/** Remembers the company a platform admin opened last, in this browser. */
const LAST_ORG_KEY = "colorbenz:last-company";

interface AppShellProps {
  userEmail: string;
  isPlatformAdmin: boolean;
  organizations: AppShellOrg[];
  activeOrg?: AppShellOrg | null;
  children: React.ReactNode;
}

export function AppShell({
  userEmail,
  isPlatformAdmin,
  organizations,
  activeOrg,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [lastOrgId, setLastOrgId] = useState<string | null>(null);

  const activeOrgId = activeOrg?.id;
  useEffect(() => {
    // Storage can be blocked by the browser; the menu works without it.
    try {
      if (activeOrgId) localStorage.setItem(LAST_ORG_KEY, activeOrgId);
      else setLastOrgId(localStorage.getItem(LAST_ORG_KEY));
    } catch {}
  }, [activeOrgId]);

  const [requestCount, setRequestCount] = useState(0);
  useEffect(() => {
    if (!isPlatformAdmin) return;
    const refresh = () =>
      fetch("/api/platform/account-requests", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => data && setRequestCount(data.requests.length))
        .catch(() => null);
    void refresh();
    window.addEventListener(ACCOUNT_REQUESTS_CHANGED, refresh);
    return () => window.removeEventListener(ACCOUNT_REQUESTS_CHANGED, refresh);
  }, [isPlatformAdmin]);

  // Platform pages have no company open. Show the company pages there too, for
  // the company opened last, or else the first one by name.
  const menuOrg =
    activeOrg ??
    (isPlatformAdmin
      ? (organizations.find((org) => org.id === lastOrgId) ??
        [...organizations].sort((a, b) => a.name.localeCompare(b.name))[0])
      : undefined);

  async function handleSignOut() {
    await fetch("/api/auth/sign-out", { method: "POST" }).catch(() => null);
    router.push("/login");
    router.refresh();
  }

  function handleOrgSwitch(orgId: string) {
    if (!orgId) {
      router.push("/platform");
      return;
    }
    router.push(`/org/${orgId}/employees`);
  }

  const navItems = (
    <nav className="flex flex-col gap-1" aria-label="Workspace navigation">
      {isPlatformAdmin && (
        <>
          <Link
            href="/platform"
            onClick={() => setMobileOpen(false)}
            className={`flex min-h-[44px] items-center gap-2.5 rounded-md px-3 text-sm font-medium transition-colors ${
              pathname === "/platform"
                ? "bg-[#23563F] text-white"
                : "text-[#1B201C] hover:bg-[#ECEEEB]"
            }`}
          >
            <Building2 className="h-4 w-4 shrink-0" />
            <span>Companies</span>
          </Link>
          <Link
            href="/platform/templates"
            onClick={() => setMobileOpen(false)}
            className={`flex min-h-[44px] items-center gap-2.5 rounded-md px-3 text-sm font-medium transition-colors ${
              pathname.startsWith("/platform/templates")
                ? "bg-[#23563F] text-white"
                : "text-[#1B201C] hover:bg-[#ECEEEB]"
            }`}
          >
            <LayoutTemplate className="h-4 w-4 shrink-0" />
            <span>Template Editor</span>
          </Link>
          <Link
            href="/platform/staff"
            onClick={() => setMobileOpen(false)}
            className={`flex min-h-[44px] items-center gap-2.5 rounded-md px-3 text-sm font-medium transition-colors ${
              pathname.startsWith("/platform/staff")
                ? "bg-[#23563F] text-white"
                : "text-[#1B201C] hover:bg-[#ECEEEB]"
            }`}
          >
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>Colorbenz Staff</span>
          </Link>
          <Link
            href="/platform/account-requests"
            onClick={() => setMobileOpen(false)}
            className={`flex min-h-[44px] items-center gap-2.5 rounded-md px-3 text-sm font-medium transition-colors ${
              pathname.startsWith("/platform/account-requests")
                ? "bg-[#23563F] text-white"
                : "text-[#1B201C] hover:bg-[#ECEEEB]"
            }`}
          >
            <UserCheck className="h-4 w-4 shrink-0" />
            <span>Account Requests</span>
            {requestCount > 0 && (
              <span
                aria-label={`${requestCount} waiting`}
                className="ml-auto rounded-full bg-[#FEF3C7] px-2 py-0.5 text-xs font-semibold text-[#92400E]"
              >
                {requestCount}
              </span>
            )}
          </Link>
        </>
      )}
      {menuOrg && (
        <>
          {isPlatformAdmin && (
            <p className="mt-3 truncate border-t border-[#D8DED7] px-3 pb-1 pt-4 text-xs font-medium text-[#545C56]">
              {menuOrg.name}
            </p>
          )}
          <Link
            href={`/org/${menuOrg.id}/employees`}
            onClick={() => setMobileOpen(false)}
            className={`flex min-h-[44px] items-center gap-2.5 rounded-md px-3 text-sm font-medium transition-colors ${
              pathname.includes("/employees")
                ? "bg-[#23563F] text-white"
                : "text-[#1B201C] hover:bg-[#ECEEEB]"
            }`}
          >
            <Users className="h-4 w-4 shrink-0" />
            <span>Employees</span>
          </Link>
          <Link
            href={`/org/${menuOrg.id}/print-queue`}
            onClick={() => setMobileOpen(false)}
            className={`flex min-h-[44px] items-center gap-2.5 rounded-md px-3 text-sm font-medium transition-colors ${
              pathname.includes("/print-queue")
                ? "bg-[#23563F] text-white"
                : "text-[#1B201C] hover:bg-[#ECEEEB]"
            }`}
          >
            <Printer className="h-4 w-4 shrink-0" />
            <span>Print Queue</span>
          </Link>
          <Link
            href={`/org/${menuOrg.id}/roster-sync`}
            onClick={() => setMobileOpen(false)}
            className={`flex min-h-[44px] items-center gap-2.5 rounded-md px-3 text-sm font-medium transition-colors ${
              pathname.includes("/roster-sync")
                ? "bg-[#23563F] text-white"
                : "text-[#1B201C] hover:bg-[#ECEEEB]"
            }`}
          >
            <RefreshCw className="h-4 w-4 shrink-0" />
            <span>Roster Sync &amp; Bulk</span>
          </Link>
          <Link
            href={`/org/${menuOrg.id}/team`}
            onClick={() => setMobileOpen(false)}
            className={`flex min-h-[44px] items-center gap-2.5 rounded-md px-3 text-sm font-medium transition-colors ${
              pathname.endsWith("/team")
                ? "bg-[#23563F] text-white"
                : "text-[#1B201C] hover:bg-[#ECEEEB]"
            }`}
          >
            <UserCog className="h-4 w-4 shrink-0" />
            <span>Team</span>
          </Link>
        </>
      )}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#F6F5F1] text-[#1B201C] lg:flex">
      {/* Mobile Header */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#D8DED7] bg-white px-4 lg:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#23563F] text-xs font-semibold text-white">
            CB
          </span>
          <span className="truncate text-sm font-semibold text-[#1B201C]">
            {activeOrg ? activeOrg.name : "Colorbenz ID"}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
          className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-[#D8DED7] bg-white text-[#1B201C] hover:bg-[#F6F5F1]"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-[#1B201C]/30"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 flex h-full w-72 flex-col justify-between gap-4 overflow-y-auto border-r border-[#D8DED7] bg-white p-4">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-[#D8DED7] pb-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-[#545C56]">
                    Colorbenz ID Cards
                  </p>
                  <p className="text-sm font-semibold text-[#1B201C]">
                    {activeOrg ? activeOrg.name : "Platform Workspace"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md hover:bg-[#ECEEEB]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {isPlatformAdmin && organizations.length > 0 && (
                <div>
                  <label
                    htmlFor="mobile-org-switch"
                    className="mb-1 block text-xs font-medium text-[#545C56]"
                  >
                    Switch workspace
                  </label>
                  <select
                    id="mobile-org-switch"
                    value={activeOrg?.id ?? ""}
                    onChange={(e) => {
                      setMobileOpen(false);
                      handleOrgSwitch(e.target.value);
                    }}
                    className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C]"
                  >
                    <option value="">Platform Admin</option>
                    {organizations.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {navItems}
            </div>
            <div className="border-t border-[#D8DED7] pt-3">
              <p className="truncate text-xs text-[#545C56]">{userEmail}</p>
              <button
                type="button"
                onClick={handleSignOut}
                className="mt-2 flex min-h-[44px] w-full items-center gap-2 rounded-md border border-[#D8DED7] px-3 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-[#D8DED7] lg:bg-white lg:p-4">
        <div className="space-y-5">
          <div className="border-b border-[#D8DED7] pb-4">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[#23563F] text-xs font-semibold text-white">
                CB
              </span>
              <span className="text-sm font-semibold tracking-tight text-[#1B201C]">
                Colorbenz ID
              </span>
            </div>
            {activeOrg && !isPlatformAdmin && (
              <p className="mt-2 truncate text-xs font-medium text-[#545C56]">
                {activeOrg.name}
              </p>
            )}
          </div>

          {isPlatformAdmin && (
            <div>
              <label
                htmlFor="desktop-org-switch"
                className="mb-1.5 block text-xs font-medium text-[#545C56]"
              >
                Workspace
              </label>
              <div className="relative">
                <select
                  id="desktop-org-switch"
                  value={activeOrg?.id ?? ""}
                  onChange={(e) => handleOrgSwitch(e.target.value)}
                  className="w-full appearance-none rounded-md border border-[#D8DED7] bg-[#F6F5F1] py-2 pl-3 pr-8 text-sm font-medium text-[#1B201C] focus:border-[#23563F] focus:outline-none"
                >
                  <option value="">Platform Admin</option>
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-[#545C56]" />
              </div>
            </div>
          )}

          {navItems}
        </div>

        <div className="border-t border-[#D8DED7] pt-4">
          <p className="truncate text-xs text-[#545C56]" title={userEmail}>
            {userEmail}
          </p>
          <p className="mt-0.5 text-[11px] font-medium uppercase tracking-wider text-[#545C56]">
            {isPlatformAdmin ? "Platform Admin" : "Company Admin"}
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-3 flex w-full items-center gap-2 rounded-md border border-[#D8DED7] bg-white px-3 py-2 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
          >
            <LogOut className="h-4 w-4 text-[#545C56]" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
