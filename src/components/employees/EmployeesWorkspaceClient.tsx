"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  Copy,
  FileDown,
  Link2,
  Plus,
  RefreshCw,
  Search,
  ShieldOff,
  Users,
  X,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";

export interface EmployeeRow {
  id: string;
  organization_id: string;
  staff_id: string;
  full_name: string;
  display_name: string | null;
  department: string;
  job_title: string;
  email: string | null;
  status: string;
  created_at: string;
  intake_status?: string;
  card_status?: string;
  latest_card_id?: string | null;
}

interface InviteDetail {
  id: string;
  purpose: string;
  status: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

interface SubmissionDetail {
  id: string;
  status: string;
  cropped_photo_path: string | null;
  correction_reasons: Array<{ code: string; message: string }>;
  submitted_at: string | null;
  created_at: string;
}

interface IssuedCardDetail {
  id: string;
  card_number: string;
  issuance_type: string;
  replacement_reason: string | null;
  status: string;
  front_pdf_path: string | null;
  back_pdf_path: string | null;
  issued_at: string | null;
  created_at: string;
}

export function EmployeesWorkspaceClient({
  organizationId,
  organizationName,
  hasAssignedTemplate,
  initialEmployees,
}: {
  organizationId: string;
  organizationName: string;
  hasAssignedTemplate: boolean;
  initialEmployees: EmployeeRow[];
}) {
  const [employees, setEmployees] = useState<EmployeeRow[]>(initialEmployees);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeRow | null>(
    null
  );

  const [invites, setInvites] = useState<InviteDetail[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionDetail[]>([]);
  const [issuedCards, setIssuedCards] = useState<IssuedCardDetail[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState<string | null>(
    null
  );
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [showAddModal, setShowAddModal] = useState(false);
  const [staffId, setStaffId] = useState("");
  const [fullName, setFullName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [department, setDepartment] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filteredEmployees = useMemo(() => {
    const q = query.trim().toLowerCase();
    return employees.filter((emp) => {
      const intake = emp.intake_status ?? "not_invited";
      if (statusFilter !== "all" && intake !== statusFilter) return false;
      if (!q) return true;
      return (
        emp.full_name.toLowerCase().includes(q) ||
        emp.staff_id.toLowerCase().includes(q) ||
        emp.department.toLowerCase().includes(q)
      );
    });
  }, [employees, query, statusFilter]);

  async function selectEmployee(emp: EmployeeRow) {
    setSelectedEmployee(emp);
    setGeneratedInviteUrl(null);
    setInviteError(null);
    setLoadingDetails(true);
    try {
      const res = await fetch(
        `/api/organizations/${organizationId}/employees/${emp.id}/invites`
      );
      const data = await res.json();
      if (res.ok) {
        setInvites(data.invites ?? []);
        setSubmissions(data.submissions ?? []);
        setIssuedCards(data.issuedCards ?? []);
      }
    } finally {
      setLoadingDetails(false);
    }
  }

  async function handleGenerateInvite(replaceActive = true) {
    if (!selectedEmployee) return;
    setInviteBusy(true);
    setInviteError(null);
    setGeneratedInviteUrl(null);
    try {
      const res = await fetch(
        `/api/organizations/${organizationId}/employees/${selectedEmployee.id}/invites`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ replaceActive }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setInviteError(data.error || "Could not create invite.");
        return;
      }
      setGeneratedInviteUrl(data.inviteUrl);
      setInvites((prev) => [
        data.invite,
        ...prev.map((i) =>
          i.status === "active" ? { ...i, status: "revoked" } : i
        ),
      ]);
      setEmployees((prev) =>
        prev.map((e) =>
          e.id === selectedEmployee.id &&
          (!e.intake_status || e.intake_status === "not_invited")
            ? { ...e, intake_status: "invited" }
            : e
        )
      );
    } finally {
      setInviteBusy(false);
    }
  }

  async function handleRevokeInvite(inviteId: string) {
    if (!selectedEmployee) return;
    setInviteBusy(true);
    setInviteError(null);
    try {
      const res = await fetch(
        `/api/organizations/${organizationId}/employees/${selectedEmployee.id}/invites`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ inviteId }),
        }
      );
      if (res.ok) {
        setInvites((prev) =>
          prev.map((i) => (i.id === inviteId ? { ...i, status: "revoked" } : i))
        );
        setGeneratedInviteUrl(null);
      }
    } finally {
      setInviteBusy(false);
    }
  }

