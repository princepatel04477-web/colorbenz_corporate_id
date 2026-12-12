import { NextResponse } from "next/server";
import { handleAuthError, requireOrgAccess } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isPlainPathSegment } from "@/lib/storage/objects";

const ALLOWED_BUCKETS = new Set([
  "template-artwork",
  "employee-photos",
  "issued-cards-pdf",
]);

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  context: { params: Promise<{ bucket: string; path: string[] }> }
) {
  try {
    const { bucket, path } = await context.params;

    if (!ALLOWED_BUCKETS.has(bucket)) {
      return NextResponse.json({ error: "Invalid storage bucket." }, { status: 400 });
    }

    if (!path || path.length < 2 || !path.every(isPlainPathSegment)) {
      return NextResponse.json({ error: "Invalid file path." }, { status: 400 });
    }

    const organizationId = path[0];
    if (!UUID_RE.test(organizationId)) {
      return NextResponse.json(
        { error: "File path must be scoped to a valid organization ID." },
        { status: 400 }
      );
    }

    // Server-side tenant authorization check
    await requireOrgAccess(organizationId);

    // User-scoped Supabase client enforces storage.objects RLS as well
    const supabase = await createSupabaseServerClient();
    const objectPath = path.join("/");
    const { data, error } = await supabase.storage
      .from(bucket)
      .download(objectPath);

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message ?? "File not found or access denied." },
        { status: 404 }
      );
    }

    const arrayBuffer = await data.arrayBuffer();
    const filename = path[path.length - 1];

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": data.type || "application/octet-stream",
        "Content-Disposition": `inline; filename="${filename.replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
