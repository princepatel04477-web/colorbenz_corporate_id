import { NextResponse } from "next/server";
import { handleAuthError, requirePlatformAdmin } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { decodePngToRgb } from "@/lib/images/png";

export async function POST(
  request: Request,
  context: {
    params: Promise<{ orgId: string; templateId: string; versionId: string }>;
  }
) {
  try {
    const { orgId, templateId, versionId } = await context.params;
    await requirePlatformAdmin();

    const formData = await request.formData();
    const side = formData.get("side");
    const file = formData.get("file");

    if (side !== "front" && side !== "back") {
      return NextResponse.json(
        { error: "Artwork side must be 'front' or 'back'." },
        { status: 400 }
      );
    }

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "PNG file is required." }, { status: 400 });
    }

    if (file.type !== "image/png") {
      return NextResponse.json(
        { error: "Template artwork must be a PNG image." },
        { status: 400 }
      );
    }

    // Decode it now, so a file that cannot print is refused here and not
    // found out when the cards are made.
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      decodePngToRgb(bytes);
    } catch (err) {
      return NextResponse.json(
        {
          error: err instanceof Error ? err.message : "This image cannot be read.",
        },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data: version } = await supabase
      .from("template_versions")
      .select("id, status")
      .eq("id", versionId)
      .eq("template_id", templateId)
      .eq("organization_id", orgId)
      .single();

    if (!version) {
      return NextResponse.json(
        { error: "Template version not found." },
        { status: 404 }
      );
    }

    if (version.status !== "draft") {
      return NextResponse.json(
        { error: "Cannot modify artwork on a published template version." },
        { status: 409 }
      );
    }

    const objectPath = `${orgId}/${templateId}/${versionId}-${side}.png`;

    const { error: uploadError } = await supabase.storage
      .from("template-artwork")
      .upload(objectPath, bytes, {
        contentType: "image/png",
        upsert: true,
      });

    if (uploadError) {
      return NextResponse.json({ error: uploadError.message }, { status: 400 });
    }

    const updateCol =
      side === "front" ? "front_artwork_path" : "back_artwork_path";

    const { data: updated, error: dbErr } = await supabase
      .from("template_versions")
      .update({ [updateCol]: objectPath })
      .eq("id", versionId)
      .select("*")
      .single();

    if (dbErr) {
      return NextResponse.json({ error: dbErr.message }, { status: 400 });
    }

    return NextResponse.json({ version: updated, path: objectPath });
  } catch (err) {
    return handleAuthError(err);
  }
}
