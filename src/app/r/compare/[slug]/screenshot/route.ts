import { clientIp, tooMany } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { parseImageDataUrl } from "@/lib/report/xray";
import { slugSchema } from "@/lib/schemas";
import { isPubliclyVisible } from "@/lib/share";
import { Audit } from "@/models/Audit";
import { BeforeAfterShare } from "@/models/BeforeAfterShare";

// GET /r/compare/[slug]/screenshot?side=before|after
// The stored final screenshot of one of the two audits, served only while THIS before/after link is
// visible. It does not use the audits' own report links, so revoking or expiring this link stops the
// images too, and an audit link that is off does not break a before/after page that is on.
// Same image rules as the report screenshot route (jpeg, png, webp only, never svg).
const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = slugSchema.safeParse((await params).slug);
  if (!slug.success) return notFound();
  const side = new URL(req.url).searchParams.get("side") === "before" ? "fromAuditId" : "toAuditId";

  await connectDb();
  const limit = await rateLimit(`screenshot:ip:${clientIp(req)}`, 30, 60);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);
  const link = await BeforeAfterShare.findOne({ slug: slug.data }).select("fromAuditId toAuditId enabled expiresAt revokedAt").lean<{ fromAuditId: unknown; toAuditId: unknown; enabled?: boolean; expiresAt?: Date; revokedAt?: Date } | null>();
  if (!link || !isPubliclyVisible(link)) return notFound();
  const audit = await Audit.findById(link[side]).select("psi.finalScreenshot").lean<{ psi?: { finalScreenshot?: unknown } | null } | null>();
  const image = parseImageDataUrl(audit?.psi?.finalScreenshot);
  if (!image) return notFound();
  return new Response(Buffer.from(image.base64, "base64"), {
    headers: {
      "Content-Type": image.mime,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=300",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
