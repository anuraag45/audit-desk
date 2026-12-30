import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import ComplianceActions from "@/components/crm/compliance-actions";
import CommLogForm from "@/components/crm/comm-log";
import FollowUpForm from "@/components/crm/follow-up-form";
import { CommTimeline, FollowUpList } from "@/components/crm/timeline";
import LeadDetail from "@/components/leads/lead-detail";
import { BTN, BTN_PRIMARY } from "@/components/settings/ui";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { statusLabel } from "@/lib/crm-constants";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { listCommunications } from "@/lib/services/communications";
import { getLead } from "@/lib/services/leads";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";

export const metadata: Metadata = { title: "Lead | Audit Desk" };

async function Content({ params }: { params: Promise<{ id: string }> }) {
  // Real auth check here as well as in the layout and the API routes.
  if (!(await getSession())) redirect("/login");
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  await connectDb();
  const lead = await getLead(id.data);
  if (!lead) notFound();
  const tz = await getAgencyTimeZone();
  // A lead made from a prospect shows the prospect's communications too (they are never copied).
  const [own, fromProspect, fus] = await Promise.all([
    listCommunications("lead", lead.id),
    lead.prospectId ? listCommunications("prospect", lead.prospectId) : Promise.resolve([]),
    FollowUp.find({ leadId: lead.id, state: "open" }).sort({ effectiveDueAt: 1 }).limit(20).lean(),
  ]);
  const comms = [...own, ...fromProspect].sort((a, b) => b.at.getTime() - a.at.getTime());
  const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(d);
  const name = lead.businessName || lead.contactName || "Lead";
  const h2 = "text-lg font-extrabold";
  return (
    <div className="space-y-8">
      <header>
        <h1 className="break-words text-2xl font-extrabold">
          {name}
          {lead.archived && <span className="ml-3 border-2 border-ink px-2 align-middle text-sm font-semibold">Archived</span>}
        </h1>
        <p className="mt-1 text-ink-soft">
          {statusLabel(lead.status)}. Source: {lead.source}. Added {when(lead.createdAt)}.
          {lead.prospectId && (
            <>
              {" "}From prospect <Link className="underline" href={`/dashboard/prospects/${lead.prospectId}`}>{lead.prospectName ?? "prospect"}</Link>.
            </>
          )}
          {lead.mergedIntoId && (
            <>
              {" "}Merged into <Link className="underline" href={`/dashboard/leads/${lead.mergedIntoId}`}>another lead</Link>.
            </>
          )}
        </p>
      </header>

      <LeadDetail
        lead={{ id: lead.id, source: lead.source, businessName: lead.businessName, contactName: lead.contactName, email: lead.email, phone: lead.phone, whatsapp: lead.whatsapp, status: lead.status, notes: lead.notes, dealValue: lead.dealValue, currency: lead.currency, owner: lead.owner, archived: lead.archived, mergedIntoId: lead.mergedIntoId }}
      />

      <section aria-labelledby="out-h">
        <h2 id="out-h" className={`${h2} mb-2`}>Outreach and privacy</h2>
        {lead.audits.length > 0 ? (
          <div className="flex flex-wrap gap-2">
          <Link className={BTN} href={`/dashboard/outreach/new?kind=follow_up&leadId=${lead.id}`}>
            Draft a follow-up
          </Link>
          <Link className={BTN_PRIMARY} href={`/dashboard/outreach/new?auditId=${lead.auditId ?? lead.audits[0].id}&leadId=${lead.id}`}>
            Draft outreach
          </Link>
          </div>
        ) : (
          <p className="max-w-prose text-sm text-ink-soft">Link an audit to this lead to draft outreach.</p>
        )}
        <div className="mt-3">
          <ComplianceActions kind="lead" id={lead.id} name={name} erased={!!(await Lead.exists({ _id: lead.id, erasedAt: { $ne: null } }))} />
        </div>
      </section>

      <section aria-labelledby="hist-h">
        <h2 id="hist-h" className={h2}>Status history</h2>
        <ol className="mt-2 max-w-2xl divide-y divide-ink/30 border-y-2 border-ink">
          {[...lead.statusHistory].reverse().map((h, i) => (
            <li key={i} className="py-2 text-sm">
              <strong>{statusLabel(h.status)}</strong>, {when(h.at)}
              {h.note && <span className="text-ink-soft">. {h.note}</span>}
            </li>
          ))}
          <li className="py-2 text-sm text-ink-soft">Lead created {when(lead.createdAt)}.{lead.statusHistory.length === 0 ? " Status changes made from now on are recorded here." : ""}</li>
        </ol>
      </section>

      <section aria-labelledby="aud-h">
        <h2 id="aud-h" className={h2}>Linked audits</h2>
        {lead.audits.length === 0 ? (
          <p className="mt-2 text-ink-soft">No audit is linked to this lead.</p>
        ) : (
          <ul className="mt-2 max-w-2xl divide-y divide-ink/30 border-y-2 border-ink">
            {lead.audits.map((a) => (
              <li key={a.id} className="py-2">
                <Link className="font-semibold underline underline-offset-2" href={`/dashboard/audits/${a.id}`}>{a.businessName}</Link>
                <p className="break-all text-sm text-ink-soft">{a.url}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="fu-h">
        <h2 id="fu-h" className={h2}>Follow-ups</h2>
        <FollowUpList
          label={name}
          link={{ kind: "lead", id: lead.id }}
          items={fus.map((f) => ({ id: String(f._id), type: f.type as string, note: (f.note as string) ?? "", effectiveDueAt: f.effectiveDueAt as Date, timeZone: f.timeZone as string, state: f.state as string, snoozed: !!f.snoozedUntil }))}
        />
        <div className="mt-3">
          <FollowUpForm link={{ kind: "lead", id: lead.id, label: name }} defaultZone={tz} zones={Intl.supportedValuesOf("timeZone")} idPrefix="lfu" />
        </div>
      </section>

      <section aria-labelledby="comm-h">
        <h2 id="comm-h" className={h2}>Communications</h2>
        <CommTimeline items={comms} tz={tz} />
        <div className="mt-3">
          <CommLogForm entityType="lead" entityId={lead.id} />
        </div>
      </section>
    </div>
  );
}

export default function LeadPage({ params }: PageProps<"/dashboard/leads/[id]">) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <Content params={params} />
    </Suspense>
  );
}
