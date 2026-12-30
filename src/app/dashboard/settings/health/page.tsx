import type { Metadata } from "next";
import { redirect } from "next/navigation";
import SettingsNav from "@/components/settings/settings-nav";
import { Suspense } from "react";
import HealthTest from "@/components/settings/health-test";
import { Section } from "@/components/settings/ui";
import { InfoTip } from "@/components/ui/tooltip";
import { getAgencyTimeZone } from "@/lib/agency";
import { getApiHealth, USAGE_LABEL, type ProviderHealth } from "@/lib/api-health";
import { getSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";

export const metadata: Metadata = { title: "API health | Audit Desk" };

const NAMES = { pagespeed: "PageSpeed Insights", gemini: "Gemini" } as const;

function Provider({ p, when }: { p: ProviderHealth; when: (d: Date | null) => string }) {
  const id = `h-${p.provider}`;
  return (
    <Section id={id} title={NAMES[p.provider]}>
      <dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {[
          ["Key", p.configured ? "Configured on the server" : "Not configured"],
          ...(p.model ? [["Model", p.model]] : []),
          ["Calls in the last 24 hours", String(p.calls24h)],
          ["Calls in the last 30 days", `${p.calls30d} (${p.failures30d} failed)`],
          ["Last success", when(p.lastSuccessAt)],
          ["Last failure", p.lastFailureAt ? `${when(p.lastFailureAt)}${p.lastFailureReason ? `: ${p.lastFailureReason}` : ""}` : "None recorded"],
        ].map(([k, v]) => (
          <div key={k} className="border-t border-ink/30 pt-2">
            <dt className="text-sm text-ink-soft">{k}</dt>
            <dd className="break-words font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 flex items-center gap-1 text-sm text-ink-soft">
        {USAGE_LABEL}
        <InfoTip label={`About ${NAMES[p.provider]} call counts`}>These counts only include calls this app made and recorded for 30 days. Your provider dashboard shows the real quota and usage.</InfoTip>
      </p>
      <HealthTest provider={p.provider} configured={p.configured} name={NAMES[p.provider]} />
    </Section>
  );
}

async function Content() {
  if (!(await getSession())) redirect("/login");
  await connectDb();
  const [h, tz] = await Promise.all([getApiHealth(), getAgencyTimeZone()]);
  const when = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(d) : "None recorded");
  const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
  return (
    <div>
      <Section id="h-mongo" title="MongoDB">
        <p className="mt-2 font-semibold" role="status">
          {h.mongo.ok ? `Connected. Answered in ${h.mongo.pingMs} ms.` : `Not reachable. ${h.mongo.error}`}
        </p>
        <p className="text-sm text-ink-soft">Storage used: {h.mongo.storageBytes === null ? "Unavailable" : mb(h.mongo.storageBytes)} (Atlas Free allows 512 MB).</p>
      </Section>
      <Provider p={h.pagespeed} when={when} />
      <Provider p={h.gemini} when={when} />
    </div>
  );
}

export default function HealthPage() {
  return (
    <>
      <SettingsNav active="health" />
    <Suspense fallback={<p>Checking connections...</p>}>
      <Content />
    </Suspense>
    </>
  );
}