  async function handleCopyInvite() {
    if (!generatedInviteUrl) return;
    await navigator.clipboard.writeText(generatedInviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleAddEmployee(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);

    try {
      const res = await fetch(
        `/api/organizations/${organizationId}/employees`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            staff_id: staffId,
            full_name: fullName,
            display_name: displayName || null,
            department,
            job_title: jobTitle,
            email: email || null,
          }),
        }
      );

      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Failed to add employee.");
        return;
      }

      const newEmp: EmployeeRow = {
        ...data.employee,
        intake_status: "not_invited",
        card_status: "none",
      };
      setEmployees((prev) => [newEmp, ...prev]);
      selectEmployee(newEmp);
      setStaffId("");
      setFullName("");
      setDisplayName("");
      setDepartment("");
      setJobTitle("");
      setEmail("");
      setShowAddModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSubmitting(false);
    }
  }

  const activeInvite = invites.find((i) => i.status === "active");

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 border-b border-[#D8DED7] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[#545C56]">
            {organizationName}
          </p>
          <h1 className="text-[28px] font-semibold tracking-tight text-[#1B201C] sm:text-[32px]">
            Employees
          </h1>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setShowAddModal(true);
          }}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white transition-colors hover:bg-[#1B4432]"
        >
          <Plus className="h-4 w-4" />
          <span>Add employee</span>
        </button>
      </div>

      {!hasAssignedTemplate && (
        <div className="mt-4 rounded-md border border-[#F59E0B]/40 bg-[#FEF3C7] px-4 py-3 text-sm text-[#92400E]">
          No published card template is assigned to this workspace yet. A
          Colorbenz platform admin must publish and assign a template before
          employee invite links can be generated.
        </div>
      )}

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#545C56]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, staff ID, or department..."
            aria-label="Search employees"
            className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white pl-9 pr-3 text-sm text-[#1B201C] placeholder:text-[#545C56]/70 focus:border-[#23563F] focus:outline-none"
          />
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Submission status filter"
        >
          {[
            ["all", "All"],
            ["invited", "Invited"],
            ["in_review", "In review"],
            ["needs_correction", "Needs correction"],
            ["action_required", "Action required"],
            ["approved", "Ready"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`min-h-[38px] rounded-md border px-3 text-xs font-medium transition-colors ${
                statusFilter === key
                  ? "border-[#23563F] bg-[#23563F] text-white"
                  : "border-[#D8DED7] bg-white text-[#545C56] hover:text-[#1B201C]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className={selectedEmployee ? "lg:col-span-8" : "lg:col-span-12"}>
          {filteredEmployees.length === 0 ? (
            <div className="rounded-lg border border-[#D8DED7] bg-white p-8 text-center">
              <Users className="mx-auto h-8 w-8 text-[#545C56]" />
              <h2 className="mt-3 text-base font-semibold text-[#1B201C]">
                {employees.length === 0
                  ? "No employees in this roster yet"
                  : "No matching employees"}
              </h2>
              <p className="mt-1 text-sm text-[#545C56]">
                {employees.length === 0
                  ? "Add your first employee manually to start preparing ID cards."
                  : "Try adjusting your search query or status filter."}
              </p>
              {employees.length === 0 && (
                <button
                  type="button"
                  onClick={() => setShowAddModal(true)}
                  className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432]"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add employee</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#D8DED7] bg-white">
              <table className="w-full min-w-[680px] border-collapse text-left text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-[#D8DED7] bg-[#F6F5F1] text-xs font-medium uppercase tracking-wider text-[#545C56]">
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Staff ID</th>
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Submission</th>
                    <th className="px-4 py-3">Card</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D8DED7]">
                  {filteredEmployees.map((emp) => {
                    const isSelected = selectedEmployee?.id === emp.id;
                    return (
                      <tr
                        key={emp.id}
                        tabIndex={0}
                        onClick={() => selectEmployee(emp)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            selectEmployee(emp);
                          }
                        }}
                        className={`cursor-pointer transition-colors hover:bg-[#F6F5F1]/70 focus:bg-[#F6F5F1] focus:outline-none ${
                          isSelected ? "bg-[#F6F5F1]" : ""
                        }`}
                      >
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-[#1B201C]">
                            {emp.full_name}
                          </div>
                          {emp.job_title && (
                            <div className="text-xs text-[#545C56]">
                              {emp.job_title}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-mono-id text-xs font-medium text-[#1B201C]">
                          {emp.staff_id}
                        </td>
                        <td className="px-4 py-3.5 text-[#545C56]">
                          {emp.department || "—"}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            status={
                              emp.intake_status === "not_invited"
                                ? "draft"
                                : emp.intake_status ?? "draft"
                            }
                            label={
                              emp.intake_status === "not_invited"
                                ? "Not invited"
                                : undefined
                            }
                          />
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            status={
                              emp.card_status && emp.card_status !== "none"
                                ? emp.card_status === "issued" ||
                                  emp.card_status === "printed"
                                  ? "ready"
                                  : "pending"
                                : "draft"
                            }
                            label={
                              emp.card_status && emp.card_status !== "none"
                                ? emp.card_status
                                : "None"
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {selectedEmployee && (
          <aside className="space-y-5 rounded-lg border border-[#D8DED7] bg-white p-5 lg:col-span-4">
            <div className="flex items-start justify-between border-b border-[#D8DED7] pb-3">
              <div className="min-w-0">
                <p className="font-mono-id text-xs font-medium text-[#545C56]">
                  {selectedEmployee.staff_id}
                </p>
                <h2 className="mt-0.5 truncate text-lg font-semibold text-[#1B201C]">
                  {selectedEmployee.full_name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEmployee(null)}
                aria-label="Close employee details"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#545C56] hover:bg-[#ECEEEB]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-[#545C56]">Department</dt>
                <dd className="text-right font-medium text-[#1B201C]">
                  {selectedEmployee.department || "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#545C56]">Job title</dt>
                <dd className="text-right font-medium text-[#1B201C]">
                  {selectedEmployee.job_title || "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#545C56]">Email</dt>
                <dd className="truncate text-right font-medium text-[#1B201C]">
                  {selectedEmployee.email || "—"}
                </dd>
              </div>
            </dl>

            <div className="space-y-3 border-t border-[#D8DED7] pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#545C56]">
                Private Intake Link
              </h3>

              {inviteError && (
                <div
                  role="alert"
                  className="rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2 text-xs text-[#991B1B]"
                >
                  {inviteError}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={inviteBusy || !hasAssignedTemplate}
                  onClick={() => handleGenerateInvite(true)}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-md bg-[#23563F] px-3 text-xs font-medium text-white hover:bg-[#1B4432] disabled:opacity-60"
                >
                  {activeInvite ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Replace link</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="h-3.5 w-3.5" />
                      <span>Create invite</span>
                    </>
                  )}
                </button>

                {activeInvite && (
                  <button
                    type="button"
                    disabled={inviteBusy}
                    onClick={() => handleRevokeInvite(activeInvite.id)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-[#EF4444]/40 bg-white px-3 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2]"
                  >
                    <ShieldOff className="h-3.5 w-3.5" />
                    <span>Revoke</span>
                  </button>
                )}
              </div>

              {generatedInviteUrl && (
                <div className="rounded-md border border-[#22C55E]/40 bg-[#DCFCE7] p-3">
                  <p className="text-xs font-medium text-[#166534]">
                    Private invite link ready
                  </p>
                  <div className="mt-2 flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={generatedInviteUrl}
                      aria-label="Employee invite URL"
                      className="min-h-[34px] flex-1 rounded border border-[#D8DED7] bg-white px-2 font-mono-id text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={handleCopyInvite}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#D8DED7] bg-white px-2.5 text-xs font-medium"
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

              {loadingDetails ? (
                <p className="text-xs text-[#545C56]">Loading history...</p>
              ) : (
                <>
                  {invites.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[#545C56]">
                        Invite History
                      </p>
                      <ul className="divide-y divide-[#D8DED7] text-xs">
                        {invites.slice(0, 4).map((inv) => (
                          <li
                            key={inv.id}
                            className="flex items-center justify-between py-1.5"
                          >
                            <span className="capitalize text-[#545C56]">
                              {inv.purpose}
                            </span>
                            <StatusBadge status={inv.status} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {submissions.length > 0 && (
                    <div className="space-y-1.5 border-t border-[#D8DED7] pt-3">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[#545C56]">
                        Submissions
                      </p>
                      <ul className="space-y-2 text-xs">
                        {submissions.slice(0, 3).map((sub) => (
                          <li
                            key={sub.id}
                            className="rounded border border-[#D8DED7] bg-[#F6F5F1] p-2.5"
                          >
                            <div className="flex items-center justify-between">
                              <StatusBadge status={sub.status} />
                              <span className="text-[11px] text-[#545C56]">
                                {new Date(sub.created_at).toLocaleDateString()}
                              </span>
                            </div>
                            {sub.correction_reasons?.length > 0 && (
                              <ul className="mt-1.5 list-disc pl-4 text-[#991B1B]">
                                {sub.correction_reasons.map((r, idx) => (
                                  <li key={idx}>{r.message}</li>
                                ))}
                              </ul>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {issuedCards.length > 0 && (
                    <div className="space-y-2 border-t border-[#D8DED7] pt-3">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[#545C56]">
                        Issued Cards &amp; PDFs
                      </p>
                      <ul className="space-y-2 text-xs">
                        {issuedCards.map((card) => (
                          <li
                            key={card.id}
                            className="rounded border border-[#D8DED7] bg-[#F6F5F1] p-2.5 space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono-id font-medium text-[#1B201C]">
                                {card.card_number}
                              </span>
                              <StatusBadge
                                status={
                                  card.status === "issued" ||
                                  card.status === "printed"
                                    ? "ready"
                                    : card.status === "replaced" ||
                                        card.status === "void"
                                      ? "inactive"
                                      : "pending"
                                }
                                label={card.status}
                              />
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {card.front_pdf_path && (
                                <a
                                  href={`/api/files/issued-cards-pdf/${card.front_pdf_path}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[#D8DED7] bg-white px-2.5 text-xs font-medium text-[#1B201C] hover:bg-[#ECEEEB]"
                                >
                                  <FileDown className="h-3.5 w-3.5 text-[#23563F]" />
                                  <span>Front PDF</span>
                                </a>
                              )}
                              {card.back_pdf_path && (
                                <a
                                  href={`/api/files/issued-cards-pdf/${card.back_pdf_path}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[#D8DED7] bg-white px-2.5 text-xs font-medium text-[#1B201C] hover:bg-[#ECEEEB]"
                                >
                                  <FileDown className="h-3.5 w-3.5 text-[#23563F]" />
                                  <span>Back PDF</span>
                                </a>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B201C]/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-employee-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-[#D8DED7] bg-white p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-[#D8DED7] pb-3">
              <h2
                id="add-employee-title"
                className="text-lg font-semibold text-[#1B201C]"
              >
                Add employee
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close modal"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#545C56] hover:bg-[#ECEEEB]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mt-4 rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2 text-sm text-[#991B1B]"
              >
                {formError}
              </div>
            )}

            <form onSubmit={handleAddEmployee} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="emp-staff-id"
                    className="mb-1.5 block text-sm font-medium text-[#1B201C]"
                  >
                    Staff ID *
                  </label>
                  <input
                    id="emp-staff-id"
                    type="text"
                    required
                    value={staffId}
                    onChange={(e) => setStaffId(e.target.value)}
                    placeholder="NWL-0412"
                    className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 font-mono-id text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="emp-department"
                    className="mb-1.5 block text-sm font-medium text-[#1B201C]"
                  >
                    Department
                  </label>
                  <input
                    id="emp-department"
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="Operations"
                    className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="emp-full-name"
                  className="mb-1.5 block text-sm font-medium text-[#1B201C]"
                >
                  Official full name *
                </label>
                <input
                  id="emp-full-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Marcus Vance"
                  className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="emp-display-name"
                    className="mb-1.5 block text-sm font-medium text-[#1B201C]"
                  >
                    Preferred display name
                  </label>
                  <input
                    id="emp-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Optional"
                    className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="emp-job-title"
                    className="mb-1.5 block text-sm font-medium text-[#1B201C]"
                  >
                    Job title
                  </label>
                  <input
                    id="emp-job-title"
                    type="text"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    placeholder="Site Supervisor"
                    className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="emp-email"
                  className="mb-1.5 block text-sm font-medium text-[#1B201C]"
                >
                  Work email
                </label>
                <input
                  id="emp-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="marcus.vance@northwind.com"
                  className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="min-h-[44px] rounded-md border border-[#D8DED7] bg-white px-4 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-60"
                >
                  {submitting ? "Saving..." : "Add employee"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
