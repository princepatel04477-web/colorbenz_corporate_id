import { NextResponse } from "next/server";
import { z } from "zod";
import { handleAuthError, requirePlatformAdmin } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  queueWaitingSubmissions,
  runReviewAndRender,
} from "@/lib/cards/submissions";

const fieldSchema = z.object({
  id: z.string().min(1),
  key: z.enum([
    "photo",
    "full_name",
    "display_name",
    "staff_id",
    "department",
    "job_title",
    "email",
  ]),
  label: z.string().min(1).max(80),
  side: z.enum(["front", "back"]),
  type: z.enum(["photo", "text"]),
  x_mm: z.number().min(0).max(300),
  y_mm: z.number().min(0).max(300),
  width_mm: z.number().min(2).max(300),
  height_mm: z.number().min(2).max(300),
  required: z.boolean(),
  locked_to_roster: z.boolean(),
  align: z.enum(["left", "center", "right"]),
  font_size_pt: z.number().min(5).max(72),
  min_font_size_pt: z.number().min(4).max(72),
  auto_fit: z.boolean(),
  color_hex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  font_weight: z.enum(["400", "600", "700"]),
});

const patchVersionSchema = z.object({
  width_mm: z.number().min(20).max(300).optional(),
  height_mm: z.number().min(20).max(300).optional(),
  fields_schema: z.array(fieldSchema).optional(),
});

const publishSchema = z.object({
  assignToOrganization: z.boolean().optional().default(true),
});

export async function PATCH(
  request: Request,
  context: {
    params: Promise<{ orgId: string; templateId: string; versionId: string }>;
  }
) {
  try {
    const { orgId, templateId, versionId } = await context.params;
    await requirePlatformAdmin();
    const body = await request.json();
    const parsed = patchVersionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid template update" },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data: existing } = await supabase
      .from("template_versions")
      .select("id, status")
      .eq("id", versionId)
      .eq("template_id", templateId)
      .eq("organization_id", orgId)
      .single();

    if (!existing) {
      return NextResponse.json(
        { error: "Template version not found." },
        { status: 404 }
      );
    }

    if (existing.status !== "draft") {
      return NextResponse.json(
        {
          error:
            "Published or archived template versions are immutable. Create a new draft version to edit.",
        },
        { status: 409 }
      );
    }

    const { data: updated, error } = await supabase
      .from("template_versions")
      .update({
        ...(parsed.data.width_mm !== undefined
          ? { width_mm: parsed.data.width_mm }
          : {}),
        ...(parsed.data.height_mm !== undefined
          ? { height_mm: parsed.data.height_mm }
          : {}),
        ...(parsed.data.fields_schema !== undefined
          ? { fields_schema: parsed.data.fields_schema }
          : {}),
      })
      .eq("id", versionId)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ version: updated });
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function POST(
  request: Request,
  context: {
    params: Promise<{ orgId: string; templateId: string; versionId: string }>;
  }
) {
  try {
    const { orgId, templateId, versionId } = await context.params;
    await requirePlatformAdmin();
    const body = await request.json().catch(() => ({}));
    const parsed = publishSchema.safeParse(body);

    const supabase = await createSupabaseServerClient();
    const { data: existing } = await supabase
      .from("template_versions")
      .select("*")
      .eq("id", versionId)
      .eq("template_id", templateId)
      .eq("organization_id", orgId)
      .single();

    if (!existing) {
      return NextResponse.json(
        { error: "Template version not found." },
        { status: 404 }
      );
    }

    let publishedVersion = existing;
    let waitingCards = 0;
    if (existing.status === "draft") {
      const { data: updated, error } = await supabase
        .from("template_versions")
        .update({
          status: "published",
          published_at: new Date().toISOString(),
        })
        .eq("id", versionId)
        .select("*")
        .single();

      if (error || !updated) {
        return NextResponse.json(
          { error: error?.message ?? "Failed to publish version." },
          { status: 400 }
        );
      }
      publishedVersion = updated;
    }

    if (parsed.success && parsed.data.assignToOrganization) {
      const { error: assignError } = await supabase
        .from("organizations")
        .update({ active_template_version_id: versionId })
        .eq("id", orgId);
      if (assignError) {
        return NextResponse.json({ error: assignError.message }, { status: 400 });
      }

      // Make cards for employees whose details were saved before this template.
      waitingCards = await queueWaitingSubmissions(orgId, versionId);
      if (waitingCards > 0) await runReviewAndRender(6);
    }

    return NextResponse.json({ version: publishedVersion, waitingCards });
  } catch (err) {
    return handleAuthError(err);
  }
}
