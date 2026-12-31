import FollowUpActions, { type FollowUpLink } from "@/components/crm/follow-up-actions";

const stamp = (d: Date, tz: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(d);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export type CommItem = { id: string; direction: string; channel: string; subject: string; body: string; at: Date };

export function CommTimeline({ items, tz }: { items: CommItem[]; tz: string }) {
  if (items.length === 0) return <p className="mt-2 text-ink-soft">Nothing recorded yet. Record a contact or note below.</p>;
  return (
    <ol className="mt-2 max-w-2xl divide-y divide-ink/30 border-y-2 border-ink">
      {items.map((c) => (
        <li key={c.id} className="py-2">
          <p className="text-sm text-ink-soft">
            {stamp(c.at, tz)}. {c.direction === "outbound" ? "Outbound" : "Inbound"}, {c.channel}
          </p>
          {c.subject && <p className="font-semibold">{c.subject}</p>}
          {c.body && <p className="whitespace-pre-wrap break-words">{c.body}</p>}
        </li>
      ))}
    </ol>
  );
}

export type FollowUpItem = { id: string; type: string; note: string; effectiveDueAt: Date; timeZone: string; state: string; snoozed: boolean };

export function FollowUpList({ items, label, link }: { items: FollowUpItem[]; label: string; link?: FollowUpLink }) {
  if (items.length === 0) return <p className="mt-2 text-ink-soft">No open follow-ups.</p>;
  return (
    <ul className="mt-2 max-w-2xl divide-y divide-ink/30 border-y-2 border-ink">
      {items.map((f) => (
        <li key={f.id} className="space-y-2 py-2">
          <p>
            <span className="font-semibold">{cap(f.type)}</span> on {stamp(f.effectiveDueAt, f.timeZone)} ({f.timeZone}){f.snoozed ? ", snoozed" : ""}
          </p>
          {f.note && <p className="text-sm text-ink-soft">{f.note}</p>}
          <FollowUpActions id={f.id} label={label} timeZone={f.timeZone} link={link} />
        </li>
      ))}
    </ul>
  );
}
