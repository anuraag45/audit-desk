import fs from "node:fs";
import { test as setup } from "@playwright/test";
import { STATE_DIR, login } from "./helpers";

// One sign-in per browser, reused by every spec. The login endpoint allows 10 attempts per 15 minutes.
setup("sign in once", async ({ page, browserName }) => {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  await login(page);
  await page.context().storageState({ path: `${STATE_DIR}/state-${browserName}.json` });
});
