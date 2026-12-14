import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sanitizeDownloadFilename(name: string): string {
  const cleaned = name.replace(/[\r\n"\\]/g, "_").trim();
  return cleaned || "download";
}

/**
 * Authenticated Artifact Direct Download & Inline Preview Route
 * (`GET /api/artifacts/download?kind=attachment|clip&id=<uuid>&preview=0|1`)
 *
 * Verifies the user's Supabase session & RLS access on `public.attachments` or
 * `public.clips`, downloads the exact binary bytes from Supabase Storage, and
 * streams them with `Content-Disposition: attachment` (or `inline` for preview)
 * so browser downloads work reliably across Light/Dark & all browsers with 0 CORS errors.
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userData.user) {
    return NextResponse.json({ error: "Sign in to download files." }, { status: 401 });
  }

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") === "clip" ? "clip" : "attachment";
  const id = (url.searchParams.get("id") || "").trim();
  const inlinePreview = url.searchParams.get("preview") === "1";

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "Invalid artifact identifier." }, { status: 400 });
  }

  let bucket = "task-attachments";
  let storagePath = "";
  let fileName = "artifact";
  let mimeType = "application/octet-stream";

  if (kind === "clip") {
    const { data: clip, error: clipErr } = await supabase
      .from("clips")
      .select("id, title, storage_path")
      .eq("id", id)
      .maybeSingle();
    if (clipErr || !clip || !clip.storage_path) {
      return NextResponse.json({ error: "Clip not found or inaccessible." }, { status: 404 });
    }
    bucket = "clips";
    storagePath = String(clip.storage_path);
    const baseTitle = String(clip.title || "clip").replace(/[^a-zA-Z0-9._ -]/g, "_");
    fileName = baseTitle.endsWith(".webm") ? baseTitle : `${baseTitle}.webm`;
    mimeType = "video/webm";
  } else {
    const { data: att, error: attErr } = await supabase
      .from("attachments")
      .select("id, file_name, mime_type, storage_path")
      .eq("id", id)
      .maybeSingle();
    if (attErr || !att || !att.storage_path) {
      return NextResponse.json({ error: "Attachment not found or inaccessible." }, { status: 404 });
    }
    bucket = "task-attachments";
    storagePath = String(att.storage_path);
    fileName = String(att.file_name || "attachment");
    mimeType = String(att.mime_type || "application/octet-stream");
  }

  const { data: fileBlob, error: dlErr } = await supabase.storage.from(bucket).download(storagePath);
  if (dlErr || !fileBlob) {
    return NextResponse.json(
      { error: dlErr?.message || "Could not fetch file from storage." },
      { status: 502 }
    );
  }

  const buffer = Buffer.from(await fileBlob.arrayBuffer());
  const safeName = sanitizeDownloadFilename(fileName);
  const encodedName = encodeURIComponent(safeName);
  const disposition = inlinePreview ? "inline" : "attachment";

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Content-Length": String(buffer.byteLength),
      "Content-Disposition": `${disposition}; filename="${safeName}"; filename*=UTF-8''${encodedName}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
