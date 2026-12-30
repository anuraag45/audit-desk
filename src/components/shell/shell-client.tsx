"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AnalyticsIcon, AuditsIcon, BellIcon, CloseIcon, CollapseIcon, FollowUpsIcon, LeadsIcon, Logo, MenuIcon, OverviewIcon, PlusIcon, ProspectsIcon, SchedulesIcon, SettingsIcon, TemplatesIcon, UserIcon } from "./icons";
import { SessionExpiredDialog } from "./session-expired";
import { NOTIFICATIONS_CHANGED } from "@/components/notifications/mark-read";
import { ToastProvider } from "@/components/ui/toast";
import { NAV_ITEMS, breadcrumbs, isActive, type NavIcon } from "./nav";

const ICONS: Record<NavIcon, () => ReactNode> = { overview: OverviewIcon, audits: AuditsIcon, leads: LeadsIcon, prospects: ProspectsIcon, followups: FollowUpsIcon, templates: TemplatesIcon, schedules: SchedulesIcon, analytics: AnalyticsIcon, settings: SettingsIcon };

// ---- collapse preference, kept in localStorage and read without an effect (no flash, no hydration mismatch) ----
const COLLAPSE_KEY = "ad.nav.collapsed";
const COLLAPSE_EVENT = "ad:nav-collapse";
const subscribeCollapse = (cb: () => void) => {
  window.addEventListener(COLLAPSE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(COLLAPSE_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};
const readCollapsed = () => {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
};
function useCollapsed() {
  const collapsed = useSyncExternalStore(subscribeCollapse, readCollapsed, () => false);
  const toggle = () => {
    try {
      localStorage.setItem(COLLAPSE_KEY, collapsed ? "0" : "1");
    } catch {
      /* private mode: preference just is not kept */
    }
    window.dispatchEvent(new Event(COLLAPSE_EVENT));
  };
  return [collapsed, toggle] as const;
}

function NavList({ pathname, collapsed = false, onNavigate, followUps = null }: { pathname: string; collapsed?: boolean; onNavigate?: () => void; followUps?: number | null }) {
  return (
    <ul className="space-y-1">
      {NAV_ITEMS.map((item) => {
        const active = isActive(item, pathname);
        const Icon = ICONS[item.icon];
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={`group relative flex min-h-11 items-center gap-3 border-l-4 px-3 text-base ${active ? "border-accent bg-paper font-semibold text-ink" : "border-transparent text-ink-soft hover:bg-paper hover:text-ink"}`}
            >
              <Icon />
              <span className={collapsed ? "sr-only" : ""}>{item.label}</span>
              {item.icon === "followups" && followUps ? (
                <span className={`ml-auto min-w-6 border-2 border-ink px-1 text-center text-xs font-bold leading-5 text-ink ${collapsed ? "absolute right-1 top-1 ml-0" : ""}`}>
                  <span aria-hidden>{followUps > 99 ? "99+" : followUps}</span>
                  <span className="sr-only"> ({followUps} overdue or due today)</span>
                </span>
              ) : null}
              {collapsed && (
                <span role="tooltip" className="pointer-events-none absolute left-full top-1/2 z-30 ml-2 hidden -translate-y-1/2 whitespace-nowrap border-2 border-ink bg-paper px-2 py-1 text-sm text-ink group-hover:block group-focus-visible:block">
                  {item.label}
                </span>
              )}
              {active && !collapsed && <span className="sr-only"> (current page)</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <Link href="/dashboard" className="flex min-h-11 items-center gap-2 px-3 font-display text-xl font-extrabold text-ink">
      <Logo />
      <span className={collapsed ? "sr-only" : ""}>Audit Desk</span>
    </Link>
  );
}

function AccountMenu({ email, displayName }: { email: string; displayName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  async function logout() {
    setError("");
    const res = await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    if (!res?.ok) return setError("Could not sign out. Try again.");
    router.push("/login");
    router.refresh();
  }

  return (
    <div
      ref={wrap}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          button.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="account-menu"
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 min-w-11 items-center justify-center gap-2 border-2 border-ink px-2 text-sm font-semibold text-ink hover:bg-ink hover:text-paper"
      >
        <UserIcon />
        <span className="sr-only sm:not-sr-only sm:max-w-40 sm:truncate">{displayName || "Account"}</span>
      </button>
      {open && (
        <div id="account-menu" className="absolute right-0 z-30 mt-1 w-64 max-w-[calc(100vw-1rem)] border-2 border-ink bg-paper p-3">
          <p className="text-sm text-ink-soft">Signed in as</p>
          <p className="break-all text-sm font-semibold text-ink">{email}</p>
          <button type="button" onClick={logout} className="mt-3 min-h-11 w-full border-2 border-ink px-3 text-sm font-semibold text-ink hover:bg-ink hover:text-paper">
            Log out
          </button>
          {error && (
            <p role="alert" className="mt-2 text-sm text-fail">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// Poll the unread count every 60 s while the tab is visible, and again on focus, when the tab becomes
// visible and when the notifications page changes something. Failures keep the last value, are silent,
// and back off up to 5 minutes. No websockets.
function useUnreadCount(initial: number | null) {
  const [count, setCount] = useState(initial);
  useEffect(() => {
    let stop = false;
    let delay = 60_000;
    let timer: ReturnType<typeof setTimeout>;
    const fetchCount = async () => {
      const res = await fetch("/api/notifications", { cache: "no-store" }).catch(() => null);
      if (stop) return;
      if (res?.ok) {
        const data = (await res.json().catch(() => null)) as { unreadCount?: number } | null;
        if (typeof data?.unreadCount === "number") setCount(data.unreadCount);
        delay = 60_000;
      } else delay = Math.min(delay * 2, 300_000);
    };
    const tick = async () => {
      if (!document.hidden) await fetchCount();
      if (!stop) timer = setTimeout(tick, delay);
    };
    const now = () => {
      if (document.hidden) return;
      void fetchCount();
    };
    timer = setTimeout(tick, delay);
    window.addEventListener("focus", now);
    window.addEventListener(NOTIFICATIONS_CHANGED, now);
    document.addEventListener("visibilitychange", now);
    return () => {
      stop = true;
      clearTimeout(timer);
      window.removeEventListener("focus", now);
      window.removeEventListener(NOTIFICATIONS_CHANGED, now);
      document.removeEventListener("visibilitychange", now);
    };
  }, []);
  return count;
}

export default function ShellClient({ email, displayName, unread, followUps = null, children }: { email: string; displayName: string; unread: number | null; followUps?: number | null; children: ReactNode }) {
  const pathname = usePathname();
  const [collapsed, toggleCollapsed] = useCollapsed();
  const drawer = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const unreadCount = useUnreadCount(unread);
  const crumbs = breadcrumbs(pathname);
  const closeDrawer = useCallback(() => drawer.current?.close(), []);

  // Close the drawer when the route changes (also covers the browser back button).
  useEffect(() => {
    drawer.current?.close();
  }, [pathname]);

  return (
    <div className="min-h-screen lg:flex">
      {/* Without JavaScript, React leaves streamed content in hidden segments at the end of the page and keeps the
          loading skeleton in place. This reveals the segments and hides the skeletons, so every page, including
          the password form (method=post), stays usable. It sits in Tailwind's base layer so it beats the [hidden]
          rule there by specificity. Browsers with JavaScript never apply it. */}
      <noscript>
        <style>{`@layer base{div[hidden][id^="S:"]{display:block!important;max-width:72rem;margin:0 auto;padding:1.5rem .75rem}main [aria-busy="true"]{display:none!important}}`}</style>
      </noscript>
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-paper focus:px-4 focus:py-3 focus:font-semibold focus:text-ink">
        Skip to content
      </a>

      <aside
        aria-label="Sidebar"
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r-2 border-ink bg-paper-2 lg:flex motion-safe:transition-[width] ${collapsed ? "w-16" : "w-60"}`}
      >
        <div className="py-2">
          <Brand collapsed={collapsed} />
        </div>
        <nav aria-label="Main" className="flex-1 px-0 py-2">
          <NavList pathname={pathname} collapsed={collapsed} followUps={followUps} />
        </nav>
        <div className="p-2">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-pressed={collapsed}
            className="flex min-h-11 w-full items-center gap-3 px-3 text-sm text-ink-soft hover:bg-paper hover:text-ink"
          >
            <CollapseIcon collapsed={collapsed} />
            <span className={collapsed ? "sr-only" : ""}>{collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>
          </button>
        </div>
      </aside>

      <dialog
        ref={drawer}
        aria-label="Navigation"
        onClose={() => menuButton.current?.focus()}
        className="m-0 h-full max-h-none w-72 max-w-[85vw] border-r-2 border-ink bg-paper-2 p-0 text-ink backdrop:bg-black/50 lg:hidden"
        onClick={(e) => e.target === drawer.current && closeDrawer()}
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between py-2 pr-2">
            <Brand />
            <button type="button" onClick={closeDrawer} className="flex min-h-11 min-w-11 items-center justify-center text-ink hover:bg-paper" aria-label="Close menu">
              <CloseIcon />
            </button>
          </div>
          <nav aria-label="Main" className="flex-1 py-2">
            <NavList pathname={pathname} onNavigate={closeDrawer} followUps={followUps} />
          </nav>
        </div>
      </dialog>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-1 border-b-2 border-ink bg-paper px-3 py-2 sm:px-6">
          <button ref={menuButton} type="button" onClick={() => drawer.current?.showModal()} className="flex min-h-11 min-w-11 items-center justify-center border-2 border-ink text-ink hover:bg-ink hover:text-paper lg:hidden" aria-label="Open menu">
            <MenuIcon />
          </button>
          <nav aria-label="Breadcrumb" className="min-w-0 flex-1 basis-40">
            <ol className="flex flex-wrap items-center gap-x-2 text-sm text-ink-soft">
              {crumbs.map((c, i) => (
                <li key={c.href} className="flex items-center gap-2">
                  {i > 0 && <span aria-hidden>/</span>}
                  {c.current ? (
                    <span aria-current="page" className="font-semibold text-ink">
                      {c.label}
                    </span>
                  ) : (
                    <Link href={c.href} className="underline underline-offset-2 hover:text-ink">
                      {c.label}
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          </nav>
          <Link
            href="/dashboard/notifications"
            className="flex min-h-11 min-w-11 items-center justify-center gap-1 px-2 text-sm font-semibold text-ink hover:bg-paper-2"
            aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}
          >
            <BellIcon />
            {unreadCount ? <span aria-hidden>{unreadCount > 99 ? "99+" : unreadCount}</span> : null}
          </Link>
          <Link href="/dashboard/audits/new" className="inline-flex min-h-11 items-center gap-2 bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-strong">
            <PlusIcon />
            New audit
          </Link>
          <AccountMenu email={email} displayName={displayName} />
        </header>
        <main id="content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-3 py-6 outline-none sm:px-6">
          <ToastProvider>
            {children}
            <SessionExpiredDialog />
          </ToastProvider>
        </main>
      </div>
    </div>
  );
}
