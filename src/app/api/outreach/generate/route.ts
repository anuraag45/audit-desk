import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { authorise, failResponse, invalidInput, originOf } from "@/lib/route-helpers";
import { generateSchema } from "@/lib/schemas-outreach";
import { generateOutreach } from "@/lib/services/outreach";

export const maxDuration = 60;

// Returns an UNSAVED draft for the owner to review. Nothing is sent and nothing is stored until Save.
export async function POST(req: Request) {
  const { denied, session } = await authorise(req, true);
  if (denied) return denied;
  const body = generateSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  const env = getEnv();
  const res = await generateOutreach(body.data, { origin: originOf(req), userId: session.userId, geminiKey: env.GEMINI_API_KEY, geminiModel: env.GEMINI_MODEL });
  if (!res.ok) return failResponse(res);
  return NextResponse.json({ draft: res.draft, warnings: res.warnings });
}
