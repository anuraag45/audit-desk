import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import TemplatesView from "@/components/outreach/templates-view";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { listTemplates } from "@/lib/services/templates";
import { CATEGORY_LABELS, TEMPLATE_CATEGORIES } from "@/lib/templates/variables";

export const metadata: Metadata = { title: "Templates | Audit Desk" };

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Real auth check here as well as in the layout and the API routes.
  if (!(await getSession())) redirect("/login");
  const raw = (await searchParams).category;
  const cat = TEMPLATE_CATEGORIES.find((c) => c === (Array.isArray(raw) ? raw[0] : raw));
  await connectDb();
  const items = await listTemplates(cat);
  return (
    <>
      <nav aria-label="Template categories" className="mt-3">
        <ul className="flex flex-wrap gap-x-1">
          {[undefined, ...TEMPLATE_CATEGORIES].map((c) => (
            <li key={c ?? "all"}>
              <Link href={c ? `/dashboard/templates?category=${c}` : "/dashboard/templates"} aria-current={cat === c ? "page" : undefined} className={`inline-flex min-h-11 items-center border-b-4 px-3 ${cat === c ? "border-accent font-semibold" : "border-transparent text-ink-soft hover:text-ink"}`}>
                {c ? CATEGORY_LABELS[c] : "All"}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-4">
        <TemplatesView items={items.map(({ updatedAt, ...t }) => { void updatedAt; return t; })} />
      </div>
    </>
  );
}

export default function TemplatesPage({ searchParams = Promise.resolve({}) }: Partial<PageProps<"/dashboard/templates">> = {}) {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Templates</h1>
      <p className="mt-1 max-w-prose text-ink-soft">Reusable message text with variables. Templates are only text: nothing is sent from here.</p>
      <Suspense fallback={<p className="mt-4">Loading...</p>}>
        <Content searchParams={searchParams} />
      </Suspense>
    </>
  );
}
