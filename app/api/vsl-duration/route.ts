import { NextResponse } from "next/server";
import {
  insertVslEmbedDuration,
  isUsableVslDuration,
  isUsableVslEmbedId,
} from "@/lib/sales/record-vsl-duration";

export const runtime = "nodejs";

// Best-effort: the sales page never waits on this. Invalid bodies are
// ignored. Insert failures are logged and still return recorded so a
// missing table (migration not applied yet) cannot affect the visitor.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const embedId = body?.embed_id;
  const durationSeconds = body?.duration_seconds;

  if (!isUsableVslEmbedId(embedId) || !isUsableVslDuration(durationSeconds)) {
    return NextResponse.json({ skipped: true });
  }

  try {
    await insertVslEmbedDuration(embedId, durationSeconds);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("vsl-duration:", message);
  }

  return NextResponse.json({ recorded: true });
}
