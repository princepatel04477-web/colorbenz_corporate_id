import { NextResponse } from "next/server";
import { validateInviteToken } from "@/lib/invites/validate";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string; side: string }> }
) {
  const { token, side } = await context.params;
  if (side !== "front" && side !== "back") {
    return NextResponse.json({ error: "Invalid side." }, { status: 400 });
  }

  const result = await validateInviteToken(token);
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: 403 });
  }

  const artworkPath =
    side === "front"
      ? result.templateVersion.front_artwork_path
      : result.templateVersion.back_artwork_path;

  if (!artworkPath) {
    return NextResponse.json({ error: "No artwork uploaded." }, { status: 404 });
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.storage
    .from("template-artwork")
    .download(artworkPath);

  if (error || !data) {
    return NextResponse.json({ error: "Artwork not found." }, { status: 404 });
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
