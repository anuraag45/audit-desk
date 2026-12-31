import { NextResponse } from "next/server";
import { tooMany } from "@/lib/api";
import { analyseImport, ImportError } from "@/lib/csv-import";
import { connectDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { authorise, invalidInput } from "@/lib/route-helpers";
import { importPreviewSchema } from "@/lib/schemas-crm";

// Step 1 of 2. Validates and reports. Writes NOTHING.
export async function POST(req: Request) {
  const { denied, session } = await authorise(req, true);
  if (denied) return denied;
  if (Number(req.headers.get("content-length") ?? 0) > 2_500_000) return NextResponse.json({ error: "The file is larger than 2 MB." }, { status: 413 });
  const body = importPreviewSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  const limit = await rateLimit(`import-preview:user:${session.userId}`, 30, 3600);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);
  try {
    return NextResponse.json(await analyseImport(body.data.target, body.data.csv, body.data.mapping));
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
