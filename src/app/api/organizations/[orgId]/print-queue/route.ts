import { NextResponse } from "next/server";
import { z } from "zod";
import { handleAuthError, requireOrgAccess } from "@/lib/auth/session";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import {
  DEFAULT_A4_SHEET_LAYOUT,
  renderPrintSheetPdf,
  type SheetLayoutConfig,
} from "@/lib/pdf/sheet-layout";
import { cardValues } from "@/lib/cards/values";
import {
  downloadFile,
  isEmployeeFilePath,
  type StoredFile,
  uploadFile,
} from "@/lib/storage/objects";
import type { TemplateFieldConfig } from "@/lib/templates/schema";

/** A Worker has 128 MB of memory, and every card holds a full-size photo. */
const MAX_CARDS_PER_BATCH = 24;

const createBatchSchema = z.object({
  cardIds: z
    .array(z.string().uuid())
    .min(1, "Select at least one card.")
    .max(
      MAX_CARDS_PER_BATCH,
      `Select ${MAX_CARDS_PER_BATCH} cards or fewer for one print batch.`
    ),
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
    const { data: cards, error: cardsError } = await admin
      .from("issued_cards")
      .select("*, employees(*), submissions(*), template_versions(*)")
      .eq("organization_id", orgId)
      .in("id", parsed.data.cardIds);

    if (cardsError) {
      return NextResponse.json({ error: cardsError.message }, { status: 503 });
    }
    if (!cards || cards.length === 0) {
      return NextResponse.json(
        { error: "No matching cards found in this organization." },
        { status: 404 }
      );
    }

    // Cards usually share a template, so read each artwork file once.
    const artwork = new Map<string, Promise<StoredFile | null>>();
    const renderInputs = [];
    for (const card of cards) {
      const emp = card.employees;
      const tpl = card.template_versions;
      const sub = card.submissions;
      const name = emp?.full_name ?? card.card_number;
      const refuse = (reason: string) =>
        NextResponse.json({ error: `${name}: ${reason}` }, { status: 409 });
      if (!emp || !tpl) return refuse("the card's details are missing.");

      const fields = (tpl.fields_schema ?? []) as TemplateFieldConfig[];
      let frontArt: StoredFile | null = null;
      const artPath: string | null = tpl.front_artwork_path;
      if (artPath) {
        let file = artwork.get(artPath);
        if (!file) {
          file = downloadFile(admin, "template-artwork", artPath);
          artwork.set(artPath, file);
        }
        frontArt = await file;
        if (!frontArt) return refuse("the card artwork is missing.");
      }

      let photo: StoredFile | null = null;
      const photoPath = sub?.cropped_photo_path || sub?.photo_path;
      if (photoPath && isEmployeeFilePath(photoPath, orgId, card.employee_id)) {
        photo = await downloadFile(admin, "employee-photos", photoPath);
      }
      if (
        !photo &&
        fields.some((f) => f.type === "photo" && f.side === "front" && f.required)
      ) {
        return refuse("the photo is missing. Add it again.");
      }

      renderInputs.push({
        side: "front" as const,
        widthMm: Number(tpl.width_mm),
        heightMm: Number(tpl.height_mm),
        artworkBytes: frontArt?.bytes ?? null,
        fields,
        values: cardValues(fields, emp, sub?.submitted_fields),
        photoBytes: photo?.bytes ?? null,
        photoMimeType: photo?.type ?? null,
      });
    }

    const sheetPdf = renderPrintSheetPdf(renderInputs, layout);
    const batchCode = `PB-${new Date().toISOString().slice(0, 10)}-${Date.now()
      .toString(36)
      .toUpperCase()}`;
    const sheetPath = `${orgId}/batches/${batchCode}.pdf`;

    await uploadFile(
      admin,
      "issued-cards-pdf",
      sheetPath,
      sheetPdf,
      "application/pdf"
    );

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

    const { error: itemsError } = await admin.from("print_batch_items").insert(
      cards.map((c) => ({
        organization_id: orgId,
        batch_id: batch.id,
        issued_card_id: c.id,
        status: "queued",
      }))
    );
    if (itemsError) {
      // A batch without its cards could never be marked as printed.
      await admin.from("print_batches").delete().eq("id", batch.id);
      return NextResponse.json({ error: itemsError.message }, { status: 400 });
    }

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
      const { error: printedError } = await supabase
        .from("issued_cards")
        .update({ status: "printed" })
        .in("id", cardIds)
        .eq("organization_id", orgId)
        .eq("status", "queued");
      if (printedError) {
        return NextResponse.json(
          { error: "The cards could not be marked as printed. Try again." },
          { status: 503 }
        );
      }
    }

    return NextResponse.json({ batch });
  } catch (err) {
    return handleAuthError(err);
  }
}
