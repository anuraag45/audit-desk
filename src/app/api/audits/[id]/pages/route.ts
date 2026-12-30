import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { createRun, readRun } from "@/lib/audit-v2/crawl";
import { pagesView } from "@/lib/audit-v2/pages-view";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { Audit } from "@/models/Audit";

const bodySchema = z
  .object({
    mode: z.enum(["homepage", "selected", "crawl"]),
    urls: z.array(z.string().trim().min(1).max(2048)).max(20).optional(),
    maxPages: z.number().int().min(1).max(10).optional(),
    // The owner confirmed that starting over replaces this audit's page results.
    reset: z.boolean().optional(),
  })
  .strict();

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await connectDb();
  if (!(await Audit.exists({ _id: id.data }))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(pagesView(await readRun(id.data)), { headers: { "Cache-Control": "no-store" } });
}

// Creates the page run (no network access here). The pages are read by POST .../pages/run.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });

  await connectDb();
  const audit = await Audit.findById(id.data).select("url finalUrl status").lean<{ url: string; finalUrl?: string; status: string } | null>();
  if (!audit) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (audit.status !== "complete") return NextResponse.json({ error: "The audit has not finished yet" }, { status: 409 });
  if (body.data.mode === "selected" && !(body.data.urls?.length)) return NextResponse.json({ error: "List at least one page address." }, { status: 400 });

  const r = await createRun({ auditId: id.data, rootUrl: audit.finalUrl || audit.url, mode: body.data.mode, urls: body.data.urls, maxPages: body.data.maxPages, reset: body.data.reset });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, rejected: r.rejected }, { status: 201 });
}
