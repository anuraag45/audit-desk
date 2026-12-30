import { describe, expect, it } from "vitest";
import { normaliseUrl } from "@/lib/url-normalise";

const same = (a: string, b: string) => expect(normaliseUrl(a)).toBe(normaliseUrl(b));
const differ = (a: string, b: string) => expect(normaliseUrl(a)).not.toBe(normaliseUrl(b));

describe("normaliseUrl", () => {
  it("treats scheme, www, host case, trailing slash and fragment as the same site", () => {
    same("http://Example.com/", "https://www.example.com");
    same("https://EXAMPLE.com/#top", "https://example.com");
    same("https://example.com/shop/", "https://example.com/shop");
    same("https://example.com:443/", "https://example.com/");
    same("http://example.com:80/", "https://example.com/");
    same("HTTPS://example.com./", "https://example.com/");
  });
  it("removes tracking parameters and sorts the rest", () => {
    same("https://example.com/?utm_source=x&utm_medium=y&gclid=1&fbclid=2&msclkid=3&mc_cid=4&mc_eid=5&_ga=6&igshid=7&yclid=8", "https://example.com");
    same("https://example.com/?b=2&a=1", "https://example.com/?a=1&b=2");
    differ("https://example.com/?page=2", "https://example.com/");
    expect(normaliseUrl("https://example.com/?utm_source=x&a=1")).toBe("https://example.com/?a=1");
  });
  it("keeps other subdomains and different paths distinct", () => {
    differ("https://blog.example.com", "https://example.com");
    differ("https://example.com/shop", "https://example.com");
    differ("https://example.com:8443/", "https://example.com/");
    differ("https://www.blog.example.com", "https://example.com");
  });
  it("keeps encoded characters and repeated slashes as given", () => {
    expect(normaliseUrl("https://example.com/a%20b")).toBe("https://example.com/a%20b");
    expect(normaliseUrl("https://example.com//a")).toBe("https://example.com//a");
  });
  it("normalises an international host to its ASCII form", () => {
    same("https://BÜCHER.example/", "https://xn--bcher-kva.example/");
  });
  it("returns null for anything that is not an http(s) URL", () => {
    for (const bad of ["", "not a url", "ftp://example.com", "javascript:alert(1)", "mailto:a@b.co"]) expect(normaliseUrl(bad)).toBeNull();
  });
  it("is idempotent", () => {
    const n = normaliseUrl("http://WWW.Example.com/Shop/?b=2&utm_x=1&a=1#f")!;
    expect(normaliseUrl(n)).toBe(n);
  });
});
