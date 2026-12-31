import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { assembleBody, OPT_OUT_LINE } from "@/lib/outreach/constants";
import { buildFooter, missingIdentity } from "@/lib/outreach/footer";
import { buildMailto } from "@/lib/outreach/mailto";
import { buildTemplateDraft } from "@/lib/outreach/template-draft";
import { bulletList, renderTemplate, SAMPLE_VALUES } from "@/lib/templates/render";
import { STARTERS } from "@/lib/templates/starters";
import { TEMPLATE_VARIABLES, tokensIn, unknownVariables } from "@/lib/templates/variables";
import { templateInputSchema } from "@/lib/schemas-outreach";

describe("template renderer", () => {
  it("fills whitelisted variables and nothing else", () => {
    const r = renderTemplate("Hi {{contact_name}} at {{ business_name }}", { contact_name: "Dana", business_name: "FIXTURE Dental" });
    expect(r.text).toBe("Hi Dana at FIXTURE Dental");
    expect(r.missing).toEqual([]);
  });
  it("shows a missing value visibly and reports it", () => {
    const r = renderTemplate("Hi {{contact_name}}", { contact_name: "  " });
    expect(r.text).toBe("Hi [contact_name missing]");
    expect(r.missing).toEqual(["contact_name"]);
  });
  it("keeps unknown variables visible and reports them; never executes anything", () => {
    const r = renderTemplate("{{constructor}} {{__proto__}} {{process.env.AUTH_SECRET}} ${1+1} {{ 7*7 }}", {});
    expect(r.text).toBe("{{constructor}} {{__proto__}} {{process.env.AUTH_SECRET}} ${1+1} {{ 7*7 }}");
    expect(r.unknown).toEqual(["constructor", "__proto__", "process.env.AUTH_SECRET", "7*7"]);
  });
  it("does not interpret $& or replacement patterns inside values, and does not re-expand values", () => {
    const r = renderTemplate("A {{business_name}} B", { business_name: "$& $1 $` {{signature}}" });
    expect(r.text).toBe("A $& $1 $` {{signature}} B");
  });
  it("keeps HTML as literal text that React escapes when shown", () => {
    const r = renderTemplate("{{business_name}}", { business_name: '<img src=x onerror="alert(1)"><script>alert(2)</script>' });
    expect(r.text).toContain("<script>");
    const html = renderToStaticMarkup(createElement("pre", null, r.text));
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });
  it("collapses runs of blank lines", () => {
    expect(renderTemplate("a\n\n\n\nb", {}).text).toBe("a\n\nb");
  });
  it("lists exactly the ten whitelisted variables", () => {
    expect([...TEMPLATE_VARIABLES]).toEqual(["business_name", "contact_name", "website_url", "report_url", "verified_issues", "agency_name", "sender_name", "agency_email", "agency_phone", "signature"]);
    expect(tokensIn("{{a}} {{ b }}")).toEqual(["a", "b"]);
    expect(unknownVariables("{{business_name}} {{nope}} {{nope}}")).toEqual(["nope"]);
  });
  it("bulletList renders bullets and is empty for no items", () => {
    expect(bulletList(["a", "b"])).toBe("- a\n- b");
    expect(bulletList([])).toBe("");
  });
});

describe("starter templates", () => {
  it("are ten, use only whitelisted variables and make no guarantees", () => {
    expect(STARTERS).toHaveLength(10);
    for (const s of STARTERS) {
      expect(unknownVariables(`${s.subject}\n${s.body}`), s.key).toEqual([]);
      expect(templateInputSchema.safeParse({ name: s.name, category: s.category, subject: s.subject, body: s.body }).success, s.key).toBe(true);
      expect(`${s.subject} ${s.body}`, s.key).not.toMatch(/guarantee|will (increase|boost)|you (viewed|opened)/i);
      expect(renderTemplate(s.body, SAMPLE_VALUES).missing, s.key).toEqual([]);
    }
  });
  it("the schema rejects unknown variables with a message listing the allowed ones", () => {
    const r = templateInputSchema.safeParse({ name: "x", category: "custom", subject: "s", body: "{{evil}}" });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain("{{business_name}}");
  });
});

describe("footer and assembly", () => {
  it("builds sender identity, postal address and the opt-out line", () => {
    const f = buildFooter("Sam Sender", "FIXTURE Agency", "1 Example Street\nExample City");
    expect(f).toContain("Sam Sender, FIXTURE Agency");
    expect(f).toContain("1 Example Street, Example City");
    expect(f).toContain(OPT_OUT_LINE);
  });
  it("reports what is missing", () => {
    expect(missingIdentity("", "", "")).toEqual(["sender name", "agency name", "postal address"]);
    expect(missingIdentity("a", "b", "c")).toEqual([]);
  });
  it("the assembled body always ends with the footer", () => {
    const footer = buildFooter("S", "A", "Addr");
    const body = assembleBody({ greeting: "Hello,", introduction: "Intro", issues: ["one", ""], impact: "", improvements: "", reportLink: "", cta: "CTA", signature: "S" }, footer);
    expect(body).toContain("- one");
    expect(body.endsWith(footer)).toBe(true);
  });
});

describe("template draft (no AI)", () => {
  const base = { businessName: "FIXTURE Dental", recipientName: "Dana Example", tone: "direct" as const, length: "medium" as const, senderName: "Sam", agencyName: "FIXTURE Agency", reportUrl: "https://audit.example.test/r/a", cta: "", signature: "Sam", neutral: false };
  const findings = [{ id: "meta" as const, label: "Title", recommendation: "Fix it.", service: "SEO" }];
  it("uses verified findings and the report link", () => {
    const d = buildTemplateDraft({ ...base, findings });
    expect(d.sections.greeting).toBe("Hello Dana,");
    expect(d.sections.issues).toEqual(["Title: Fix it."]);
    expect(d.sections.reportLink).toBe("https://audit.example.test/r/a");
  });
  it("neutral drafts contain no findings and no link", () => {
    const d = buildTemplateDraft({ ...base, findings, neutral: true });
    expect(d.sections.issues).toEqual([]);
    expect(d.sections.reportLink).toBe("");
  });
});

describe("mailto builder", () => {
  it("encodes subject and body and keeps one plain recipient", () => {
    const m = buildMailto({ to: "Dana@Example.test", subject: "Hello & welcome", body: "Line 1\nLine 2" });
    expect(m.ok && m.url).toBe("mailto:Dana@Example.test?subject=Hello%20%26%20welcome&body=Line%201%0D%0ALine%202");
  });
  it("blocks header injection through the subject and the recipient", () => {
    const s = buildMailto({ to: "a@b.test", subject: "Hi\r\nBcc: evil@x.test", body: "x" });
    expect(s.ok && s.url).not.toMatch(/%0D|%0A/);
    for (const to of ["a@b.test,c@d.test", "a@b.test;c@d.test", "a@b.test?bcc=evil@x.test", "a@b.test\r\nBcc: x@y.test", "a b@c.test", "<a@b.test>", ""]) {
      expect(buildMailto({ to, subject: "s", body: "b" }).ok, to).toBe(false);
    }
  });
  it("refuses a link that is too long so the owner copies instead", () => {
    const m = buildMailto({ to: "a@b.test", subject: "s", body: "x".repeat(3000) });
    expect(m).toEqual({ ok: false, reason: "too_long" });
  });
});
