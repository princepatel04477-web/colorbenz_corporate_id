"use client";

import React, { useState } from "react";
import { Bell, MailPlus, Play, Upload } from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { SyncPreviewResult } from "@/lib/roster/sync-engine";

export function RosterSyncClient({
  organizationId,
  organizationName,
}: {
  organizationId: string;
  organizationName: string;
}) {
  const [csvText, setCsvText] = useState(
    "staff_id,full_name,department,job_title,email,status\n"
  );
  const [inviteNewHires, setInviteNewHires] = useState(true);
  const [preview, setPreview] = useState<SyncPreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleFileUpload(file: File | null) {
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setPreview(null);
  }

  async function handlePreview() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/organizations/${organizationId}/roster/sync`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "preview", csvText }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to preview CSV.");
        return;
      }
      setPreview(data.preview);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApply() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/organizations/${organizationId}/roster/sync`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "apply",
            csvText,
            inviteNewHires,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to apply sync.");
        return;
      }
      setNotice(
        `Sync applied: ${data.summary.new_hire} new hires, ${data.summary.printed_field_change} printed changes, ${data.summary.other_field_change} non-print updates, ${data.summary.explicit_deactivation} deactivations.`
      );
      const failed: Array<{ staff_id: string; message: string }> =
        data.failed ?? [];
      if (failed.length > 0) {
        setError(
          `${failed.length} problem(s): ${failed
            .slice(0, 5)
            .map((f) => `${f.staff_id}: ${f.message}`)
            .join(" · ")}`
        );
      }
      setPreview(null);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkAction(action: "bulk_invite" | "send_reminders") {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/organizations/${organizationId}/invites/bulk`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Bulk action failed.");
        return;
      }
      if (action === "bulk_invite") {
        setNotice(
          `Created ${data.createdCount} new invite(s) (${data.emailsSent} email(s) dispatched).`
        );
      } else {
        setNotice(
          `Processed ${data.eligibleCount} active invite(s) (${data.remindersSent} reminder email(s) sent).`
        );
      }
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-col gap-4 border-b border-[#D8DED7] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[#545C56]">
            {organizationName}
          </p>
          <h1 className="text-[28px] font-semibold tracking-tight text-[#1B201C] sm:text-[32px]">
            Roster Sync &amp; Bulk Invites
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleBulkAction("bulk_invite")}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#D8DED7] bg-white px-4 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
          >
            <MailPlus className="h-4 w-4 text-[#23563F]" />
            <span>Bulk invite uninvited</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleBulkAction("send_reminders")}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#D8DED7] bg-white px-4 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
          >
            <Bell className="h-4 w-4 text-[#23563F]" />
            <span>Send reminders</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-4 py-3 text-sm text-[#991B1B]"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-md border border-[#22C55E]/40 bg-[#DCFCE7] px-4 py-3 text-sm text-[#166534]">
          {notice}
        </div>
      )}

      <section className="rounded-lg border border-[#D8DED7] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1B201C]">
              CSV Roster Import &amp; Controlled Sync
            </h2>
            <p className="text-xs text-[#545C56]">
              Matches by Staff ID. Missing rows are not deactivated; use{" "}
              <code className="font-mono-id">status=inactive</code> for explicit
              departures.
            </p>
          </div>
          <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-md border border-[#D8DED7] bg-[#F6F5F1] px-3 text-xs font-medium text-[#1B201C] hover:bg-[#ECEEEB]">
            <Upload className="h-3.5 w-3.5" />
            <span>Upload CSV</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>

        <textarea
          rows={7}
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value);
            setPreview(null);
          }}
          className="w-full rounded-md border border-[#D8DED7] bg-[#F6F5F1] p-3 font-mono-id text-xs text-[#1B201C] focus:border-[#23563F] focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm text-[#1B201C]">
            <input
              type="checkbox"
              checked={inviteNewHires}
              onChange={(e) => setInviteNewHires(e.target.checked)}
            />
            <span>Create invites for new hires automatically</span>
          </label>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handlePreview}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#D8DED7] bg-white px-4 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
            >
              <span>Preview changes</span>
            </button>
            {preview && preview.errors.length === 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={handleApply}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432]"
              >
                <Play className="h-4 w-4" />
                <span>Apply sync</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {preview && (
        <section className="rounded-lg border border-[#D8DED7] bg-white p-5 space-y-4">
          <div className="flex flex-wrap gap-3 text-xs font-medium">
            <span className="rounded bg-[#DCFCE7] px-2.5 py-1 text-[#166534]">
              New hires: {preview.counts.new_hire}
            </span>
            <span className="rounded bg-[#FEF3C7] px-2.5 py-1 text-[#92400E]">
              Printed changes: {preview.counts.printed_field_change}
            </span>
            <span className="rounded bg-[#ECEEEB] px-2.5 py-1 text-[#545C56]">
              Other changes: {preview.counts.other_field_change}
            </span>
            <span className="rounded bg-[#FEE2E2] px-2.5 py-1 text-[#991B1B]">
              Deactivations: {preview.counts.explicit_deactivation}
            </span>
            <span className="rounded bg-[#ECEEEB] px-2.5 py-1 text-[#545C56]">
              Unchanged: {preview.counts.unchanged}
            </span>
          </div>

          {preview.errors.length > 0 && (
            <div className="rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] p-3 text-xs text-[#991B1B]">
              <p className="font-semibold">Validation errors</p>
              <ul className="mt-1 list-disc pl-4">
                {preview.errors.map((err, i) => (
                  <li key={i}>
                    Row {err.rowNumber}
                    {err.staff_id ? ` (${err.staff_id})` : ""}: {err.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border border-[#D8DED7]">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm tabular-nums">
              <thead>
                <tr className="border-b border-[#D8DED7] bg-[#F6F5F1] text-xs font-medium uppercase text-[#545C56]">
                  <th className="px-4 py-2.5">Staff ID</th>
                  <th className="px-4 py-2.5">Name</th>
                  <th className="px-4 py-2.5">Classification</th>
                  <th className="px-4 py-2.5">Changed Fields</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D8DED7]">
                {preview.items.map((item, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-2.5 font-mono-id text-xs">
                      {item.row.staff_id}
                    </td>
                    <td className="px-4 py-2.5">{item.row.full_name}</td>
                    <td className="px-4 py-2.5">
                      <StatusBadge
                        status={
                          item.classification === "new_hire"
                            ? "ready"
                            : item.classification === "printed_field_change"
                              ? "pending"
                              : item.classification === "explicit_deactivation"
                                ? "revoked"
                                : "draft"
                        }
                        label={item.classification.replace(/_/g, " ")}
                      />
                    </td>
                    <td className="px-4 py-2.5 font-mono-id text-xs text-[#545C56]">
                      {item.changedFields.join(", ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
