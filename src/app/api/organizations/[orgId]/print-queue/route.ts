import { NextResponse } from "next/server";
import { z } from "zod";
import { handleAuthError, requireOrgAccess } from "@/lib/auth/session";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import {
  DEFAULT_A4_SHEET_LAYOUT,
  renderPrintSheetPdf,
  type SheetLayoutConfig,
} from "@/lib/pdf/sheet-layout";
import type { TemplateFieldConfig } from "@/lib/templates/schema";

const createBatchSchema = z.object({
  cardIds: z.array(z.string().uuid()).min(1, "Select at least one card."),
  layout: z
    .object({
      page_width_mm: z.number().min(50).max(1000).default(210),
      page_height_mm: z.number().min(50).max(1000).default(297),
      columns: z.number().int().min(1).max(10).default(2),
      rows: z.number().int().min(1).max(20).default(4),
      margin_x_mm: z.number().min(0).max(50).default(14),
      margin_y_mm: z.number().min(0).max(50).default(18),
      gap_x_mm: z.number().min(0).max(50).default(10),
      gap_y_mm: z.number().min(0).max(50).default(10),
      bleed_mm: z.number().min(0).max(10).default(2),
      crop_marks: z.boolean().default(true),
    })
    .optional(),
});

const updateBatchStatusSchema = z.object({
  batchId: z.string().uuid(),
  status: z.enum(["queued", "printed"]),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    await requireOrgAccess(orgId);
    const supabase = await createSupabaseServerClient();

    const [{ data: cards }, { data: batches }] = await Promise.all([
      supabase
        .from("issued_cards")
        .select(
          "id, employee_id, submission_id, template_version_id, card_number, issuance_type, replacement_reason, status, front_pdf_path, back_pdf_path, supersedes_card_id, issued_at, created_at, employees(full_name, staff_id, department)"
        )
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false }),
      supabase
        .from("print_batches")
        .select(
          "id, batch_code, status, layout_config, sheet_pdf_path, printed_at, created_at, print_batch_items(id, issued_card_id, status)"
        )
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false }),
    ]);

    return NextResponse.json({
      cards: cards ?? [],
      batches: batches ?? [],
    });
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const ctx = await requireOrgAccess(orgId);
    const body = await request.json();
    const parsed = createBatchSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid batch request" },
        { status: 400 }
      );
    }

    const layout: SheetLayoutConfig =
      parsed.data.layout ?? DEFAULT_A4_SHEET_LAYOUT;

    const admin = createSupabaseAdminClient();
    const { data: cards } = await admin
      .from("issued_cards")
      .select("*, employees(*), submissions(*), template_versions(*)")
      .eq("organization_id", orgId)
      .in("id", parsed.data.cardIds);

    if (!cards || cards.length === 0) {
      return NextResponse.json(
        { error: "No matching cards found in this organization." },
        { status: 404 }
      );
    }

    const renderInputs = [];
    for (const card of cards) {
      const emp = card.employees;
      const tpl = card.template_versions;
      const sub = card.submissions;
      if (!emp || !tpl) continue;

      let frontArt: Uint8Array | null = null;
      let photoBytes: Uint8Array | null = null;
      let photoMime: string | null = null;

      if (tpl.front_artwork_path) {
        const { data } = await admin.storage
          .from("template-artwork")
          .download(tpl.front_artwork_path);
        if (data) frontArt = new Uint8Array(await data.arrayBuffer());
      }
      const pPath = sub?.cropped_photo_path || sub?.photo_path;
      if (pPath) {
        const { data } = await admin.storage
          .from("employee-photos")
          .download(pPath);
        if (data) {
          photoBytes = new Uint8Array(await data.arrayBuffer());
          photoMime = data.type || "image/png";
        }
      }

      renderInputs.push({
        side: "front" as const,
        widthMm: Number(tpl.width_mm),
        heightMm: Number(tpl.height_mm),
        artworkBytes: frontArt,
        fields: (tpl.fields_schema ?? []) as TemplateFieldConfig[],
        values: {
          full_name: emp.full_name,
          display_name:
            sub?.submitted_fields?.display_name ||
            emp.display_name ||
            emp.full_name,
          staff_id: emp.staff_id,
          department: emp.department || "",
          job_title: emp.job_title || "",
        },
        photoBytes,
        photoMimeType: photoMime,
      });
    }

    const sheetPdf = renderPrintSheetPdf(renderInputs, layout);
    const batchCode = `PB-${new Date().toISOString().slice(0, 10)}-${Date.now()
      .toString(36)
      .toUpperCase()}`;
    const sheetPath = `${orgId}/batches/${batchCode}.pdf`;

    await admin.storage.from("issued-cards-pdf").upload(sheetPath, sheetPdf, {
      contentType: "application/pdf",
      upsert: true,
    });

    const { data: batch, error: batchErr } = await admin
      .from("print_batches")
      .insert({
        organization_id: orgId,
        batch_code: batchCode,
        status: "queued",
        layout_config: layout,
        sheet_pdf_path: sheetPath,
        created_by: ctx.userId,
      })
      .select("*")
      .single();

    if (batchErr || !batch) {
      return NextResponse.json(
        { error: batchErr?.message ?? "Failed to create print batch." },
        { status: 400 }
      );
    }

    await admin.from("print_batch_items").insert(
      cards.map((c) => ({
        organization_id: orgId,
        batch_id: batch.id,
        issued_card_id: c.id,
        status: "queued",
      }))
    );

    return NextResponse.json({ batch }, { status: 201 });
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    await requireOrgAccess(orgId);
    const body = await request.json();
    const parsed = updateBatchStatusSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const supabase = await createSupabaseServerClient();
    const nowIso = new Date().toISOString();

    const { data: batch, error } = await supabase
      .from("print_batches")
      .update({
        status: parsed.data.status,
        ...(parsed.data.status === "printed" ? { printed_at: nowIso } : {}),
      })
      .eq("id", parsed.data.batchId)
      .eq("organization_id", orgId)
      .select("*")
      .single();

    if (error || !batch) {
      return NextResponse.json({ error: "Batch not found." }, { status: 404 });
    }

    await supabase
      .from("print_batch_items")
      .update({ status: parsed.data.status })
      .eq("batch_id", batch.id)
      .eq("organization_id", orgId);

    const { data: items } = await supabase
      .from("print_batch_items")
      .select("issued_card_id")
      .eq("batch_id", batch.id);

    const cardIds = (items ?? []).map((i) => i.issued_card_id);
    if (cardIds.length > 0 && parsed.data.status === "printed") {
      await supabase
        .from("issued_cards")
        .update({ status: "printed" })
        .in("id", cardIds)
        .eq("organization_id", orgId)
        .eq("status", "queued");
    }

    return NextResponse.json({ batch });
  } catch (err) {
    return handleAuthError(err);
  }
}
