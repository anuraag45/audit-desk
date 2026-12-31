import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import OutreachComposer from "@/components/outreach/composer";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { objectIdSchema } from "@/lib/schemas";
import { composerData, latestAuditFor } from "@/lib/services/outreach";

export const metadata: Metadata = { title: "Draft outreach | Audit Desk" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Real auth check here as well as in the layout and the API routes.
  if (!(await getSession())) redirect("/login");
  const sp = await searchParams;
  const auditId = objectIdSchema.safeParse(one(sp.auditId));
  const prospectId = objectIdSchema.safeParse(one(sp.prospectId));
  const leadId = objectIdSchema.safeParse(one(sp.leadId));
  const followUp = one(sp.kind) === "follow_up";
  const msg = (text: string) => (
    <p role="status" className="mt-4 max-w-prose border-2 border-ink p-3">
      {text} <Link className="underline" href="/dashboard/audits">Choose an audit</Link>.
    </p>
  );
  await connectDb();
  let auditIdValue = auditId.success ? auditId.data : null;
  if (!auditIdValue && followUp && (prospectId.success || leadId.success)) {
    // A follow-up starts from the record. The audit is the newest completed one linked to it.
    auditIdValue = await latestAuditFor({ ...(prospectId.success ? { prospectId: prospectId.data } : {}), ...(leadId.success ? { leadId: leadId.data } : {}) });
    if (!auditIdValue) return msg("This record has no completed audit linked to it, so there are no verified findings to refer to.");
  }
  if (!auditIdValue) return msg("Open an audit and choose Draft outreach.");
  const [data, tz] = await Promise.all([
    composerData({ auditId: auditIdValue, ...(prospectId.success ? { prospectId: prospectId.data } : {}), ...(leadId.success ? { leadId: leadId.data } : {}) }, !!getEnv().GEMINI_API_KEY),
    getAgencyTimeZone(),
  ]);
  if (data.kind === "not_found") return msg("That audit, prospect or lead no longer exists.");
  if (data.kind === "not_complete") return msg(`The audit for ${data.businessName} is not complete, so no draft can be written yet.`);
  const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(d);

  return (
    <>
      <h1 className="text-2xl font-extrabold">{followUp ? "Draft follow-up" : "Draft outreach"}: {data.audit.businessName}</h1>
      <p className="mt-1 break-all text-ink-soft">
        {data.audit.url}. <Link className="underline" href={`/dashboard/audits/${data.audit.id}`}>Open audit</Link>
        {data.links.prospectId && <> . <Link className="underline" href={`/dashboard/prospects/${data.links.prospectId}`}>Open prospect</Link></>}
        {data.links.leadId && <> . <Link className="underline" href={`/dashboard/leads/${data.links.leadId}`}>Open lead</Link></>}
      </p>
      <div className="mt-4">
        {data.block ? (
          <div role="alert" className="max-w-3xl border-2 border-fail p-3">
            <p className="font-semibold">Drafting is blocked.</p>
            <p className="mt-1 text-sm">{data.block.message}</p>
            <p className="mt-2 text-sm"><Link className="underline" href="/dashboard/settings/suppression">Open the do-not-contact list</Link></p>
          </div>
        ) : (
          <OutreachComposer
            auditId={data.audit.id}
            kind={followUp ? "follow_up" : "outreach"}
            businessName={data.audit.businessName}
            links={{ ...(data.links.prospectId ? { prospectId: data.links.prospectId } : {}), ...(data.links.leadId ? { leadId: data.links.leadId } : {}) }}
            prefill={data.prefill}
            identityMissing={data.identityMissing}
            findings={data.findings}
            unknownCount={data.unknownCount}
            publicLink={data.audit.publicLink}
            recent={data.recent ? when(data.recent) : null}
            geminiConfigured={data.geminiConfigured}
            templates={data.templates}
            history={{
              total: data.drafts.total,
              items: data.drafts.items.map((d) => ({
                id: d.id,
                status: d.status,
                source: d.source,
                model: d.model,
                recipientName: d.recipientName,
                recipientEmail: d.recipientEmail,
                subject: d.subject,
                sections: d.sections,
                footer: d.footer,
                body: d.body,
                guardFlags: d.guardFlags,
                issueIds: d.issueIds,
                settings: d.settings,
                createdLabel: when(d.createdAt),
              })),
            }}
          />
        )}
      </div>
    </>
  );
}

export default function OutreachNewPage({ searchParams = Promise.resolve({}) }: Partial<PageProps<"/dashboard/outreach/new">> = {}) {
  return (
    <Suspense fallback={<p className="mt-4">Loading...</p>}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
