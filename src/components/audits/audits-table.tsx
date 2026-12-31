"use client";

import Link from "next/link";
import { useState } from "react";
import { ActionMenu, MenuButton, MenuLink } from "@/components/ui/action-menu";
import { useAuditActions, type ActionAudit } from "./audit-actions";
import { StatusPill } from "./status-pill";

export type TableRow = ActionAudit & {
  status: string;
  displayUrl: string;
  passCount: number;
  failCount: number;
  unknownCount: number;
  speedScore: number | null;
  createdLabel: string;
  updatedLabel: string;
};

const TYPE_LABEL: Record<string, string> = { dental: "Dental clinic", other: "Other" };
const SHARE_NOTE: Record<string, string> = { disabled: "Public link is off", expired: "Public link has expired" };

function Counts({ r }: { r: TableRow }) {
  return (
    <span className="text-sm">
      <span className="whitespace-nowrap">{r.passCount} pass</span>, <span className="whitespace-nowrap">{r.failCount} fail</span>, <span className="whitespace-nowrap">{r.unknownCount} could not verify</span>
    </span>
  );
}
// "unknown" is shown as "could not verify" everywhere and is never counted as a failure.
type Row = TableRow;

export default function AuditsTable({ rows }: { rows: TableRow[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { actions, dialogs, working } = useAuditActions(() => setSelected(new Set()));
  const data: Row[] = rows;
  const allOnPage = data.length > 0 && data.every((r) => selected.has(r.id));
  const chosen = data.filter((r) => selected.has(r.id));
  const anyArchived = chosen.some((r) => r.archived);
  const anyActive = chosen.some((r) => !r.archived);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const toggleAll = () => setSelected(allOnPage ? new Set() : new Set(data.map((r) => r.id)));

  const menu = (r: Row) => (
    <ActionMenu label={`Actions for ${r.businessName}`}>
      {
        <>
          <MenuLink href={`/dashboard/audits/${r.id}`}>View details</MenuLink>
          {r.status === "complete" && <MenuLink href={`/dashboard/outreach/new?auditId=${r.id}`}>Draft outreach</MenuLink>}
          {r.shareState === "public" ? (
            <>
              <MenuLink href={`/r/${r.slug}`} newTab>
                Open report
              </MenuLink>
              <MenuButton onClick={() => actions.copyLink(r.slug)}>Copy report link</MenuButton>
              <MenuButton onClick={() => actions.print(r.slug)}>Print report</MenuButton>
            </>
          ) : (
            <li className="px-3 py-2 text-sm text-ink-soft">{SHARE_NOTE[r.shareState]}</li>
          )}
          <MenuButton onClick={() => actions.edit(r)}>Edit name or type</MenuButton>
          <MenuButton onClick={() => actions.rerun(r)}>Re-run audit</MenuButton>
          {r.speedState !== "done" && <MenuButton onClick={() => actions.retrySpeed(r)}>Retry speed test</MenuButton>}
          <MenuLink href={`/dashboard/audits/new?url=${encodeURIComponent(r.url)}&name=${encodeURIComponent(r.businessName)}&type=${encodeURIComponent(r.vertical)}`}>Duplicate configuration</MenuLink>
          {r.archived ? (
            <>
              <MenuButton onClick={() => actions.restore([r.id])}>Restore</MenuButton>
              <MenuButton danger onClick={() => actions.remove(r)}>
                Delete permanently
              </MenuButton>
            </>
          ) : (
            <MenuButton onClick={() => actions.archive([r])}>Archive</MenuButton>
          )}
        </>
      }
    </ActionMenu>
  );

  return (
    <div>
      <div className="flex min-h-11 flex-wrap items-center gap-3">
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={allOnPage} onChange={toggleAll} className="size-6" />
          Select all on this page
        </label>
        <p role="status" className="text-sm text-ink-soft">
          {selected.size === 0 ? "" : `${selected.size} selected`}
        </p>
        {anyActive && selected.size > 0 && (
          <button type="button" onClick={() => actions.archive(chosen.filter((r) => !r.archived))} className="min-h-11 border-2 border-ink px-3 text-sm font-semibold hover:bg-ink hover:text-paper">
            Archive selected
          </button>
        )}
        {anyArchived && (
          <button
            type="button"
            onClick={() => actions.restore(chosen.filter((r) => r.archived).map((r) => r.id))}
            className="min-h-11 border-2 border-ink px-3 text-sm font-semibold hover:bg-ink hover:text-paper"
          >
            Restore selected
          </button>
        )}
      </div>
      {working && (
        <p role="status" className="mt-2 border-2 border-ink p-2 text-sm">
          Working on an audit. This can take up to a minute. Keep this page open.
        </p>
      )}

      <table className="mt-3 hidden w-full border-collapse text-left md:table">
        <caption className="sr-only">Audits</caption>
        <thead>
          <tr className="border-b-2 border-ink text-sm">
            <th scope="col" className="w-10 py-2 pr-2">
              <span className="sr-only">Select</span>
            </th>
            <th scope="col" className="py-2 pr-3">Business</th>
            <th scope="col" className="py-2 pr-3">Status</th>
            <th scope="col" className="py-2 pr-3">Checks</th>
            <th scope="col" className="py-2 pr-3">Mobile speed score</th>
            <th scope="col" className="py-2 pr-3">Dates</th>
            <th scope="col" className="w-14 py-2"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {data.map((r) => (
            <tr key={r.id} className="border-b border-ink/30 align-top">
              <td className="py-3 pr-2">
                <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.businessName}`} className="size-6" />
              </td>
              <td className="max-w-64 py-3 pr-3">
                <Link href={`/dashboard/audits/${r.id}`} className="font-semibold underline underline-offset-2">
                  {r.businessName}
                </Link>
                {r.archived && <span className="ml-2 border border-ink px-1 text-xs font-semibold">Archived</span>}
                <p className="truncate text-sm text-ink-soft" title={r.url}>
                  {r.displayUrl}
                </p>
                <p className="text-xs text-ink-soft">{TYPE_LABEL[r.vertical] ?? r.vertical}</p>
              </td>
              <td className="py-3 pr-3">
                <div className="flex flex-col items-start gap-1">
                  <StatusPill kind="audit" value={r.status} />
                  <StatusPill kind="speed" value={r.speedState} />
                </div>
              </td>
              <td className="py-3 pr-3">
                <Counts r={r} />
              </td>
              <td className="py-3 pr-3 text-sm">{r.speedScore === null ? <span className="text-ink-soft">Not recorded</span> : <strong>{r.speedScore}</strong>}</td>
              <td className="py-3 pr-3 text-sm">
                <p>Created {r.createdLabel}</p>
                <p className="text-ink-soft">Updated {r.updatedLabel}</p>
              </td>
              <td className="py-3">{menu(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="mt-3 space-y-3 md:hidden">
        {data.map((r) => (
          <li key={r.id} className="border-2 border-ink p-3">
            <div className="flex flex-wrap items-start gap-2">
              <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.businessName}`} className="mt-2 size-6 shrink-0" />
              <div className="min-w-0 flex-1">
                <Link href={`/dashboard/audits/${r.id}`} className="font-semibold underline underline-offset-2">
                  {r.businessName}
                </Link>
                {r.archived && <span className="ml-2 border border-ink px-1 text-xs font-semibold">Archived</span>}
                <p className="truncate text-sm text-ink-soft" title={r.url}>
                  {r.displayUrl}
                </p>
                <p className="text-xs text-ink-soft">{TYPE_LABEL[r.vertical] ?? r.vertical}</p>
              </div>
              {menu(r)}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              <StatusPill kind="audit" value={r.status} />
              <StatusPill kind="speed" value={r.speedState} />
            </div>
            <p className="mt-2">
              <Counts r={r} />
            </p>
            <p className="mt-1 text-sm">Mobile speed score: {r.speedScore === null ? <span className="text-ink-soft">Not recorded</span> : <strong>{r.speedScore}</strong>}</p>
            <p className="mt-1 text-xs text-ink-soft">
              Created {r.createdLabel}. Updated {r.updatedLabel}.
            </p>
          </li>
        ))}
      </ul>
      {dialogs}
    </div>
  );
}
