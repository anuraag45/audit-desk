import { NextResponse } from "next/server";
import { requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { leadSummary } from "@/lib/services/leads";

export async function GET() {
  const { denied } = await requireSession();
  if (denied) return denied;
  await connectDb();
  return NextResponse.json(await leadSummary());
}
