import { readFileSync } from "node:fs";
import path from "node:path";
import type { Fetched, PsiData } from "@/lib/checks/types";

export const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", name), "utf8");
export const ok = (body: string, status = 200, xRobotsTag?: string[]): Fetched => ({ ok: true, status, body, xRobotsTag });
export const failed = (reason = "connection timed out"): Fetched => ({ ok: false, reason });
export const page = (name: string) => ok(fixture(name));
export const psiFixture = (name: string): PsiData => ({ ok: true, json: JSON.parse(fixture(name)) });
