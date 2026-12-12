import { NextResponse } from "next/server";
import { validateInviteToken } from "@/lib/invites/validate";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { isEmployeeFilePath } from "@/lib/storage/objects";
import { pngProblem } from "@/lib/images/png";

const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_BYTES = 10 * 1024 * 1024;

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const result = await validateInviteToken(token);
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const path = searchParams.get("path") ?? "";

  if (
    !isEmployeeFilePath(
      path,
      result.invite.organization_id,
      result.invite.employee_id
    )
  ) {
    return NextResponse.json({ error: "Forbidden photo path." }, { status: 403 });
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.storage
    .from("employee-photos")
    .download(path);

  if (error || !data) {
    return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  }

  const buf = await data.arrayBuffer();
  return new NextResponse(buf, {
    status: 200,
    headers: {
      "Content-Type": data.type || "image/png",
      "Cache-Control": "private, no-store",
    },
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const result = await validateInviteToken(token);

  if (!result.ok) {
    const status =
      result.reason === "invalid"
        ? 404
        : result.reason === "used"
          ? 409
          : 410;
    return NextResponse.json({ error: result.message }, { status });
  }

  const formData = await request.formData();
  const file = formData.get("file");
  const kind = formData.get("kind") === "cropped" ? "cropped" : "original";

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Photo file is required." }, { status: 400 });
  }

  if (!ALLOWED_TYPES.has(file.type)) {
    return NextResponse.json(
      { error: "Photo must be PNG, JPEG, or WebP." },
      { status: 400 }
    );
  }

  if (file.size > MAX_BYTES || file.size < 100) {
    return NextResponse.json(
      { error: "Photo file size must be between 100 bytes and 10 MB." },
      { status: 400 }
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  // Cards are made from the cropped photo, and can only print a PNG.
  if (kind === "cropped" && pngProblem(bytes)) {
    return NextResponse.json(
      { error: "The photo could not be read. Choose it again." },
      { status: 400 }
    );
  }

  const ext = file.type === "image/jpeg" ? "jpg" : file.type === "image/webp" ? "webp" : "png";
  const objectPath = `${result.invite.organization_id}/${result.invite.employee_id}/${result.invite.id}-${kind}-${Date.now()}.${ext}`;

  const admin = createSupabaseAdminClient();
  const { error } = await admin.storage
    .from("employee-photos")
    .upload(objectPath, bytes, {
      contentType: file.type,
      upsert: false,
    });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ path: objectPath }, { status: 201 });
}
