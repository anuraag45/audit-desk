import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { authorise } from "@/lib/route-helpers";
import { addStarters } from "@/lib/services/templates";

// Explicit action only: starters are never created silently.
export async function POST(req: Request) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  await connectDb();
  return NextResponse.json(await addStarters(), { status: 201 });
}
