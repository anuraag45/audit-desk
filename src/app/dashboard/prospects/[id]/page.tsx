import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import ComplianceActions from "@/components/crm/compliance-actions";
import CommLogForm from "@/components/crm/comm-log";
import FollowUpForm from "@/components/crm/follow-up-form";
import ProspectActions from "@/components/crm/prospect-actions";
import ProspectForm from "@/components/crm/prospect-form";
import { CommTimeline, FollowUpList } from "@/components/crm/timeline";
import { BTN, BTN_PRIMARY } from "@/components/settings/ui";
import { getAgencyTimeZone } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { prospectStatusLabel } from "@/lib/crm-constants";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { listCommunications } from "@/lib/services/communications";
import { getProspect } from "@/lib/services/prospects";
import { FollowUp } from "@/models/FollowUp";

export const metadata: Metadata = { title: "Prospect | Audit Desk" };

async function Content({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) redirect("/login");
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  await connectDb();
  const [p, tz, comms, fus] = await Promise.all([
    getProspect(id.data),
    getAgencyTimeZone(),
    listCommunications("prospect", id.data),
    FollowUp.find({ prospectId: id.data, state: "open" }).sort({ effectiveDueAt: 1 }).limit(20).lean(),
  ]);
  if (!p) notFound();
  const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(d);
  const dnc = p.status === "do_not_contact";
  const h2 = "text-lg font-extrabold";
  return (
    <div className="space-y-8">
      <header>
        <h1 className="break-words text-2xl font-extrabold">
          {p.businessName}
          {p.archivedAt && <span className="ml-3 border-2 border-ink px-2 align-middle text-sm font-semibold">Archived</span>}
        </h1>
        <p className="mt-1 text-ink-soft">
          {prospectStatusLabel(p.status)}. Added {when(p.createdAt)}. Last contacted {p.lastContactedAt ? when(p.lastContactedAt) : "never"}.
        </p>
        {dnc && (
          <p role="status" className="mt-2 max-w-prose border-2 border-fail p-2 font-semibold">
            Do not contact. Follow-ups are cancelled and new ones, outbound contacts and conversion are blocked.
          </p>
        )}
      </header>
      <ProspectActions id={p.id} name={p.businessName} archived={!!p.archivedAt} leadId={p.leadId} doNotContact={dnc} />

      <section aria-labelledby="out-h">
        <h2 id="out-h" className={`${h2} mb-2`}>Outreach and privacy</h2>
        <div className="flex flex-wrap gap-2">
          {!dnc && p.audits.length > 0 && (
            <Link className={BTN} href={`/dashboard/outreach/new?kind=follow_up&prospectId=${p.id}`}>
              Draft a follow-up
            </Link>
          )}
          {dnc ? (
            <p className="max-w-prose text-sm text-ink-soft">Drafting is blocked while this prospect is marked do not contact.</p>
          ) : p.audits.length > 0 ? (
            <Link className={BTN_PRIMARY} href={`/dashboard/outreach/new?auditId=${p.audits[0].id}&prospectId=${p.id}`}>
              Draft outreach
            </Link>
          ) : (
            <p className="max-w-prose text-sm text-ink-soft">Link a completed audit to this prospect to draft outreach. Open an audit and choose Save as prospect.</p>
          )}
        </div>
        <div className="mt-3">
          <ComplianceActions kind="prospect" id={p.id} name={p.businessName} erased={p.anonymised} />
        </div>
      </section>

      <section aria-labelledby="edit-h">
        <h2 id="edit-h" className={`${h2} mb-3`}>Details</h2>
        <ProspectForm
          id={p.id}
          converted={p.status === "converted"}
          initial={{ businessName: p.businessName, website: p.website, contactName: p.contactName, email: p.email, phone: p.phone, whatsapp: p.whatsapp, city: p.city, country: p.country, industry: p.industry, status: p.status, priority: p.priority, tags: p.tags.join(", "), notes: p.notes, estimatedValue: p.estimatedValue != null ? String(p.estimatedValue) : "", currency: p.currency }}
        />
      </section>

      <section aria-labelledby="audits-h">
        <h2 id="audits-h" className={h2}>Linked audits</h2>
        {p.audits.length === 0 ? (
          <p className="mt-2 text-ink-soft">No audits linked. Open an audit and choose Save as prospect to link it.</p>
        ) : (
          <ul className="mt-2 max-w-2xl divide-y divide-ink/30 border-y-2 border-ink">
            {p.audits.map((a) => (
              <li key={a.id} className="py-2">
                <Link className="font-semibold underline underline-offset-2" href={`/dashboard/audits/${a.id}`}>{a.businessName}</Link>
                <p className="break-all text-sm text-ink-soft">{a.url}, {a.status}, {when(a.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="fu-h">
        <h2 id="fu-h" className={h2}>Follow-ups</h2>
        <FollowUpList
          label={p.businessName}
          link={{ kind: "prospect", id: p.id }}
          items={fus.map((f) => ({ id: String(f._id), type: f.type as string, note: (f.note as string) ?? "", effectiveDueAt: f.effectiveDueAt as Date, timeZone: f.timeZone as string, state: f.state as string, snoozed: !!f.snoozedUntil }))}
        />
        {!dnc && (
          <div className="mt-3">
            <FollowUpForm link={{ kind: "prospect", id: p.id, label: p.businessName }} defaultZone={tz} zones={Intl.supportedValuesOf("timeZone")} idPrefix="pfu" />
          </div>
        )}
      </section>

      <section aria-labelledby="comm-h">
        <h2 id="comm-h" className={h2}>Communications</h2>
        <CommTimeline items={comms} tz={tz} />
        <div className="mt-3">
          <CommLogForm entityType="prospect" entityId={p.id} />
        </div>
      </section>
    </div>
  );
}

export default function ProspectPage({ params }: PageProps<"/dashboard/prospects/[id]">) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <Content params={params} />
    </Suspense>
  );
}
