import { NextResponse } from "next/server";
import { requireSession } from "@/lib/api";
import { getApiHealth } from "@/lib/api-health";
import { connectDb } from "@/lib/db";

export async function GET() {
  const { denied } = await requireSession();
  if (denied) return denied;
  await connectDb();
  return NextResponse.json(await getApiHealth(), { headers: { "Cache-Control": "no-store" } });
}
