"use client";

import { useAuditActions, type ActionAudit } from "./audit-actions";

const BTN = "inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper disabled:opacity-60";
const PRIMARY = "inline-flex min-h-11 items-center bg-accent px-4 font-semibold text-white hover:bg-accent-strong disabled:opacity-60";

export default function DetailActions({ audit }: { audit: ActionAudit }) {
  const { actions, dialogs, working } = useAuditActions();
  const isWorking = working === audit.id;
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PRIMARY} disabled={isWorking} onClick={() => actions.rerun(audit)}>
          Re-audit
        </button>
        {audit.speedState !== "done" && (
          <button type="button" className={BTN} disabled={isWorking} onClick={() => actions.retrySpeed(audit)}>
            {audit.speedState === "pending" ? "Run speed test" : "Retry speed test"}
          </button>
        )}
        {audit.shareState === "public" && (
          <>
            <a className={BTN} href={`/r/${audit.slug}`} target="_blank" rel="noreferrer">
              Open report<span className="sr-only"> (opens in a new tab)</span>
            </a>
            <button type="button" className={BTN} onClick={() => actions.copyLink(audit.slug)}>
              Copy report link
            </button>
            <button type="button" className={BTN} onClick={() => actions.print(audit.slug)}>
              Print report
            </button>
          </>
        )}
        <button type="button" className={BTN} onClick={() => actions.edit(audit)}>
          Edit
        </button>
        <a className={BTN} href={`/dashboard/audits/new?url=${encodeURIComponent(audit.url)}&name=${encodeURIComponent(audit.businessName)}&type=${encodeURIComponent(audit.vertical)}`}>
          Duplicate configuration
        </a>
        {audit.archived ? (
          <>
            <button type="button" className={BTN} onClick={() => actions.restore([audit.id])}>
              Restore
            </button>
            <button type="button" className={`${BTN} !border-fail text-fail hover:!bg-fail hover:text-white`} onClick={() => actions.remove(audit)}>
              Delete permanently
            </button>
          </>
        ) : (
          <button type="button" className={BTN} onClick={() => actions.archive([audit])}>
            Archive
          </button>
        )}
      </div>
      {isWorking && (
        <p role="status" className="mt-3 border-2 border-ink p-2 text-sm">
          Working. This can take up to a minute. Keep this page open.
        </p>
      )}
      {dialogs}
    </div>
  );
}
