"use client";

import React, { useEffect, useRef, useState } from "react";
import { RotateCcw, Check, ZoomIn } from "lucide-react";

interface PhotoCropperProps {
  imageSrc: string;
  aspectRatio: number; // width / height
  onConfirm: (blob: Blob, previewDataUrl: string) => void;
  onRetake: () => void;
  /** The browser cannot show this file, for example a HEIC photo. */
  onUnreadable: () => void;
  uploading?: boolean;
}

export function PhotoCropper({
  imageSrc,
  aspectRatio,
  onConfirm,
  onRetake,
  onUnreadable,
  uploading = false,
}: PhotoCropperProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const [zoom, setZoom] = useState(1.1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, ox: 0, oy: 0 });
  const [imgLoaded, setImgLoaded] = useState(false);

  useEffect(() => {
    setZoom(1.1);
    setOffset({ x: 0, y: 0 });
    // A fast image can finish loading before this runs, and onLoad won't fire
    // again, so read the real state instead of assuming it is still loading.
    const img = imgRef.current;
    setImgLoaded(Boolean(img?.complete && img.naturalWidth > 0));
  }, [imageSrc]);

  function handlePointerDown(e: React.PointerEvent) {
    setDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      ox: offset.x,
      oy: offset.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (!dragging) return;
    setOffset({
      x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.y),
    });
  }

  function handlePointerUp() {
    setDragging(false);
  }

  function exportCroppedImage() {
    const img = imgRef.current;
    const box = containerRef.current;
    if (!img || !box) return;

    const outWidth = 600;
    const outHeight = Math.round(outWidth / aspectRatio);
    const canvas = document.createElement("canvas");
    canvas.width = outWidth;
    canvas.height = outHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const boxRect = box.getBoundingClientRect();
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;

    // Cover-fit baseline scale inside the crop frame
    const baseScale = Math.max(boxRect.width / natW, boxRect.height / natH);
    const totalScale = baseScale * zoom;

    const drawW = natW * totalScale * (outWidth / boxRect.width);
    const drawH = natH * totalScale * (outHeight / boxRect.height);

    const drawX =
      (outWidth - drawW) / 2 + offset.x * (outWidth / boxRect.width);
    const drawY =
      (outHeight - drawH) / 2 + offset.y * (outHeight / boxRect.height);

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, outWidth, outHeight);
    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    const previewUrl = canvas.toDataURL("image/png");
    canvas.toBlob(
      (blob) => {
        if (blob) {
          onConfirm(blob, previewUrl);
        }
      },
      "image/png",
      0.95
    );
  }

  return (
    <div className="space-y-4">
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ aspectRatio: `${aspectRatio}` }}
        className="relative mx-auto w-full max-w-[260px] touch-none overflow-hidden rounded-lg border-2 border-[#23563F] bg-[#ECEEEB] cursor-grab active:cursor-grabbing"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={imgRef}
          src={imageSrc}
          alt="Crop preview"
          onLoad={() => setImgLoaded(true)}
          onError={onUnreadable}
          draggable={false}
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
            transformOrigin: "center center",
          }}
          className="pointer-events-none h-full w-full object-cover select-none"
        />
        {/* Headshot Framing Guide */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-[68%] w-[68%] rounded-full border border-dashed border-white/80" />
        </div>
      </div>

      <div className="mx-auto max-w-[280px] space-y-2">
        <div className="flex items-center gap-2 text-xs text-[#545C56]">
          <ZoomIn className="h-4 w-4 shrink-0" />
          <input
            type="range"
            aria-label="Zoom photo"
            min={1}
            max={2.6}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="h-2 w-full accent-[#23563F]"
          />
        </div>
        <p className="text-center text-xs text-[#545C56]">
          Drag to center the face inside the guide.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 pt-1">
        <button
          type="button"
          onClick={onRetake}
          disabled={uploading}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-[#D8DED7] bg-white px-4 text-sm font-medium text-[#1B201C] hover:bg-[#F6F5F1] disabled:opacity-60"
        >
          <RotateCcw className="h-4 w-4" />
          <span>Retake photo</span>
        </button>

        <button
          type="button"
          onClick={exportCroppedImage}
          disabled={!imgLoaded || uploading}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432] disabled:opacity-60"
        >
          <Check className="h-4 w-4" />
          <span>{uploading ? "Uploading..." : "Confirm crop"}</span>
        </button>
      </div>
    </div>
  );
}
