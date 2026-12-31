// Saves a PUBLIC report page as a real A4 PDF file on the owner's own machine, using the Chromium that Playwright
// already installs (no new dependency, no server, nothing uploaded). Usage:
//   node scripts/report-pdf.mjs https://your-app.example/r/<slug> [out.pdf]
//   node scripts/report-pdf.mjs "https://your-app.example/r/<slug>?variant=summary" summary.pdf
// It prints the page count. The internal variant needs your login, so print that one from the browser.
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = new URL(process.argv[2] ?? '');
assert(/^\/r\/(compare\/)?[\w-]{22}$/.test(url.pathname), 'Give the public report address, for example https://host/r/<22 characters>');
const out = process.argv[3] ?? 'report.pdf';
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
try {
  const page = await browser.newPage();
  const res = await page.goto(url.href, { waitUntil: 'networkidle' });
  assert(res && res.status() === 200, `The report answered HTTP ${res?.status()}. It may be revoked or expired.`);
  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
  writeFileSync(out, pdf);
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? []).length;
  console.log(`Saved ${out}: ${pages} A4 page${pages === 1 ? '' : 's'}, ${pdf.length} bytes`);
} finally {
  await browser.close();
}
