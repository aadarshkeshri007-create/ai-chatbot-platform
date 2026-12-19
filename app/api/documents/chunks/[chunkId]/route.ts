import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  context: { params: Promise<{ chunkId: string }> },
) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { chunkId } = await context.params;
    if (!chunkId || !UUID_PATTERN.test(chunkId)) {
      return NextResponse.json({ error: "Invalid citation identifier." }, { status: 400 });
    }

    const { data: chunk, error: chunkError } = await supabase
      .from("document_chunks")
      .select("id, document_id, chunk_index, content")
      .eq("id", chunkId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (chunkError) {
      console.error("[documents.chunks] lookup-failed");
      return NextResponse.json(
        { error: "Unable to load this source excerpt." },
        { status: 500 },
      );
    }

    if (!chunk) {
      return NextResponse.json(
        { error: "This source passage is no longer available. The document may have been reprocessed or deleted." },
        { status: 404 },
      );
    }

    const { data: document } = await supabase
      .from("documents")
      .select("file_name, file_type, processed_at, chunk_count")
      .eq("id", chunk.document_id)
      .eq("user_id", user.id)
      .maybeSingle();

    return NextResponse.json(
      {
        chunk: {
          id: chunk.id,
          documentId: chunk.document_id,
          chunkIndex: chunk.chunk_index,
          content: chunk.content,
          fileName: document?.file_name ?? "Source document",
          fileType: document?.file_type ?? null,
          processedAt: document?.processed_at ?? null,
          totalChunks: typeof document?.chunk_count === "number" ? document.chunk_count : null,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    console.error("[documents.chunks] unexpected-error");
    return NextResponse.json(
      { error: "Unable to load this source excerpt." },
      { status: 500 },
    );
  }
}
