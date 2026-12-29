// Kept free of zod so client components can import it without shipping zod to the browser.
// src/lib/schemas.ts re-exports it for the server-side enquiry schema.
export const CHECK_IDS = ["meta", "crawl", "schema", "speed", "contact"] as const;
