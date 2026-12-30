import { connectDb } from "@/lib/db";
import { AgencySettings } from "@/models/AgencySettings";

// PUBLIC on purpose: the public report shows the agency logo. It serves only the stored logo, whose type
// was verified by magic bytes at upload, with nosniff so a browser never reinterprets it.
export async function GET() {
  await connectDb();
  const doc = await AgencySettings.findOne({ key: "agency" }).select("logo").lean();
  const logo = doc?.logo;
  if (!logo?.mime || !logo.dataBase64) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(logo.dataBase64, "base64"), {
    headers: { "Content-Type": logo.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=300", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
}
