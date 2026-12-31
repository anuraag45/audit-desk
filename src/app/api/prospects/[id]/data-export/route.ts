import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { authorise, idParam, invalidId } from "@/lib/route-helpers";
import { exportPersonalData } from "@/lib/services/compliance";

// Download of everything stored about one prospect (for a data access request). Read only, owner only.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await authorise(req, false);
  if (denied) return denied;
  const id = await idParam(params);
  if (!id) return invalidId();
  await connectDb();
  const res = await exportPersonalData("prospect", id);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return new NextResponse(JSON.stringify(res.data, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="prospect-${id}-data.json"`, "Cache-Control": "no-store" },
  });
}
