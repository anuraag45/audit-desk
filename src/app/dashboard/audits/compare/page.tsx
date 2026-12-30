import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import SharePanel from "@/components/audits/share-panel";
import ComparisonView from "@/components/compare/comparison-view";
import CreateLink from "@/components/compare/create-link";
import HistoryChart from "@/components/compare/history-chart";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { compareAudits, type AuditMeta } from "@/lib/services/compare";
import { toView } from "@/lib/services/comparison-share";
import { BeforeAfterShare } from "@/models/BeforeAfterShare";

export const metadata: Metadata = { title: "Compare audits | Audit Desk" };
const h2 = "text-lg font-extrabold";

function Shot({ m, label }: { m: AuditMeta; label: string }) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 font-semibold">{label}</figcaption>
      {!m.hasFinalShot ? (
        <p className="text-sm text-ink-soft">No screenshot was stored for this audit.</p>
      ) : m.shareLabel === "public" ? (
        // eslint-disable-next-line @next/next/no-img-element -- served by the existing report screenshot route; no copy is kept
        <img src={`/r/${m.slug}/screenshot?kind=final`} alt={`${label}: stored screenshot of ${m.businessName}`} loading="lazy" decoding="async" className="max-h-96 w-auto max-w-full border-2 border-ink" />
      ) : (
        <p className="text-sm text-ink-soft">A screenshot is stored. It is served through the audit&rsquo;s public report link, which is off, so it is not shown here.</p>
      )}
    </figure>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await getSession())) redirect("/login");
  const sp = await searchParams;
  const a = objectIdSchema.safeParse(Array.isArray(sp.a) ? sp.a[0] : sp.a);
  const b = objectIdSchema.safeParse(Array.isArray(sp.b) ? sp.b[0] : sp.b);
  if (!a.success || !b.success) notFound();

  await connectDb();
  const [r, tz] = await Promise.all([compareAudits(a.data, b.data), getAgencyTimeZone()]);
  if (!r.ok && r.status === 404) notFound();
  if (!r.ok)
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-extrabold">These audits cannot be compared</h1>
        {(r.reasons ?? [r.error]).map((t) => (
          <p key={t} role="alert">
            {t}
          </p>
        ))}
        <p>
          <Link href="/dashboard/audits" className="underline underline-offset-2">
            Back to audits
          </Link>
        </p>
      </div>
    );

  const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: tz }).format(new Date(iso));
  const link = await BeforeAfterShare.findOne({ fromAuditId: r.before.id, toAuditId: r.after.id }).select("slug enabled expiresAt revokedAt regeneratedAt").lean<{ _id: { toString(): string }; slug: string; enabled?: boolean; expiresAt?: Date; revokedAt?: Date; regeneratedAt?: Date } | null>();
  const view = link ? toView(link) : null;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="break-words text-2xl font-extrabold">Compare audits: {r.businessName}</h1>
        <p className="mt-1 text-ink-soft">
          {day(r.comparison.before.createdAt)} and {day(r.comparison.after.createdAt)}.{" "}
          <Link href={`/dashboard/audits/${r.after.id}`} className="underline underline-offset-2">
            Open the later audit
          </Link>
          {" · "}
          <Link href={`/dashboard/audits/${r.before.id}`} className="underline underline-offset-2">
            Open the earlier audit
          </Link>
        </p>
      </header>

      <ComparisonView c={r.comparison} fmt={day} />

      <section aria-labelledby="shots-h">
        <h2 id="shots-h" className={h2}>
          Screenshots
        </h2>
        <div className="mt-2 grid gap-4 md:grid-cols-2">
          <Shot m={r.before} label={`Earlier, ${day(r.comparison.before.createdAt)}`} />
          <Shot m={r.after} label={`Later, ${day(r.comparison.after.createdAt)}`} />
        </div>
      </section>

      <section aria-labelledby="hist-h">
        <h2 id="hist-h" className={h2}>
          History
        </h2>
        <div className="mt-2">
          <HistoryChart points={r.history} fmt={day} />
        </div>
      </section>

      <section aria-labelledby="ba-h">
        <h2 id="ba-h" className={h2}>
          Public before and after page
        </h2>
        {view && link ? (
          <>
            <p className="mt-1 text-sm text-ink-soft">Address: /r/compare/{view.slug}</p>
            <SharePanel id={String(link._id)} businessName={r.businessName} slug={view.slug} label={view.label} revoked={!!view.revokedAt} expiresAt={view.expiresAt} timeZone={tz} apiPath={`/api/comparisons/${String(link._id)}/share`} publicPath="/r/compare/" noun="before and after page" />
          </>
        ) : (
          <div className="mt-2">
            <CreateLink a={r.before.id} b={r.after.id} />
          </div>
        )}
      </section>
    </div>
  );
}

export default function ComparePage({ searchParams }: PageProps<"/dashboard/audits/compare">) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
