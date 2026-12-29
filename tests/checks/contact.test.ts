import { describe, expect, it } from "vitest";
import { checkContact } from "@/lib/checks/contact";
import { failed, ok, page } from "./helpers";

const withBody = (inner: string) => ok(`<html><body>${inner}${"<p>Some real page text about our dental practice and services.</p>".repeat(6)}</body></html>`);

describe("checkContact", () => {
  it("pass: form, booking link and chat widget found", () => {
    const r = checkContact(page("good-dental.html"));
    expect(r.status).toBe("pass");
    expect(r.service).toBe("AI chatbot or voice agent");
    expect(r.evidence).toContain("contact form");
    expect(r.evidence).toContain("calendly.com");
    expect(r.evidence).toContain("tawk.to");
  });
  it("pass: only a chat widget script", () => {
    expect(checkContact(withBody('<script src="https://widget.intercom.io/widget/abc"></script>')).status).toBe("pass");
  });
  it("pass: only booking link text", () => {
    expect(checkContact(withBody('<a href="/book">Request an Appointment</a>')).status).toBe("pass");
  });
  it("fail: only a search box and a phone link", () => {
    const r = checkContact(page("bad-page.html"));
    expect(r.status).toBe("fail");
    expect(r.evidence).toContain("not found by our crawler");
    expect(r.evidence).toContain("JavaScript");
  });
  it("fail: newsletter-style single email box and login form are not contact forms", () => {
    expect(checkContact(withBody('<form><input type="email"><button>Join</button></form>')).status).toBe("fail");
    expect(checkContact(withBody('<form><input type="email"><input type="password"></form>')).status).toBe("fail");
  });
  it("unknown: JS-only shell", () => {
    expect(checkContact(page("js-shell.html")).status).toBe("unknown");
  });
  it("unknown: fetch failed and HTTP errors", () => {
    expect(checkContact(failed()).status).toBe("unknown");
    expect(checkContact(ok("", 429)).status).toBe("unknown");
  });
});
