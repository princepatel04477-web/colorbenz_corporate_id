"use client";

import React, { useMemo, useState } from "react";
import { CheckCircle2, FileDown, Printer, RefreshCw, X } from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface CardItem {
  id: string;
  employee_id: string;
  employee_name: string;
  staff_id: string;
  department: string;
  card_number: string;
  issuance_type: string;
  replacement_reason: string | null;
  status: string;
  front_pdf_path: string | null;
  back_pdf_path: string | null;
  supersedes_card_id: string | null;
  issued_at: string | null;
  created_at: string;
}

interface BatchItem {
  id: string;
  batch_code: string;
  status: string;
  sheet_pdf_path: string | null;
  printed_at: string | null;
  created_at: string;
}

export function PrintQueueClient({
  organizationId,
  organizationName,
  initialCards,
  initialBatches,
}: {
  organizationId: string;
  organizationName: string;
  initialCards: CardItem[];
  initialBatches: BatchItem[];
}) {
  const [cards, setCards] = useState<CardItem[]>(initialCards);
  const [batches, setBatches] = useState<BatchItem[]>(initialBatches);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeCard, setActiveCard] = useState<CardItem | null>(null);

  // Sheet Layout Config
  const [columns, setColumns] = useState(2);
  const [rows, setRows] = useState(4);
  const [bleedMm, setBleedMm] = useState(2);
  const [cropMarks, setCropMarks] = useState(true);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Replacement Modal
  const [replaceReason, setReplaceReason] = useState<
    "lost" | "damaged" | "outdated"
  >("damaged");
  const [forceNewPhoto, setForceNewPhoto] = useState(false);
  const [showReplaceModal, setShowReplaceModal] = useState(false);

  const queuedCards = useMemo(
    () => cards.filter((c) => c.status === "queued"),
    [cards]
  );

  function toggleCardSelection(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function refreshQueue() {
    const res = await fetch(`/api/organizations/${organizationId}/print-queue`);
    if (res.ok) {
      const data = await res.json();
      setCards(
        (data.cards ?? []).map(
          (c: CardItem & { employees?: { full_name?: string; staff_id?: string; department?: string } }) => ({
            ...c,
            employee_name: c.employees?.full_name ?? c.employee_name ?? "Unknown",
            staff_id: c.employees?.staff_id ?? c.staff_id ?? "",
            department: c.employees?.department ?? c.department ?? "",
          })
        )
      );
      setBatches(data.batches ?? []);
    }
  }

  async function handleGenerateBatch() {
    if (selectedIds.size === 0) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/organizations/${organizationId}/print-queue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardIds: Array.from(selectedIds),
          layout: {
            page_width_mm: 210,
            page_height_mm: 297,
            columns,
            rows,
            margin_x_mm: 14,
            margin_y_mm: 18,
            gap_x_mm: 10,
            gap_y_mm: 10,
            bleed_mm: bleedMm,
            crop_marks: cropMarks,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to generate print batch.");
        return;
      }
      setSelectedIds(new Set());
      await refreshQueue();
      setNotice(`Print batch ${data.batch.batch_code} sheet PDF generated.`);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkBatchPrinted(batchId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/organizations/${organizationId}/print-queue`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId, status: "printed" }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Could not mark the batch as printed.");
        return;
      }
      await refreshQueue();
      setNotice("Batch and included cards marked as printed.");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestReplacement(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCard) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/organizations/${organizationId}/cards/${activeCard.id}/replace`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reason: replaceReason,
            forceNewPhoto,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to request replacement.");
        return;
      }
      setShowReplaceModal(false);
      await refreshQueue();
      setNotice(
        data.mode === "reissued_to_print_queue"
          ? "Replacement card created using approved photo and queued for print."
          : `Resubmission invite created for new photo: ${data.inviteUrl}`
      );
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const employeeHistory = useMemo(() => {
    if (!activeCard) return [];
    return cards.filter((c) => c.employee_id === activeCard.employee_id);
  }, [activeCard, cards]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 border-b border-[#D8DED7] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[#545C56]">
            {organizationName}
          </p>
          <h1 className="text-[28px] font-semibold tracking-tight text-[#1B201C] sm:text-[32px]">
            Print Queue
          </h1>
        </div>
        <button
          type="button"
          disabled={busy || selectedIds.size === 0}
          onClick={handleGenerateBatch}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-50"
        >
          <Printer className="h-4 w-4" />
          <span>Generate sheet PDF ({selectedIds.size})</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-4 py-3 text-sm text-[#991B1B]"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-4 rounded-md border border-[#22C55E]/40 bg-[#DCFCE7] px-4 py-3 text-sm text-[#166534]">
          {notice}
        </div>
      )}

      {/* Printer Layout Configuration */}
      <div className="mt-5 flex flex-wrap items-end gap-4 rounded-lg border border-[#D8DED7] bg-white p-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#545C56]">
            Columns (A4)
          </label>
          <input
            type="number"
            min={1}
            max={4}
            value={columns}
            onChange={(e) => setColumns(Number(e.target.value))}
            className="min-h-[38px] w-20 rounded border border-[#D8DED7] px-2.5 font-mono-id text-xs"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[#545C56]">
            Rows (A4)
          </label>
          <input
            type="number"
            min={1}
            max={6}
            value={rows}
            onChange={(e) => setRows(Number(e.target.value))}
            className="min-h-[38px] w-20 rounded border border-[#D8DED7] px-2.5 font-mono-id text-xs"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[#545C56]">
            Bleed (mm)
          </label>
          <input
            type="number"
            step="0.5"
            min={0}
            max={5}
            value={bleedMm}
            onChange={(e) => setBleedMm(Number(e.target.value))}
            className="min-h-[38px] w-20 rounded border border-[#D8DED7] px-2.5 font-mono-id text-xs"
          />
        </div>
        <label className="flex min-h-[38px] items-center gap-2 text-xs font-medium text-[#1B201C]">
          <input
            type="checkbox"
            checked={cropMarks}
            onChange={(e) => setCropMarks(e.target.checked)}
          />
          <span>Include crop marks</span>
        </label>
      </div>

      {/* Print Batches */}
      {batches.length > 0 && (
        <section className="mt-6 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#545C56]">
            Print Batches
          </h2>
          <div className="overflow-x-auto rounded-lg border border-[#D8DED7] bg-white">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm tabular-nums">
              <thead>
                <tr className="border-b border-[#D8DED7] bg-[#F6F5F1] text-xs font-medium uppercase text-[#545C56]">
                  <th className="px-4 py-2.5">Batch</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D8DED7]">
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3 font-mono-id text-xs font-medium">
                      {b.batch_code}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        status={b.status === "printed" ? "ready" : "pending"}
                        label={b.status}
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {b.sheet_pdf_path && (
                          <a
                            href={`/api/files/issued-cards-pdf/${b.sheet_pdf_path}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#D8DED7] bg-white px-2.5 text-xs font-medium hover:bg-[#F6F5F1]"
                          >
                            <FileDown className="h-3.5 w-3.5 text-[#23563F]" />
                            <span>Sheet PDF</span>
                          </a>
                        )}
                        {b.status !== "printed" && (
                          <button
                            type="button"
                            onClick={() => handleMarkBatchPrinted(b.id)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded bg-[#23563F] px-2.5 text-xs font-medium text-white hover:bg-[#1B4432]"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Mark printed</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Cards & Detail Panel */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className={activeCard ? "lg:col-span-8" : "lg:col-span-12"}>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#545C56]">
              Issued Cards ({cards.length}) · {queuedCards.length} queued
            </h2>
            {queuedCards.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(new Set(queuedCards.map((c) => c.id)))
                }
                className="text-xs font-medium text-[#23563F] hover:underline"
              >
                Select all queued
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#D8DED7] bg-white">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm tabular-nums">
              <thead>
                <tr className="border-b border-[#D8DED7] bg-[#F6F5F1] text-xs font-medium uppercase text-[#545C56]">
                  <th className="w-10 px-3 py-3">Sel</th>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Staff ID</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D8DED7]">
                {cards.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-sm text-[#545C56]"
                    >
                      No issued cards in the print queue yet.
                    </td>
                  </tr>
                ) : (
                  cards.map((card) => (
                    <tr
                      key={card.id}
                      onClick={() => setActiveCard(card)}
                      className={`cursor-pointer hover:bg-[#F6F5F1]/70 ${
                        activeCard?.id === card.id ? "bg-[#F6F5F1]" : ""
                      }`}
                    >
                      <td
                        className="px-3 py-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Select ${card.card_number}`}
                          disabled={card.status !== "queued"}
                          checked={selectedIds.has(card.id)}
                          onChange={() => toggleCardSelection(card.id)}
                        />
                      </td>
                      <td className="px-4 py-3 font-medium text-[#1B201C]">
                        {card.employee_name}
                      </td>
                      <td className="px-4 py-3 font-mono-id text-xs">
                        {card.staff_id}
                      </td>
                      <td className="px-4 py-3 capitalize text-[#545C56]">
                        {card.issuance_type}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          status={
                            card.status === "printed" || card.status === "issued"
                              ? "ready"
                              : card.status === "replaced" || card.status === "void"
                                ? "inactive"
                                : "pending"
                          }
                          label={card.status}
                        />
                      </td>
                      <td
                        className="px-4 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {card.front_pdf_path && (
                          <a
                            href={`/api/files/issued-cards-pdf/${card.front_pdf_path}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[#D8DED7] bg-white px-2.5 text-xs font-medium hover:bg-[#F6F5F1]"
                          >
                            <FileDown className="h-3.5 w-3.5 text-[#23563F]" />
                            <span>Front</span>
                          </a>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {activeCard && (
          <aside className="space-y-4 rounded-lg border border-[#D8DED7] bg-white p-5 lg:col-span-4">
            <div className="flex items-start justify-between border-b border-[#D8DED7] pb-3">
              <div>
                <p className="font-mono-id text-xs text-[#545C56]">
                  {activeCard.card_number}
                </p>
                <h3 className="text-lg font-semibold text-[#1B201C]">
                  {activeCard.employee_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveCard(null)}
                aria-label="Close card details"
                className="rounded p-1 text-[#545C56] hover:bg-[#ECEEEB]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {activeCard.front_pdf_path && (
                <a
                  href={`/api/files/issued-cards-pdf/${activeCard.front_pdf_path}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-md border border-[#D8DED7] bg-white px-3 text-xs font-medium hover:bg-[#F6F5F1]"
                >
                  <FileDown className="h-3.5 w-3.5 text-[#23563F]" />
                  <span>Front PDF</span>
                </a>
              )}
              {activeCard.back_pdf_path && (
                <a
                  href={`/api/files/issued-cards-pdf/${activeCard.back_pdf_path}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-md border border-[#D8DED7] bg-white px-3 text-xs font-medium hover:bg-[#F6F5F1]"
                >
                  <FileDown className="h-3.5 w-3.5 text-[#23563F]" />
                  <span>Back PDF</span>
                </a>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowReplaceModal(true)}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-md bg-[#23563F] px-3 text-xs font-medium text-white hover:bg-[#1B4432]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Request replacement</span>
            </button>

            <div className="border-t border-[#D8DED7] pt-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#545C56]">
                Issuance History
              </p>
              <ul className="mt-2 space-y-2 text-xs">
                {employeeHistory.map((h) => (
                  <li
                    key={h.id}
                    className="flex items-center justify-between rounded border border-[#D8DED7] bg-[#F6F5F1] px-3 py-2"
                  >
                    <div>
                      <p className="font-mono-id font-medium text-[#1B201C]">
                        {h.card_number}
                      </p>
                      <p className="capitalize text-[#545C56]">
                        {h.issuance_type}
                        {h.replacement_reason ? ` · ${h.replacement_reason}` : ""}
                      </p>
                    </div>
                    <StatusBadge
                      status={
                        h.status === "printed" || h.status === "issued"
                          ? "ready"
                          : h.status === "replaced" || h.status === "void"
                            ? "inactive"
                            : "pending"
                      }
                      label={h.status}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        )}
      </div>

      {showReplaceModal && activeCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B201C]/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleRequestReplacement}
            className="w-full max-w-md space-y-4 rounded-lg border border-[#D8DED7] bg-white p-6 shadow-lg"
          >
            <h2 className="text-lg font-semibold text-[#1B201C]">
              Request card replacement
            </h2>
            <p className="text-xs text-[#545C56]">
              Creates a separate issuance record and marks {activeCard.card_number}{" "}
              as replaced.
            </p>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#1B201C]">
                Reason
              </label>
              <select
                value={replaceReason}
                onChange={(e) =>
                  setReplaceReason(
                    e.target.value as "lost" | "damaged" | "outdated"
                  )
                }
                className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm"
              >
                <option value="lost">Lost</option>
                <option value="damaged">Damaged</option>
                <option value="outdated">Outdated</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-sm text-[#1B201C]">
              <input
                type="checkbox"
                checked={forceNewPhoto}
                onChange={(e) => setForceNewPhoto(e.target.checked)}
              />
              <span>Require employee to submit a new photo</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowReplaceModal(false)}
                className="min-h-[44px] rounded-md border border-[#D8DED7] px-4 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432]"
              >
                {busy ? "Processing..." : "Confirm replacement"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
