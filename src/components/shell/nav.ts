// Only sections that exist are listed. Add Analytics here when their pages ship, so the sidebar never links to something unbuilt.
export type NavIcon = "overview" | "audits" | "prospects" | "leads" | "followups" | "templates" | "schedules" | "analytics" | "settings";
export type NavItem = { href: string; label: string; icon: NavIcon; exact?: boolean };

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: "overview", exact: true },
  { href: "/dashboard/audits", label: "Audits", icon: "audits" },
  { href: "/dashboard/prospects", label: "Prospects", icon: "prospects" },
  { href: "/dashboard/leads", label: "Leads", icon: "leads" },
  { href: "/dashboard/follow-ups", label: "Follow-ups", icon: "followups" },
  { href: "/dashboard/templates", label: "Templates", icon: "templates" },
  { href: "/dashboard/schedules", label: "Schedules", icon: "schedules" },
  { href: "/dashboard/analytics", label: "Analytics", icon: "analytics" },
  { href: "/dashboard/settings", label: "Settings", icon: "settings" },
];

export const isActive = (item: NavItem, pathname: string) =>
  item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);

const SEGMENT_LABELS: Record<string, string> = { leads: "Leads", audits: "Audits", prospects: "Prospects", "follow-ups": "Follow-ups", templates: "Templates", suppression: "Do-not-contact list", new: "New audit", pages: "Pages", competitors: "Competitors", compare: "Compare audits", schedules: "Schedules", analytics: "Analytics",
  settings: "Settings",
  account: "Account",
  agency: "Agency",
  branding: "Report branding",
  notifications: "Notifications",
  health: "API health",
};

export type Crumb = { href: string; label: string; current: boolean };

// Breadcrumbs from the path. Unknown segments (ids) read as "Details".
export function breadcrumbs(pathname: string): Crumb[] {
  const segs = pathname.split("/").filter(Boolean).slice(1); // drop "dashboard"
  const crumbs: Crumb[] = [{ href: "/dashboard", label: "Overview", current: segs.length === 0 }];
  let href = "/dashboard";
  segs.forEach((s, i) => {
    href += `/${s}`;
    // /dashboard/outreach has no page of its own; the composer lives at /dashboard/outreach/new.
    if (s === "outreach" && segs[i + 1] === "new") return;
    crumbs.push({ href, label: s === "new" && segs[0] === "prospects" ? "New prospect" : s === "new" && segs[0] === "outreach" ? "Draft outreach" : (SEGMENT_LABELS[s] ?? "Details"), current: i === segs.length - 1 });
  });
  return crumbs;
}
