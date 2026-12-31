import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import PagesPanel from "@/components/audits/pages-panel";
import { readRun } from "@/lib/audit-v2/crawl";
import { pagesView } from "@/lib/audit-v2/pages-view";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { Audit } from "@/models/Audit";

export const metadata: Metadata = { title: "Pages | Audit Desk" };

const STATE: Record<string, string> = { done: "Read", skipped: "Skipped", failed: "Could not read", queued: "Waiting" };
const MODE: Record<string, string> = { homepage: "Home page only", selected: "Selected pages", crawl: "Limited crawl" };
const ROBOTS: Record<string, string> = { ok: "robots.txt was read and followed", missing: "no robots.txt (nothing is restricted)", unreachable: "robots.txt could not be read, so only the home page is read", pending: "robots.txt not read yet" };
const h2 = "text-lg font-extrabold";

async function Content({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) redirect("/login");
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  await connectDb();
  const audit = await Audit.findById(id.data).select("businessName url status").lean<{ businessName: string; url: string; status: string } | null>();
  if (!audit) notFound();
  const v = pagesView(await readRun(id.data));

  return (
    <div className="space-y-8">
      <header>
        <h1 className="break-words text-2xl font-extrabold">Pages: {audit.businessName}</h1>
        <p className="mt-1 break-all text-ink-soft">{audit.url}</p>
        <p className="mt-2 text-sm">
          <Link href={`/dashboard/audits/${id.data}`} className="underline underline-offset-2">
            Back to the audit
          </Link>
        </p>
        <p className="mt-2 text-sm text-ink-soft">
          Reads pages of this site the way a visitor&rsquo;s browser would, with our crawler. It follows robots.txt, stays on this site, never submits forms or signs in, and skips links such as logout, delete and cart. Pages that need JavaScript to show content may look empty.
        </p>
      </header>

      {audit.status !== "complete" ? (
        <p>The audit has not finished, so pages cannot be read yet.</p>
      ) : (
        <section aria-labelledby="run-h">
          <h2 id="run-h" className={h2}>
            Run
          </h2>
          {v.run && (
            <dl className="mb-3 mt-2 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {[
                ["Mode", MODE[v.run.mode] ?? v.run.mode],
                ["Status", v.run.state === "done" ? "Finished" : v.run.state === "running" ? "In progress or paused" : v.run.state === "failed" ? "Stopped with an error" : "Not started"],
                ["Pages read", `${v.run.fetched} of at most ${v.run.limits.maxPages}`],
                ["Waiting", String(v.run.remaining)],
                ["Robots", ROBOTS[v.run.robots.state] ?? v.run.robots.state],
                ["Links not followed", `${v.run.offSite} to other sites, ${v.run.forbidden} skipped for safety`],
              ].map(([k, val]) => (
                <div key={k} className="border-t border-ink/30 pt-1">
                  <dt className="text-ink-soft">{k}</dt>
                  <dd className="font-semibold">{val}</dd>
                </div>
              ))}
            </dl>
          )}
          <PagesPanel id={id.data} hasRun={!!v.run} state={v.run?.state ?? null} remaining={v.run?.remaining ?? 0} queue={v.run?.queue ?? []} />
        </section>
      )}

      {v.run && (
        <>
          <section aria-labelledby="pages-h">
            <h2 id="pages-h" className={h2}>
              Pages
            </h2>
            {v.pages.length === 0 ? (
              <p className="mt-2 text-ink-soft">No pages have been read yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-ink/30 border-y-2 border-ink">
                {v.pages.map((p) => (
                  <li key={p.url} className="py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-all font-semibold">{p.url}</span>
                      <span className="border border-ink px-1 text-sm">{STATE[p.state] ?? p.state}</span>
                    </div>
                    {p.reason && <p className="mt-1 text-sm">{p.reason}</p>}
                    {p.state === "done" && (
                      <>
                        <p className="mt-1 text-sm">
                          <span className="font-semibold">Title: </span>
                          {p.title || "None found"}
                          {" · "}
                          <span className="font-semibold">h1: </span>
                          {p.h1Count === 0 ? "None" : (p.h1 ?? "None")}
                        </p>
                        <p className="mt-1 text-sm text-ink-soft">
                          {p.measured} checks measured, {p.unknown} could not be verified (never counted as problems).
                        </p>
                        {p.issues.length === 0 ? (
                          <p className="mt-1 text-sm">No problems found by the checks that could be measured.</p>
                        ) : (
                          <ul className="mt-1 list-disc pl-5 text-sm">
                            {p.issues.map((i) => (
                              <li key={i.id}>
                                <span className="font-semibold">{i.name}</span> ({i.status === "fail" ? "needs attention" : "worth a look"}
                                {i.severity ? `, ${i.severity}` : ""}): {i.evidence}
                              </li>
                            ))}
                          </ul>
                        )}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="site-h">
            <h2 id="site-h" className={h2}>
              Site results
            </h2>
            {v.site.length === 0 ? (
              <p className="mt-2 text-ink-soft">No check flagged a problem on more than the pages read so far.</p>
            ) : (
              <table className="mt-2 w-full border-2 border-ink text-left text-sm">
                <caption className="sr-only">Checks that flagged a problem, with the pages affected</caption>
                <thead>
                  <tr className="border-b-2 border-ink">
                    <th scope="col" className="p-2">
                      Check
                    </th>
                    <th scope="col" className="p-2">
                      Needs attention
                    </th>
                    <th scope="col" className="p-2">
                      Worth a look
                    </th>
                    <th scope="col" className="p-2">
                      Could not verify
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {v.site.map((r) => (
                    <tr key={r.id} className="border-t border-ink/30 align-top">
                      <th scope="row" className="p-2 font-semibold">
                        {r.name}
                      </th>
                      <td className="p-2">{r.failing.length} page(s)</td>
                      <td className="p-2">{r.warning.length} page(s)</td>
                      <td className="p-2">{r.unknown} page(s)</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section aria-labelledby="dup-h">
            <h2 id="dup-h" className={h2}>
              Duplicate titles and descriptions
            </h2>
            {v.duplicates.length === 0 ? (
              <p className="mt-2 text-ink-soft">No two pages read share a title, description or h1.</p>
            ) : (
              <ul className="mt-2 space-y-3">
                {v.duplicates.map((g) => (
                  <li key={`${g.field}:${g.value}`} className="border-2 border-ink p-3">
                    <p className="font-semibold">
                      Same {g.field === "h1" ? "main heading (h1)" : g.field} on {g.urls.length} pages
                    </p>
                    <p className="mt-1 break-words text-sm">&ldquo;{g.value}&rdquo;</p>
                    <ul className="mt-1 list-disc pl-5 text-sm">
                      {g.urls.map((u) => (
                        <li key={u} className="break-all">
                          {u}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export default function PagesPage({ params }: PageProps<"/dashboard/audits/[id]/pages">) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <Content params={params} />
    </Suspense>
  );
}
