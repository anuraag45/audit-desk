import { NextResponse } from "next/server";
import { tooMany } from "@/lib/api";
import { commitImport, ImportError } from "@/lib/csv-import";
import { connectDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { authorise, invalidInput } from "@/lib/route-helpers";
import { importCommitSchema } from "@/lib/schemas-crm";

// Step 2 of 2. Needs `confirm: true` and the row count the owner saw. The file is validated again here.
export async function POST(req: Request) {
  const { denied, session } = await authorise(req, true);
  if (denied) return denied;
  if (Number(req.headers.get("content-length") ?? 0) > 2_500_000) return NextResponse.json({ error: "The file is larger than 2 MB." }, { status: 413 });
  const body = importCommitSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  const limit = await rateLimit(`import:user:${session.userId}`, 5, 3600);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);
  try {
    const res = await commitImport(body.data.target, body.data.csv, body.data.mapping, { expectedRows: body.data.expectedRows });
    return res.ok ? NextResponse.json(res.result, { status: 201 }) : NextResponse.json({ error: res.error }, { status: res.status });
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
