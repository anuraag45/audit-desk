import { describe, it, expect } from "vitest";
import { isBlockedIp } from "@/lib/fetcher/ip";
import { validateUrl, FetchError } from "@/lib/fetcher/validate-url";

describe("isBlockedIp", () => {
  const blocked = [
    "0.0.0.0", "10.1.2.3", "100.64.0.1", "100.127.255.254", "127.0.0.1", "127.255.255.255",
    "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.168.1.1", "192.0.0.1", "198.18.0.1",
    "224.0.0.1", "239.255.255.255", "240.0.0.1", "255.255.255.255",
    "::", "::1", "fe80::1", "fd00:ec2::254", "fc00::1", "ff02::1", "fec0::1",
    "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1", "::ffff:169.254.169.254",
    "0:0:0:0:0:ffff:192.168.0.1", "::127.0.0.1", "64:ff9b::7f00:1", "2001:db8::1", "2002:7f00:1::1",
    "not-an-ip", "1.2.3", "999.1.1.1",
  ];
  it.each(blocked)("blocks %s", (ip) => expect(isBlockedIp(ip)).toBe(true));

  const allowed = [
    "8.8.8.8", "93.184.216.34", "1.1.1.1", "172.15.255.255", "172.32.0.1", "100.63.255.255",
    "2606:4700:4700::1111", "2001:4860:4860::8888", "::ffff:8.8.8.8", "64:ff9b::808:808",
  ];
  it.each(allowed)("allows %s", (ip) => expect(isBlockedIp(ip)).toBe(false));
});

describe("validateUrl", () => {
  const bad = [
    "ftp://example.com/", "file:///etc/passwd", "gopher://example.com/", "javascript:alert(1)",
    "http://example.com:8080/", "http://example.com:22/", "https://example.com:8443/",
    "http://user:pw@example.com/", "http://example.com@evil.com:22/", "https://user@example.com/",
    "http://127.0.0.1/", "http://localhost/", "http://foo.localhost/", "http://metadata.google.internal/",
    "http://169.254.169.254/latest/meta-data/", "http://[fd00:ec2::254]/", "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    // alternate numeric encodings of 127.0.0.1 / 169.254.169.254
    "http://2130706433/", "http://0x7f000001/", "http://0x7f.0.0.1/", "http://0177.0.0.1/", "http://127.1/",
    "http://2852039166/", "http://0251.0376.0251.0376/",
    "not a url", "",
  ];
  it.each(bad)("rejects %j", (u) => {
    expect(() => validateUrl(u)).toThrow(FetchError);
  });

  it("accepts plain http/https on default or 80/443 ports", () => {
    expect(validateUrl("https://example.com/a?b=1").hostname).toBe("example.com");
    expect(validateUrl("http://example.com:80/").hostname).toBe("example.com");
    expect(validateUrl("https://example.com:443/").hostname).toBe("example.com");
  });
});
