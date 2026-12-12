"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Lock,
  Upload,
} from "lucide-react";
import { CardPreview } from "@/components/cards/CardPreview";
import { PhotoCropper } from "@/components/invite/PhotoCropper";
import type { ValidatedInviteContext } from "@/lib/invites/validate";
import type { TemplateSide } from "@/lib/templates/schema";

interface EmployeeInviteFlowProps {
  token: string;
  data: ValidatedInviteContext;
}

export function EmployeeInviteFlow({ token, data }: EmployeeInviteFlowProps) {
  const { organization, employee, templateVersion, previousSubmission } = data;

  const hasPhotoCorrection = Boolean(
    previousSubmission?.correction_reasons?.some(
      (r) => !r.field || r.field === "photo"
    )
  );

  const [step, setStep] = useState<1 | 2 | 3>(hasPhotoCorrection ? 2 : 1);
  const [previewSide, setPreviewSide] = useState<TemplateSide>("front");

  // Initialize field values from previous submission or official roster
  const [editableValues, setEditableValues] = useState<Record<string, string>>(
    () => {
      const base: Record<string, string> = {
        full_name: employee.full_name,
        display_name: employee.display_name || employee.full_name,
        staff_id: employee.staff_id,
        department: employee.department || "",
        job_title: employee.job_title || "",
        email: employee.email || "",
      };
      // Keep what the employee typed last time, but never in a locked field:
      // the roster may have changed since, and they could not correct it.
      for (const field of templateVersion.fields_schema) {
        if (field.type === "photo" || field.locked_to_roster) continue;
        const previous = previousSubmission?.submitted_fields?.[field.key];
        if (previous) base[field.key] = previous;
      }
      return base;
    }
  );

  const [rawImageSrc, setRawImageSrc] = useState<string | null>(null);
  const [originalPhotoPath, setOriginalPhotoPath] = useState<string | null>(
    previousSubmission?.photo_path ?? null
  );
  const [croppedPhotoPath, setCroppedPhotoPath] = useState<string | null>(
    previousSubmission?.cropped_photo_path ?? null
  );
  const [croppedPreviewUrl, setCroppedPreviewUrl] = useState<string | null>(
    previousSubmission?.cropped_photo_path
      ? `/api/invites/${encodeURIComponent(token)}/photo?path=${encodeURIComponent(
          previousSubmission.cropped_photo_path
        )}`
      : null
  );

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const photoField = useMemo(
    () => templateVersion.fields_schema.find((f) => f.type === "photo"),
    [templateVersion.fields_schema]
  );

  const photoAspectRatio = photoField
    ? photoField.width_mm / photoField.height_mm
    : 24 / 30;

  const textFields = useMemo(
    () => templateVersion.fields_schema.filter((f) => f.type === "text"),
    [templateVersion.fields_schema]
  );

  async function handleFileSelect(file: File | null) {
    if (!file) return;
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setRawImageSrc(reader.result);
      }
    };
    reader.onerror = () =>
      setError("This photo could not be opened. Choose another one.");
    reader.readAsDataURL(file);

    // Keep the original too. The card only needs the cropped photo, so a
    // failure here does not stop the employee.
    setOriginalPhotoPath(null);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("kind", "original");
    try {
      const res = await fetch(`/api/invites/${encodeURIComponent(token)}/photo`, {
        method: "POST",
        body: fd,
      });
      if (res.ok) {
        const json = await res.json();
        setOriginalPhotoPath(json.path);
      }
    } catch {
      // See above.
    }
  }

  async function handleConfirmCrop(blob: Blob, previewDataUrl: string) {
    setUploadingPhoto(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", new File([blob], "portrait-crop.png", { type: "image/png" }));
      fd.append("kind", "cropped");

      const res = await fetch(`/api/invites/${encodeURIComponent(token)}/photo`, {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to upload cropped photo.");
        return;
      }

      setCroppedPhotoPath(json.path);
      setCroppedPreviewUrl(previewDataUrl);
      setRawImageSrc(null);
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleFinalSubmit() {
    if (!croppedPhotoPath) {
      setError("Please upload and crop your photo before submitting.");
      setStep(2);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/invites/${encodeURIComponent(token)}/submit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fields: editableValues,
            photo_path: originalPhotoPath,
            cropped_photo_path: croppedPhotoPath,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Could not submit card details.");
        return;
      }
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed.");
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-[#F6F5F1] px-4 py-10">
        <div className="mx-auto max-w-md rounded-lg border border-[#D8DED7] bg-white p-6 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-[#23563F]" />
          <h1 className="mt-3 text-xl font-semibold text-[#1B201C]">
            Card details submitted
          </h1>
          <p className="mt-2 text-sm text-[#545C56]">
            Thank you, {employee.full_name}. Your submission for{" "}
            <span className="font-medium text-[#1B201C]">
              {organization.name}
            </span>{" "}
            is now in automated review. This private link has been closed.
          </p>
        </div>
      </div>
    );
  }

  const stepLabels = [
    "Step 1 of 3 · Details",
    "Step 2 of 3 · Photo & Crop",
    "Step 3 of 3 · Card Preview",
  ];

  const frontArtworkUrl = templateVersion.front_artwork_path
    ? `/api/invites/${encodeURIComponent(token)}/artwork/front`
    : null;
  const backArtworkUrl = templateVersion.back_artwork_path
    ? `/api/invites/${encodeURIComponent(token)}/artwork/back`
    : null;

  return (
    <div className="min-h-screen bg-[#F6F5F1] pb-12">
      {/* Top Bar */}
      <header className="border-b border-[#D8DED7] bg-white px-4 py-3.5">
        <div className="mx-auto flex max-w-md items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[#1B201C]">
              {organization.name}
            </p>
            <p className="text-xs text-[#545C56]">{stepLabels[step - 1]}</p>
          </div>
          <span className="font-mono-id rounded border border-[#D8DED7] bg-[#F6F5F1] px-2 py-0.5 text-[11px] text-[#545C56]">
            v{templateVersion.version_number}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-md space-y-4 px-4 pt-5">
        {/* Correction Banner if resubmitting */}
        {previousSubmission &&
          previousSubmission.correction_reasons.length > 0 && (
            <div
              role="alert"
              className="rounded-lg border border-[#EF4444]/40 bg-[#FEE2E2] p-4 text-sm text-[#991B1B]"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Needs correction</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-xs">
                    {previousSubmission.correction_reasons.map((r, i) => (
                      <li key={i}>{r.message}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-[#EF4444]/40 bg-[#FEE2E2] px-4 py-3 text-sm text-[#991B1B]"
          >
            {error}
          </div>
        )}

        {/* Step 1: Details */}
        {step === 1 && (
          <section className="rounded-lg border border-[#D8DED7] bg-white p-5 space-y-4">
            <div>
              <h1 className="text-lg font-semibold text-[#1B201C]">
                Verify your card details
              </h1>
              <p className="mt-1 text-xs text-[#545C56]">
                Official fields come from your organization&apos;s roster.
              </p>
            </div>

            <div className="space-y-3">
              {textFields.map((field) => {
                const value = editableValues[field.key] ?? "";
                if (field.locked_to_roster) {
                  return (
                    <div
                      key={field.id}
                      className="rounded-md border border-[#D8DED7] bg-[#F6F5F1] px-3.5 py-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-[#545C56]">
                          {field.label}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#545C56]">
                          <Lock className="h-3 w-3" />
                          <span>Verified by roster</span>
                        </span>
                      </div>
                      <p
                        className={`mt-1 text-sm font-medium text-[#1B201C] ${
                          field.key === "staff_id" ? "font-mono-id" : ""
                        }`}
                      >
                        {value || "—"}
                      </p>
                    </div>
                  );
                }

                return (
                  <div key={field.id}>
                    <label
                      htmlFor={`field-${field.id}`}
                      className="mb-1.5 block text-sm font-medium text-[#1B201C]"
                    >
                      {field.label}
                      {field.required ? " *" : ""}
                    </label>
                    <input
                      id={`field-${field.id}`}
                      type={field.key === "email" ? "email" : "text"}
                      required={field.required}
                      value={value}
                      onChange={(e) =>
                        setEditableValues((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      className="min-h-[44px] w-full rounded-md border border-[#D8DED7] bg-white px-3 text-sm text-[#1B201C] focus:border-[#23563F] focus:outline-none"
                    />
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setStep(2)}
              className="min-h-[44px] w-full rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432]"
            >
              Continue to photo
            </button>
          </section>
        )}

        {/* Step 2: Photo Upload & Crop */}
        {step === 2 && (
          <section className="rounded-lg border border-[#D8DED7] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-lg font-semibold text-[#1B201C]">
                  Upload &amp; crop photo
                </h1>
                <p className="mt-1 text-xs text-[#545C56]">
                  Use bright, even lighting with a neutral background.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="text-xs font-medium text-[#545C56] hover:text-[#1B201C]"
              >
                Back
              </button>
            </div>

            {rawImageSrc ? (
              <PhotoCropper
                imageSrc={rawImageSrc}
                aspectRatio={photoAspectRatio}
                onConfirm={handleConfirmCrop}
                onRetake={() => setRawImageSrc(null)}
                onUnreadable={() => {
                  setRawImageSrc(null);
                  setError(
                    "This photo could not be opened. Choose a JPG or PNG photo."
                  );
                }}
                uploading={uploadingPhoto}
              />
            ) : (
              <div className="space-y-4">
                {croppedPreviewUrl && (
                  <div className="mx-auto w-36 overflow-hidden rounded-lg border border-[#D8DED7]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={croppedPreviewUrl}
                      alt="Confirmed portrait"
                      className="w-full object-cover"
                    />
                  </div>
                )}

                <label className="flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-dashed border-[#D8DED7] bg-[#F6F5F1] px-4 text-sm font-medium text-[#1B201C] hover:border-[#23563F]">
                  <Camera className="h-4 w-4 text-[#23563F]" />
                  <span>
                    {croppedPreviewUrl ? "Choose a different photo" : "Select or take photo"}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    capture="user"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      // Lets the same photo be chosen again after "Retake".
                      e.target.value = "";
                      handleFileSelect(file);
                    }}
                  />
                </label>

                {croppedPhotoPath && (
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="min-h-[44px] w-full rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432]"
                  >
                    Preview card
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {/* Step 3: Card Preview & Submit */}
        {step === 3 && (
          <section className="rounded-lg border border-[#D8DED7] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-lg font-semibold text-[#1B201C]">
                  Preview your ID card
                </h1>
                <p className="mt-1 font-mono-id text-xs text-[#545C56]">
                  {templateVersion.width_mm.toFixed(1)} ×{" "}
                  {templateVersion.height_mm.toFixed(1)} mm · v
                  {templateVersion.version_number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="text-xs font-medium text-[#545C56] hover:text-[#1B201C]"
              >
                Edit photo
              </button>
            </div>

            <div className="flex gap-1 rounded-md border border-[#D8DED7] bg-[#F6F5F1] p-1">
              {(["front", "back"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setPreviewSide(s)}
                  className={`min-h-[36px] flex-1 rounded text-xs font-medium capitalize ${
                    previewSide === s
                      ? "bg-white text-[#1B201C] border border-[#D8DED7]"
                      : "text-[#545C56]"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            <CardPreview
              widthMm={templateVersion.width_mm}
              heightMm={templateVersion.height_mm}
              side={previewSide}
              artworkUrl={
                previewSide === "front" ? frontArtworkUrl : backArtworkUrl
              }
              fields={templateVersion.fields_schema}
              values={{
                ...editableValues,
                photoUrl: croppedPreviewUrl,
              }}
            />

            <button
              type="button"
              onClick={handleFinalSubmit}
              disabled={submitting}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-60"
            >
              <Upload className="h-4 w-4" />
              <span>
                {submitting ? "Submitting..." : "Submit card details"}
              </span>
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
