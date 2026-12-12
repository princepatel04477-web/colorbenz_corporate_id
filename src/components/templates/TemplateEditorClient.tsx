"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  CheckCircle2,
  Eye,
  Lock,
  Plus,
  Save,
  Upload,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { CardPreview } from "@/components/cards/CardPreview";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  computeAutoFitFontSize,
  DEFAULT_CR80_HEIGHT_MM,
  DEFAULT_CR80_WIDTH_MM,
  type RosterFieldKey,
  type TemplateFieldConfig,
  type TemplateSide,
  type TemplateVersionRecord,
} from "@/lib/templates/schema";

interface OrgOption {
  id: string;
  name: string;
  slug: string;
  active_template_version_id: string | null;
}

interface TemplateRow {
  id: string;
  name: string;
  description: string;
}

const SAMPLE_STANDARD = {
  full_name: "Marcus Vance",
  display_name: "Marcus Vance",
  staff_id: "NWL-0412",
  department: "Engineering",
  job_title: "Lead Systems Technician",
  email: "marcus.vance@northwind.test",
};

const SAMPLE_LONG_NAME = {
  ...SAMPLE_STANDARD,
  full_name: "Alexandrina Bartholomew-Vandenberg",
  display_name: "Alexandrina Bartholomew-Vandenberg",
};

