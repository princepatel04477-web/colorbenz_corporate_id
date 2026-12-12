import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleAuthError,
  requireOrgAccess,
  requirePlatformAdmin,
} from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  DEFAULT_CR80_HEIGHT_MM,
  DEFAULT_CR80_WIDTH_MM,
  DEFAULT_TEMPLATE_FIELDS,
} from "@/lib/templates/schema";

const createTemplateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).optional().default(""),
  width_mm: z.number().min(20).max(300).optional().default(DEFAULT_CR80_WIDTH_MM),
  height_mm: z.number().min(20).max(300).optional().default(DEFAULT_CR80_HEIGHT_MM),
  clone_from_version_id: z.string().uuid().optional(),
  template_id: z.string().uuid().optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    await requireOrgAccess(orgId);
    const supabase = await createSupabaseServerClient();

    const { data: org } = await supabase
      .from("organizations")
      .select("id, name, active_template_version_id")
      .eq("id", orgId)
      .single();

    const { data: templates, error: tplError } = await supabase
      .from("templates")
      .select("id, organization_id, name, description, created_at, updated_at")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false });

    if (tplError) {
      return NextResponse.json({ error: tplError.message }, { status: 400 });
    }

    const { data: versions, error: verError } = await supabase
      .from("template_versions")
      .select("*")
      .eq("organization_id", orgId)
      .order("version_number", { ascending: false });

    if (verError) {
      return NextResponse.json({ error: verError.message }, { status: 400 });
    }

    return NextResponse.json({
      organization: org,
      templates: templates ?? [],
      versions: versions ?? [],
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
    const ctx = await requirePlatformAdmin();
    const body = await request.json();
    const parsed = createTemplateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid template input" },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    let templateId = parsed.data.template_id;

    if (templateId) {
      const { data: template } = await supabase
        .from("templates")
        .select("id")
        .eq("id", templateId)
        .eq("organization_id", orgId)
        .maybeSingle();
      if (!template) {
        return NextResponse.json(
          { error: "Template not found for this company." },
          { status: 404 }
        );
      }
    }

    if (!templateId) {
      const { data: createdTemplate, error: tplErr } = await supabase
        .from("templates")
        .insert({
          organization_id: orgId,
          name: parsed.data.name,
          description: parsed.data.description,
          created_by: ctx.userId,
        })
        .select("*")
        .single();

      if (tplErr || !createdTemplate) {
        return NextResponse.json(
          { error: tplErr?.message ?? "Could not create template." },
          { status: 400 }
        );
      }
      templateId = createdTemplate.id;
    }

    // Determine next version_number
    const { data: existingVersions } = await supabase
      .from("template_versions")
      .select("version_number")
      .eq("template_id", templateId)
      .order("version_number", { ascending: false })
      .limit(1);

    const nextVersionNumber = (existingVersions?.[0]?.version_number ?? 0) + 1;

    let initialFields = DEFAULT_TEMPLATE_FIELDS;
    let widthMm = parsed.data.width_mm;
    let heightMm = parsed.data.height_mm;
    let frontPath: string | null = null;
    let backPath: string | null = null;

    if (parsed.data.clone_from_version_id) {
      const { data: source } = await supabase
        .from("template_versions")
        .select("*")
        .eq("id", parsed.data.clone_from_version_id)
        .eq("organization_id", orgId)
        .single();

      if (source) {
        initialFields = source.fields_schema;
        widthMm = Number(source.width_mm);
        heightMm = Number(source.height_mm);
        frontPath = source.front_artwork_path;
        backPath = source.back_artwork_path;
      }
    }

    const { data: version, error: verErr } = await supabase
      .from("template_versions")
      .insert({
        organization_id: orgId,
        template_id: templateId,
        version_number: nextVersionNumber,
        status: "draft",
        width_mm: widthMm,
        height_mm: heightMm,
        front_artwork_path: frontPath,
        back_artwork_path: backPath,
        fields_schema: initialFields,
        created_by: ctx.userId,
      })
      .select("*")
      .single();

    if (verErr) {
      return NextResponse.json({ error: verErr.message }, { status: 400 });
    }

    return NextResponse.json({ templateId, version }, { status: 201 });
  } catch (err) {
    return handleAuthError(err);
  }
}
