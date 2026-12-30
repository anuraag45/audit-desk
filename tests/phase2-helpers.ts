// Shared helpers for the phase 2 tests. Everything labelled FIXTURE is test data, never product data.
import { authedAs } from "./api/harness";
import { signSession } from "@/lib/auth";

export const login = async () => authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
export const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
export const get = (path: string) => new Request(`http://localhost${path}`);
export const send = (method: string, body?: unknown, path = "/api/x", headers: Record<string, string> = { "sec-fetch-site": "same-origin" }) =>
  new Request(`http://localhost${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
export const crossSite = { "sec-fetch-site": "cross-site", origin: "http://evil.example" };
