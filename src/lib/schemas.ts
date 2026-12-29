import { z } from "zod";

// Every external input is parsed with Zod before use. Max lengths stop huge payloads
// (bcrypt also only reads the first 72 bytes).
export const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(200),
});
