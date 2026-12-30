import { z } from "zod";

// Validate env in one place so a missing/short secret fails loudly at first use
// instead of producing weak tokens or a confusing Mongo error later.
const schema = z.object({
  MONGODB_URI: z.string().min(1),
  // HS256 needs a long random key; short secrets are brute-forceable.
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  ADMIN_EMAIL: z.string().email().optional(),
  PAGESPEED_API_KEY: z.string().min(1).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
});

export type Env = z.infer<typeof schema>;

// Lazy (not at import time) so `next build` works without secrets present.
export function getEnv(): Env {
  // An empty variable (for example `ADMIN_PASSWORD=` copied from .env.example) means "not set".
  const set = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ""));
  return schema.parse(set);
}