export function TemplateEditorClient({
  organizations,
}: {
  organizations: OrgOption[];
}) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>(
    organizations[0]?.id ?? ""
  );
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [versions, setVersions] = useState<TemplateVersionRecord[]>([]);
  const [activeOrgVersionId, setActiveOrgVersionId] = useState<string | null>(
    organizations[0]?.active_template_version_id ?? null
  );
  const [selectedVersionId, setSelectedVersionId] = useState<string>("");

  const [side, setSide] = useState<TemplateSide>("front");
  const [zoom, setZoom] = useState<number>(1);
  const [showGuides, setShowGuides] = useState<boolean>(true);
  const [longNamePreview, setLongNamePreview] = useState<boolean>(false);

  const [widthMm, setWidthMm] = useState<number>(DEFAULT_CR80_WIDTH_MM);
  const [heightMm, setHeightMm] = useState<number>(DEFAULT_CR80_HEIGHT_MM);
  const [fields, setFields] = useState<TemplateFieldConfig[]>([]);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploadingSide, setUploadingSide] = useState<TemplateSide | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newTemplateName, setNewTemplateName] = useState("Standard Employee Badge");

  async function loadOrgTemplates(orgId: string) {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/organizations/${orgId}/templates`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to load templates.");
        return;
      }
      setTemplates(data.templates ?? []);
      const vers: TemplateVersionRecord[] = data.versions ?? [];
      setVersions(vers);
      setActiveOrgVersionId(data.organization?.active_template_version_id ?? null);

      if (vers.length > 0) {
        const latest = vers[0];
        setSelectedVersionId(latest.id);
        setWidthMm(Number(latest.width_mm));
        setHeightMm(Number(latest.height_mm));
        setFields(latest.fields_schema ?? []);
        setSelectedFieldId(latest.fields_schema?.[0]?.id ?? null);
      } else {
        setSelectedVersionId("");
        setFields([]);
        setSelectedFieldId(null);
      }
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (selectedOrgId) {
      loadOrgTemplates(selectedOrgId);
    }
  }, [selectedOrgId]);

  const currentVersion = useMemo(
    () => versions.find((v) => v.id === selectedVersionId) ?? null,
    [versions, selectedVersionId]
  );

  const isDraft = currentVersion?.status === "draft";

  function selectVersion(ver: TemplateVersionRecord) {
    setSelectedVersionId(ver.id);
    setWidthMm(Number(ver.width_mm));
    setHeightMm(Number(ver.height_mm));
    setFields(ver.fields_schema ?? []);
    setSelectedFieldId(ver.fields_schema?.[0]?.id ?? null);
    setNotice(null);
    setError(null);
  }

  async function handleCreateTemplateOrDraft(cloneFromVersionId?: string) {
    if (!selectedOrgId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const existingTplId = currentVersion?.template_id ?? templates[0]?.id;
      const res = await fetch(
        `/api/organizations/${selectedOrgId}/templates`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: newTemplateName || "Standard Employee Badge",
            template_id: existingTplId,
            clone_from_version_id: cloneFromVersionId,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not create draft.");
        return;
      }
      await loadOrgTemplates(selectedOrgId);
      if (data.version) {
        selectVersion(data.version);
      }
      setNotice("Created new editable draft version.");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  /** Resolves to false when the draft was not saved. */
  async function handleSaveDraft(): Promise<boolean> {
    if (!currentVersion || !isDraft) return false;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/organizations/${selectedOrgId}/templates/${currentVersion.template_id}/versions/${currentVersion.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            width_mm: Number(widthMm),
            height_mm: Number(heightMm),
            fields_schema: fields,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to save draft.");
        return false;
      }
      setVersions((prev) =>
        prev.map((v) => (v.id === data.version.id ? data.version : v))
      );
      setNotice("Draft saved.");
      return true;
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish() {
    if (!currentVersion) return;
    setPublishing(true);
    setError(null);
    setNotice(null);
    try {
      // Never publish an older version than the one on screen.
      if (isDraft && !(await handleSaveDraft())) return;
      const res = await fetch(
        `/api/organizations/${selectedOrgId}/templates/${currentVersion.template_id}/versions/${currentVersion.id}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assignToOrganization: true }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to publish version.");
        return;
      }
      setVersions((prev) =>
        prev.map((v) => (v.id === data.version.id ? data.version : v))
      );
      setActiveOrgVersionId(data.version.id);
      setNotice(
        `Version v${data.version.version_number} published and assigned to workspace.${
          data.waitingCards > 0
            ? ` Cards for ${data.waitingCards} waiting employee(s) are being made. Large groups can take a while.`
            : ""
        }`
      );
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setPublishing(false);
    }
  }

  async function handleArtworkUpload(
    targetSide: TemplateSide,
    file: File | null
  ) {
    if (!file || !currentVersion || !isDraft) return;
    setUploadingSide(targetSide);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("side", targetSide);
      formData.append("file", file);

      const res = await fetch(
        `/api/organizations/${selectedOrgId}/templates/${currentVersion.template_id}/versions/${currentVersion.id}/artwork`,
        {
          method: "POST",
          body: formData,
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to upload PNG artwork.");
        return;
      }
      setVersions((prev) =>
        prev.map((v) => (v.id === data.version.id ? data.version : v))
      );
      setNotice(`Uploaded ${targetSide} PNG artwork.`);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setUploadingSide(null);
    }
  }

  const selectedField = useMemo(
    () => fields.find((f) => f.id === selectedFieldId) ?? null,
    [fields, selectedFieldId]
  );

  function updateField(patch: Partial<TemplateFieldConfig>) {
    if (!selectedField || !isDraft) return;
    setFields((prev) =>
      prev.map((f) => (f.id === selectedField.id ? { ...f, ...patch } : f))
    );
  }

  function addTextField() {
    if (!isDraft) return;
    const id = `field-${Date.now()}`;
    const next: TemplateFieldConfig = {
      id,
      key: "display_name",
      label: "Display Name",
      side,
      type: "text",
      x_mm: 34,
      y_mm: 10,
      width_mm: 46,
      height_mm: 6,
      required: false,
      locked_to_roster: false,
      align: "left",
      font_size_pt: 10,
      min_font_size_pt: 8,
      auto_fit: true,
      color_hex: "#1B201C",
      font_weight: "600",
    };
    setFields((prev) => [...prev, next]);
    setSelectedFieldId(id);
  }

  const previewValues = longNamePreview ? SAMPLE_LONG_NAME : SAMPLE_STANDARD;

  const frontArtworkUrl = currentVersion?.front_artwork_path
    ? `/api/files/template-artwork/${currentVersion.front_artwork_path}`
    : null;
  const backArtworkUrl = currentVersion?.back_artwork_path
    ? `/api/files/template-artwork/${currentVersion.back_artwork_path}`
    : null;

  const selectedFit = useMemo(() => {
    if (!selectedField || selectedField.type === "photo" || selectedField.key === "photo") {
      return null;
    }
    const text =
      selectedField.key === "display_name"
        ? previewValues.display_name
        : previewValues[selectedField.key] ?? "";
    return computeAutoFitFontSize(text, selectedField);
  }, [selectedField, previewValues]);

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
      {/* Top Workspace Header */}
      <div className="flex flex-col gap-4 border-b border-[#D8DED7] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[#545C56]">
              Template Editor
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-[#1B201C]">
              {templates[0]?.name ?? "Card Template"}
            </h1>
          </div>

          <select
            aria-label="Select organization"
            value={selectedOrgId}
            onChange={(e) => setSelectedOrgId(e.target.value)}
            className="min-h-[40px] rounded-md border border-[#D8DED7] bg-white px-3 text-sm font-medium text-[#1B201C]"
          >
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </select>

          {versions.length > 0 && (
            <select
              aria-label="Select template version"
              value={selectedVersionId}
              onChange={(e) => {
                const ver = versions.find((v) => v.id === e.target.value);
                if (ver) selectVersion(ver);
              }}
              className="min-h-[40px] rounded-md border border-[#D8DED7] bg-white px-3 font-mono-id text-xs font-medium text-[#1B201C]"
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.version_number} · {v.status}
                  {v.id === activeOrgVersionId ? " (Assigned)" : ""}
                </option>
              ))}
            </select>
          )}

          {currentVersion && (
            <StatusBadge
              status={
                currentVersion.status === "published" ? "ready" : "draft"
              }
              label={
                currentVersion.status === "published"
                  ? `Published v${currentVersion.version_number}${
                      currentVersion.id === activeOrgVersionId
                        ? " · Active"
                        : ""
                    }`
                  : `Draft v${currentVersion.version_number} · Unpublished`
              }
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentVersion && !isDraft && (
            <button
              type="button"
              onClick={() => handleCreateTemplateOrDraft(currentVersion.id)}
              disabled={saving}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#D8DED7] bg-white px-3.5 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
            >
              <Plus className="h-4 w-4" />
              <span>New draft from v{currentVersion.version_number}</span>
            </button>
          )}

          {isDraft && (
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={saving}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#D8DED7] bg-white px-3.5 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1] disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? "Saving..." : "Save draft"}</span>
            </button>
          )}

          {currentVersion && (
            <button
              type="button"
              onClick={handlePublish}
              disabled={publishing}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {publishing
                  ? "Publishing..."
                  : isDraft
                    ? "Publish & assign"
                    : "Assign to company"}
              </span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-md border border-[#EF4444]/40 bg-[#FEE2E2] px-4 py-2.5 text-sm text-[#991B1B]"
        >
          {error}
        </div>
      )}

      {notice && (
        <div className="mt-4 rounded-md border border-[#22C55E]/40 bg-[#DCFCE7] px-4 py-2.5 text-sm text-[#166534]">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="mt-6 rounded-lg border border-[#D8DED7] bg-white p-8 text-center text-sm text-[#545C56]">
          Loading template workspace...
        </div>
      ) : !currentVersion ? (
        <div className="mt-6 rounded-lg border border-[#D8DED7] bg-white p-8 text-center">
          <h2 className="text-base font-semibold text-[#1B201C]">
            No card template created for this organization yet
          </h2>
          <p className="mt-1 text-sm text-[#545C56]">
            Create an initial CR80 (85.6 × 53.98 mm) draft to upload artwork
            and position fields.
          </p>
          <div className="mx-auto mt-4 flex max-w-sm flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newTemplateName}
              onChange={(e) => setNewTemplateName(e.target.value)}
              placeholder="Template name"
              className="min-h-[44px] flex-1 rounded-md border border-[#D8DED7] px-3 text-sm"
            />
            <button
              type="button"
              onClick={() => handleCreateTemplateOrDraft()}
              disabled={saving || !selectedOrgId}
              className="min-h-[44px] rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432]"
            >
              Create draft
            </button>
          </div>
        </div>
      ) : (
        /* Three-Column Print Production Editor */
        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left Panel: Field List */}
          <section className="rounded-lg border border-[#D8DED7] bg-white p-4 lg:col-span-3">
            <div className="flex items-center justify-between border-b border-[#D8DED7] pb-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#545C56]">
                Fields ({side})
              </h2>
              {isDraft && (
                <button
                  type="button"
                  onClick={addTextField}
                  className="inline-flex items-center gap-1 rounded border border-[#D8DED7] px-2 py-1 text-xs font-medium text-[#1B201C] hover:bg-[#F6F5F1]"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add text</span>
                </button>
              )}
            </div>

            <ul className="mt-3 space-y-1.5" role="listbox" aria-label="Template fields">
              {fields
                .filter((f) => f.side === side)
                .map((field) => {
                  const active = field.id === selectedFieldId;
                  return (
                    <li key={field.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedFieldId(field.id)}
                        className={`flex min-h-[40px] w-full items-center justify-between rounded-md border px-3 text-left text-sm transition-colors ${
                          active
                            ? "border-[#23563F] bg-[#23563F]/10 font-medium text-[#1B201C]"
                            : "border-transparent hover:bg-[#F6F5F1]"
                        }`}
                      >
                        <span className="truncate">{field.label}</span>
                        <span className="flex items-center gap-1 text-[11px] text-[#545C56]">
                          {field.locked_to_roster && (
                            <Lock className="h-3 w-3" aria-label="Locked to roster" />
                          )}
                          {field.required && <span className="text-[#991B1B]">*</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
            </ul>
          </section>

          {/* Center Panel: Neutral Artboard */}
          <section className="flex flex-col rounded-lg border border-[#D8DED7] bg-[#ECEEEB] p-4 lg:col-span-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#D8DED7] bg-white px-3 py-2">
              <div className="flex items-center gap-1">
                {(["front", "back"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSide(s)}
                    className={`min-h-[34px] rounded px-3 text-xs font-medium capitalize ${
                      side === s
                        ? "bg-[#23563F] text-white"
                        : "text-[#545C56] hover:bg-[#F6F5F1]"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowGuides((g) => !g)}
                  className={`min-h-[34px] rounded border px-2.5 text-xs font-medium ${
                    showGuides
                      ? "border-[#23563F] bg-[#23563F]/10 text-[#23563F]"
                      : "border-[#D8DED7] bg-white text-[#545C56]"
                  }`}
                >
                  Guides
                </button>
                <button
                  type="button"
                  onClick={() => setLongNamePreview((v) => !v)}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded border px-2.5 text-xs font-medium ${
                    longNamePreview
                      ? "border-[#23563F] bg-[#23563F]/10 text-[#23563F]"
                      : "border-[#D8DED7] bg-white text-[#545C56]"
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Long name</span>
                </button>
                <div className="flex items-center gap-1 rounded border border-[#D8DED7] bg-white px-1.5 py-0.5">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    onClick={() => setZoom((z) => Math.max(0.75, z - 0.25))}
                    className="p-1 text-[#545C56] hover:text-[#1B201C]"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono-id text-xs text-[#1B201C]">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    onClick={() => setZoom((z) => Math.min(1.25, z + 0.25))}
                    className="p-1 text-[#545C56] hover:text-[#1B201C]"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-1 items-center justify-center overflow-auto py-8">
              <div className="w-full max-w-[420px]">
                <CardPreview
                  widthMm={widthMm}
                  heightMm={heightMm}
                  side={side}
                  artworkUrl={side === "front" ? frontArtworkUrl : backArtworkUrl}
                  fields={fields}
                  values={previewValues}
                  selectedFieldId={selectedFieldId}
                  onSelectField={setSelectedFieldId}
                  showGuides={showGuides}
                  scale={zoom}
                />
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between text-xs text-[#545C56]">
              <span className="font-mono-id">
                {widthMm.toFixed(2)} mm × {heightMm.toFixed(2)} mm
              </span>
              {selectedFit && (
                <span
                  className={`font-mono-id ${
                    selectedFit.overflows ? "font-semibold text-[#991B1B]" : ""
                  }`}
                >
                  Auto-fit: {selectedFit.fittedFontSizePt}pt / min{" "}
                  {selectedField?.min_font_size_pt}pt
                  {selectedFit.overflows ? " (Overflow)" : ""}
                </span>
              )}
            </div>
          </section>

          {/* Right Panel: Physical Dimensions, Artwork & Field Properties */}
          <section className="space-y-5 rounded-lg border border-[#D8DED7] bg-white p-4 lg:col-span-3">
            {/* Dimensions & Artwork */}
            <div className="space-y-3 border-b border-[#D8DED7] pb-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#545C56]">
                Card Dimensions &amp; Artwork
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-[#545C56]">
                    Width (mm)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={!isDraft}
                    value={widthMm}
                    onChange={(e) => setWidthMm(Number(e.target.value))}
                    className="min-h-[38px] w-full rounded-md border border-[#D8DED7] px-2.5 font-mono-id text-xs disabled:bg-[#F6F5F1]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#545C56]">
                    Height (mm)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={!isDraft}
                    value={heightMm}
                    onChange={(e) => setHeightMm(Number(e.target.value))}
                    className="min-h-[38px] w-full rounded-md border border-[#D8DED7] px-2.5 font-mono-id text-xs disabled:bg-[#F6F5F1]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(["front", "back"] as const).map((targetSide) => (
                  <label
                    key={targetSide}
                    className={`flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[#D8DED7] px-2 text-xs font-medium capitalize ${
                      isDraft
                        ? "bg-white text-[#1B201C] hover:bg-[#F6F5F1]"
                        : "cursor-not-allowed bg-[#F6F5F1] text-[#545C56]"
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>
                      {uploadingSide === targetSide
                        ? "Uploading..."
                        : `${targetSide} PNG`}
                    </span>
                    <input
                      type="file"
                      accept="image/png"
                      disabled={!isDraft || uploadingSide !== null}
                      className="sr-only"
                      onChange={(e) =>
                        handleArtworkUpload(
                          targetSide,
                          e.target.files?.[0] ?? null
                        )
                      }
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Selected Field Properties */}
            {selectedField ? (
              <div className="space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#545C56]">
                  Field: {selectedField.label}
                </h2>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs text-[#545C56]">
                      Data key
                    </label>
                    <select
                      disabled={!isDraft}
                      value={selectedField.key}
                      onChange={(e) =>
                        updateField({ key: e.target.value as RosterFieldKey })
                      }
                      className="min-h-[36px] w-full rounded-md border border-[#D8DED7] px-2 text-xs disabled:bg-[#F6F5F1]"
                    >
                      <option value="photo">photo</option>
                      <option value="full_name">full_name</option>
                      <option value="display_name">display_name</option>
                      <option value="staff_id">staff_id</option>
                      <option value="department">department</option>
                      <option value="job_title">job_title</option>
                      <option value="email">email</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#545C56]">
                      Side
                    </label>
                    <select
                      disabled={!isDraft}
                      value={selectedField.side}
                      onChange={(e) =>
                        updateField({ side: e.target.value as TemplateSide })
                      }
                      className="min-h-[36px] w-full rounded-md border border-[#D8DED7] px-2 text-xs disabled:bg-[#F6F5F1]"
                    >
                      <option value="front">Front</option>
                      <option value="back">Back</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ["X (mm)", "x_mm"],
                      ["Y (mm)", "y_mm"],
                      ["Width (mm)", "width_mm"],
                      ["Height (mm)", "height_mm"],
                    ] as const
                  ).map(([lbl, prop]) => (
                    <div key={prop}>
                      <label className="mb-1 block text-xs text-[#545C56]">
                        {lbl}
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        disabled={!isDraft}
                        value={selectedField[prop]}
                        onChange={(e) =>
                          updateField({ [prop]: Number(e.target.value) })
                        }
                        className="min-h-[36px] w-full rounded-md border border-[#D8DED7] px-2.5 font-mono-id text-xs disabled:bg-[#F6F5F1]"
                      />
                    </div>
                  ))}
                </div>

                {selectedField.type === "text" && (
                  <>
                    <div>
                      <span className="mb-1 block text-xs text-[#545C56]">
                        Alignment
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            ["left", AlignLeft],
                            ["center", AlignCenter],
                            ["right", AlignRight],
                          ] as const
                        ).map(([alignVal, Icon]) => (
                          <button
                            key={alignVal}
                            type="button"
                            disabled={!isDraft}
                            onClick={() => updateField({ align: alignVal })}
                            aria-label={`Align ${alignVal}`}
                            className={`flex min-h-[34px] items-center justify-center rounded border ${
                              selectedField.align === alignVal
                                ? "border-[#23563F] bg-[#23563F]/10 text-[#23563F]"
                                : "border-[#D8DED7] text-[#545C56]"
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-xs text-[#545C56]">
                          Font (pt)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min={5}
                          max={48}
                          disabled={!isDraft}
                          value={selectedField.font_size_pt}
                          onChange={(e) =>
                            updateField({ font_size_pt: Number(e.target.value) })
                          }
                          className="min-h-[36px] w-full rounded-md border border-[#D8DED7] px-2.5 font-mono-id text-xs disabled:bg-[#F6F5F1]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[#545C56]">
                          Min legible (pt)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min={4}
                          max={36}
                          disabled={!isDraft}
                          value={selectedField.min_font_size_pt}
                          onChange={(e) =>
                            updateField({
                              min_font_size_pt: Number(e.target.value),
                            })
                          }
                          className="min-h-[36px] w-full rounded-md border border-[#D8DED7] px-2.5 font-mono-id text-xs disabled:bg-[#F6F5F1]"
                        />
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-xs text-[#1B201C]">
                      <input
                        type="checkbox"
                        disabled={!isDraft}
                        checked={selectedField.auto_fit}
                        onChange={(e) =>
                          updateField({ auto_fit: e.target.checked })
                        }
                      />
                      <span>Auto-fit text to box width</span>
                    </label>
                  </>
                )}

                <div className="space-y-2 border-t border-[#D8DED7] pt-3">
                  <label className="flex items-center gap-2 text-xs text-[#1B201C]">
                    <input
                      type="checkbox"
                      disabled={!isDraft}
                      checked={selectedField.required}
                      onChange={(e) =>
                        updateField({ required: e.target.checked })
                      }
                    />
                    <span>Required for submission</span>
                  </label>

                  <label className="flex items-center gap-2 text-xs text-[#1B201C]">
                    <input
                      type="checkbox"
                      disabled={!isDraft}
                      checked={selectedField.locked_to_roster}
                      onChange={(e) =>
                        updateField({ locked_to_roster: e.target.checked })
                      }
                    />
                    <span>Locked to official roster value</span>
                  </label>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#545C56]">
                Select a field on the card or list to edit its properties.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
