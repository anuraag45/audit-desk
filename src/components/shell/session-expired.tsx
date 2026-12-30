"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { SESSION_EXPIRED_EVENT } from "@/lib/client/api-client";

// Shown when any private API call answers 401. The page behind it is left as it is, so text the owner typed
// is not lost; "Sign in again" goes to /login and comes back to this page afterwards (see safeNextPath).
export function SessionExpiredDialog() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(SESSION_EXPIRED_EVENT, on);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, on);
  }, []);
  return (
    <Dialog open={open} onClose={() => setOpen(false)} title="Your session has ended" describedBy="session-expired-text">
      <p id="session-expired-text" className="mt-2 text-ink-soft">
        For your security you were signed out. Sign in again to continue. Anything you typed on this page stays here until you leave it.
      </p>
      <DialogActions>
        <button type="button" onClick={() => setOpen(false)} className="min-h-11 border-2 border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
          Stay on this page
        </button>
        {/* A normal link opens the sign-in page in a new tab, so unsaved text on this page survives. */}
        <a href={`/login?next=${encodeURIComponent(pathname)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center bg-accent px-4 font-semibold text-white hover:bg-accent-strong">
          Sign in again<span className="sr-only"> (opens in a new tab)</span>
        </a>
      </DialogActions>
    </Dialog>
  );
}
