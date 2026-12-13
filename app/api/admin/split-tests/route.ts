import { NextResponse } from "next/server";
import { getAdminApiAccess } from "@/lib/admin/guard";
import { setSplitTestStatus } from "@/lib/split-tests/resolve";

export async function POST(request: Request) {
  const access = await getAdminApiAccess();
  if (!access.ok) {
    return NextResponse.json(
      { error: access.error },
      { status: access.status }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const key =
    body &&
    typeof body === "object" &&
    typeof (body as { key?: unknown }).key === "string"
      ? (body as { key: string }).key.trim()
      : "";
  const status =
    body &&
    typeof body === "object" &&
    ((body as { status?: unknown }).status === "enabled" ||
      (body as { status?: unknown }).status === "disabled")
      ? ((body as { status: "enabled" | "disabled" }).status)
      : null;

  if (!key || !status) {
    return NextResponse.json(
      { error: "Expected { key: string, status: 'enabled' | 'disabled' }" },
      { status: 400 }
    );
  }

  const result = await setSplitTestStatus(key, status);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
