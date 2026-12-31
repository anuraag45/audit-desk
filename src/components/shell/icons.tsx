// Inline SVG icons, decorative (aria-hidden). Meaning is always carried by adjacent text.
const base = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "square" as const, "aria-hidden": true, focusable: false };

export const OverviewIcon = () => (
  <svg {...base}>
    <path d="M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z" />
  </svg>
);
export const AuditsIcon = () => (
  <svg {...base}>
    <path d="M5 3h10l4 4v14H5zM14 3v5h5M8 13h8M8 17h5" />
  </svg>
);
export const LeadsIcon = () => (
  <svg {...base}>
    <path d="M4 5h16v14H4zM4 9h16M8 14h5" />
  </svg>
);
export const ProspectsIcon = () => (
  <svg {...base}>
    <path d="M12 3a4 4 0 100 8 4 4 0 000-8zM4 21v-2a5 5 0 015-5h6a5 5 0 015 5v2" />
  </svg>
);
export const FollowUpsIcon = () => (
  <svg {...base}>
    <path d="M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 3" />
  </svg>
);
export const TemplatesIcon = () => (
  <svg {...base}>
    <path d="M4 5h16v14H4zM4 9h16M8 13h8M8 16h5" />
  </svg>
);
export const MenuIcon = () => (
  <svg {...base}>
    <path d="M4 6h16M4 12h16M4 18h16" />
  </svg>
);
export const CloseIcon = () => (
  <svg {...base}>
    <path d="M5 5l14 14M19 5L5 19" />
  </svg>
);
export const CollapseIcon = ({ collapsed }: { collapsed: boolean }) => (
  <svg {...base}>
    <path d={collapsed ? "M4 4v16M10 7l5 5-5 5" : "M4 4v16M15 7l-5 5 5 5"} />
  </svg>
);
export const BellIcon = () => (
  <svg {...base}>
    <path d="M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4" />
  </svg>
);
export const PlusIcon = () => (
  <svg {...base}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const UserIcon = () => (
  <svg {...base}>
    <path d="M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0z" />
  </svg>
);
export const Logo = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden focusable="false">
    <rect x="2" y="2" width="20" height="20" fill="var(--accent)" />
    <path d="M7 12.5l3.2 3.2L17 8.5" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="square" />
  </svg>
);
export const SettingsIcon = () => (
  <svg {...base}>
    <path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6" />
  </svg>
);

export const SchedulesIcon = () => (
  <svg {...base}>
    <path d="M4 5h16v15H4zM4 9h16M8 3v4M16 3v4M8 13h3" />
  </svg>
);
export const AnalyticsIcon = () => (
  <svg {...base}>
    <path d="M4 20h16M7 20v-7M12 20V6M17 20v-10" />
  </svg>
);
