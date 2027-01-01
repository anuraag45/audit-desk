import { chromium } from "@playwright/test";
import { readdirSync } from "node:fs";
const dir = "/projects/sandbox/audit-desk/docs/figma-import";
const b = await chromium.launch();
for (const f of readdirSync(dir).filter((f) => f.endsWith(".svg"))) {
  const p = await b.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto("file://" + dir + "/" + f);
  const dims = await p.evaluate(() => { const s = document.documentElement; return [s.tagName, s.getAttribute("width"), s.getAttribute("height")]; });
  await p.setViewportSize({ width: +dims[1], height: +dims[2] });
  await p.screenshot({ path: `${dir}/${f.replace(".svg", ".png")}` });
  console.log(f, dims.join(" "), errs.length ? errs : "ok");
  await p.close();
}
await b.close();
