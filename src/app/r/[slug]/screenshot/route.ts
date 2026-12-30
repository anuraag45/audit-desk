import { clientIp, tooMany } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { connectDb } from "@/lib/db";
import { parseImageDataUrl } from "@/lib/report/xray";
import { slugSchema } from "@/lib/schemas";
import { isPubliclyVisible } from "@/lib/share";
import { Audit } from "@/models/Audit";

// GET /r/[slug]/screenshot?kind=full|final
// Serves the PageSpeed Insights screenshot stored with the audit as a real image, so the report
// page does not have to inline megabytes of base64. Public like the report itself (the slug is
// unguessable). Only jpeg, png and webp are served: never svg, which can carry script.
const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = slugSchema.safeParse((await params).slug);
  if (!slug.success) return notFound();
  const kind = new URL(req.url).searchParams.get("kind") === "final" ? "final" : "full";

  await connectDb();
  const limit = await rateLimit(`screenshot:ip:${clientIp(req)}`, 30, 60);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);
  const field = kind === "final" ? "psi.finalScreenshot" : "psi.fullPageScreenshot.screenshot.data";
  const audit = (await Audit.findOne({ slug: slug.data }).select(`${field} share`).lean()) as {
    share?: Parameters<typeof isPubliclyVisible>[0];
    psi?: { finalScreenshot?: unknown; fullPageScreenshot?: { screenshot?: { data?: unknown } } } | null;
  } | null;
  if (audit && !isPubliclyVisible(audit.share)) return notFound();
  const data = kind === "final" ? audit?.psi?.finalScreenshot : audit?.psi?.fullPageScreenshot?.screenshot?.data;
  const image = parseImageDataUrl(data);
  if (!image) return notFound();

  return new Response(Buffer.from(image.base64, "base64"), {
    headers: {
      "Content-Type": image.mime,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=3600",
      // Belt and braces: even if something treated the bytes as a document, it may run nothing.
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
