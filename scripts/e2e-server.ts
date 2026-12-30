// Starts what the Playwright suite runs against: an in-memory MongoDB, the FIXTURE data, then `next start`
// (production build). Usage: tsx scripts/e2e-server.ts <port> <mongo-port>. Run `npm run build` first.
import { spawn } from "node:child_process";
import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { assertSafeToSeed, seedFixtures } from "./e2e-seed";

const port = Number(process.argv[2] ?? 3111);
const mongoPort = Number(process.argv[3] ?? 27555);
const AUTH_SECRET = "e2e-test-secret-e2e-test-secret-123456";

async function main() {
  if (!fs.existsSync(path.join(process.cwd(), ".next", "BUILD_ID"))) throw new Error("No production build found. Run `npm run build` first.");
  const mongo = await MongoMemoryServer.create({ instance: { port: mongoPort } });
  const uri = mongo.getUri("e2e");
  assertSafeToSeed(uri);
  await mongoose.connect(uri);
  const manifest = await seedFixtures();
  await mongoose.disconnect();
  fs.mkdirSync(".e2e", { recursive: true });
  fs.writeFileSync(`.e2e/manifest-${port}.json`, JSON.stringify(manifest));

  const env = { ...process.env, MONGODB_URI: uri, AUTH_SECRET, NODE_ENV: "production" } as NodeJS.ProcessEnv;
  // Empty values stop Next.js from filling these in from .env.local (it only sets variables that are undefined).
  // The app then sees them as not configured, so the suite never spends a real API key.
  for (const key of ["PAGESPEED_API_KEY", "GEMINI_API_KEY", "ADMIN_EMAIL", "ADMIN_PASSWORD"]) env[key] = "";
  // Scheduling: a known test secret for the cron route, and a PageSpeed budget of 1 so the quota guard stops every scheduled
  // PageSpeed call (the suite never reaches Google). The audit itself still runs against the .test fixture address.
  env.CRON_SECRET = "e2e-cron-secret-0123456789";
  env.PSI_DAILY_BUDGET = "1";
  // WebKit needs HTTPS for the production Secure cookie on loopback.
  const tls = process.argv[4] === "--https";
  const upstream = tls ? port + 1000 : port;
  const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(upstream), "-H", "127.0.0.1"], { env, stdio: "inherit" });
  if (tls) {
    const pfx = fs.readFileSync("tests/fetcher/fixtures/t.p12");
    https.createServer({ pfx, passphrase: "testpass" }, (req, res) => {
      const proxy = http.request({
        host: "127.0.0.1",
        port: upstream,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, "x-forwarded-proto": "https" },
      }, (response) => {
        res.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(res);
      });
      proxy.on("error", () => {
        res.writeHead(503);
        res.end();
      });
      req.pipe(proxy);
    }).listen(port, "127.0.0.1");
  }
  const stop = async () => {
    next.kill("SIGTERM");
    await mongo.stop();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  next.on("exit", async (code) => {
    await mongo.stop();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
