import { NextResponse } from "next/server";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { tooMany } from "@/lib/api";
import { EXPORT_TYPES, buildExport } from "@/lib/csv-export";
import { connectDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { authorise, invalidInput, originOf } from "@/lib/route-helpers";

const flag = z.enum(["1", "0"]).optional().catch(undefined);
const querySchema = z.object({ notes: flag, archived: flag });

// GET /api/export/audits|prospects|leads|follow-ups[?notes=1][&archived=1]. A download, so GET; it changes nothing.
export async function GET(req: Request, { params }: { params: Promise<{ type: string }> }) {
  const { denied, session } = await authorise(req, false);
  if (denied) return denied;
  const type = z.enum(EXPORT_TYPES).safeParse((await params).type);
  if (!type.success) return NextResponse.json({ error: "Unknown export type" }, { status: 404 });
  const q = querySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return invalidInput(q.error.issues);
  await connectDb();
  const limit = await rateLimit(`export:user:${session.userId}`, 10, 3600);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);
  const out = await buildExport(type.data, { includeNotes: q.data.notes === "1", includeArchived: q.data.archived === "1", origin: originOf(req) });
  await logActivity({ action: "export.csv", targetType: type.data, summary: `Exported ${out.rows} ${type.data} as CSV${q.data.notes === "1" ? " with notes" : ""}${out.truncated ? " (cut at the row limit)" : ""}` });
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(out.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="audit-desk-${type.data}-${day}.csv"`,
      "Cache-Control": "no-store",
      "X-Export-Rows": String(out.rows),
      "X-Export-Truncated": out.truncated ? "1" : "0",
    },
  });
}
