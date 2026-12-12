"use client";

import React, { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Link2, X } from "lucide-react";
import { PhotoCropper } from "@/components/invite/PhotoCropper";

export interface DialogEmployee {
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
}

export interface CardDetailsResult {
  employee: DialogEmployee;
  submission: {
    id: string;
    status: string;
    correction_reasons: Array<{ code: string; message: string }>;
  } | null;
  cardStatus: string | null;
}

type Mode = "direct" | "link";

const INPUT_CLASS =
  "min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none disabled:bg-[#F6F5F1] disabled:text-[#545C56]";
const LABEL_CLASS = "mb-1.5 block text-sm font-medium text-[#1B201C]";

/**
 * Adds an employee, or edits one who is already on the list. An admin either
 * fills in everything here, or saves the basics and sends the employee a link.
 */
export function EmployeeCardDialog({
  organizationId,
  employee,
  currentPhotoUrl,
  hasAssignedTemplate,
  photoAspectRatio,
  onClose,
  onEmployeeCreated,
  onSaved,
  onSendLink,
}: {
  organizationId: string;
  /** null to add someone new. */
  employee: DialogEmployee | null;
  currentPhotoUrl: string | null;
  hasAssignedTemplate: boolean;
  photoAspectRatio: number;
  onClose: () => void;
  onEmployeeCreated: (employee: DialogEmployee) => void;
  onSaved: (result: CardDetailsResult) => void;
  onSendLink: (employee: DialogEmployee) => void;
}) {
  const [mode, setMode] = useState<Mode>("direct");
  // Set once the employee exists, so trying again after a failed photo upload
  // updates that person instead of hitting the duplicate staff ID check.
  const [saved, setSaved] = useState<DialogEmployee | null>(employee);

  const [staffId, setStaffId] = useState(employee?.staff_id ?? "");
  const [fullName, setFullName] = useState(employee?.full_name ?? "");
  const [displayName, setDisplayName] = useState(employee?.display_name ?? "");
  const [department, setDepartment] = useState(employee?.department ?? "");
  const [jobTitle, setJobTitle] = useState(employee?.job_title ?? "");
  const [email, setEmail] = useState(employee?.email ?? "");

  const [rawImage, setRawImage] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ blob: Blob; previewUrl: string } | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);

  const photoUrl = photo?.previewUrl ?? currentPhotoUrl;
  const isLink = mode === "link";

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  function handlePhotoFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = ""; // lets the same file be picked again
    if (!file) return;
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      const src = reader.result;
      const probe = new Image();
      probe.onload = () => setRawImage(src);
      probe.onerror = () =>
        setError("That photo could not be opened. Use a JPG, PNG or WebP photo.");
      probe.src = src;
    };
    reader.onerror = () => setError("That photo could not be read. Try again.");
    reader.readAsDataURL(file);
  }

  async function createEmployee(): Promise<DialogEmployee> {
    const res = await fetch(`/api/organizations/${organizationId}/employees`, {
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
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Could not add the employee.");
    setSaved(data.employee);
    onEmployeeCreated(data.employee);
    return data.employee;
  }

  async function saveCardDetails(target: DialogEmployee) {
    const form = new FormData();
    form.append("full_name", fullName);
    form.append("display_name", displayName);
    form.append("department", department);
    form.append("job_title", jobTitle);
    form.append("email", email);
    if (photo && !isLink) {
      form.append("photo", new File([photo.blob], "photo.png", { type: "image/png" }));
    }
    const res = await fetch(
      `/api/organizations/${organizationId}/employees/${target.id}/card-details`,
      { method: "POST", body: form }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Could not save the card details.");
    return data as CardDetailsResult;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (rawImage && !isLink) {
      setError("Click “Confirm crop” on the photo first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (isLink) {
        // A retry after the employee was created keeps any corrected details.
        const target = saved
          ? (await saveCardDetails(saved)).employee
          : await createEmployee();
        onSendLink(target);
        return;
      }
      const target = saved ?? (await createEmployee());
      if (!employee && !photo) {
        onSaved({ employee: target, submission: null, cardStatus: null });
        return;
      }
      onSaved(await saveCardDetails(target));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setBusy(false);
    }
  }

  const submitLabel = busy
    ? "Saving..."
    : isLink
      ? "Add and create link"
      : photoUrl
        ? hasAssignedTemplate
          ? "Save and make card"
          : "Save details and photo"
        : employee
          ? "Save details"
          : "Add employee";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B201C]/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="employee-dialog-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-[#D8DED7] bg-white p-6 shadow-lg">
        <div className="flex items-center justify-between border-b border-[#D8DED7] pb-3">
          <h2
            id="employee-dialog-title"
            className="text-lg font-semibold text-[#1B201C]"
          >
            {employee ? "Details and photo" : "Add employee"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="inline-flex h-11 w-11 items-center justify-center rounded-md text-[#545C56] hover:bg-[#ECEEEB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!employee && (
          <fieldset className="mt-4">
            <legend className={LABEL_CLASS}>How do you want to add them?</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  {
                    key: "direct",
                    icon: ImagePlus,
                    title: "Add everything myself",
                    note: "You enter the details and photo. No link needed.",
                    disabled: false,
                  },
                  {
                    key: "link",
                    icon: Link2,
                    title: "Send the employee a link",
                    note: hasAssignedTemplate
                      ? "They add their own photo using a private link."
                      : "Needs a published card template first.",
                    disabled: !hasAssignedTemplate,
                  },
                ] as const
              ).map(({ key, icon: Icon, title, note, disabled }) => (
                <label
                  key={key}
                  className={`flex items-start gap-2.5 rounded-md border p-3 focus-within:ring-2 focus-within:ring-[#23563F] ${
                    mode === key
                      ? "border-[#23563F] bg-[#F6F5F1]"
                      : "border-[#D8DED7] bg-white"
                  } ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
                >
                  <input
                    type="radio"
                    name="add-mode"
                    value={key}
                    checked={mode === key}
                    disabled={disabled || busy}
                    onChange={() => setMode(key)}
                    className="sr-only"
                  />
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#23563F]" />
                  <span>
                    <span className="block text-sm font-medium text-[#1B201C]">
                      {title}
                    </span>
                    <span className="mt-0.5 block text-xs text-[#545C56]">
                      {note}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {error && (
          <div
            ref={errorRef}
            role="alert"
            className="mt-4 rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2 text-sm text-[#991B1B]"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="emp-staff-id" className={LABEL_CLASS}>
                Staff ID *
              </label>
              <input
                id="emp-staff-id"
                type="text"
                required
                maxLength={64}
                disabled={Boolean(saved)}
                value={staffId}
                onChange={(e) => setStaffId(e.target.value)}
                placeholder="NWL-0412"
                className={`${INPUT_CLASS} font-mono-id`}
              />
            </div>
            <div>
              <label htmlFor="emp-department" className={LABEL_CLASS}>
                Department
              </label>
              <input
                id="emp-department"
                type="text"
                maxLength={120}
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Operations"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label htmlFor="emp-full-name" className={LABEL_CLASS}>
              Official full name *
            </label>
            <input
              id="emp-full-name"
              type="text"
              required
              maxLength={160}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Marcus Vance"
              className={INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="emp-display-name" className={LABEL_CLASS}>
                Preferred display name
              </label>
              <input
                id="emp-display-name"
                type="text"
                maxLength={160}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Optional"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="emp-job-title" className={LABEL_CLASS}>
                Job title
              </label>
              <input
                id="emp-job-title"
                type="text"
                maxLength={120}
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder="Site Supervisor"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label htmlFor="emp-email" className={LABEL_CLASS}>
              Work email
            </label>
            <input
              id="emp-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Optional"
              className={INPUT_CLASS}
            />
          </div>

          {!isLink && (
            <div className="border-t border-[#D8DED7] pt-4">
              <p className={LABEL_CLASS}>Photo</p>
              {rawImage ? (
                <PhotoCropper
                  imageSrc={rawImage}
                  aspectRatio={photoAspectRatio}
                  onConfirm={(blob, previewUrl) => {
                    setPhoto({ blob, previewUrl });
                    setRawImage(null);
                    setError(null);
                  }}
                  onRetake={() => setRawImage(null)}
                  onUnreadable={() => {
                    setRawImage(null);
                    setError(
                      "This photo could not be opened. Choose a JPG or PNG photo."
                    );
                  }}
                />
              ) : (
                <div className="flex items-center gap-4">
                  {photoUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={photoUrl}
                      alt={`Photo of ${fullName || "the employee"}`}
                      style={{ aspectRatio: `${photoAspectRatio}` }}
                      className="w-20 shrink-0 rounded-md border border-[#D8DED7] object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <label className="flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-dashed border-[#D8DED7] bg-[#F6F5F1] px-4 text-sm font-medium text-[#1B201C] focus-within:border-[#23563F] hover:border-[#23563F]">
                      <Camera className="h-4 w-4 text-[#23563F]" />
                      <span>{photoUrl ? "Change photo" : "Choose photo"}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={(e) => handlePhotoFile(e.currentTarget)}
                      />
                    </label>
                    {!photoUrl && (
                      <p className="mt-1.5 text-xs text-[#545C56]">
                        No photo yet? Save now and add it later.
                      </p>
                    )}
                  </div>
                </div>
              )}
              {!hasAssignedTemplate && photoUrl && !rawImage && (
                <p className="mt-2 text-xs text-[#545C56]">
                  The card will be made when a card template is published.
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="min-h-[44px] rounded-md border border-[#D8DED7] bg-white px-4 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-60"
            >
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
