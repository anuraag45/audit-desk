import { NextResponse } from "next/server";
import { clientIp, tooMany } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { enquirySchema, slugSchema } from "@/lib/schemas";
import { logActivity } from "@/lib/activity";
import { createNotification } from "@/lib/notifications";
import { isPubliclyVisible } from "@/lib/share";
import { Audit } from "@/models/Audit";
import { Communication } from "@/models/Communication";
import { Lead } from "@/models/Lead";
import { CHECK_NOTE_LABELS } from "@/lib/crm-constants";

// PUBLIC on purpose: the report's reader is not signed in. Protection = unguessable slug,
// Zod validation, and rate limits. It only ever creates a Lead; it reads nothing back.
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = slugSchema.safeParse((await params).slug);
  const body = enquirySchema.safeParse(await req.json().catch(() => null));
  if (!slug.success || !body.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  await connectDb();
  // Two buckets: per IP (5/hour) and per report (20/day), so one report link cannot be used to flood leads.
  const [byIp, bySlug] = await Promise.all([
    rateLimit(`enquiry:ip:${clientIp(req)}`, 5, 3600),
    rateLimit(`enquiry:slug:${slug.data}`, 20, 86400),
  ]);
  if (!byIp.allowed || !bySlug.allowed) return tooMany(Math.max(byIp.retryAfterSec, bySlug.retryAfterSec));

  const audit = await Audit.findOne({ slug: slug.data }).select("_id share").lean();
  if (!audit || !isPubliclyVisible(audit.share)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const lead = await Lead.create({ auditId: audit._id, contactName: body.data.contactName, email: body.data.email, checkIds: body.data.checkIds });
  // The enquiry also starts the lead's communication timeline. Text is app-owned; the visitor's own words are not stored here.
  const asked = body.data.checkIds.map((id) => CHECK_NOTE_LABELS[id]).filter(Boolean);
  await Communication.create({ entityType: "lead", entityId: lead._id, direction: "inbound", channel: "note", subject: "Enquiry received", body: asked.length ? `Asked for help with: ${asked.join(", ")}.` : "No specific fix was selected.", at: new Date() }).catch((err) => console.error("enquiry communication failed", err));
  await logActivity({ action: "lead.created", targetType: "lead", targetId: String(lead._id), summary: "New enquiry from a public report" });
  await createNotification({
    type: "new_lead",
    title: "New enquiry from a public report",
    body: "A visitor asked for help from a shared report.",
    href: "/dashboard/leads",
    dedupeKey: `enquiry:${lead._id}`,
  });
  return NextResponse.json({ ok: true }, { status: 201 });
}
