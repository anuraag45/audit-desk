import Link from "next/link";

// Server component: the active tab is passed in. (usePathname here moved the whole page behind a streaming
// boundary, which hides the forms from browsers without JavaScript.)

const TABS = [
  { href: "/dashboard/settings/account", label: "Account" },
  { href: "/dashboard/settings/agency", label: "Agency" },
  { href: "/dashboard/settings/branding", label: "Report branding" },
  { href: "/dashboard/settings/suppression", label: "Do-not-contact list" },
  { href: "/dashboard/settings/outreach", label: "Outreach" },
  { href: "/dashboard/settings/data", label: "Import and export" },
  { href: "/dashboard/settings/notifications", label: "Notifications" },
  { href: "/dashboard/settings/health", label: "API health" },
];

export default function SettingsNav({ active }: { active: string }) {
  const pathname = `/dashboard/settings/${active}`;
  return (
    <>
    <h1 className="mb-4 text-2xl font-extrabold">Settings</h1>
    <nav aria-label="Settings sections" className="mb-6 border-b-2 border-ink">
      <ul className="flex flex-wrap gap-x-1">
        {TABS.map((t) => {
          const active = pathname === t.href;
          return (
            <li key={t.href}>
              <Link href={t.href} aria-current={active ? "page" : undefined} className={`inline-flex min-h-11 items-center border-b-4 px-3 ${active ? "border-accent font-semibold text-ink" : "border-transparent text-ink-soft hover:text-ink"}`}>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
    </>
  );
}
