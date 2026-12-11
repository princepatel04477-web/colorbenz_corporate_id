"use client";

import React from "react";
import {
  computeAutoFitFontSize,
  type TemplateFieldConfig,
  type TemplateSide,
} from "@/lib/templates/schema";

export interface CardPreviewValues {
  full_name?: string;
  display_name?: string;
  staff_id?: string;
  department?: string;
  job_title?: string;
  email?: string;
  photoUrl?: string | null;
}

interface CardPreviewProps {
  widthMm: number;
  heightMm: number;
  side: TemplateSide;
  artworkUrl?: string | null;
  fields: TemplateFieldConfig[];
  values: CardPreviewValues;
  selectedFieldId?: string | null;
  onSelectField?: (fieldId: string) => void;
  showGuides?: boolean;
  scale?: number;
  className?: string;
}

export function CardPreview({
  widthMm,
  heightMm,
  side,
  artworkUrl,
  fields,
  values,
  selectedFieldId,
  onSelectField,
  showGuides = false,
  scale = 1,
  className = "",
}: CardPreviewProps) {
  const sideFields = fields.filter((f) => f.side === side);

  function getFieldText(key: TemplateFieldConfig["key"]): string {
    if (key === "photo") return "";
    if (key === "display_name") {
      return values.display_name || values.full_name || "Employee Name";
    }
    return values[key] || "";
  }

  return (
    <div
      className={`relative overflow-hidden rounded-lg border border-[#D8DED7] bg-white select-none ${className}`}
      style={{
        aspectRatio: `${widthMm} / ${heightMm}`,
        containerType: "inline-size",
        transform: scale !== 1 ? `scale(${scale})` : undefined,
        transformOrigin: "center center",
      }}
    >
      {/* Background Artwork */}
      {artworkUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={artworkUrl}
          alt={`${side} card artwork`}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#F6F5F1] text-[11px] font-medium text-[#545C56]">
          No {side} PNG artwork uploaded ({widthMm.toFixed(1)} ×{" "}
          {heightMm.toFixed(1)} mm)
        </div>
      )}

      {/* Alignment Guides */}
      {showGuides && (
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute inset-y-0 left-1/2 w-px border-l border-dashed border-[#23563F]/35" />
          <div className="absolute inset-x-0 top-1/2 h-px border-t border-dashed border-[#23563F]/35" />
          <div className="absolute inset-[3mm] border border-dashed border-[#23563F]/25" />
        </div>
      )}

      {/* Positioned Fields */}
      {sideFields.map((field) => {
        const leftPct = (field.x_mm / widthMm) * 100;
        const topPct = (field.y_mm / heightMm) * 100;
        const widthPct = (field.width_mm / widthMm) * 100;
        const heightPct = (field.height_mm / heightMm) * 100;
        const isSelected = selectedFieldId === field.id;

        if (field.type === "photo") {
          return (
            <div
              key={field.id}
              role={onSelectField ? "button" : undefined}
              tabIndex={onSelectField ? 0 : undefined}
              onClick={() => onSelectField?.(field.id)}
              onKeyDown={(e) => {
                if (onSelectField && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  onSelectField(field.id);
                }
              }}
              style={{
                left: `${leftPct}%`,
                top: `${topPct}%`,
                width: `${widthPct}%`,
                height: `${heightPct}%`,
              }}
              className={`absolute overflow-hidden rounded-sm ${
                onSelectField ? "cursor-pointer" : ""
              } ${
                isSelected
                  ? "ring-2 ring-[#23563F]"
                  : showGuides
                    ? "ring-1 ring-[#1B201C]/25"
                    : ""
              }`}
            >
              {values.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={values.photoUrl}
                  alt="Employee portrait"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-[#ECEEEB]/90 text-[10px] font-medium text-[#545C56]">
                  Photo
                </div>
              )}
            </div>
          );
        }

        const text = getFieldText(field.key);
        const fit = computeAutoFitFontSize(text, field);
        // Scale pt relative to container width (CR80 width 85.6mm ~ 340px baseline -> ~1.4x)
        const fontSizeCqw = (fit.fittedFontSizePt * 0.352778 * 100) / widthMm;

        return (
          <div
            key={field.id}
            role={onSelectField ? "button" : undefined}
            tabIndex={onSelectField ? 0 : undefined}
            onClick={() => onSelectField?.(field.id)}
            onKeyDown={(e) => {
              if (onSelectField && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                onSelectField(field.id);
              }
            }}
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
              width: `${widthPct}%`,
              height: `${heightPct}%`,
              color: field.color_hex,
              fontWeight: field.font_weight,
              textAlign: field.align,
              fontSize: `clamp(6px, ${fontSizeCqw.toFixed(2)}cqw, 28px)`,
              lineHeight: 1.15,
            }}
            className={`absolute flex items-center overflow-hidden whitespace-nowrap ${
              field.align === "center"
                ? "justify-center"
                : field.align === "right"
                  ? "justify-end"
                  : "justify-start"
            } ${onSelectField ? "cursor-pointer" : ""} ${
              isSelected
                ? "ring-2 ring-[#23563F] bg-[#23563F]/5"
                : showGuides
                  ? "ring-1 ring-[#1B201C]/20"
                  : ""
            } ${fit.overflows && showGuides ? "ring-2 ring-[#EF4444]" : ""}`}
            title={text}
          >
            <span className="truncate">{text || `[${field.label}]`}</span>
          </div>
        );
      })}
    </div>
  );
}
