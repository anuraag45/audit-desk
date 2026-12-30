import type { readAgency } from "@/lib/settings-store";

type Settings = Awaited<ReturnType<typeof readAgency>>;

// Branding is shown only when the owner set some. Everything is plain text rendered escaped by React;
// the CTA link is http(s) only (validated on save and re-checked here). Nothing is added to a report
// when no branding exists, so existing reports render exactly as before.
export const brandName = (s: Settings) => s.branding.displayName || s.agency.name;
export const isBranded = (s: Settings) => !!(s.logo || s.branding.displayName || s.branding.introduction || s.branding.footer || s.branding.ctaUrl || s.branding.contactLines.length || s.branding.primaryColor);

const safeHttp = (u: string) => /^https?:\/\//i.test(u);
const bar = (s: Settings) => (s.branding.primaryColor && /^#[0-9a-fA-F]{6}$/.test(s.branding.primaryColor) ? s.branding.primaryColor : undefined);

export function BrandHeader({ settings }: { settings: Settings }) {
  if (!isBranded(settings)) return null;
  const name = brandName(settings);
  const color = bar(settings);
  return (
    <div className="mb-6 max-w-3xl border-t-4 border-ink pt-3" style={color ? { borderTopColor: color } : undefined} data-testid="brand-header">
      <div className="flex items-center gap-3">
        {settings.logo && (
          // eslint-disable-next-line @next/next/no-img-element -- small stored logo served by /api/branding/logo
          <img src={`/api/branding/logo?v=${settings.logo.updatedAt ? new Date(settings.logo.updatedAt).getTime() : 0}`} alt={name ? `${name} logo` : "Agency logo"} width={48} height={48} className="h-12 w-auto max-w-40 object-contain" />
        )}
        {name && <p className="text-base font-extrabold">{name}</p>}
      </div>
      {settings.branding.introduction && <p className="mt-3 max-w-prose">{settings.branding.introduction}</p>}
    </div>
  );
}

export function BrandFooter({ settings }: { settings: Settings }) {
  if (!isBranded(settings)) return null;
  const b = settings.branding;
  const name = brandName(settings);
  const color = bar(settings);
  return (
    <footer className="avoid-break mt-10 max-w-3xl border-t-2 border-ink pt-4" data-testid="brand-footer">
      {name && <p className="font-extrabold">{name}</p>}
      {b.contactLines.length > 0 && (
        <ul className="mt-1 list-none p-0 text-sm">
          {b.contactLines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
      {b.ctaUrl && safeHttp(b.ctaUrl) && (
        <p className="mt-3">
          <a href={b.ctaUrl} rel="noopener noreferrer" className="inline-flex min-h-11 items-center border-2 border-ink px-4 font-semibold underline-offset-4 hover:underline" style={color ? { borderColor: color } : undefined}>
            {b.ctaLabel || "Get in touch"}
          </a>
        </p>
      )}
      {b.footer && <p className="mt-3 text-sm text-ink-soft">{b.footer}</p>}
    </footer>
  );
}
